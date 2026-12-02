<script setup lang="ts">
import { onMounted, onUnmounted, ref } from 'vue'
import { exchangeTicket, getGames, readSession, takeEntryTicket } from './api'
import type { Game, GameSession } from './api'
import Game2048 from './games/2048/Game2048.vue'

const featured: Game = { code: '2048', name: '2048', coverUrl: null }
const games = ref<Game[]>([])
const route = ref(window.location.hash)
const session = ref<GameSession | null>(null)
const ready = ref(false)
const catalogLoading = ref(true)
const catalogError = ref('')
const authError = ref('')

// 使用 hash 路由，H5 放在 /games/ 或静态 CDN 子目录时可直接刷新深层页面。
function updateRoute() {
  route.value = window.location.hash
  const root = document.getElementById('app')
  if (root) root.scrollTop = 0
  document.title = route.value === '#/2048' ? '2048 · 摸鱼游戏' : '摸鱼游戏'
}

async function loadCatalog() {
  catalogLoading.value = true
  catalogError.value = ''
  try {
    games.value = await getGames()
  } catch {
    // 无网或独立静态预览时，已内置的游戏仍然可玩。
    games.value = [featured]
    catalogError.value = '游戏列表暂时无法刷新'
  } finally {
    catalogLoading.value = false
  }
}

onMounted(async () => {
  window.addEventListener('hashchange', updateRoute)
  updateRoute()
  const ticket = takeEntryTicket()
  try {
    session.value = ticket === null ? readSession() : await exchangeTicket(ticket)
  } catch (error) {
    authError.value = error instanceof Error ? error.message : '游戏登录失败，请从小程序重新打开'
  } finally {
    ready.value = true
    void loadCatalog()
  }
})
onUnmounted(() => window.removeEventListener('hashchange', updateRoute))
</script>

<template>
  <main v-if="!ready" class="lobby"><p class="notice" role="status">正在打开游戏大厅…</p></main>
  <Game2048 v-else-if="route === '#/2048' && (catalogLoading || games.some((game) => game.code === '2048'))" :session="session" />
  <main v-else class="lobby">
    <header class="site-header lobby-header">
      <span class="brand-mark" aria-hidden="true"><i></i><i></i><i></i><i></i></span>
      <h1>摸鱼游戏</h1>
    </header>
    <p v-if="authError" class="notice error" role="alert">{{ authError }}</p>
    <div v-if="catalogError" class="notice sync-notice" role="status">
      {{ catalogError }} <button type="button" class="text-action" @click="loadCatalog">刷新</button>
    </div>
    <p v-if="catalogLoading && !games.length" class="notice" role="status">正在加载游戏…</p>
    <p v-else-if="!games.length" class="notice">暂无上架游戏。</p>
    <div v-else class="catalog">
      <template v-for="game in games" :key="game.code">
        <a v-if="game.code === '2048'" class="game-card" href="#/2048">
          <img v-if="game.coverUrl" class="card-cover" :src="game.coverUrl" alt="">
          <div v-else class="card-art" aria-hidden="true">
            <div class="art-board"><i>2</i><i>4</i><i>8</i><i>16</i></div>
          </div>
          <div class="card-caption">
            <div><h2>{{ game.name }}</h2><p>合并方块，挑战最高分。</p></div>
            <span class="card-play">开始</span>
          </div>
        </a>
        <article v-else class="future-game">
          <h2>{{ game.name }}</h2>
          <p>游戏即将开放</p>
        </article>
      </template>
    </div>
  </main>
</template>
