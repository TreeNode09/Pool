import * as ort from 'onnxruntime-web/wasm'
import { PATCH_SIZE } from './balls.js'
import { SNOOKER } from './game.js'

const CHANNELS = 3

// 单线程 SIMD。GitHub Pages 和 iOS Safari 没有跨域隔离，多线程 WASM 起不来。不用 WebGPU。
ort.env.wasm.numThreads = 1
ort.env.wasm.simd = true
ort.env.wasm.proxy = false
ort.env.wasm.wasmPaths = {
  'ort-wasm-simd.wasm': `${import.meta.env.BASE_URL}ort/ort-wasm-simd.wasm`,
}

let pending = null
let loadedUrl = ''

export function preloadModel(url = SNOOKER.modelUrl) {
  if (pending && loadedUrl === url) return pending
  loadedUrl = url
  pending = openSession(url).catch((error) => {
    pending = null
    loadedUrl = ''
    throw error
  })
  return pending
}

async function openSession(url) {
  const session = await ort.InferenceSession.create(url, {
    executionProviders: ['wasm'],
    graphOptimizationLevel: 'all',
  })
  const inputName = session.inputNames[0]
  // 全零的一批窗口，把 WASM 编译提前做完。
  const zeros = new ort.Tensor(
    'float32',
    new Float32Array(CHANNELS * PATCH_SIZE * PATCH_SIZE),
    [1, CHANNELS, PATCH_SIZE, PATCH_SIZE],
  )
  await session.run({ [inputName]: zeros })
  return session
}

export async function inferHeatmaps(patches, url = SNOOKER.modelUrl) {
  const session = await preloadModel(url)
  const count = patches.length
  const plane = PATCH_SIZE * PATCH_SIZE
  const data = new Float32Array(count * CHANNELS * plane)
  for (let index = 0; index < count; index++) {
    const patch = patches[index]
    const base = index * CHANNELS * plane
    for (let pixel = 0; pixel < plane; pixel++) {
      const offset = pixel * 3
      data[base + pixel] = patch[offset] / 255
      data[base + plane + pixel] = patch[offset + 1] / 255
      data[base + plane * 2 + pixel] = patch[offset + 2] / 255
    }
  }
  const inputName = session.inputNames[0]
  const tensor = new ort.Tensor('float32', data, [count, CHANNELS, PATCH_SIZE, PATCH_SIZE])
  const output = await session.run({ [inputName]: tensor })
  return output[session.outputNames[0]].data
}
