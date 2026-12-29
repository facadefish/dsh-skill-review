import type {
  SkillAdvice,
  SkillAggregateRow,
  SkillDisposition,
} from '../schema/telemetry.ts'

export const MIN_EXPOSURE_SESSIONS_FOR_REVIEW = 5 as const

export interface SkillDispositionInput {
  readonly exposures: number
  readonly loads: number
  readonly userLoads: number
  readonly completed: number
  readonly failures: number
}

export function classifySkill(
  row: SkillDispositionInput,
  minExposureSessions = MIN_EXPOSURE_SESSIONS_FOR_REVIEW,
): SkillAdvice {
  if (row.failures > 0) return { disposition: 'repair', reason: 'loads-failed' }
  const calls = row.loads + row.userLoads
  if (calls === 0) {
    if (row.exposures === 0) return { disposition: 'unexposed', reason: 'no-catalog-exposure' }
    if (row.exposures >= minExposureSessions) return { disposition: 'review', reason: 'inactive-catalog' }
    return { disposition: 'observe', reason: 'insufficient-catalog' }
  }
  if (row.completed === 0) return { disposition: 'observe', reason: 'loads-pending' }
  return { disposition: 'keep', reason: 'completed-loads' }
}

const ACTION_ORDER: Readonly<Record<SkillDisposition, number>> = {
  repair: 0,
  review: 1,
  observe: 2,
  unexposed: 3,
  keep: 4,
}

export function compareSkillDisposition(a: SkillAggregateRow, b: SkillAggregateRow): number {
  const action = ACTION_ORDER[a.advice.disposition] - ACTION_ORDER[b.advice.disposition]
  if (action !== 0) return action
  if (a.advice.disposition === 'repair') return b.failures - a.failures || a.name.localeCompare(b.name)
  if (a.advice.disposition === 'review') {
    return b.catalogChars - a.catalogChars || b.exposures - a.exposures || a.name.localeCompare(b.name)
  }
  if (a.advice.disposition === 'keep') return b.loads + b.userLoads - a.loads - a.userLoads || a.name.localeCompare(b.name)
  return b.exposures - a.exposures || a.name.localeCompare(b.name)
}
