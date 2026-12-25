import { locateTable, recognize } from './recognize.js'
import { preloadModel } from './model.js'
import { SNOOKER } from './game.js'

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
      await ensureReady()
      self.postMessage({ id: message.id, type: 'ready' })
      return
    }
    await ensureReady()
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

function ensureReady() {
  if (!ready) {
    ready = Promise.all([loadOpencv(), preloadModel(SNOOKER.modelUrl)]).catch((error) => {
      ready = null
      throw error
    })
  }
  return ready
}

async function loadOpencv() {
  if (typeof self.cv?.Mat === 'function') return
  self.Module = {
    locateFile(file) {
      return `${base}${file}`
    },
  }
  const response = await fetch(`${base}opencv.js`)
  if (!response.ok) throw new Error('OpenCV.js 加载失败')
  const code = await response.text()
  const run = new Function(code)
  run()
  await waitForCv()
}

function waitForCv() {
  return new Promise((resolve, reject) => {
    const started = Date.now()
    const tick = () => {
      const cv = self.cv
      if (typeof cv?.Mat === 'function') {
        resolve()
        return
      }
      if (typeof cv?.then === 'function') {
        cv.then(() => resolve(), (error) => reject(error instanceof Error ? error : new Error('OpenCV.js 加载失败')))
        return
      }
      if (Date.now() - started > 120000) {
        reject(new Error('OpenCV.js 加载超时'))
        return
      }
      setTimeout(tick, 50)
    }
    tick()
  })
}

function pixels(message) {
  return {
    width: message.width,
    height: message.height,
    data: new Uint8Array(message.buffer),
  }
}
