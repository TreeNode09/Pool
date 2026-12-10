<template>
  <main class="home">
    <h1>Pool</h1>
    <p>用后置摄像头对准台面</p>
    <p class="status" :data-state="loadState">{{ loadText }}</p>
    <p v-if="loadError" class="error">{{ loadError }}</p>
    <button type="button" :disabled="opening || loadState !== 'ready'" @click="start">开始检测</button>
    <label class="debug-toggle">
      <input v-model="debug" type="checkbox" />
      调试
    </label>
    <p v-if="errorText" class="error">{{ errorText }}</p>
  </main>
</template>

<script setup>
import { computed, onMounted, ref } from 'vue'
import { cameraErrorText, openCamera } from './camera.js'
import { SNOOKER } from './game.js'
import { preloadModel } from './model.js'
import { waitForOpencv } from './opencv.js'

const emit = defineEmits(['start'])
const debug = defineModel('debug', { type: Boolean, default: false })

const opening = ref(false)
const errorText = ref('')
const opencvState = ref('loading')
const modelState = ref('loading')
const opencvError = ref('')
const modelError = ref('')

const loadState = computed(() => {
  if (opencvState.value === 'error' || modelState.value === 'error') return 'error'
  if (opencvState.value === 'ready' && modelState.value === 'ready') return 'ready'
  return 'loading'
})

const loadText = computed(() => {
  if (loadState.value === 'ready') return '已就绪'
  if (loadState.value === 'error') return '加载失败'
  return '正在加载'
})

const loadError = computed(() => [opencvError.value, modelError.value].filter(Boolean).join('；'))

onMounted(() => {
  waitForOpencv().then(() => {
    opencvState.value = 'ready'
  }).catch((error) => {
    opencvState.value = 'error'
    opencvError.value = error instanceof Error ? error.message : 'OpenCV 加载失败'
  })
  preloadModel(SNOOKER.modelUrl).then(() => {
    modelState.value = 'ready'
  }).catch((error) => {
    modelState.value = 'error'
    modelError.value = '模型加载失败'
    console.error(error)
  })
})

async function start() {
  if (opening.value) return
  opening.value = true
  errorText.value = ''
  try {
    const stream = await openCamera()
    emit('start', stream)
  } catch (error) {
    errorText.value = cameraErrorText(error)
  } finally {
    opening.value = false
  }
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

.debug-toggle {
  display: flex;
  align-items: center;
  gap: 0.45rem;
  margin-top: 0.25rem;
  color: var(--white-disabled);
  font-size: 0.85rem;
}

.debug-toggle input {
  width: 1.15rem;
  height: 1.15rem;
  margin: 0;
  accent-color: var(--main);
}
</style>
