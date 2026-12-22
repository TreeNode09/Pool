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
    },
  ],
})
