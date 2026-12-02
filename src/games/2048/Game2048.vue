<script setup lang="ts">
import { computed, onMounted, onUnmounted, reactive, ref } from 'vue'
import { ApiError, getScores, getThemes, saveScore } from '../../api'
import type { GameSession, ScoreInput, ScoreRecord, Theme } from '../../api'
import { TARGET, TILE_LEVELS, isGameOver, moveBoard, spawnTile } from './engine'
import type { Direction } from './engine'
import { finishRun, loadSave, startRun, writeSave } from './storage'
import { BUILTIN_THEMES, CLASSIC_THEME } from './themes'
import ThemePanel from './ThemePanel.vue'
import Tile from './Tile.vue'

const props = defineProps<{ session: GameSession | null }>()
const userId = props.session?.userId ?? null
const save = reactive(loadSave(userId))
save.active ??= startRun()

const themes = ref<Theme[]>(BUILTIN_THEMES)
const chosenTheme = computed(() =>
  themes.value.find((theme) => theme.id === save.themeId || theme.code === save.themeId && theme.code !== null) ??
  themes.value.find((theme) => theme.code === 'classic') ?? CLASSIC_THEME,
)
const endedBoard = ref<number[]>([])
const board = computed(() => save.active?.board ?? endedBoard.value)
const currentScore = computed(() => save.active?.score ?? save.last?.score ?? 0)
const overlay = ref<'target' | 'end' | 'restart' | 'theme' | 'legend' | 'history' | null>(null)
const storageError = ref(false)
const syncError = ref('')
const syncBusy = ref(false)
const historyError = ref('')
const historyBusy = ref(false)
const historyRows = ref<ScoreRecord[]>([])
const nextCursor = ref<string | null>(null)
let disposed = false
let themeGeneration = 0

const reasons = {
  game_over: '无可用移动', player_finished: '主动结算', early_exit: '提前结束',
} as const
const dateFormat = new Intl.DateTimeFormat('zh-CN', {
  timeZone: 'Asia/Shanghai', month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit', hour12: false,
})

function persist() {
  storageError.value = !writeSave(userId, save)
}

async function refreshThemes() {
  const generation = ++themeGeneration
  try {
    const items = await getThemes('2048', props.session)
    if (!disposed && generation === themeGeneration && items.length) themes.value = items
  } catch {
    // 官方图片随构建分发，服务短暂不可用时仍能换主题和玩棋盘。
  }
}

function selectTheme(theme: Theme) {
  save.themeId = theme.code ?? theme.id
  persist()
  overlay.value = null
}

function themeSaved(theme: Theme) {
  themeGeneration++
  themes.value = [...themes.value.filter((item) => item.id !== theme.id), theme]
  selectTheme(theme)
}

function themeDeleted(id: string) {
  themeGeneration++
  themes.value = themes.value.filter((theme) => theme.id !== id)
  if (save.themeId === id) {
    save.themeId = 'classic'
    persist()
  }
}

function showThemes() {
  overlay.value = 'theme'
  void refreshThemes()
}

async function reloadHistory(append = false, silent = false) {
  const session = props.session
  if (!session || historyBusy.value) return
  const cursor = append ? nextCursor.value : undefined
  if (append && !cursor) return
  historyBusy.value = true
  historyError.value = ''
  try {
    const page = await getScores('2048', session, cursor ?? undefined)
    if (disposed) return
    historyRows.value = append ? [...historyRows.value, ...page.items] : page.items
    nextCursor.value = page.nextCursor
    if (page.bestScore !== null && page.bestScore > save.best) {
      save.best = page.bestScore
      persist()
    }
  } catch (error) {
    if (!silent) historyError.value = error instanceof Error ? error.message : '历史成绩加载失败'
  } finally {
    historyBusy.value = false
  }
}

function openHistory() {
  overlay.value = 'history'
  void reloadHistory()
}

async function flushScores() {
  const session = props.session
  if (!session || syncBusy.value || !save.pending.length) return
  syncBusy.value = true
  syncError.value = ''
  try {
    // 每局先写本地待同步队列，收到服务端确认才移除。重开、掉线、超时都复用原 runId。
    while (save.pending.length) {
      const item = save.pending[0]!
      const record = await saveScore('2048', session, item.id, item.payload)
      // 页面切走后由下次挂载继续补传，避免旧页面覆盖新棋盘的本地存档。
      if (disposed) return
      save.pending.shift()
      if (save.last?.runId === item.id) save.last = record
      persist()
    }
  } catch (error) {
    syncError.value = error instanceof ApiError && error.status === 401
      ? '成绩已暂存，请从小程序重新打开后同步'
      : '成绩已暂存，联网后自动重试'
  } finally {
    syncBusy.value = false
  }
}

function settle(reason: ScoreInput['finishReason']) {
  const run = save.active
  if (!run || !run.moves) return
  const item = finishRun(run, reason)
  // 结算、清空棋盘、待同步记录都写入同一个存档，避免页面关闭时出现只清棋盘的中间状态。
  endedBoard.value = run.board.slice()
  save.active = null
  save.best = Math.max(save.best, run.score)
  save.last = { runId: item.id, ...item.payload, finishedAt: new Date().toISOString() }
  if (props.session) save.pending.push(item)
  persist()
  overlay.value = 'end'
  void flushScores()
}

function newGame() {
  if (save.active?.moves) {
    overlay.value = 'restart'
    return
  }
  startNew()
}

function startNew() {
  if (save.active?.moves) settle('early_exit')
  save.active = startRun()
  endedBoard.value = []
  overlay.value = null
  persist()
}

function checkBoard() {
  const run = save.active
  if (!run) return
  if (!run.acknowledgedTarget && Math.max(...run.board) >= TARGET) {
    overlay.value = 'target'
  } else if (isGameOver(run.board)) {
    settle('game_over')
  }
}

function continueRun() {
  if (save.active) {
    save.active.acknowledgedTarget = true
    persist()
  }
  overlay.value = null
  checkBoard()
}

function move(direction: Direction) {
  const run = save.active
  if (!run || overlay.value) return
  const result = moveBoard(run.board, direction)
  // 无效滑动既不加步数，也不生成方块。仅在真实移动后生成一个新方块。
  if (!result.changed) return
  run.board = spawnTile(result.board)
  run.score += result.scoreDelta
  run.moves++
  checkBoard()
  if (save.active) persist()
}

let pointer: { id: number; x: number; y: number } | undefined
function pointerDown(event: PointerEvent) {
  if (pointer || event.button !== 0 || overlay.value || !save.active) return
  pointer = { id: event.pointerId, x: event.clientX, y: event.clientY }
  const element = event.currentTarget as HTMLElement
  element.setPointerCapture(event.pointerId)
}

function pointerUp(event: PointerEvent) {
  if (!pointer || pointer.id !== event.pointerId) return
  const x = event.clientX - pointer.x
  const y = event.clientY - pointer.y
  pointer = undefined
  if (Math.max(Math.abs(x), Math.abs(y)) < 18) return
  move(Math.abs(x) >= Math.abs(y) ? (x > 0 ? 'right' : 'left') : (y > 0 ? 'down' : 'up'))
}
function pointerCancel() { pointer = undefined }

const directions: Record<string, Direction | undefined> = {
  ArrowLeft: 'left', ArrowRight: 'right', ArrowUp: 'up', ArrowDown: 'down',
}
function keyDown(event: KeyboardEvent) {
  if (overlay.value || event.altKey || event.ctrlKey || event.metaKey || event.repeat) return
  const direction = directions[event.key]
  if (!direction) return
  event.preventDefault()
  move(direction)
}

function cameOnline() {
  void flushScores().then(() => reloadHistory(false, overlay.value !== 'history'))
  void refreshThemes()
}

onMounted(() => {
  document.addEventListener('keydown', keyDown)
  window.addEventListener('online', cameOnline)
  checkBoard()
  cameOnline()
})
onUnmounted(() => {
  disposed = true
  document.removeEventListener('keydown', keyDown)
  window.removeEventListener('online', cameOnline)
})
</script>

<template>
  <main class="game-page">
    <header class="site-header">
      <a class="back-link" href="#/">游戏大厅</a>
      <button type="button" class="btn secondary" @click="openHistory">历史成绩</button>
    </header>

    <div class="game-heading">
      <div>
        <h1>2048</h1>
        <p>滑动棋盘，合并相同的方块。</p>
      </div>
      <button type="button" class="btn primary" @click="newGame">新一局</button>
    </div>
    <div class="scores" aria-label="分数">
      <div class="score-card"><span>本局分数</span><strong>{{ currentScore.toLocaleString() }}</strong></div>
      <div class="score-card record"><span>个人最高</span><strong>{{ save.best.toLocaleString() }}</strong></div>
    </div>

    <div class="game-board" aria-label="2048 棋盘" role="group"
         @pointerdown="pointerDown" @pointerup="pointerUp" @pointercancel="pointerCancel" @lostpointercapture="pointerCancel">
      <Tile v-for="(tile, position) in board" :key="position" :value="tile" :asset="chosenTheme.tiles[tile]" />
    </div>

    <div class="board-actions">
      <button type="button" class="btn secondary" @click="showThemes">换主题 · {{ chosenTheme.name }}</button>
      <button type="button" class="btn secondary" @click="overlay = 'legend'">方块图鉴</button>
    </div>
    <p v-if="storageError" class="notice error" role="status">浏览器存储不可用，关闭页面后可能无法续玩。</p>
    <div v-if="syncError" class="notice sync-notice" role="status">
      {{ syncError }}
      <button type="button" class="text-action" :disabled="syncBusy" @click="cameOnline">重试</button>
    </div>

    <div v-if="overlay" class="modal-backdrop">
      <ThemePanel v-if="overlay === 'theme'" :themes="themes" :selected="chosenTheme.id" :session="session"
                  @choose="selectTheme" @saved="themeSaved" @deleted="themeDeleted" @close="overlay = null" />
      <section v-else-if="overlay === 'legend'" class="modal sheet" role="dialog" aria-modal="true" aria-labelledby="legend-title">
        <header class="sheet-header">
          <h2 id="legend-title">方块图鉴</h2>
          <button type="button" class="btn quiet" @click="overlay = null">关闭</button>
        </header>
        <div class="sheet-body">
          <p class="muted">{{ chosenTheme.name }} · 每次合并后数值翻倍。</p>
          <div class="legend-grid">
            <Tile v-for="rank in TILE_LEVELS" :key="rank" :value="rank" :asset="chosenTheme.tiles[rank]" />
          </div>
        </div>
      </section>
      <section v-else-if="overlay === 'history'" class="modal sheet" role="dialog" aria-modal="true" aria-labelledby="history-title">
        <header class="sheet-header">
          <h2 id="history-title">历史成绩</h2>
          <button type="button" class="btn quiet" @click="overlay = null">关闭</button>
        </header>
        <div class="sheet-body">
          <template v-if="session">
            <p v-if="historyError" class="notice error" role="alert">{{ historyError }}</p>
            <button v-if="historyError && !historyRows.length" type="button" class="btn secondary" @click="reloadHistory()">重新加载</button>
            <p v-else-if="historyBusy && !historyRows.length" class="muted">正在加载成绩…</p>
            <p v-else-if="!historyRows.length" class="muted">完成一局后，成绩会出现在这里。</p>
            <ol v-else class="history-list">
              <li v-for="row in historyRows" :key="row.runId">
                <div><strong>{{ row.score.toLocaleString() }}</strong><span>最高 {{ row.result.maxTile }} · {{ row.result.moveCount }} 步</span></div>
                <div><span>{{ reasons[row.finishReason] }}</span><time :datetime="row.finishedAt">{{ dateFormat.format(new Date(row.finishedAt)) }}</time></div>
              </li>
            </ol>
            <button v-if="nextCursor" type="button" class="btn secondary wide" :disabled="historyBusy"
                    @click="reloadHistory(true)">{{ historyBusy ? '加载中…' : '加载更多' }}</button>
          </template>
          <p v-else class="muted">从微信小程序打开游戏，即可记录并查看每局成绩。</p>
        </div>
      </section>
      <section v-else class="modal result-modal" role="dialog" aria-modal="true" aria-labelledby="result-title">
        <template v-if="overlay === 'target'">
          <h2 id="result-title">合成 2048！</h2>
          <p class="muted">要再往上合一格吗？</p>
          <div class="button-row">
            <button type="button" class="btn secondary" @click="settle('player_finished')">结束并记录</button>
            <button type="button" class="btn primary" @click="continueRun">继续挑战</button>
          </div>
        </template>
        <template v-else-if="overlay === 'end'">
          <h2 id="result-title">本局结束</h2>
          <strong class="final-score">{{ currentScore.toLocaleString() }} 分</strong>
          <p v-if="save.last" class="muted">最高 {{ save.last.result.maxTile }} · {{ save.last.result.moveCount }} 步</p>
          <p v-if="save.pending.length" class="muted" role="status">{{ syncError || '正在同步成绩…' }}</p>
          <div class="button-row">
            <button type="button" class="btn secondary" @click="overlay = null">查看棋盘</button>
            <button type="button" class="btn primary" @click="startNew">再玩一局</button>
          </div>
        </template>
        <template v-else>
          <h2 id="result-title">开启新一局？</h2>
          <p class="muted">当前棋盘会结束，已有分数将记录为「提前结束」。</p>
          <div class="button-row">
            <button type="button" class="btn secondary" @click="overlay = null">继续这局</button>
            <button type="button" class="btn primary" @click="startNew">结束并重开</button>
          </div>
        </template>
      </section>
    </div>
  </main>
</template>
