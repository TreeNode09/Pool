import sizes from 'virtual:runtime-asset-sizes'

const MAX_ATTEMPTS = 4

// 先并行下载小文件，再依次下载两个大 WASM。
// GitHub Pages 上并行拉两个大 WASM 时，较小的请求容易被拖死并出现 HTTP/2 流中断。
const SMALL = [
  { key: 'opencvJs', path: 'opencv.js', error: 'OpenCV.js 加载失败' },
  { key: 'model', path: 'models/snooker.onnx', error: '模型加载失败' },
]
const LARGE = [
  { key: 'opencvWasm', path: 'opencv_js.wasm', error: 'OpenCV.js 加载失败' },
  { key: 'ortWasm', path: 'ort/ort-wasm-simd.wasm', error: '模型加载失败' },
]

const listeners = new Set()
const downloaded = new Map()
const received = new Map()
const progress = {
  loaded: 0,
  total: Object.values(sizes).reduce((sum, size) => sum + size, 0),
}
let pending = null

export function subscribeLoadProgress(listener) {
  listeners.add(listener)
  listener({ ...progress })
  return () => listeners.delete(listener)
}

// 返回的字节归调用方所有，可以直接转移给后台线程。
export function loadAssets() {
  if (!pending) {
    pending = downloadAll().catch((error) => {
      pending = null
      throw error
    })
  }
  return pending
}

// 初始化结束后丢掉主线程上的字节。之后再要（线程崩溃重建）时从缓存读取。
export function releaseAssets() {
  downloaded.clear()
  pending = null
}

async function downloadAll() {
  received.clear()
  const assets = {}
  const load = async (file) => {
    assets[file.key] = await download(file)
  }
  const settled = await Promise.allSettled(SMALL.map(load))
  const failure = settled.find((item) => item.status === 'rejected')
  if (failure) throw failure.reason
  for (const file of LARGE) await load(file)
  publish(progress.total)
  return assets
}

function report(path, loaded) {
  received.set(path, loaded)
  let sum = 0
  for (const value of received.values()) sum += value
  publish(sum)
}

function publish(loaded) {
  progress.loaded = loaded
  for (const listener of listeners) listener({ ...progress })
}

async function download({ path, error: message }) {
  const memory = downloaded.get(path)
  if (memory) {
    report(path, memory.byteLength)
    return memory
  }

  const url = `${import.meta.env.BASE_URL}${path}`
  const expected = sizes[path] || 0
  const cached = await readCache(url, expected)
  if (cached) {
    report(path, cached.byteLength)
    downloaded.set(path, cached)
    return cached
  }

  for (let attempt = 1; attempt <= MAX_ATTEMPTS; attempt++) {
    try {
      const buffer = await readResponse(url, message, expected, (loaded) => report(path, loaded))
      downloaded.set(path, buffer)
      await writeCache(url, buffer, expected)
      return buffer
    } catch (error) {
      report(path, 0)
      if (attempt === MAX_ATTEMPTS || error?.fatal) break
      await new Promise((resolve) => setTimeout(resolve, 400 * attempt))
    }
  }
  throw new Error(message)
}

// 缓存键带上构建时的文件大小。文件更新后大小通常会变，旧缓存自然失效。
function cacheKey(url, size) {
  return `${url}?size=${size}`
}

async function openCache() {
  if (!globalThis.caches) return null
  try {
    return await caches.open('pool-runtime')
  } catch {
    return null
  }
}

async function readCache(url, size) {
  const cache = await openCache()
  if (!cache || !size) return null
  try {
    const hit = await cache.match(cacheKey(url, size))
    if (!hit) return null
    const buffer = await hit.arrayBuffer()
    if (buffer.byteLength === size) return buffer
    await cache.delete(cacheKey(url, size))
  } catch {
    // 读缓存失败就重新下载。
  }
  return null
}

async function writeCache(url, buffer, size) {
  if (!size || buffer.byteLength !== size) return
  const cache = await openCache()
  if (!cache) return
  try {
    const keys = await cache.keys()
    await Promise.all(keys
      .filter((request) => request.url.startsWith(new URL(url, location.href).href) && !request.url.endsWith(`size=${size}`))
      .map((request) => cache.delete(request)))
    await cache.put(cacheKey(url, size), new Response(buffer.slice(0)))
  } catch {
    // 空间不足时跳过缓存，不影响本次使用。
  }
}

async function readResponse(url, message, expected, onProgress) {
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

  // 直接写进按已知大小预留的缓冲区，省掉最后一次拼接拷贝。
  const reader = response.body.getReader()
  let bytes = new Uint8Array(expected)
  let loaded = 0
  for (;;) {
    const { done, value } = await reader.read()
    if (done) break
    if (loaded + value.byteLength > bytes.byteLength) {
      const grown = new Uint8Array(Math.max(loaded + value.byteLength, bytes.byteLength * 2))
      grown.set(bytes.subarray(0, loaded))
      bytes = grown
    }
    bytes.set(value, loaded)
    loaded += value.byteLength
    onProgress(loaded)
  }
  onProgress(loaded)
  return loaded === bytes.byteLength ? bytes.buffer : bytes.buffer.slice(0, loaded)
}
