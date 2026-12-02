<script setup lang="ts">
import { computed, onBeforeUnmount, ref } from 'vue'

const props = defineProps<{ file: File }>()
const emit = defineEmits<{ cancel: []; crop: [file: File] }>()
const url = URL.createObjectURL(props.file)
const image = ref<HTMLImageElement>()
const width = ref(0)
const height = ref(0)
const zoom = ref(1)
const x = ref(50)
const y = ref(50)
const error = ref('')
const busy = ref(false)

onBeforeUnmount(() => URL.revokeObjectURL(url))

// 预览和 Canvas 用同一组原图坐标。x、y 是可移动余量的百分比。
const crop = computed(() => {
  const edge = Math.min(width.value, height.value) / zoom.value
  return { edge, left: (width.value - edge) * x.value / 100, top: (height.value - edge) * y.value / 100 }
})
const cropStyle = computed(() => {
  const { edge, left, top } = crop.value
  if (!edge) return undefined
  return {
    width: width.value / edge * 100 + '%', height: height.value / edge * 100 + '%',
    left: -left / edge * 100 + '%', top: -top / edge * 100 + '%',
  }
})

function loaded(event: Event) {
  const element = event.target as HTMLImageElement
  width.value = element.naturalWidth
  height.value = element.naturalHeight
  if (Math.max(width.value, height.value) > 8192) error.value = '这张图片尺寸过大，请先缩小后再上传'
}

function confirm() {
  if (!image.value || !crop.value.edge || busy.value || error.value) return
  busy.value = true
  // 固定正方形输出，限制棋盘所需像素。后端仍会独立校验实际图片内容。
  const canvas = document.createElement('canvas')
  canvas.width = canvas.height = 512
  const context = canvas.getContext('2d')
  if (!context) {
    error.value = '当前浏览器无法裁剪图片'
    busy.value = false
    return
  }
  const { edge, left, top } = crop.value
  context.drawImage(image.value, left, top, edge, edge, 0, 0, 512, 512)
  canvas.toBlob((blob) => {
    busy.value = false
    if (blob) emit('crop', new File([blob], 'tile.png', { type: 'image/png' }))
    else error.value = '图片裁剪失败，请重新选择'
  }, 'image/png')
}
</script>

<template>
  <div class="crop-editor">
    <h3>裁剪方块图片</h3>
    <div class="crop-preview">
      <img ref="image" :src="url" :style="cropStyle" alt="裁剪预览" @load="loaded"
           @error="error = '无法打开这张图片，请选择 JPG 或 PNG'">
    </div>
    <div class="crop-controls">
      <label>缩放 <input v-model.number="zoom" type="range" min="1" max="3" step="0.05"></label>
      <label>左右 <input v-model.number="x" type="range" min="0" max="100"></label>
      <label>上下 <input v-model.number="y" type="range" min="0" max="100"></label>
    </div>
    <p v-if="error" class="notice error" role="alert">{{ error }}</p>
    <div class="button-row">
      <button type="button" class="btn secondary" :disabled="busy" @click="emit('cancel')">取消</button>
      <button type="button" class="btn primary" :disabled="!width || busy || !!error" @click="confirm">使用这张图</button>
    </div>
  </div>
</template>
