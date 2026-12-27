import { locateTable, recognize } from './recognize.js'
import { configureOrtWasm, preloadModel } from './model.js'
import { SNOOKER } from './game.js'
import { waitForCv } from '../load/wait-cv.js'

const base = import.meta.env.BASE_URL
let ready = null
let epoch = 0
let queue = Promise.resolve()

self.onmessage = (event) => {
  const message = event.data
  if (message.type === 'cancel') {
    epoch += 1
    return
  }
  queue = queue.then(() => dispatch(message)).catch(() => {})
}

async function dispatch(message) {
  const jobEpoch = epoch
  const cancelled = () => epoch !== jobEpoch
  try {
    if (message.type === 'init') {
      await ensureReady(message)
      self.postMessage({ id: message.id, type: 'ready' })
      return
    }
    await ensureReady(message)
    if (cancelled()) {
      self.postMessage({ id: message.id, type: 'cancelled' })
      return
    }
    if (message.type === 'locate') {
      const sides = locateTable(pixels(message), cancelled)
      if (cancelled()) {
        self.postMessage({ id: message.id, type: 'cancelled' })
        return
      }
      self.postMessage({ id: message.id, type: 'result', result: sides })
      return
    }
    if (message.type === 'recognize') {
      const result = await recognize(
        pixels(message),
        SNOOKER,
        message.quadrilateral,
        message.debug
          ? (marks) => self.postMessage({ id: message.id, type: 'timing', marks })
          : undefined,
        cancelled,
      )
      if (cancelled()) {
        self.postMessage({ id: message.id, type: 'cancelled' })
        return
      }
      self.postMessage({ id: message.id, type: 'result', result })
      return
    }
    throw new Error('未知的识别任务')
  } catch (error) {
    if (cancelled() || error?.cancelled) {
      self.postMessage({ id: message.id, type: 'cancelled' })
      return
    }
    self.postMessage({
      id: message.id,
      type: 'error',
      message: error instanceof Error ? error.message : '识别失败',
    })
  }
}

function ensureReady(message) {
  if (!ready) {
    ready = Promise.all([loadOpencv(message), prepareModel(message)]).catch((error) => {
      ready = null
      throw error
    })
  }
  return ready
}

async function loadOpencv(assets) {
  if (typeof self.cv?.Mat === 'function') return
  if (!assets?.opencvJs || !assets?.opencvWasm) throw new Error('OpenCV.js 加载失败')
  self.Module = {
    wasmBinary: assets.opencvWasm,
    locateFile(file) {
      return `${base}${file}`
    },
  }
  const run = new Function(assets.opencvJs)
  run()
  await waitForCv(() => new Error('OpenCV.js 加载失败'))
}

async function prepareModel(assets) {
  if (!assets?.ortWasm || !assets?.model) throw new Error('模型加载失败')
  configureOrtWasm(assets.ortWasm)
  await preloadModel(assets.model)
}

function pixels(message) {
  return {
    width: message.width,
    height: message.height,
    data: new Uint8Array(message.buffer),
  }
}
