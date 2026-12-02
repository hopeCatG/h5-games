/** 同一个账号命名空间下同时存棋盘和待同步成绩，避免结算后丢失补传数据。 */
import type { ScoreInput, ScoreRecord } from '../../api'
import { RULES_VERSION, SIZE, newBoard } from './engine'
import type { Board } from './engine'

export interface Run {
  id: string
  board: Board
  score: number
  moves: number
  startedAt: number
  acknowledgedTarget: boolean
}
export interface PendingScore {
  id: string
  payload: ScoreInput
}
export interface SaveData {
  version: number
  themeId: string | null
  active: Run | null
  pending: PendingScore[]
  best: number
  last: ScoreRecord | null
}

const VERSION = 1

function saveKey(userId: string | null): string {
  return 'slacking-games/2048/' + (userId ?? 'guest')
}

export function loadSave(userId: string | null): SaveData {
  const empty: SaveData = { version: VERSION, themeId: null, active: null, pending: [], best: 0, last: null }
  try {
    const raw = localStorage.getItem(saveKey(userId))
    const saved = raw ? (JSON.parse(raw) as Partial<SaveData> | null) : null
    if (!saved || saved.version !== VERSION || !Array.isArray(saved.pending)) return empty
    const active = saved.active && Array.isArray(saved.active.board) && saved.active.board.length === SIZE * SIZE &&
      saved.active.board.every((tile) => Number.isSafeInteger(tile) && tile >= 0) ? saved.active : null
    return { ...empty, ...saved, active } as SaveData
  } catch {
    return empty
  }
}

export function writeSave(userId: string | null, data: SaveData): boolean {
  try {
    localStorage.setItem(saveKey(userId), JSON.stringify(data))
    return true
  } catch {
    return false
  }
}

export function startRun(): Run {
  // WebView 旧版可能没有 randomUUID，getRandomValues 可生成同一格式的 v4 UUID。
  const bytes = crypto.getRandomValues(new Uint8Array(16))
  bytes[6] = (bytes[6]! & 0x0f) | 0x40
  bytes[8] = (bytes[8]! & 0x3f) | 0x80
  const hex = Array.from(bytes, (byte) => byte.toString(16).padStart(2, '0')).join('')
  const id = [hex.slice(0, 8), hex.slice(8, 12), hex.slice(12, 16), hex.slice(16, 20), hex.slice(20)].join('-')
  return { id, board: newBoard(), score: 0, moves: 0, startedAt: Date.now(), acknowledgedTarget: false }
}

export function finishRun(run: Run, finishReason: ScoreInput['finishReason']): PendingScore {
  return {
    id: run.id,
    payload: {
      rulesVersion: RULES_VERSION,
      score: run.score,
      finishReason,
      durationMs: Math.min(2 ** 32 - 1, Math.max(0, Date.now() - run.startedAt)),
      result: { maxTile: Math.max(...run.board), moveCount: run.moves },
    },
  }
}
