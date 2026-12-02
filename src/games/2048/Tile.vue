<script setup lang="ts">
import { ref, watch } from 'vue'
import type { Asset } from '../../api'

const props = defineProps<{ value: number; asset?: Asset }>()
const failed = ref(false)
// 切换主题或刷新私有图片签名后，允许重新加载该位置的新图片。
watch(() => props.asset?.url, () => { failed.value = false })
</script>

<template>
  <span class="tile" :data-value="value" :class="{ 'tile-high': value > 8192 }">
    <span v-if="value" class="tile-content">
      <img v-if="asset && !failed" :src="asset.url" alt="" draggable="false" @error="failed = true">
      <span :class="{ 'tile-badge': asset && !failed }">{{ value }}</span>
    </span>
  </span>
</template>
