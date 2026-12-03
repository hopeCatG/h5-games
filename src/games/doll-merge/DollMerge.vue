<script setup lang="ts">
import { computed, onMounted, onUnmounted, reactive, ref, watch } from 'vue'
import { ApiError, getRevivalQuote, getScores, getThemes, reviveDolls, saveScore } from '../../api'
import type { DollScoreResult, GameSession, RevivalQuote, ScoreInput, ScoreRecord, Theme } from '../../api'
import ThemePanel from '../2048/ThemePanel.vue'
import Tile from '../2048/Tile.vue'
import { DollArena, HEIGHT, LEVELS, STEP_MS, WIDTH, clampDropX, drawLevel, radiusOf } from './engine'
import { drawArena, themeTextures } from './renderer'
import { CODE, finalScore, newRun, readSave, writeSave } from './storage'
import { THEMES } from './themes'

const props = defineProps<{ session: GameSession | null }>()
const userId = props.session?.userId ?? null
const save = reactive(readSave(userId))
save.active ??= newRun()

const canvas = ref<HTMLCanvasElement>()
const themes = ref(THEMES)
const chosen = computed(() => themes.value.find((theme) => (theme.code ?? theme.id) === save.themeId) ?? themes.value[0]!)
let textures = themeTextures(chosen.value)
let themeRequest = 0
watch(chosen, (theme) => { textures = themeTextures(theme) })

const overlay = ref<'theme' | 'legend' | 'history' | 'end' | 'restart' | 'revival' | null>(null)
const quote = ref<RevivalQuote | null>(null)
const revivalBusy = ref<'quote' | 'pay' | null>(null)
const revivalError = ref('')
const pendingRevival = computed(() => save.active?.pendingRevival ?? null)
const history = ref<ScoreRecord<DollScoreResult>[]>([])
const nextCursor = ref<string | null>(null)
const historyLoading = ref(false)
const historyError = ref('')
const syncWarning = ref('')
const storageWarning = ref(false)
const warning = ref(false)
const cooldown = ref(false)
const dropHint = ref('')
const score = computed(() => save.active?.score ?? save.last?.score ?? 0)
const maxLevel = computed(() => save.active?.maxLevel ?? save.last?.result.maxLevel ?? 0)
const reasons = { game_over: '达到警戒线', player_finished: '主动结算', early_exit: '提前结束' } as const

// Matter 的刚体保持为普通对象。Vue 只在投放、合成或状态变化时更新页面数据。
let arena = new DollArena(save.active.arena)
let x = WIDTH / 2
let pointerId: number | null = null
let frame = 0
let previous = 0
let accumulator = 0
let disposed = false
let syncing = false

function persist(): boolean {
  if (save.active) save.active.arena = arena.snapshot()
  storageWarning.value = !writeSave(userId, save)
  return !storageWarning.value
}

async function refreshThemes() {
  const revision = ++themeRequest
  try {
    const items = await getThemes(CODE, props.session)
    if (!disposed && revision === themeRequest && items.length) themes.value = items
  } catch {
    // 主题暂时不可用时保留已加载的图片，默认主题素材随 H5 构建。
  }
}
function selectTheme(theme: Theme) {
  save.themeId = theme.code ?? theme.id
  persist()
  overlay.value = null
}
function themeSaved(theme: Theme) {
  themeRequest++
  themes.value = [...themes.value.filter((item) => item.id !== theme.id), theme]
  selectTheme(theme)
}
function themeDeleted(id: string) {
  themeRequest++
  themes.value = themes.value.filter((theme) => theme.id !== id)
  if (save.themeId === id) {
    save.themeId = null
    persist()
  }
}
function showThemes() {
  overlay.value = 'theme'
  void refreshThemes()
}

async function readHistory(append = false, quiet = false) {
  if (!props.session || historyLoading.value || (append && !nextCursor.value)) return
  historyLoading.value = true
  historyError.value = ''
  try {
    const data = await getScores<DollScoreResult>(CODE, props.session, append ? nextCursor.value! : undefined)
    if (disposed) return
    history.value = append ? [...history.value, ...data.items] : data.items
    nextCursor.value = data.nextCursor
    if (data.bestScore !== null && data.bestScore > save.best) {
      save.best = data.bestScore
      persist()
    }
  } catch (error) {
    if (!quiet) historyError.value = error instanceof Error ? error.message : '暂时无法读取成绩'
  } finally {
    historyLoading.value = false
  }
}
function historyOpen() {
  overlay.value = 'history'
  void readHistory()
}
async function syncScores() {
  const session = props.session
  if (!session || syncing || disposed || !save.pending.length) return
  syncing = true
  syncWarning.value = ''
  try {
    while (save.pending.length) {
      const item = save.pending[0]!
      const record = await saveScore(CODE, session, item.id, item.payload)
      if (disposed) return
      save.pending.shift()
      if (save.last?.runId === item.id) save.last = record
      persist()
    }
  } catch {
    syncWarning.value = '成绩已暂存，联网后重试'
  } finally {
    syncing = false
  }
}

function finish(reason: ScoreInput['finishReason']) {
  const run = save.active
  if (!run || !run.dropCount || run.pendingRevival) return
  const item = finalScore(run, reason)
  save.best = Math.max(run.score, save.best)
  save.last = { runId: run.id, ...item.payload, finishedAt: new Date().toISOString() }
  save.active = null
  if (props.session) save.pending.push(item)
  overlay.value = 'end'
  persist()
  void syncScores()
}

function startNew() {
  if (pendingRevival.value) return
  if (save.active?.dropCount) finish('early_exit')
  save.active = newRun()
  arena = new DollArena()
  x = WIDTH / 2
  warning.value = false
  cooldown.value = false
  dropHint.value = ''
  overlay.value = null
  persist()
}

function requestNew() {
  if (save.active?.dropCount) overlay.value = 'restart'
  else startNew()
}

async function loadQuote() {
  const run = save.active
  if (!run || !props.session || revivalBusy.value) return
  revivalBusy.value = 'quote'
  try {
    const data = await getRevivalQuote(CODE, props.session)
    if (disposed || save.active !== run || overlay.value !== 'revival') return
    if (data.cost === null) finish('game_over')
    else quote.value = data
  } catch (error) {
    if (!disposed && overlay.value === 'revival') revivalError.value = error instanceof Error ? error.message : '暂时无法读取费用'
  } finally {
    revivalBusy.value = null
  }
}

async function applyRevival() {
  const run = save.active
  const session = props.session
  if (!run || !session || revivalBusy.value) return
  if (!run.pendingRevival) {
    if (!quote.value?.canAfford || quote.value.cost === null) return
    // 终盘冻结后保存提交内容。即使扣费响应丢失，刷新时也会用同一份数据重试。
    run.pendingRevival = {
      cost: quote.value.cost,
      pieces: Array.from(arena.pieces(), ({ id, level, body }) => ({
        id, level, top: Math.floor((body.position.y - radiusOf(level)) * 1000),
      })),
    }
    if (!persist()) {
      run.pendingRevival = null
      revivalError.value = '无法保存复活进度，请允许本地存储后重试'
      return
    }
  }
  revivalBusy.value = 'pay'
  revivalError.value = ''
  let refresh = false
  try {
    const result = await reviveDolls(session, run.id, run.pendingRevival.pieces, run.dropCount, run.pendingRevival.cost)
    if (disposed || save.active !== run) return
    arena.resumeAfterRevival(result.removedIds)
    run.pendingRevival = null
    warning.value = false
    cooldown.value = true
    persist()
    overlay.value = null
  } catch (error) {
    if (disposed || save.active !== run) return
    if (error instanceof ApiError && [404, 409, 422].includes(error.status)) {
      run.pendingRevival = null
      quote.value = null
      revivalError.value = error.message
      persist()
      refresh = true
    } else {
      revivalError.value = error instanceof ApiError && error.status === 401
        ? '请从小程序重新打开，继续确认复活结果' : '复活结果待确认，请重试'
    }
  } finally {
    revivalBusy.value = null
  }
  if (refresh) void loadQuote()
}

function gameOver() {
  if (!props.session) {
    finish('game_over')
    return
  }
  overlay.value = 'revival'
  quote.value = null
  revivalError.value = ''
  persist()
  if (pendingRevival.value) void applyRevival()
  else void loadQuote()
}

function drop() {
  const run = save.active
  if (!run || overlay.value || !arena.ready) return
  if (!arena.drop(x, run.current)) {
    dropHint.value = '这个位置放不下，移到旁边试试。'
    return
  }
  dropHint.value = ''
  run.dropCount++
  run.maxLevel = Math.max(run.maxLevel, run.current)
  run.current = run.next
  run.next = drawLevel()
  x = clampDropX(x, run.current)
  cooldown.value = true
  persist()
}

function aim(event: PointerEvent) {
  const run = save.active
  if (!run || overlay.value) return
  const rect = (event.currentTarget as HTMLCanvasElement).getBoundingClientRect()
  x = clampDropX((event.clientX - rect.left) / rect.width * WIDTH, run.current)
}
function onPointerDown(event: PointerEvent) {
  if (pointerId !== null || event.button !== 0 || overlay.value || !save.active) return
  pointerId = event.pointerId
  const element = event.currentTarget as HTMLCanvasElement
  element.setPointerCapture(event.pointerId)
  aim(event)
}
function onPointerUp(event: PointerEvent) {
  if (pointerId !== event.pointerId) return
  aim(event)
  pointerId = null
  drop()
}
function onPointerMove(event: PointerEvent) {
  if (pointerId === event.pointerId || (pointerId === null && event.pointerType === 'mouse')) aim(event)
}
function onKey(event: KeyboardEvent) {
  const run = save.active
  if (!run || overlay.value || event.repeat) return
  if (event.key === 'ArrowLeft' || event.key === 'ArrowRight') {
    event.preventDefault()
    x = clampDropX(x + (event.key === 'ArrowLeft' ? -16 : 16), run.current)
  } else if (event.code === 'Space' || event.key === 'Enter' || event.key === 'ArrowDown') {
    event.preventDefault()
    drop()
  }
}

function tick(time: number) {
  const run = save.active
  if (!overlay.value && run && !document.hidden) {
    // 固定步长与刷新率无关。最多追 4 步以免后台恢复或慢帧时突然补算长时间落体。
    accumulator += previous ? Math.min(time - previous, 4 * STEP_MS) : 0
    let mergedAny = false
    for (let count = 0; count < 4 && accumulator >= STEP_MS && !arena.ended; count++) {
      const merged = arena.step()
      accumulator -= STEP_MS
      for (const level of merged) {
        run.score += 2 ** level
        run.mergeCount++
        run.maxLevel = Math.max(run.maxLevel, level)
        mergedAny = true
      }
    }
    cooldown.value = !arena.ready
    warning.value = arena.warning > 0
    if (arena.ended) gameOver()
    else if (mergedAny) persist()
  } else accumulator = 0
  previous = time

  const context = canvas.value?.getContext('2d')
  if (context) {
    const active = save.active
    drawArena(context, arena, textures, active && !arena.ended ? { x, level: active.current } : null)
  }
  frame = requestAnimationFrame(tick)
}

function configureCanvas() {
  const element = canvas.value
  if (!element) return
  const ratio = Math.min(2, window.devicePixelRatio || 1)
  element.width = Math.round(WIDTH * ratio)
  element.height = Math.round(HEIGHT * ratio)
  element.getContext('2d')?.setTransform(element.width / WIDTH, 0, 0, element.height / HEIGHT, 0, 0)
}
function onVisibility() {
  previous = 0
  accumulator = 0
  if (document.hidden) persist()
}
function online() {
  void syncScores().then(() => readHistory(false, true))
  void refreshThemes()
  if (overlay.value === 'revival' && pendingRevival.value) void applyRevival()
}

onMounted(() => {
  configureCanvas()
  window.addEventListener('resize', configureCanvas)
  window.addEventListener('online', online)
  window.addEventListener('pagehide', persist)
  document.addEventListener('visibilitychange', onVisibility)
  frame = requestAnimationFrame(tick)
  if (arena.ended) gameOver()
  online()
})
onUnmounted(() => {
  disposed = true
  cancelAnimationFrame(frame)
  persist()
  window.removeEventListener('online', online)
  window.removeEventListener('resize', configureCanvas)
  window.removeEventListener('pagehide', persist)
  document.removeEventListener('visibilitychange', onVisibility)
})
</script>

<template>
  <main class="game-page doll-page">
    <header class="site-header">
      <a class="back-link" href="#/">游戏大厅</a>
      <button type="button" class="btn secondary" @click="historyOpen">历史成绩</button>
    </header>

    <div class="game-heading">
      <div>
        <h1>娃娃合成屋</h1>
        <p>左右拖动，松手投放。</p>
      </div>
      <button type="button" class="btn primary" @click="requestNew">新一局</button>
    </div>
    <div class="scores" aria-label="分数">
      <div class="score-card"><span>本局分数</span><strong>{{ score.toLocaleString() }}</strong></div>
      <div class="score-card record"><span>个人最高</span><strong>{{ save.best.toLocaleString() }}</strong></div>
    </div>

    <div class="doll-previews">
      <div class="doll-preview"><span>当前</span>
        <Tile v-if="save.active" class="doll-thumb" :value="save.active.current" :asset="chosen.tiles[save.active.current]" />
        <span v-else>·</span>
      </div>
      <div class="doll-preview"><span>下一只</span>
        <Tile v-if="save.active" class="doll-thumb" :value="save.active.next" :asset="chosen.tiles[save.active.next]" />
        <span v-else>·</span>
      </div>
      <button class="btn secondary" type="button" :disabled="!save.active || cooldown" @click="drop">投放</button>
    </div>
    <div class="doll-stage" :class="{ 'doll-warning': warning }">
      <canvas ref="canvas" :width="WIDTH" :height="HEIGHT" tabindex="0"
              aria-label="娃娃容器。拖动并松手投放，也可按方向键瞄准、空格投放"
              @keydown="onKey" @pointerdown="onPointerDown" @pointermove="onPointerMove" @pointerup="onPointerUp"
              @pointercancel="pointerId = null" @lostpointercapture="pointerId = null" />
      <span class="doll-line-label" :class="{ hot: warning }">{{ warning ? '快堆满了' : '警戒线' }}</span>
    </div>
    <p v-if="dropHint" class="notice" role="status">{{ dropHint }}</p>
    <div class="board-actions">
      <button type="button" class="btn secondary" @click="showThemes">换主题 · {{ chosen.name }}</button>
      <button type="button" class="btn secondary" @click="overlay = 'legend'">娃娃图鉴</button>
    </div>
    <p v-if="storageWarning" class="notice error" role="status">本地存储不可用，关闭页面后可能无法续玩。</p>
    <div v-if="syncWarning" class="notice sync-notice" role="status">{{ syncWarning }}
      <button type="button" class="text-action" @click="online">重试</button>
    </div>

    <div v-if="overlay" class="modal-backdrop">
      <ThemePanel v-if="overlay === 'theme'" :themes="themes" :selected="chosen.id" :session="session"
                  :game-code="CODE" :levels="LEVELS" piece-label="娃娃" circular
                  @choose="selectTheme" @saved="themeSaved" @deleted="themeDeleted" @close="overlay = null" />

      <section v-else-if="overlay === 'legend'" class="modal sheet round-theme" role="dialog" aria-modal="true" aria-labelledby="doll-legend-title">
        <header class="sheet-header">
          <h2 id="doll-legend-title">娃娃图鉴</h2>
          <button type="button" class="btn quiet" @click="overlay = null">关闭</button>
        </header>
        <div class="sheet-body">
          <p class="muted">相同等级相碰会合成高一级。最高等级可在容器里继续堆叠。</p>
          <div class="legend-grid">
            <Tile v-for="level in LEVELS" :key="level" :value="level" :asset="chosen.tiles[level]" />
          </div>
        </div>
      </section>

      <section v-else-if="overlay === 'history'" class="modal sheet" role="dialog" aria-modal="true" aria-labelledby="doll-history-title">
        <header class="sheet-header">
          <h2 id="doll-history-title">历史成绩</h2>
          <button type="button" class="btn quiet" @click="overlay = null">关闭</button>
        </header>
        <div class="sheet-body">
          <p v-if="!session" class="muted">从微信小程序打开即可同步每局成绩。</p>
          <template v-else>
            <p v-if="historyError" class="notice error" role="alert">{{ historyError }}</p>
            <button v-if="historyError && !history.length" type="button" class="btn secondary" @click="readHistory()">重新加载</button>
            <p v-else-if="historyLoading && !history.length" class="muted">正在读取成绩…</p>
            <p v-else-if="!history.length" class="muted">完成一局后，成绩会出现在这里。</p>
            <ol v-else class="history-list">
              <li v-for="row in history" :key="row.runId">
                <div><strong>{{ row.score.toLocaleString() }}</strong><span>{{ row.result.maxLevel }} 级 · 合成 {{ row.result.mergeCount }} 次</span></div>
                <div><span>{{ reasons[row.finishReason] }}</span><time :datetime="row.finishedAt">{{ row.finishedAt.slice(0, 16).replace('T', ' ') }}</time></div>
              </li>
            </ol>
            <button v-if="nextCursor" type="button" class="btn secondary wide" :disabled="historyLoading" @click="readHistory(true)">加载更多</button>
          </template>
        </div>
      </section>

      <section v-else class="modal result-modal" role="dialog" aria-modal="true" aria-labelledby="doll-result-title">
        <template v-if="overlay === 'revival'">
          <h2 id="doll-result-title">复活继续？</h2>
          <p class="muted">移除容器顶部的两只娃娃，继续本局。</p>
          <dl v-if="quote || pendingRevival" class="revival-coins">
            <div v-if="quote"><dt>当前余额</dt><dd>{{ quote.balance }} 划水币</dd></div>
            <div><dt>本次消耗</dt><dd>{{ pendingRevival?.cost ?? quote?.cost }} 划水币</dd></div>
          </dl>
          <p v-if="revivalBusy" class="muted" role="status">{{ revivalBusy === 'quote' ? '正在查询费用…' : '正在确认复活结果…' }}</p>
          <p v-else-if="revivalError" class="notice error" role="alert">{{ revivalError }}</p>
          <p v-else-if="quote && !quote.canAfford" class="muted">划水币余额不足。</p>
          <div class="button-row">
            <button v-if="!pendingRevival" type="button" class="btn secondary" @click="finish('game_over')">结束并记录</button>
            <button v-if="pendingRevival || quote" type="button" class="btn primary"
                    :disabled="!!revivalBusy || (!pendingRevival && !quote?.canAfford)" @click="applyRevival">
              {{ pendingRevival && !revivalBusy ? '重试复活' : '确认复活' }}
            </button>
            <button v-else-if="!revivalBusy" type="button" class="btn primary" @click="loadQuote">重新查询</button>
          </div>
        </template>
        <template v-else-if="overlay === 'end'">
          <h2 id="doll-result-title">本局结束</h2>
          <strong class="final-score">{{ score.toLocaleString() }} 分</strong>
          <p class="muted">最高 {{ maxLevel }} 级 · 合成 {{ save.last?.result.mergeCount }} 次</p>
          <div class="button-row">
            <button type="button" class="btn secondary" @click="overlay = null">查看容器</button>
            <button type="button" class="btn primary" @click="startNew">再玩一局</button>
          </div>
        </template>
        <template v-else>
          <h2 id="doll-result-title">开启新一局？</h2>
          <p class="muted">当前成绩会记录为提前结束。</p>
          <div class="button-row">
            <button type="button" class="btn secondary" @click="overlay = null">继续这局</button>
            <button type="button" class="btn primary" @click="startNew">结束并重开</button>
          </div>
        </template>
      </section>
    </div>
  </main>
</template>
