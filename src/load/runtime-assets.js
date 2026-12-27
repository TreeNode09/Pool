import manifest from 'virtual:runtime-asset-sizes'

const RETRIES = 4
const listeners = new Set()
const completed = new Map()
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

  const [opencvJs, model] = await Promise.all([
    fetchBuffer(`${base}opencv.js`, 'OpenCV.js 加载失败', (loaded) => report('opencv.js', loaded)),
    fetchBuffer(`${base}models/snooker.onnx`, '模型加载失败', (loaded) => report('models/snooker.onnx', loaded)),
    ...manifest.icons.map((icon) => (
      fetchBuffer(`${base}${icon}`, '图标加载失败', (loaded) => report(icon, loaded))
    )),
  ])

  // GitHub Pages 上并行拉两个大 WASM 时，较小的请求容易被拖死并出现 HTTP/2 流中断。
  const opencvWasm = await fetchBuffer(
    `${base}opencv_js.wasm`,
    'OpenCV.js 加载失败',
    (loaded) => report('opencv_js.wasm', loaded),
  )
  const ortWasm = await fetchBuffer(
    `${base}ort/ort-wasm-simd.wasm`,
    '模型加载失败',
    (loaded) => report('ort/ort-wasm-simd.wasm', loaded),
  )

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
  const cached = completed.get(url)
  if (cached) {
    onProgress(cached.byteLength)
    return cached.slice(0)
  }

  let lastError = null
  for (let attempt = 1; attempt <= RETRIES; attempt++) {
    try {
      const buffer = await readResponse(url, message, onProgress)
      completed.set(url, buffer)
      return buffer.slice(0)
    } catch (error) {
      lastError = error
      onProgress(0)
      if (attempt === RETRIES || error?.fatal) break
      await wait(400 * attempt)
    }
  }

  if (lastError instanceof Error && lastError.message === message) throw lastError
  throw new Error(message)
}

async function readResponse(url, message, onProgress) {
  const response = await fetch(url)
  if (!response.ok) {
    const error = new Error(message)
    error.fatal = response.status >= 400 && response.status < 500
    throw error
  }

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

function wait(ms) {
  return new Promise((resolve) => {
    setTimeout(resolve, ms)
  })
}
