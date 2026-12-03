/** 每个账号独立保留物理快照、复活请求和待写入的成绩。 */
import type { DollRevivalPiece, DollScoreResult, ScoreInput, ScoreRecord } from '../../api'
import { createRunId } from '../run-id'
import { drawLevel, MAX_LEVEL } from './engine'
import type { ArenaState, DollState } from './engine'

export const CODE = 'doll_merge'
export interface PendingRevival { cost: number; pieces: DollRevivalPiece[] }
export interface Run {
  id: string
  startedAt: number
  current: number
  next: number
  score: number
  dropCount: number
  mergeCount: number
  maxLevel: number
  arena?: ArenaState
  pendingRevival: PendingRevival | null
}
export interface SavedScore { id: string; payload: ScoreInput<DollScoreResult> }
export interface Save {
  active: Run | null
  themeId: string | null
  best: number
  pending: SavedScore[]
  last: ScoreRecord<DollScoreResult> | null
}

export function newRun(): Run {
  return {
    id: createRunId(), startedAt: Date.now(), current: drawLevel(), next: drawLevel(),
    score: 0, dropCount: 0, mergeCount: 0, maxLevel: 0, pendingRevival: null,
  }
}

function key(userId: string | null): string { return 'slacking-games/' + CODE + '/' + (userId ?? 'guest') }

function isDoll(piece: DollState): boolean {
  return Number.isInteger(piece.id) && piece.id > 0 && Number.isInteger(piece.level) && piece.level >= 1 &&
    piece.level <= MAX_LEVEL && [piece.x, piece.y, piece.vx, piece.vy, piece.angle, piece.spin].every(Number.isFinite)
}

export function readSave(userId: string | null): Save {
  const fresh: Save = { active: null, themeId: null, best: 0, pending: [], last: null }
  try {
    const data = JSON.parse(localStorage.getItem(key(userId)) ?? 'null') as Save | null
    if (!data || !Array.isArray(data.pending)) return fresh
    const arena = data.active?.arena
    if (arena && (!Array.isArray(arena.pieces) || !arena.pieces.every(isDoll))) data.active = null
    return { ...fresh, ...data }
  } catch {
    return fresh
  }
}

export function writeSave(userId: string | null, save: Save): boolean {
  try {
    localStorage.setItem(key(userId), JSON.stringify(save))
    return true
  } catch {
    return false
  }
}

export function finalScore(run: Run, finishReason: ScoreInput['finishReason']): SavedScore {
  return {
    id: run.id,
    payload: {
      rulesVersion: 1, finishReason, score: run.score,
      durationMs: Math.min(2 ** 32 - 1, Math.max(0, Date.now() - run.startedAt)),
      result: { dropCount: run.dropCount, mergeCount: run.mergeCount, maxLevel: run.maxLevel },
    },
  }
}
