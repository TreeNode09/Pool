// 主线程一侧的识别线程客户端。
import { loadAssets, releaseAssets } from './assets.js'
import { cancelError } from './task.js'

let session = null
let nextId = 1

export function startDetector() {
  return ensureSession().ready
}

export function locateTable(canvas, { signal } = {}) {
  return submit('locate', canvas, {}, { signal })
}

export function recognizeBalls(canvas, corners, { signal, onTiming } = {}) {
  return submit('recognize', canvas, {
    corners: corners.map(([x, y]) => [x, y]),
    debug: typeof onTiming === 'function',
  }, { signal, onProgress: onTiming })
}

function ensureSession() {
  if (!session) {
    const current = { worker: null, pending: new Map(), closed: false, ready: null }
    session = current
    current.ready = boot(current).catch((error) => {
      close(current, error)
      throw error
    })
  }
  return session
}

async function boot(current) {
  const { opencvJs, opencvWasm, ortWasm, model } = await loadAssets()
  const worker = new Worker(new URL('./detect.worker.js', import.meta.url), { type: 'module' })
  current.worker = worker
  worker.onmessage = ({ data }) => receive(current, data)
  worker.onerror = (event) => close(current, new Error(event?.message || '识别线程失败'))
  worker.onmessageerror = () => close(current, new Error('识别线程失败'))

  const buffers = [opencvJs, opencvWasm, ortWasm, model]
  const started = send(current, { type: 'init', opencvJs, opencvWasm, ortWasm, model }, buffers)
  releaseAssets()
  await started
}

// 关掉线程并拒绝所有在途任务。下一次调用会重新建一个。
function close(current, error) {
  if (current.closed) return
  current.closed = true
  if (session === current) session = null
  current.worker?.terminate?.()
  const tasks = [...current.pending.values()]
  current.pending.clear()
  for (const task of tasks) task.finish(task.reject, error)
}

function receive(current, message) {
  const task = current.pending.get(message.id)
  if (!task) return
  if (message.type === 'progress') {
    task.onProgress?.(message.data)
    return
  }
  current.pending.delete(message.id)
  if (message.type === 'error') task.finish(task.reject, new Error(message.message))
  else task.finish(task.resolve, message.result)
}

async function submit(type, canvas, payload, options) {
  const { signal } = options
  if (signal?.aborted) throw cancelError()
  const current = ensureSession()
  await untilAborted(current.ready, signal)
  if (signal?.aborted) throw cancelError()
  if (current.closed) throw new Error('识别线程失败')

  const { width, height } = canvas
  const image = canvas.getContext('2d', { willReadFrequently: true }).getImageData(0, 0, width, height)
  const buffer = image.data.buffer
  return send(current, { type, width, height, buffer, ...payload }, [buffer], options)
}

function send(current, body, transfer, { signal, onProgress } = {}) {
  const id = nextId++
  return new Promise((resolve, reject) => {
    const onAbort = () => {
      if (!current.pending.delete(id)) return
      current.worker.postMessage({ id, type: 'cancel' })
      reject(cancelError())
    }
    current.pending.set(id, {
      resolve,
      reject,
      onProgress,
      finish(settle, value) {
        signal?.removeEventListener('abort', onAbort)
        settle(value)
      },
    })
    signal?.addEventListener('abort', onAbort, { once: true })
    try {
      current.worker.postMessage({ id, ...body }, transfer)
    } catch (error) {
      current.pending.delete(id)
      signal?.removeEventListener('abort', onAbort)
      reject(error)
    }
  })
}

function untilAborted(promise, signal) {
  if (!signal) return promise
  return new Promise((resolve, reject) => {
    const onAbort = () => reject(cancelError())
    signal.addEventListener('abort', onAbort, { once: true })
    promise.then(resolve, reject).finally(() => signal.removeEventListener('abort', onAbort))
  })
}
