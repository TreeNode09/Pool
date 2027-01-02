<template>
  <div ref="rootEl" class="scene" :class="{ visible: control.visible, interactive: control.interactive }">
    <div ref="clipEl" class="scene-clip" :style="clipStyle"></div>
    <div v-if="scanning" class="scan-area" :style="boxStyle">
      <div class="scan" :style="{ top: `${scan * 100}%` }"></div>
    </div>
    <p v-if="failed && control.visible" class="scene-error">无法显示球桌</p>
  </div>
</template>

<script setup>
import { computed, onBeforeUnmount, ref, shallowRef } from 'vue'
import { photoRect } from '../layout.js'
import { MOTION } from '../motion.js'

const props = defineProps({
  control: { type: Object, required: true },
  // 返回 3:4 图像区在屏幕上的位置。
  frame: { type: Function, required: true },
})
const emit = defineEmits(['move', 'view', 'highlight'])

let loading = null
function loadScene() {
  if (!loading) {
    loading = import('../../scene/table-scene.js').catch((error) => {
      loading = null
      throw error
    })
  }
  return loading
}

const rootEl = ref(null)
const clipEl = ref(null)
const failed = ref(false)
const scan = ref(0)
const area = shallowRef({ x: 0, y: 0, width: 0, height: 0 })
let scene = null
let generation = 0

const scanning = computed(() => props.control.visible && scan.value > 0 && scan.value < 1)
const boxStyle = computed(() => ({
  left: `${area.value.x}px`,
  top: `${area.value.y}px`,
  width: `${area.value.width}px`,
  height: `${area.value.height}px`,
}))
const clipStyle = computed(() => {
  if (failed.value || scan.value >= 1) return null
  if (scan.value <= 0) return { clipPath: 'inset(0 0 100% 0)' }
  const bottom = area.value.y + area.value.height * scan.value
  return { clipPath: `inset(0 0 calc(100% - ${bottom}px) 0)` }
})

function measure() {
  const root = rootEl.value.getBoundingClientRect()
  const frame = props.frame()
  return { x: frame.left - root.left, y: frame.top - root.top, width: frame.width, height: frame.height }
}

function preload() {
  loadScene().catch(() => {})
}

// 建好场景并画好第一帧。失败时只显示提示，流程照常往下走。
async function prepare(result) {
  clear()
  const current = generation
  try {
    const { createTableScene } = await loadScene()
    if (current !== generation) return
    area.value = measure()
    scene = createTableScene(clipEl.value, result, () => {
      const frame = measure()
      const rect = photoRect(result.imageWidth, result.imageHeight, frame.width, frame.height)
      return { ...rect, x: rect.x + frame.x, y: rect.y + frame.y }
    }, (event) => {
      if (typeof event === 'string') emit('view', event)
      else {
        if (event.view) emit('view', event.view)
        emit('highlight', event.highlight)
      }
    })
  } catch (error) {
    if (current !== generation) return
    console.error(error)
    failed.value = true
  }
}

async function reveal() {
  if (!scene) return
  area.value = measure()
  await scene.reveal(MOTION, (progress) => {
    scan.value = progress.scan
    emit('move', progress.move)
  })
}

function clear() {
  generation += 1
  scene?.dispose()
  scene = null
  failed.value = false
  scan.value = 0
}

onBeforeUnmount(clear)
defineExpose({
  preload,
  prepare,
  reveal,
  clear,
  cycleView: () => scene?.cycleView?.() || 'oblique',
  setPan: (enabled) => scene?.setPan?.(enabled),
  lockBall: () => scene?.lockBall?.() || 'oblique',
})
</script>

<style scoped>
.scene {
  position: absolute;
  inset: 0;
  z-index: 2;
  overflow: hidden;
  visibility: hidden;
  pointer-events: none;
}

.scene.visible {
  visibility: visible;
}

.scene.interactive {
  pointer-events: auto;
}

.scene-clip {
  position: absolute;
  inset: 0;
}

.scan-area {
  position: absolute;
  overflow: hidden;
  pointer-events: none;
}

.scan {
  position: absolute;
  left: 0;
  right: 0;
  height: 2px;
  margin-top: -1px;
  background: #fff;
  box-shadow: 0 0 16px 4px #fff;
}

.scene-error {
  position: absolute;
  inset: 0;
  display: flex;
  align-items: center;
  justify-content: center;
  margin: 0;
  padding: 1rem;
  text-align: center;
  font-size: 0.95rem;
  font-weight: 600;
  line-height: 1.5;
}
</style>
