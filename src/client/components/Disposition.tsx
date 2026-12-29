import React from 'react'
import { NativeTag } from '../primitives.ts'
import type { SkillAdvice, SkillDisposition } from '../../schema/telemetry.ts'

const TONES: Record<SkillDisposition, 'success' | 'danger' | 'warn' | 'info' | 'neutral'> = {
  keep: 'success',
  repair: 'danger',
  review: 'warn',
  observe: 'info',
  unexposed: 'neutral',
}

export function DispositionTag(props: { advice: SkillAdvice; t: (key: string) => string }) {
  const { advice, t } = props
  return <NativeTag tone={TONES[advice.disposition]}>{t(`advice.${advice.disposition}`)}</NativeTag>
}

export function AdviceReason(props: { advice: SkillAdvice; t: (key: string) => string }) {
  const { advice, t } = props
  return <span className="dsr-muted">{t(`advice.reason.${advice.reason}`)}</span>
}
