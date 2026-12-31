/**
 * Host capability & release line probing (DSH 0.2.2, 0.2.3, 0.3 & 0.4).
 * Reports observable host facts without guessing version lines from capabilities.
 */

export const COMPAT_SCHEMA = 2

export type HostReleaseLine = '0.2.2' | '0.2.3' | '0.3' | '0.4' | 'other' | null

export function readHostRelease(clientModules: { graph?: () => any } | null | undefined): string | null {
  try {
    const graph = clientModules?.graph?.()
    const version = graph?.release?.version
    if (typeof version === 'string' && version.trim().length > 0) return version.trim()
  } catch {
    // ignore pre-listen probe errors
  }
  return null
}

export function lineOf(release: string | null | undefined): HostReleaseLine {
  if (typeof release !== 'string') return null
  const match = /^(\d+)\.(\d+)(?:\.(\d+))?/.exec(release.trim())
  if (!match) return null
  const line = `${match[1]}.${match[2]}.${match[3] ?? '0'}`
  if (line.startsWith('0.3.')) return '0.3'
  if (line.startsWith('0.4.')) return '0.4'
  if (line === '0.2.2' || line === '0.2.3') return line
  return 'other'
}

export interface HostDescription {
  release: string | null
  line: HostReleaseLine
  lineSource: 'release' | 'unknown'
  capabilities: Record<string, boolean>
  unavailable: string[]
  skillsChange: boolean | null
  compatSchema: number
}

export function describeHost(services: {
  skillsService?: any
  clientModules?: any
  webServer?: any
  workspaceChanges?: any
  tokenMeter?: any
  toolsService?: any
  skillsChange?: boolean | null
} = {}): HostDescription {
  const {
    skillsService = null,
    clientModules = null,
    webServer = null,
    workspaceChanges = null,
    tokenMeter = null,
    toolsService = null,
    skillsChange = null,
  } = services

  const capabilities: Record<string, boolean> = {
    'skills.list': typeof skillsService?.list === 'function',
    'skills.snapshot': typeof skillsService?.snapshot === 'function',
    'skills.get': typeof skillsService?.get === 'function',
    'clientModules.graph': typeof clientModules?.graph === 'function',
    'clientModules.rebuilt': typeof clientModules?.rebuilt === 'function',
    'webServer.getOrigin': typeof webServer?.getOrigin === 'function',
    'workspaceChanges.summary': typeof workspaceChanges?.summary === 'function',
    'tokenMeter.estimateMessage': typeof tokenMeter?.estimateMessage === 'function',
    'tools.register': typeof toolsService?.register === 'function',
  }

  const release = readHostRelease(clientModules)
  const line = lineOf(release)

  return {
    release,
    line,
    lineSource: line === null ? 'unknown' : 'release',
    capabilities,
    unavailable: Object.entries(capabilities).filter(([, ok]) => !ok).map(([key]) => key),
    skillsChange,
    compatSchema: COMPAT_SCHEMA,
  }
}
