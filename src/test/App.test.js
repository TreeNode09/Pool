import { mount, flushPromises } from '@vue/test-utils'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import App from '../pages/App.vue'
import { openCamera } from '../camera.js'

const recognize = vi.fn()
const locateTable = vi.fn()

vi.mock('../opencv.js', () => ({
  waitForOpencv: () => Promise.resolve(),
}))

vi.mock('../load/runtime-assets.js', () => ({
  subscribeLoadProgress: (listener) => {
    listener({ loaded: 1, total: 1 })
    return () => {}
  },
  loadRuntimeAssets: () => Promise.resolve({}),
}))

vi.mock('../detect/worker-client.js', () => ({
  startDetectWorker: () => Promise.resolve(),
  locateTable: (...args) => locateTable(...args),
  recognize: (...args) => recognize(...args),
  cancelDetectWork: () => {},
}))

vi.mock('../camera.js', () => ({
  openCamera: vi.fn(),
  cameraErrorText: () => '无法使用摄像头',
}))

vi.mock('../pages/ResultView.vue', () => ({
  __esModule: true,
  __isTeleport: false,
  __isKeepAlive: false,
  __isSuspense: false,
  default: {
    name: 'ResultView',
    props: ['shot'],
    emits: ['back', 'ready'],
    template: '<button type="button" class="result-back" aria-label="返回" @click="$emit(\'back\')">返回</button>',
    mounted() {
      this.$emit('ready')
    },
  },
}))

const TABLE_SIDES = [
  { start: [40, 30], end: [160, 30], kind: 'wood' },
  { start: [160, 30], end: [160, 120], kind: 'wood' },
  { start: [160, 120], end: [40, 120], kind: 'wood' },
  { start: [40, 120], end: [40, 30], kind: 'wood' },
]

function stubBrowser() {
  vi.stubGlobal('matchMedia', () => ({
    matches: true,
    addEventListener() {},
    removeEventListener() {},
  }))
  vi.stubGlobal('ResizeObserver', class {
    observe() {}
    disconnect() {}
  })
  vi.stubGlobal('requestAnimationFrame', (callback) => setTimeout(() => callback(performance.now()), 0))
  vi.stubGlobal('cancelAnimationFrame', (id) => clearTimeout(id))
  vi.spyOn(URL, 'createObjectURL').mockReturnValue('blob:sample')
  vi.spyOn(URL, 'revokeObjectURL').mockImplementation(() => {})
  vi.stubGlobal('Image', class {
    naturalWidth = 200
    naturalHeight = 150
    set src(_value) {
      queueMicrotask(() => this.onload?.())
    }
  })
  HTMLCanvasElement.prototype.getContext = () => ({
    drawImage() {},
    clearRect() {},
    fillRect() {},
    beginPath() {},
    moveTo() {},
    lineTo() {},
    closePath() {},
    fill() {},
    stroke() {},
    save() {},
    restore() {},
    arc() {},
  })
  HTMLElement.prototype.animate = () => ({
    finished: Promise.resolve(),
    cancel() {},
  })
  HTMLMediaElement.prototype.play = () => Promise.resolve()
  Object.defineProperty(HTMLVideoElement.prototype, 'videoWidth', { configurable: true, get: () => 720 })
  Object.defineProperty(HTMLVideoElement.prototype, 'videoHeight', { configurable: true, get: () => 1080 })
  Object.defineProperty(HTMLElement.prototype, 'clientWidth', { configurable: true, get: () => 320 })
  Object.defineProperty(HTMLElement.prototype, 'clientHeight', { configurable: true, get: () => 420 })
}

function fakeStream() {
  return {
    getTracks: () => [{ stop() {} }],
  }
}

async function openAlbumConfirm(wrapper) {
  await vi.waitFor(() => {
    expect(wrapper.get('.status').attributes('data-state')).toBe('ready')
  })
  await wrapper.get('button').trigger('click')
  await flushPromises()
  await vi.waitFor(() => {
    expect(wrapper.get('.album').attributes('aria-label')).toBe('打开')
  })
  const input = wrapper.get('input[type=file]')
  const file = new File(['sample'], 'table.png', { type: 'image/png' })
  Object.defineProperty(input.element, 'files', { configurable: true, value: [file] })
  await input.trigger('change')
  await flushPromises()
  await vi.waitFor(() => {
    expect(wrapper.get('.shutter').attributes('data-mode')).toBe('confirm')
    expect(wrapper.get('.shutter').element.disabled).toBe(false)
  })
}

describe('App result navigation', () => {
  beforeEach(() => {
    stubBrowser()
    locateTable.mockReturnValue(TABLE_SIDES)
    openCamera.mockReset()
    openCamera.mockResolvedValue(fakeStream())
    recognize.mockResolvedValue({
      ok: true,
      corners: [[40, 30], [160, 30], [160, 120], [40, 120]],
      balls: [],
      imageWidth: 200,
      imageHeight: 150,
      table: { aspect: 2, ballOnWidth: 0.03, length: 3570, width: 1780 },
    })
  })

  afterEach(() => {
    document.body.innerHTML = ''
    vi.unstubAllGlobals()
    vi.restoreAllMocks()
  })

  it('returns from the result page to the album confirm page', async () => {
    const wrapper = mount(App, { attachTo: document.body })
    await openAlbumConfirm(wrapper)
    await wrapper.get('.shutter').trigger('click')
    await vi.waitFor(() => {
      expect(wrapper.find('.result-back').exists()).toBe(true)
    })

    await wrapper.get('.result-back').trigger('click')
    await flushPromises()

    expect(wrapper.find('.result-back').exists()).toBe(false)
    expect(wrapper.get('.shutter').attributes('data-mode')).toBe('confirm')
    expect(wrapper.get('.shutter').attributes('aria-label')).toBe('确认')
    wrapper.unmount()
  })

  it('opens the live camera from the home page', async () => {
    const wrapper = mount(App, { attachTo: document.body })
    await vi.waitFor(() => {
      expect(wrapper.get('.status').attributes('data-state')).toBe('ready')
    })

    await wrapper.get('button').trigger('click')
    await flushPromises()
    await vi.waitFor(() => {
      expect(wrapper.get('.shutter').attributes('aria-label')).toBe('拍照')
    })

    expect(openCamera).toHaveBeenCalled()
    expect(wrapper.find('video').exists()).toBe(true)
    wrapper.unmount()
  })

  it('returns from the camera confirm page to the live camera', async () => {
    const wrapper = mount(App, { attachTo: document.body })
    await vi.waitFor(() => {
      expect(wrapper.get('.status').attributes('data-state')).toBe('ready')
    })
    await wrapper.get('button').trigger('click')
    await flushPromises()
    await vi.waitFor(() => {
      expect(wrapper.get('.shutter').attributes('aria-label')).toBe('拍照')
    })

    await wrapper.get('.shutter').trigger('click')
    await vi.waitFor(() => {
      expect(wrapper.get('.shutter').attributes('data-mode')).toBe('confirm')
    })
    await wrapper.get('.back').trigger('click')
    await flushPromises()

    expect(wrapper.get('.shutter').attributes('aria-label')).toBe('拍照')
    expect(wrapper.find('video').exists()).toBe(true)
    wrapper.unmount()
  })
})
