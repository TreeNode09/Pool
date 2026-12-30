import { copyFile, mkdir, stat } from 'node:fs/promises'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import { defineConfig } from 'vite'
import vue from '@vitejs/plugin-vue'
import { ensureOpencv } from './scripts/fetch-opencv.js'

const root = path.dirname(fileURLToPath(import.meta.url))
const ortWasmName = 'ort-wasm-simd.wasm'

async function ensureOrtWasm() {
  const from = path.join(root, 'node_modules', 'onnxruntime-web', 'dist', ortWasmName)
  const dir = path.join(root, 'public', 'ort')
  const to = path.join(dir, ortWasmName)
  await mkdir(dir, { recursive: true })
  const [source, dest] = await Promise.all([stat(from), stat(to).catch(() => null)])
  if (dest && dest.size === source.size) return
  await copyFile(from, to)
}

function runtimeAssetSizes() {
  const virtualId = 'virtual:runtime-asset-sizes'
  const resolvedId = `\0${virtualId}`
  return {
    name: 'runtime-asset-sizes',
    resolveId(id) {
      if (id === virtualId) return resolvedId
    },
    async load(id) {
      if (id !== resolvedId) return
      await Promise.all([ensureOpencv(), ensureOrtWasm()])
      const files = {
        'opencv.js': path.join(root, 'public', 'opencv.js'),
        'opencv_js.wasm': path.join(root, 'public', 'opencv_js.wasm'),
        'ort/ort-wasm-simd.wasm': path.join(root, 'public', 'ort', ortWasmName),
        'models/snooker.onnx': path.join(root, 'public', 'models', 'snooker.onnx'),
      }
      const sizes = {}
      for (const [key, file] of Object.entries(files)) {
        sizes[key] = (await stat(file)).size
      }
      return `export default ${JSON.stringify(sizes)}`
    },
  }
}

export default defineConfig({
  test: {
    environment: 'jsdom',
  },
  base: process.env.VITE_BASE || '/',
  optimizeDeps: {
    exclude: ['onnxruntime-web'],
  },
  build: {
    modulePreload: false,
  },
  plugins: [
    vue(),
    {
      name: 'local-opencv',
      buildStart() {
        return Promise.all([ensureOpencv(), ensureOrtWasm()])
      },
      async configureServer() {
        await Promise.all([ensureOpencv(), ensureOrtWasm()])
      },
    },
    runtimeAssetSizes(),
  ],
})
