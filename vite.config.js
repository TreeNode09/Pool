import { copyFile, mkdir, readdir, stat } from 'node:fs/promises'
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

async function listPublicFiles(dir, prefix) {
  const entries = await readdir(dir, { withFileTypes: true }).catch(() => [])
  const files = []
  for (const entry of entries) {
    if (entry.name.startsWith('.')) continue
    const full = path.join(dir, entry.name)
    const key = `${prefix}/${entry.name}`
    if (entry.isDirectory()) files.push(...await listPublicFiles(full, key))
    else if (entry.isFile()) files.push(key)
  }
  return files.sort()
}

function runtimeAssetSizes() {
  const virtualId = 'virtual:runtime-asset-sizes'
  const resolvedId = `\0${virtualId}`
  const iconsDir = path.join(root, 'public', 'icons')
  return {
    name: 'runtime-asset-sizes',
    resolveId(id) {
      if (id === virtualId) return resolvedId
    },
    async load(id) {
      if (id !== resolvedId) return
      await Promise.all([ensureOpencv(), ensureOrtWasm()])
      const icons = await listPublicFiles(iconsDir, 'icons')
      const files = {
        'opencv.js': path.join(root, 'public', 'opencv.js'),
        'opencv_js.wasm': path.join(root, 'public', 'opencv_js.wasm'),
        'ort/ort-wasm-simd.wasm': path.join(root, 'public', 'ort', ortWasmName),
        'models/snooker.onnx': path.join(root, 'public', 'models', 'snooker.onnx'),
      }
      for (const icon of icons) {
        files[icon] = path.join(root, 'public', icon)
      }
      const sizes = {}
      for (const [key, file] of Object.entries(files)) {
        sizes[key] = (await stat(file)).size
      }
      return `export default ${JSON.stringify({ sizes, icons })}`
    },
    handleHotUpdate({ file, server }) {
      const current = path.resolve(file).toLowerCase()
      const folder = path.resolve(iconsDir).toLowerCase()
      if (current !== folder && !current.startsWith(folder + path.sep)) return
      const mod = server.moduleGraph.getModuleById(resolvedId)
      if (mod) return [mod]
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
