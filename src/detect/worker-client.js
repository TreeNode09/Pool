import { loadRuntimeAssets } from '../load/runtime-assets.js'

let worker = null
let nextId = 1
let ready = null
const pending = new Map()

export function startDetectWorker() {
  if (!ready) {
    ready = boot().catch((error) => {
      ready = null
      throw error
    })
  }
  return ready
}

export async function locateTable(canvas) {
  await startDetectWorker()
  return request('locate', canvas)
}

export async function recognize(canvas, _profile, quadrilateral, onTiming) {
  await startDetectWorker()
  return request('recognize', canvas, { quadrilateral, debug: typeof onTiming === 'function' }, onTiming)
}

export function cancelDetectWork() {
  worker?.postMessage({ type: 'cancel' })
}

async function boot() {
  const assets = await loadRuntimeAssets()
  worker = new Worker(new URL('./detect-worker.js', import.meta.url), { type: 'module' })
  worker.onmessage = (event) => {
    const message = event.data
    const task = pending.get(message.id)
    if (!task) return
    if (message.type === 'timing') {
      task.onTiming?.(message.marks)
      return
    }
    pending.delete(message.id)
    if (message.type === 'cancelled') {
      const error = new Error('识别已取消')
      error.cancelled = true
      task.reject(error)
      return
    }
    if (message.type === 'error') task.reject(new Error(message.message))
    else task.resolve(message.result)
  }
  worker.onerror = (event) => {
    const error = new Error(event.message || '识别线程失败')
    for (const task of pending.values()) task.reject(error)
    pending.clear()
    ready = null
  }

  const opencvWasm = assets.opencvWasm.slice(0)
  const ortWasm = assets.ortWasm.slice(0)
  const model = assets.model.slice(0)
  await request('init', null, {
    opencvJs: assets.opencvJs,
    opencvWasm,
    ortWasm,
    model,
  }, undefined, [opencvWasm, ortWasm, model])
}

function request(type, canvas, extra = {}, onTiming, transfer = []) {
  const id = nextId++
  const payload = { id, type, ...extra }
  if (canvas) {
    const image = canvas.getContext('2d', { willReadFrequently: true }).getImageData(0, 0, canvas.width, canvas.height)
    payload.width = canvas.width
    payload.height = canvas.height
    payload.buffer = image.data.buffer
    transfer = [...transfer, payload.buffer]
  }
  return new Promise((resolve, reject) => {
    pending.set(id, { resolve, reject, onTiming })
    worker.postMessage(payload, transfer)
  })
}
