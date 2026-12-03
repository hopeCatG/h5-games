<script setup lang="ts">
import { computed, ref } from 'vue'
import { deleteTheme, saveTheme, uploadAsset } from '../../api'
import type { Asset, GameSession, Theme } from '../../api'
import { TILE_LEVELS } from './engine'
import Tile from './Tile.vue'
import TileCrop from './TileCrop.vue'

const props = withDefaults(defineProps<{
  themes: Theme[]; selected: string; session: GameSession | null;
  gameCode?: string; levels?: number[]; pieceLabel?: string; circular?: boolean;
}>(), { gameCode: '2048', levels: () => TILE_LEVELS, pieceLabel: '方块', circular: false })
const emit = defineEmits<{
  choose: [theme: Theme]; saved: [theme: Theme]; deleted: [id: string]; close: [];
}>()

const editing = ref(false)
const themeId = ref<string | null>(null)
const name = ref('')
const tiles = ref<Record<string, Asset>>({})
const fileToCrop = ref<File | null>(null)
const uploadRank = ref<number | null>(null)
const busy = ref(false)
const error = ref('')
const markedForRemoval = ref<Theme | null>(null)
const official = computed(() => props.themes.filter((theme) => theme.official))
const custom = computed(() => props.themes.filter((theme) => !theme.official))
const tileCount = computed(() => Object.keys(tiles.value).length)

function openEditor(theme?: Theme) {
  if (!props.session) return
  editing.value = true
  themeId.value = theme?.id ?? null
  name.value = theme?.name ?? ''
  tiles.value = { ...theme?.tiles }
  error.value = ''
}

function back() {
  if (busy.value) return
  if (fileToCrop.value) fileToCrop.value = null
  else if (editing.value) editing.value = false
  else if (markedForRemoval.value) markedForRemoval.value = null
  else emit('close')
  error.value = ''
}

function pickFile(rank: number, event: Event) {
  const input = event.target as HTMLInputElement
  const file = input.files?.[0]
  // 重置选择器使同一张图片也能再次选择和裁剪。
  input.value = ''
  if (!file) return
  error.value = ''
  if (file.size > 15 * 1024 * 1024) {
    error.value = '请选择不超过 15 MB 的原图'
    return
  }
  uploadRank.value = rank
  fileToCrop.value = file
}

async function sendImage(file: File) {
  const rank = uploadRank.value
  if (!props.session || rank === null || busy.value) return
  busy.value = true
  error.value = ''
  try {
    tiles.value[rank] = await uploadAsset(props.session, file)
    fileToCrop.value = null
  } catch (err) {
    error.value = err instanceof Error ? err.message : '上传失败'
  } finally {
    busy.value = false
  }
}

async function save() {
  if (!props.session || !name.value.trim() || !tileCount.value || busy.value) return
  busy.value = true
  error.value = ''
  try {
    // 仅提交素材 ID。COS 签名地址到期会更新，只用于预览。
    const mapping = Object.fromEntries(Object.entries(tiles.value).map(([rank, image]) => [rank, image.id]))
    const theme = await saveTheme(props.gameCode, props.session, themeId.value, name.value.trim(), mapping)
    emit('saved', theme)
  } catch (err) {
    error.value = err instanceof Error ? err.message : '主题保存失败'
  } finally {
    busy.value = false
  }
}

async function confirmDelete() {
  const theme = markedForRemoval.value
  if (!theme || !props.session || busy.value) return
  busy.value = true
  error.value = ''
  try {
    await deleteTheme(props.gameCode, props.session, theme.id)
    emit('deleted', theme.id)
    markedForRemoval.value = null
  } catch (err) {
    error.value = err instanceof Error ? err.message : '主题删除失败'
  } finally {
    busy.value = false
  }
}
</script>

<template>
  <section class="modal sheet" :class="{ 'round-theme': circular }" role="dialog" aria-modal="true" aria-labelledby="theme-title">
    <header class="sheet-header">
      <h2 id="theme-title">{{ editing ? (themeId ? '编辑主题' : '新建主题') : '换主题' }}</h2>
      <button type="button" class="btn quiet" :disabled="busy" @click="back">{{ editing || markedForRemoval ? '返回' : '关闭' }}</button>
    </header>
    <div class="sheet-body">
      <template v-if="fileToCrop">
        <TileCrop :file="fileToCrop" @cancel="back" @crop="sendImage" />
        <p v-if="busy" class="notice" role="status">正在上传图片…</p>
      </template>
      <form v-else-if="editing" class="theme-form" @submit.prevent="save">
        <label class="field">主题名称<input v-model="name" placeholder="给你的主题起个名字" maxlength="100" :disabled="busy"></label>
        <p class="muted">选择一个{{ pieceLabel }}等级上传图片。空着的等级会显示数字。</p>
        <div class="theme-editor-grid">
          <div v-for="rank in levels" :key="rank" class="theme-editor-tile">
            <Tile :value="rank" :asset="tiles[rank]" />
            <label class="upload-label">
              {{ tiles[rank] ? '换图' : '上传' }}
              <input type="file" accept="image/*" :aria-label="'上传 ' + rank + ' ' + pieceLabel + '图片'" :disabled="busy"
                     @change="pickFile(rank, $event)">
            </label>
            <button v-if="tiles[rank]" type="button" class="text-action" :disabled="busy" @click="delete tiles[rank]">移除</button>
          </div>
        </div>
        <button type="submit" class="btn primary wide" :disabled="busy || !tileCount || !name.trim()">
          {{ busy ? '正在保存…' : '保存并使用' }}
        </button>
      </form>
      <template v-else-if="markedForRemoval">
        <p>删除「{{ markedForRemoval.name }}」？</p>
        <div class="button-row">
          <button type="button" class="btn secondary" :disabled="busy" @click="back">取消</button>
          <button type="button" class="btn danger" :disabled="busy" @click="confirmDelete">删除主题</button>
        </div>
      </template>
      <template v-else>
        <h3>官方主题</h3>
        <div class="theme-list">
          <button v-for="theme in official" :key="theme.id" type="button" class="theme-choice"
                  :class="{ selected: theme.id === selected }" @click="emit('choose', theme)">
            <span class="theme-preview" aria-hidden="true">
              <Tile v-for="rank in levels.slice(0, 3)" :key="rank" :value="rank" :asset="theme.tiles[rank]" />
            </span>
            <span>{{ theme.name }}</span>
            <span v-if="theme.id === selected" class="chosen">使用中</span>
          </button>
        </div>
        <div class="theme-list-heading">
          <h3>我的主题</h3>
          <button v-if="session" type="button" class="btn secondary" @click="openEditor()">新建主题</button>
        </div>
        <p v-if="!session" class="muted">从微信小程序打开游戏，即可上传并保存自己的{{ pieceLabel }}图片。</p>
        <p v-else-if="!custom.length" class="muted">还没有主题。选一张喜欢的图片，做成专属{{ pieceLabel }}。</p>
        <div v-for="theme in custom" :key="theme.id" class="custom-theme">
          <button type="button" class="theme-choice" :class="{ selected: theme.id === selected }" @click="emit('choose', theme)">
            <span class="theme-preview" aria-hidden="true">
              <Tile v-for="rank in levels.slice(0, 3)" :key="rank" :value="rank" :asset="theme.tiles[rank]" />
            </span>
            <span>{{ theme.name }}</span>
            <span v-if="theme.id === selected" class="chosen">使用中</span>
          </button>
          <div class="custom-actions">
            <button type="button" class="text-action" @click="openEditor(theme)">编辑</button>
            <button type="button" class="text-action destructive" @click="markedForRemoval = theme">删除</button>
          </div>
        </div>
      </template>
      <p v-if="error" class="notice error" role="alert">{{ error }}</p>
    </div>
  </section>
</template>
