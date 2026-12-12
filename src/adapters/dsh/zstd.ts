/**
 * RFC 8878 structural Zstandard concatenated-frame scanner & fast streaming decoder.
 *
 * Strategy (aligned with DSH host `@deepseek-ai/dsh-session-persistence-jsonl/src/zstd.ts`):
 *   1. Structurally walk frame headers & block headers (`scanZstdFrames`) in O(frames)
 *      without decompressing payloads (~14ms for 24,630 frames / 34MB).
 *   2. Fast path (`decodeZstdFramesAsync`): feed `[0, lastCompleteFrame.end)` in ONE pass
 *      through a single `zlib.createZstdDecompress({ chunkSize: 1MB })` stream, reusing one
 *      native ZSTD_DCtx across all concatenated frames (~10x faster than per-frame sync calls).
 *   3. Resilient fallback: if any complete frame fails checksum/decode in the streaming pass,
 *      fall back to per-frame decode for that file so intact frames are still salvaged.
 *   4. Torn final frame recovery via `ZSTD_e_flush`.
 *
 * @module adapters/dsh/zstd
 */
import zlib from 'node:zlib'
import { StringDecoder } from 'node:string_decoder'
import { promisify } from 'node:util'

const zstdDecompressAsync = promisify(zlib.zstdDecompress)

export const ZSTD_MAGIC = 0xFD2FB528
const ZSTD_SKIPPABLE_MIN = 0x184D2A50
const ZSTD_SKIPPABLE_MAX = 0x184D2A5F

export interface ZstdFrameRange {
  readonly start: number
  readonly end: number
}

export interface ZstdFrameScan {
  readonly frames: ZstdFrameRange[]
  readonly tornStart?: number
}

/**
 * Structurally scan all complete Zstandard frames in a concatenated buffer
 * without decompressing block payloads.
 */
export function scanZstdFrames(buffer: Buffer, maxFrames = Number.POSITIVE_INFINITY): ZstdFrameScan {
  const frames: ZstdFrameRange[] = []
  let offset = 0

  while (offset < buffer.length) {
    const start = offset
    if (buffer.length - offset < 4) return { frames, tornStart: start }
    const magic = buffer.readUInt32LE(offset)

    // RFC 8878 skippable frame
    if (magic >= ZSTD_SKIPPABLE_MIN && magic <= ZSTD_SKIPPABLE_MAX) {
      if (buffer.length - offset < 8) return { frames, tornStart: start }
      const skipSize = buffer.readUInt32LE(offset + 4)
      const next = offset + 8 + skipSize
      if (next > buffer.length) return { frames, tornStart: start }
      offset = next
      continue
    }

    if (magic !== ZSTD_MAGIC) {
      throw new Error(`corrupt Zstandard stream: invalid frame magic 0x${magic.toString(16)} at byte ${offset}`)
    }
    offset += 4

    if (offset >= buffer.length) return { frames, tornStart: start }
    const descriptor = buffer.readUInt8(offset)
    offset += 1
    if ((descriptor & 0x18) !== 0) {
      throw new Error(`corrupt Zstandard stream: reserved frame-header bit at byte ${offset - 1}`)
    }

    const contentSizeFlag = descriptor >>> 6
    const singleSegment = (descriptor & 0x20) !== 0
    const checksum = (descriptor & 0x04) !== 0
    const dictionaryFlag = descriptor & 0x03
    const dictionaryBytes = dictionaryFlag === 3 ? 4 : dictionaryFlag
    const contentSizeBytes = contentSizeFlag === 0
      ? (singleSegment ? 1 : 0)
      : 1 << contentSizeFlag
    const remainingHeaderBytes = (singleSegment ? 0 : 1) + dictionaryBytes + contentSizeBytes
    if (buffer.length - offset < remainingHeaderBytes) return { frames, tornStart: start }
    offset += remainingHeaderBytes

    for (;;) {
      if (buffer.length - offset < 3) return { frames, tornStart: start }
      const blockHeader = buffer.readUIntLE(offset, 3)
      offset += 3
      const lastBlock = (blockHeader & 1) !== 0
      const blockType = (blockHeader >>> 1) & 0x03
      const blockSize = blockHeader >>> 3
      if (blockType === 0x03) {
        throw new Error(`corrupt Zstandard stream: reserved block type at byte ${offset - 3}`)
      }
      const payloadBytes = blockType === 0x01 ? 1 : blockSize
      if (buffer.length - offset < payloadBytes) return { frames, tornStart: start }
      offset += payloadBytes
      if (lastBlock) break
    }

    if (checksum) {
      if (buffer.length - offset < 4) return { frames, tornStart: start }
      offset += 4
    }

    frames.push({ start, end: offset })
    if (frames.length === maxFrames) return { frames }
  }

  return { frames }
}

function recoverTornPrefixSync(slice: Buffer): Buffer | null {
  if (slice.length < 8) return null
  try {
    return zlib.zstdDecompressSync(slice, { finishFlush: zlib.constants.ZSTD_e_flush })
  } catch {
    return null
  }
}

function decompressStreamAsync(slice: Buffer): Promise<Buffer> {
  return new Promise((resolve, reject) => {
    const chunks: Buffer[] = []
    const z = zlib.createZstdDecompress({ chunkSize: 1024 * 1024 })
    z.on('data', (chunk: Buffer) => chunks.push(chunk))
    z.on('end', () => resolve(Buffer.concat(chunks)))
    z.on('error', reject)
    z.end(slice)
  })
}

export interface DecodedZstdResult {
  readonly text: string
  readonly frames: number
  readonly failedFrames: number
  readonly tornRecovered: boolean
}

/** Synchronous structural multi-frame decode. */
export function decodeZstdFrames(buf: Buffer): DecodedZstdResult {
  if (buf.length === 0) return { text: '', frames: 0, failedFrames: 0, tornRecovered: false }

  const scan = scanZstdFrames(buf)
  const parts: Buffer[] = []
  let failedFrames = 0
  let tornRecovered = false

  for (const frame of scan.frames) {
    try {
      parts.push(zlib.zstdDecompressSync(buf.subarray(frame.start, frame.end)))
    } catch {
      failedFrames += 1
    }
  }

  if (scan.tornStart !== undefined) {
    const recovered = recoverTornPrefixSync(buf.subarray(scan.tornStart))
    if (recovered && recovered.length > 0) {
      parts.push(recovered)
      tornRecovered = true
    } else {
      failedFrames += 1
    }
  }

  return {
    text: Buffer.concat(parts).toString('utf8'),
    frames: scan.frames.length,
    failedFrames,
    tornRecovered,
  }
}

/**
 * Fast asynchronous structural multi-frame decode.
 * Uses a single streaming ZSTD_DCtx pass across all complete concatenated frames
 * (~10x faster on large 20k-frame logs) with per-frame fallback on corrupt frames.
 */
export async function decodeZstdFramesAsync(buf: Buffer): Promise<DecodedZstdResult> {
  if (buf.length === 0) return { text: '', frames: 0, failedFrames: 0, tornRecovered: false }

  const scan = scanZstdFrames(buf)
  const parts: Buffer[] = []
  let failedFrames = 0
  let tornRecovered = false

  if (scan.frames.length > 0) {
    const completeEnd = scan.frames[scan.frames.length - 1].end
    try {
      const plain = await decompressStreamAsync(buf.subarray(0, completeEnd))
      parts.push(plain)
    } catch {
      // Corrupt frame inside concatenated stream: salvage frame by frame
      for (const frame of scan.frames) {
        try {
          const plain = await zstdDecompressAsync(buf.subarray(frame.start, frame.end))
          parts.push(plain)
        } catch {
          failedFrames += 1
        }
      }
    }
  }

  if (scan.tornStart !== undefined) {
    try {
      const recovered = await zstdDecompressAsync(buf.subarray(scan.tornStart), {
        finishFlush: zlib.constants.ZSTD_e_flush,
      })
      if (recovered && recovered.length > 0) {
        parts.push(recovered)
        tornRecovered = true
      } else {
        failedFrames += 1
      }
    } catch {
      failedFrames += 1
    }
  }

  return {
    text: Buffer.concat(parts).toString('utf8'),
    frames: scan.frames.length,
    failedFrames,
    tornRecovered,
  }
}

function streamDecompressLines(input: Buffer, onLine: (line: string) => void): Promise<void> {
  return new Promise((resolve, reject) => {
    const dec = zlib.createZstdDecompress({ chunkSize: 256 * 1024 })
    const utf8 = new StringDecoder('utf8')
    let carry = ''
    dec.on('data', (chunk: Buffer) => {
      const piece = carry + utf8.write(chunk)
      let start = 0
      for (let i = 0; i < piece.length; i += 1) {
        if (piece.charCodeAt(i) === 10) {
          if (i > start) onLine(piece.slice(start, i))
          start = i + 1
        }
      }
      carry = piece.slice(start)
    })
    dec.on('error', reject)
    dec.on('end', () => {
      const tail = carry + utf8.end()
      if (tail.length > 0) onLine(tail)
      resolve()
    })
    dec.end(input)
  })
}

/**
 * Memory-bounded streaming multi-frame zstd line decoder.
 * Emits lines incrementally without allocating a single 100MB+ decompressed string.
 */
export async function streamZstdLinesAsync(
  buf: Buffer,
  onLine: (line: string) => void,
): Promise<{ frames: number; failedFrames: number; tornRecovered: boolean }> {
  if (buf.length === 0) return { frames: 0, failedFrames: 0, tornRecovered: false }

  const scan = scanZstdFrames(buf)
  let failedFrames = 0
  let tornRecovered = false

  if (scan.frames.length > 0) {
    const completeEnd = scan.frames[scan.frames.length - 1].end
    try {
      await streamDecompressLines(buf.subarray(0, completeEnd), onLine)
    } catch {
      // Corrupt frame inside concatenated stream: salvage frame by frame
      for (const frame of scan.frames) {
        try {
          const plain = await zstdDecompressAsync(buf.subarray(frame.start, frame.end))
          const text = plain.toString('utf8')
          let start = 0
          for (let i = 0; i <= text.length; i += 1) {
            if (i === text.length || text.charCodeAt(i) === 10) {
              if (i > start) onLine(text.slice(start, i))
              start = i + 1
            }
          }
        } catch {
          failedFrames += 1
        }
      }
    }
  }

  if (scan.tornStart !== undefined) {
    try {
      const recovered = await zstdDecompressAsync(buf.subarray(scan.tornStart), {
        finishFlush: zlib.constants.ZSTD_e_flush,
      })
      if (recovered && recovered.length > 0) {
        const text = recovered.toString('utf8')
        let start = 0
        for (let i = 0; i <= text.length; i += 1) {
          if (i === text.length || text.charCodeAt(i) === 10) {
            if (i > start) onLine(text.slice(start, i))
            start = i + 1
          }
        }
        tornRecovered = true
      } else {
        failedFrames += 1
      }
    } catch {
      failedFrames += 1
    }
  }

  return { frames: scan.frames.length, failedFrames, tornRecovered }
}
