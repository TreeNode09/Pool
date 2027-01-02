import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

const FILES = {
  '/opencv.js': new TextEncoder().encode('opencv-js'),
  '/opencv_js.wasm': new Uint8Array([0, 97, 115, 109, 1, 2, 3, 4]),
  '/ort/ort-wasm-simd.wasm': new Uint8Array([0, 97, 115, 109, 9, 8]),
  '/models/snooker.onnx': new Uint8Array([1, 2, 3, 4, 5]),
}

function bytesResponse(bytes) {
  let offset = 0
  return {
    ok: true,
    body: {
      getReader() {
        return {
          async read() {
            if (offset >= bytes.length) return { done: true }
            const next = bytes.subarray(offset, offset + 3)
            offset += next.length
            return { done: false, value: next }
          },
        }
      },
    },
  }
}

describe('runtime asset download', () => {
  beforeEach(() => {
    vi.resetModules()
  })

  afterEach(() => {
    vi.useRealTimers()
    vi.unstubAllGlobals()
  })

  it('downloads each file once, large WASM files last and in order', async () => {
    const fetchMock = vi.fn(async (url) => bytesResponse(FILES[url]))
    vi.stubGlobal('fetch', fetchMock)
    const { loadAssets, subscribeLoadProgress } = await import('../runtime/assets.js')
    const seen = []
    subscribeLoadProgress((progress) => seen.push(progress))

    const [assets] = await Promise.all([loadAssets(), loadAssets()])

    expect(fetchMock.mock.calls.map(([url]) => url)).toEqual([
      '/opencv.js', '/models/snooker.onnx', '/opencv_js.wasm', '/ort/ort-wasm-simd.wasm',
    ])
    expect(new Uint8Array(assets.opencvWasm)).toEqual(FILES['/opencv_js.wasm'])
    expect(seen.at(-1).loaded).toBe(seen.at(-1).total)
    expect(seen.some((progress) => progress.loaded > 0 && progress.loaded < progress.total)).toBe(true)
  })

  it('retries a file after a network error and keeps finished downloads', async () => {
    let attempts = 0
    const fetchMock = vi.fn(async (url) => {
      if (url === '/models/snooker.onnx' && ++attempts === 1) throw new TypeError('network error')
      return bytesResponse(FILES[url])
    })
    vi.stubGlobal('fetch', fetchMock)
    const { loadAssets } = await import('../runtime/assets.js')
    const assets = await loadAssets()

    expect(attempts).toBe(2)
    expect(new Uint8Array(assets.model)).toEqual(FILES['/models/snooker.onnx'])
    expect(fetchMock.mock.calls.filter(([url]) => url === '/opencv.js')).toHaveLength(1)
  })

  it('gives up after four attempts and reuses finished files next time', async () => {
    vi.useFakeTimers()
    let broken = true
    const fetchMock = vi.fn(async (url) => {
      if (broken && url === '/models/snooker.onnx') throw new TypeError('network error')
      return bytesResponse(FILES[url])
    })
    vi.stubGlobal('fetch', fetchMock)
    const { loadAssets } = await import('../runtime/assets.js')
    const failed = expect(loadAssets()).rejects.toThrow('模型加载失败')
    await vi.runAllTimersAsync()
    await failed
    const count = (target) => fetchMock.mock.calls.filter(([url]) => url === target).length
    expect(count('/models/snooker.onnx')).toBe(4)

    broken = false
    await loadAssets()
    expect(count('/opencv.js')).toBe(1)
  })

  it('downloads again only after the bytes were released', async () => {
    const fetchMock = vi.fn(async (url) => bytesResponse(FILES[url]))
    vi.stubGlobal('fetch', fetchMock)
    const { loadAssets, releaseAssets } = await import('../runtime/assets.js')
    await loadAssets()
    releaseAssets()
    await loadAssets()
    expect(fetchMock).toHaveBeenCalledTimes(8)
  })

  it('reads a later visit from Cache Storage', async () => {
    const store = new Map()
    vi.stubGlobal('caches', {
      open: async () => ({
        match: async (key) => (store.has(key) ? new Response(store.get(key).slice(0)) : undefined),
        put: async (key, response) => { store.set(key, await response.arrayBuffer()) },
        delete: async (key) => store.delete(key),
        keys: async () => [...store.keys()].map((url) => ({ url })),
      }),
    })
    vi.doMock('virtual:runtime-asset-sizes', () => ({
      default: Object.fromEntries(Object.entries(FILES).map(([url, bytes]) => [url.slice(1), bytes.byteLength])),
    }))
    const fetchMock = vi.fn(async (url) => bytesResponse(FILES[url]))
    vi.stubGlobal('fetch', fetchMock)

    const first = await import('../runtime/assets.js')
    await first.loadAssets()
    expect(fetchMock).toHaveBeenCalledTimes(4)
    expect(store.size).toBe(4)

    vi.resetModules()
    fetchMock.mockClear()
    const second = await import('../runtime/assets.js')
    const assets = await second.loadAssets()
    expect(fetchMock).not.toHaveBeenCalled()
    expect(new Uint8Array(assets.model)).toEqual(FILES['/models/snooker.onnx'])
  })
})
