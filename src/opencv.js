import { loadRuntimeAssets } from './load/runtime-assets.js'
import { waitForCv } from './load/wait-cv.js'

let pending = null

function fail(message) {
  const error = new Error(message)
  error.name = 'OpenCvLoadError'
  return error
}

/**
 * Resolves when the global `cv` namespace has finished WASM startup.
 * The promise fulfills with `undefined` on purpose: `cv` has a `.then` method,
 * and resolving a Promise with it makes the runtime unwrap that thenable forever.
 * Callers should read `globalThis.cv` after this returns.
 *
 * OpenCV.js and its WASM are downloaded once by `loadRuntimeAssets`. The main
 * thread instantiates its own runtime from those bytes; the detect worker gets
 * a copy of the same bytes and does not fetch them again.
 */
export function waitForOpencv() {
  if (typeof globalThis.cv?.Mat === 'function') return Promise.resolve()
  if (!pending) {
    pending = startMainOpencv().catch((error) => {
      pending = null
      throw error
    })
  }
  return pending
}

async function startMainOpencv() {
  const assets = await loadRuntimeAssets()
  if (typeof globalThis.cv?.Mat === 'function') return

  const base = import.meta.env.BASE_URL
  globalThis.Module = {
    wasmBinary: assets.opencvWasm,
    locateFile(file) {
      return `${base}${file}`
    },
  }

  try {
    const run = new Function(assets.opencvJs)
    run()
  } catch {
    throw fail('OpenCV.js 加载失败')
  }

  await waitForCv(() => fail('OpenCV.js 加载失败'))
}
