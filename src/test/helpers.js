import { vi } from 'vitest'
import { photoRect } from '../ui/layout.js'
import { MOTION } from '../ui/motion.js'

export const CORNERS = [[40, 30], [160, 30], [160, 120], [40, 120]]
export const RESULT = {
  ok: true,
  corners: CORNERS,
  balls: [],
  pose: null,
  imageWidth: 200,
  imageHeight: 150,
  table: { aspect: 2, ballOnWidth: 0.03, length: 3570, width: 1780 },
}

export const browser = { imageWidth: 200, imageHeight: 150, imageFails: false, paints: 0, animations: [] }

export function stubBrowser() {
  Object.assign(browser, { imageWidth: 200, imageHeight: 150, imageFails: false, paints: 0, animations: [] })
  vi.useFakeTimers()
  vi.stubGlobal('ResizeObserver', class {
    observe() {}
    disconnect() {}
  })
  vi.stubGlobal('requestAnimationFrame', (callback) => setTimeout(() => callback(performance.now()), 16))
  vi.stubGlobal('cancelAnimationFrame', (id) => clearTimeout(id))
  URL.createObjectURL = () => 'blob:sample'
  URL.revokeObjectURL = () => {}
  vi.stubGlobal('Image', class {
    naturalWidth = browser.imageWidth
    naturalHeight = browser.imageHeight
    set src(_value) {
      queueMicrotask(() => (browser.imageFails ? this.onerror?.() : this.onload?.()))
    }
  })
  const context = new Proxy({}, {
    get: (_, name) => (name === 'clearRect' ? () => { browser.paints += 1 } : () => {}),
    set: () => true,
  })
  HTMLCanvasElement.prototype.getContext = () => context
  HTMLElement.prototype.getBoundingClientRect = () => ({ left: 0, top: 0, width: 320, height: 420, right: 320, bottom: 420 })
  HTMLElement.prototype.animate = function animate(frames, options) {
    const animation = { target: this, frames, options, cancelled: false, finished: Promise.resolve() }
    animation.cancel = () => { animation.cancelled = true }
    browser.animations.push(animation)
    return animation
  }
  HTMLMediaElement.prototype.play = () => Promise.resolve()
  Object.defineProperty(HTMLVideoElement.prototype, 'videoWidth', { configurable: true, get: () => 720 })
  Object.defineProperty(HTMLVideoElement.prototype, 'videoHeight', { configurable: true, get: () => 1080 })
  Object.defineProperty(HTMLElement.prototype, 'clientWidth', { configurable: true, get: () => 320 })
  Object.defineProperty(HTMLElement.prototype, 'clientHeight', { configurable: true, get: () => 420 })
  vi.spyOn(console, 'error').mockImplementation(() => {})
}

export function restoreBrowser() {
  document.body.innerHTML = ''
  vi.useRealTimers()
  vi.unstubAllGlobals()
  vi.restoreAllMocks()
}

export function fakeStream() {
  const track = { stop: vi.fn() }
  return { track, getTracks: () => [track] }
}

export function fakeScene() {
  return {
    reveal: vi.fn((timing, onProgress) => new Promise((resolve) => {
      const lead = Math.max(0, timing.move - timing.fade + (timing.resultFadeDelay || 0))
      setTimeout(() => {
        onProgress({ scan: 1, move: timing.move ? lead / timing.move : 1, done: false })
      }, timing.scanHold + timing.scan + lead)
      setTimeout(() => {
        onProgress({ scan: 1, move: 1, done: true })
        resolve()
      }, REVEAL_MS)
    })),
    dispose: vi.fn(),
    cycleView: vi.fn()
      .mockReturnValueOnce('top')
      .mockReturnValue('custom'),
    setPan: vi.fn(),
    lockBall: vi.fn(() => 'locked'),
  }
}

export const REVEAL_MS = MOTION.scanHold + MOTION.scan + MOTION.move

export const advance = (ms = 0) => vi.advanceTimersByTimeAsync(ms)

export function deferred() {
  let resolve
  let reject
  const promise = new Promise((res, rej) => {
    resolve = res
    reject = rej
  })
  return { promise, resolve, reject }
}

export async function chooseFile(wrapper) {
  const input = wrapper.get('input[type=file]')
  const file = new File(['sample'], 'table.png', { type: 'image/png' })
  Object.defineProperty(input.element, 'files', { configurable: true, value: [file] })
  await input.trigger('change')
  await advance(50)
}

export function pointAt(x, y, dx = 0, dy = 0) {
  const rect = photoRect(200, 150, 320, 420)
  return { clientX: rect.x + (x / 200) * rect.width + dx, clientY: rect.y + (y / 150) * rect.height + dy, pointerId: 1 }
}
