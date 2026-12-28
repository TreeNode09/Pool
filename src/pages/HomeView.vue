<template>
  <main class="home">
    <h1>Pool</h1>
    <p>用后置摄像头对准台面</p>
    <p class="status" :data-state="loadState">{{ loadText }}</p>
    <div
      v-if="loadState === 'loading'"
      class="progress"
      role="progressbar"
      :aria-valuemin="0"
      :aria-valuemax="100"
      :aria-valuenow="downloadPercent"
    >
      <div class="progress-bar" :style="{ width: `${downloadPercent}%` }"></div>
    </div>
    <p v-if="loadState === 'loading' && downloadTotal" class="bytes">{{ downloadLabel }}</p>
    <p v-if="loadError" class="error">{{ loadError }}</p>
    <button
      type="button"
      :class="{ pressed: startPressed }"
      :disabled="loadState !== 'ready'"
      @pointerdown="onStartPointerDown"
      @pointermove="onStartPointerMove"
      @pointerup="clearStartPress"
      @pointercancel="clearStartPress"
      @pointerleave="clearStartPress"
      @click="start"
    >开始检测</button>
    <label class="debug-toggle">
      <input v-model="debug" type="checkbox" />
      调试耗时
    </label>
  </main>
</template>

<script setup>
import { computed, onBeforeUnmount, onMounted, ref } from 'vue'
import { startDetectWorker } from '../detect/worker-client.js'
import { subscribeLoadProgress } from '../load/runtime-assets.js'
import { waitForOpencv } from '../opencv.js'
import { usePressDarken } from '../press.js'

const emit = defineEmits(['start'])
const debug = defineModel('debug', { type: Boolean, default: false })

const opencvState = ref('loading')
const modelState = ref('loading')
const opencvError = ref('')
const modelError = ref('')
const downloadLoaded = ref(0)
const downloadTotal = ref(0)
const {
  pressed: startPressed,
  onPointerDown: onStartPointerDown,
  onPointerMove: onStartPointerMove,
  clearPress: clearStartPress,
} = usePressDarken(() => loadState.value !== 'ready')

const loadState = computed(() => {
  if (opencvState.value === 'error' || modelState.value === 'error') return 'error'
  if (opencvState.value === 'ready' && modelState.value === 'ready') return 'ready'
  return 'loading'
})

const downloadPercent = computed(() => {
  if (!downloadTotal.value) return 0
  return Math.min(100, Math.floor((downloadLoaded.value / downloadTotal.value) * 100))
})

const downloadDone = computed(() => downloadTotal.value > 0 && downloadLoaded.value >= downloadTotal.value)

const loadText = computed(() => {
  if (loadState.value === 'ready') return '已就绪'
  if (loadState.value === 'error') return '加载失败'
  if (!downloadDone.value) return `正在下载 ${downloadPercent.value}%`
  return '正在加载'
})

const downloadLabel = computed(() => `${formatMb(downloadLoaded.value)} / ${formatMb(downloadTotal.value)}`)

const loadError = computed(() => [opencvError.value, modelError.value].filter(Boolean).join('；'))

let stopProgress = null

onMounted(() => {
  stopProgress = subscribeLoadProgress((next) => {
    downloadLoaded.value = next.loaded
    downloadTotal.value = next.total
  })
  waitForOpencv().then(() => {
    opencvState.value = 'ready'
  }).catch((error) => {
    opencvState.value = 'error'
    opencvError.value = error instanceof Error ? error.message : 'OpenCV 加载失败'
  })
  startDetectWorker().then(() => {
    modelState.value = 'ready'
  }).catch((error) => {
    modelState.value = 'error'
    modelError.value = error instanceof Error ? error.message : '模型加载失败'
    console.error(error)
  })
})

onBeforeUnmount(() => {
  stopProgress?.()
  stopProgress = null
})

function start() {
  if (loadState.value !== 'ready') return
  emit('start')
}

function formatMb(bytes) {
  return `${(bytes / (1024 * 1024)).toFixed(1)} MB`
}
</script>

<style scoped>
.home {
  box-sizing: border-box;
  height: 100dvh;
  display: flex;
  flex-direction: column;
  align-items: center;
  justify-content: center;
  gap: 0.75rem;
  padding: 1.5rem;
  background: var(--black);
  color: var(--white);
  font-family: system-ui, sans-serif;
  text-align: center;
}

h1 {
  margin: 0;
  font-size: 2rem;
  font-weight: 650;
  letter-spacing: 0.04em;
}

p {
  margin: 0;
  font-size: 0.95rem;
  line-height: 1.5;
}

button {
  margin-top: 0.75rem;
  min-width: 8.5rem;
  min-height: 44px;
  padding: 0.7rem 1.4rem;
  border: 0;
  border-radius: 999px;
  background: var(--main);
  color: var(--black);
  font: inherit;
  font-weight: 650;
  cursor: pointer;
  -webkit-tap-highlight-color: transparent;
}

button:disabled {
  cursor: default;
  opacity: 0.6;
}

button.pressed:not(:disabled) {
  opacity: 0.8;
}

.debug-toggle {
  display: flex;
  align-items: center;
  gap: 0.4rem;
  font-size: 0.95rem;
}

.status[data-state='ready'] {
  color: var(--main);
}

.status[data-state='error'] {
  font-weight: 600;
}

.error {
  max-width: 18rem;
  font-weight: 600;
}

.progress {
  width: min(16rem, 70vw);
  height: 0.4rem;
  overflow: hidden;
  border-radius: 999px;
  background: #fff3;
}

.progress-bar {
  height: 100%;
  background: var(--main);
}

.bytes {
  color: #fffc;
  font-variant-numeric: tabular-nums;
}
</style>
