import manifest from 'virtual:runtime-asset-sizes'

const listeners = new Set()
const progress = {
  loaded: 0,
  total: Object.values(manifest.sizes).reduce((sum, size) => sum + size, 0),
}

let pending = null

export function subscribeLoadProgress(listener) {
  listeners.add(listener)
  listener({ ...progress })
  return () => listeners.delete(listener)
}

export function loadRuntimeAssets() {
  if (!pending) {
    pending = downloadAll().catch((error) => {
      pending = null
      throw error
    })
  }
  return pending
}

async function downloadAll() {
  const base = import.meta.env.BASE_URL
  const received = Object.fromEntries(Object.keys(manifest.sizes).map((key) => [key, 0]))

  const report = (key, loaded) => {
    received[key] = loaded
    progress.loaded = Object.values(received).reduce((sum, size) => sum + size, 0)
    for (const listener of listeners) listener({ ...progress })
  }

  const [opencvJs, opencvWasm, ortWasm, model] = await Promise.all([
    fetchBuffer(`${base}opencv.js`, 'OpenCV.js 加载失败', (loaded) => report('opencv.js', loaded)),
    fetchBuffer(`${base}opencv_js.wasm`, 'OpenCV.js 加载失败', (loaded) => report('opencv_js.wasm', loaded)),
    fetchBuffer(`${base}ort/ort-wasm-simd.wasm`, '模型加载失败', (loaded) => report('ort/ort-wasm-simd.wasm', loaded)),
    fetchBuffer(`${base}models/snooker.onnx`, '模型加载失败', (loaded) => report('models/snooker.onnx', loaded)),
    ...manifest.icons.map((icon) => (
      fetchBuffer(`${base}${icon}`, '图标加载失败', (loaded) => report(icon, loaded))
    )),
  ])

  progress.loaded = progress.total
  for (const listener of listeners) listener({ ...progress })

  return {
    opencvJs: new TextDecoder().decode(opencvJs),
    opencvWasm,
    ortWasm,
    model,
  }
}

async function fetchBuffer(url, message, onProgress) {
  const response = await fetch(url)
  if (!response.ok) throw new Error(message)

  if (!response.body) {
    const buffer = await response.arrayBuffer()
    onProgress(buffer.byteLength)
    return buffer
  }

  const reader = response.body.getReader()
  const chunks = []
  let loaded = 0
  for (;;) {
    const { done, value } = await reader.read()
    if (done) break
    chunks.push(value)
    loaded += value.byteLength
    onProgress(loaded)
  }

  const bytes = new Uint8Array(loaded)
  let offset = 0
  for (const chunk of chunks) {
    bytes.set(chunk, offset)
    offset += chunk.byteLength
  }
  onProgress(loaded)
  return bytes.buffer
}
