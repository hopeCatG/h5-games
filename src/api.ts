/** H5 与 FastAPI 的契约。用户、主题、素材 ID 均为字符串，保留 BIGINT 精度。 */
export interface Game {
  code: string
  name: string
  coverUrl: string | null
}

export interface Asset {
  id: string
  url: string
}

export interface Theme {
  id: string
  code: string | null
  name: string
  official: boolean
  tiles: Record<string, Asset>
}

export interface GameSession {
  userId: string
  accessToken: string
  expiresAt: number
}

export interface TileScoreResult { maxTile: number; moveCount: number }
export interface DollScoreResult { maxLevel: number; dropCount: number; mergeCount: number }

export interface ScoreInput<Result = TileScoreResult> {
  rulesVersion: number
  score: number
  finishReason: 'game_over' | 'player_finished' | 'early_exit'
  durationMs: number
  result: Result
}
export interface ScoreRecord<Result = TileScoreResult> extends ScoreInput<Result> {
  runId: string
  finishedAt: string
}
export interface ScorePage<Result = TileScoreResult> {
  items: ScoreRecord<Result>[]
  nextCursor: string | null
  bestScore: number | null
}

export interface RevivalQuote {
  cost: number | null
  balance: string
  canAfford: boolean
}

export interface RevivalResult {
  board: number[]
  cost: number
  balance: string
}

export class ApiError extends Error {
  readonly status: number

  constructor(message: string, status: number) {
    super(message)
    this.status = status
  }
}

const API_ORIGIN = 'https://slack-off-api.skyblue.chat'
const API_ROOT = API_ORIGIN.replace(/\/+$/, '') + '/api/v1/games'
const SESSION_KEY = 'slacking-games-session'

async function request<T>(path: string, options: RequestInit = {}, session: GameSession | null = null): Promise<T> {
  const headers = new Headers(options.headers)
  if (session) headers.set('Authorization', 'Bearer ' + session.accessToken)
  if (typeof options.body === 'string') headers.set('Content-Type', 'application/json')
  let response: Response
  // 超时后交由页面提供重试。结算的 runId 不变，即使服务端已落库也能安全补传。
  const controller = new AbortController()
  const timeout = window.setTimeout(() => controller.abort(), 15_000)
  let body: { code: number; data: T; message: string } | null
  try {
    response = await fetch(API_ROOT + path, { ...options, headers, signal: controller.signal })
    body = await response.json().catch(() => null)
  } catch {
    throw new ApiError('网络连接中断，请稍后重试', 0)
  } finally {
    window.clearTimeout(timeout)
  }
  if (!response.ok || body?.code !== 200) {
    throw new ApiError(body?.message || '暂时无法连接游戏服务', response.status)
  }
  return body.data
}

export function readSession(): GameSession | null {
  try {
    const raw = sessionStorage.getItem(SESSION_KEY)
    const value = raw ? (JSON.parse(raw) as Partial<GameSession> | null) : null
    if (value && typeof value.userId === 'string' && typeof value.accessToken === 'string' &&
        typeof value.expiresAt === 'number' && value.expiresAt > Date.now()) {
      return value as GameSession
    }
    sessionStorage.removeItem(SESSION_KEY)
  } catch {
    // 部分嵌入环境禁用存储，当前页面仍可用内存会话。
  }
  return null
}

export function takeEntryTicket(): string | null {
  const url = new URL(window.location.href)
  if (!url.searchParams.has('token')) return null
  const ticket = url.searchParams.get('token') ?? ''
  url.searchParams.delete('token')
  // 先从地址栏清除，再发请求。载入图片、切换 hash 时都不会带着票据。
  window.history.replaceState(window.history.state, '', url.href)
  try {
    sessionStorage.removeItem(SESSION_KEY)
  } catch { /* 一次性票据始终优先于旧会话 */ }
  return ticket
}

export async function exchangeTicket(ticket: string): Promise<GameSession> {
  const data = await request<{ userId: string; accessToken: string; expiresIn: number }>('/web-session', {
    method: 'POST', body: JSON.stringify({ token: ticket }),
  })
  const session = { userId: data.userId, accessToken: data.accessToken, expiresAt: Date.now() + data.expiresIn * 1000 }
  try {
    sessionStorage.setItem(SESSION_KEY, JSON.stringify(session))
  } catch { /* 内存会话仍可继续使用 */ }
  return session
}

export async function getGames(): Promise<Game[]> {
  return (await request<{ items: Game[] }>('')).items
}

export async function getThemes(code: string, session: GameSession | null): Promise<Theme[]> {
  return (await request<{ items: Theme[] }>(`/${code}/themes`, {}, session)).items
}

export function uploadAsset(session: GameSession, file: File): Promise<Asset> {
  // FormData 由浏览器生成 multipart boundary，不能手动指定 Content-Type。
  const body = new FormData()
  body.append('file', file)
  return request('/assets', { method: 'POST', body }, session)
}

export function saveTheme(
  code: string, session: GameSession, themeId: string | null, name: string, tiles: Record<string, string>,
): Promise<Theme> {
  const route = themeId ? `/${code}/themes/${themeId}` : `/${code}/themes`
  return request(route, { method: themeId ? 'PATCH' : 'POST', body: JSON.stringify({ name, tiles }) }, session)
}

export function deleteTheme(code: string, session: GameSession, themeId: string): Promise<null> {
  return request(`/${code}/themes/${themeId}`, { method: 'DELETE' }, session)
}

export function saveScore<Result>(
  code: string, session: GameSession, runId: string, payload: ScoreInput<Result>,
): Promise<ScoreRecord<Result>> {
  return request(`/${code}/scores/${runId}`, { method: 'PUT', body: JSON.stringify(payload) }, session)
}

export function getScores<Result = TileScoreResult>(
  code: string, session: GameSession, cursor?: string,
): Promise<ScorePage<Result>> {
  const query = new URLSearchParams({ limit: '15' })
  if (cursor) query.set('cursor', cursor)
  return request(`/${code}/scores?${query.toString()}`, {}, session)
}

export function getRevivalQuote(code: string, session: GameSession): Promise<RevivalQuote> {
  return request(`/${code}/revival`, {}, session)
}

export function reviveGame(
  code: string, session: GameSession, runId: string, board: number[], moveCount: number, expectedCost: number,
): Promise<RevivalResult> {
  return request(`/${code}/revival/${runId}`, {
    method: 'PUT', body: JSON.stringify({ board, moveCount, expectedCost }),
  }, session)
}

export interface DollRevivalPiece { id: number; level: number; top: number }

export function reviveDolls(
  session: GameSession, runId: string, pieces: DollRevivalPiece[], dropCount: number, expectedCost: number,
): Promise<{ removedIds: number[]; cost: number; balance: string }> {
  return request(`/doll_merge/revival/${runId}`, {
    method: 'PUT', body: JSON.stringify({ pieces, dropCount, expectedCost }),
  }, session)
}
