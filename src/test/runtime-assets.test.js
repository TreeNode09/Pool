import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import manifest from 'virtual:runtime-asset-sizes'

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
    vi.unstubAllGlobals()
    vi.restoreAllMocks()
  })

  it('downloads each runtime file once and reports byte progress', async () => {
    const files = {
      '/opencv.js': new TextEncoder().encode('opencv-js'),
      '/opencv_js.wasm': new Uint8Array([0, 97, 115, 109, 1, 2, 3, 4]),
      '/ort/ort-wasm-simd.wasm': new Uint8Array([0, 97, 115, 109, 9, 8]),
      '/models/snooker.onnx': new Uint8Array([1, 2, 3, 4, 5]),
    }
    for (const icon of manifest.icons) {
      files[`/${icon}`] = new TextEncoder().encode(`<svg id="${icon}"/>`)
    }
    const fetchMock = vi.fn(async (url) => {
      const bytes = files[url]
      if (!bytes) return { ok: false }
      return bytesResponse(bytes)
    })
    vi.stubGlobal('fetch', fetchMock)

    const { loadRuntimeAssets, subscribeLoadProgress } = await import('../load/runtime-assets.js')
    const seen = []
    subscribeLoadProgress((progress) => seen.push({ ...progress }))

    const first = loadRuntimeAssets()
    const second = loadRuntimeAssets()
    const assets = await first
    await second

    expect(manifest.icons.length).toBeGreaterThan(0)
    expect(fetchMock).toHaveBeenCalledTimes(4 + manifest.icons.length)
    for (const icon of manifest.icons) {
      expect(fetchMock).toHaveBeenCalledWith(`/${icon}`)
    }
    expect(assets.opencvJs).toBe('opencv-js')
    expect(new Uint8Array(assets.opencvWasm)).toEqual(files['/opencv_js.wasm'])
    expect(seen.at(-1).loaded).toBe(seen.at(-1).total)
    expect(seen.some((progress) => progress.loaded > 0 && progress.loaded < progress.total)).toBe(true)
  })

  it('retries a file after a network error and keeps finished downloads', async () => {
    const files = {
      '/opencv.js': new TextEncoder().encode('opencv-js'),
      '/opencv_js.wasm': new Uint8Array([0, 97, 115, 109, 1, 2, 3, 4]),
      '/ort/ort-wasm-simd.wasm': new Uint8Array([0, 97, 115, 109, 9, 8]),
      '/models/snooker.onnx': new Uint8Array([1, 2, 3, 4, 5]),
    }
    for (const icon of manifest.icons) {
      files[`/${icon}`] = new TextEncoder().encode(`<svg id="${icon}"/>`)
    }

    let onnxAttempts = 0
    const fetchMock = vi.fn(async (url) => {
      if (url === '/models/snooker.onnx') {
        onnxAttempts += 1
        if (onnxAttempts === 1) throw new TypeError('network error')
      }
      const bytes = files[url]
      if (!bytes) return { ok: false, status: 404 }
      return bytesResponse(bytes)
    })
    vi.stubGlobal('fetch', fetchMock)

    const { loadRuntimeAssets } = await import('../load/runtime-assets.js')
    const assets = await loadRuntimeAssets()

    expect(onnxAttempts).toBe(2)
    expect(new Uint8Array(assets.model)).toEqual(files['/models/snooker.onnx'])
    expect(fetchMock.mock.calls.filter(([url]) => url === '/opencv.js')).toHaveLength(1)
  })
})
