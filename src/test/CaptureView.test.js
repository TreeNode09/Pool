import { mount, flushPromises } from '@vue/test-utils'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import CaptureView from '../pages/CaptureView.vue'
import { openCamera } from '../camera.js'
import { fittedPhotoRect, PHOTO_INSET } from '../render/photo-layout.js'

const recognize = vi.fn()
const locateTable = vi.fn()
const startDetectWorker = vi.fn(() => Promise.resolve())
const cancelDetectWork = vi.fn()

vi.mock('../opencv.js', () => ({
  waitForOpencv: () => Promise.resolve(),
}))

vi.mock('../detect/worker-client.js', () => ({
  startDetectWorker: (...args) => startDetectWorker(...args),
  locateTable: (...args) => locateTable(...args),
  recognize: (...args) => recognize(...args),
  cancelDetectWork: (...args) => cancelDetectWork(...args),
}))

vi.mock('../camera.js', () => ({
  openCamera: vi.fn(),
  cameraErrorText: () => '无法使用摄像头',
}))

const TABLE_SIDES = [
  { start: [40, 30], end: [160, 30], kind: 'wood' },
  { start: [160, 30], end: [160, 120], kind: 'wood' },
  { start: [160, 120], end: [40, 120], kind: 'wood' },
  { start: [40, 120], end: [40, 30], kind: 'wood' },
]

const TABLE_RESULT = {
  ok: true,
  corners: [[40, 30], [160, 30], [160, 120], [40, 120]],
  balls: [],
  imageWidth: 200,
  imageHeight: 150,
  table: { aspect: 2, ballOnWidth: 0.03, length: 3570, width: 1780 },
}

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
    clip() {},
    translate() {},
    rotate() {},
  })
  HTMLElement.prototype.getBoundingClientRect = () => ({
    left: 0,
    top: 0,
    width: 320,
    height: 420,
    right: 320,
    bottom: 420,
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

function photoProp() {
  return {
    url: 'blob:sample',
    image: { naturalWidth: 200, naturalHeight: 150 },
  }
}

async function waitForConfirmReady(wrapper) {
  await vi.waitFor(() => {
    expect(wrapper.get('.shutter').attributes('data-mode')).toBe('confirm')
    expect(wrapper.get('.shutter').element.disabled).toBe(false)
  })
}

async function mountAlbum() {
  const wrapper = mount(CaptureView, {
    props: { photo: photoProp() },
    attachTo: document.body,
  })
  await flushPromises()
  await waitForConfirmReady(wrapper)
  return wrapper
}

async function mountAlbumMissingTable() {
  locateTable.mockReturnValue(null)
  const wrapper = mount(CaptureView, {
    props: { photo: photoProp() },
    attachTo: document.body,
  })
  await flushPromises()
  await waitForConfirmReady(wrapper)
  return wrapper
}

function albumPoint(imageX, imageY) {
  const rect = fittedPhotoRect(200, 150, 320, 420, PHOTO_INSET, 320)
  return {
    clientX: rect.x + (imageX / 200) * rect.width,
    clientY: rect.y + (imageY / 150) * rect.height,
  }
}

async function mountCamera() {
  const wrapper = mount(CaptureView, {
    props: { stream: fakeStream() },
    attachTo: document.body,
  })
  await flushPromises()
  await vi.waitFor(() => {
    expect(wrapper.get('.shutter').attributes('aria-label')).toBe('拍照')
    expect(wrapper.get('.shutter').element.disabled).toBe(false)
  })
  return wrapper
}

async function mountCameraConfirm() {
  const wrapper = await mountCamera()
  await wrapper.get('.shutter').trigger('click')
  await flushPromises()
  await waitForConfirmReady(wrapper)
  return wrapper
}

describe('CaptureView interrupt', () => {
  beforeEach(() => {
    stubBrowser()
    startDetectWorker.mockReset()
    startDetectWorker.mockResolvedValue()
    locateTable.mockReset()
    locateTable.mockReturnValue(TABLE_SIDES)
    recognize.mockReset()
    cancelDetectWork.mockReset()
    openCamera.mockReset()
    openCamera.mockResolvedValue(fakeStream())
    vi.spyOn(console, 'error').mockImplementation(() => {})
  })

  afterEach(() => {
    document.body.innerHTML = ''
    vi.unstubAllGlobals()
    vi.restoreAllMocks()
  })

  it('scales an album photo down when its long edge exceeds 2560', async () => {
    locateTable.mockImplementation((canvas) => {
      expect(canvas.width).toBe(2560)
      expect(canvas.height).toBe(640)
      return [
        { start: [40, 30], end: [160, 30], kind: 'wood' },
        { start: [160, 30], end: [160, 120], kind: 'wood' },
        { start: [160, 120], end: [40, 120], kind: 'wood' },
        { start: [40, 120], end: [40, 30], kind: 'wood' },
      ]
    })
    const wrapper = mount(CaptureView, {
      props: {
        photo: {
          url: 'blob:sample',
          image: { naturalWidth: 5120, naturalHeight: 1280 },
        },
      },
      attachTo: document.body,
    })
    await flushPromises()
    await waitForConfirmReady(wrapper)
    expect(locateTable).toHaveBeenCalled()
    wrapper.unmount()
  })

  it('shows the confirm button after an album photo finds a table', async () => {
    const wrapper = await mountAlbum()
    expect(wrapper.get('.shutter').attributes('data-mode')).toBe('confirm')
    expect(wrapper.get('.shutter').attributes('aria-label')).toBe('确认')
    expect(wrapper.get('.title').text()).toBe('调整选框')
    expect(wrapper.find('.album').exists()).toBe(false)
    expect(wrapper.find('.notice').exists()).toBe(false)
    wrapper.unmount()
  })

  it('hides confirm chrome while an album table search is running', async () => {
    let finishLocate
    locateTable.mockImplementation(() => new Promise((resolve) => {
      finishLocate = resolve
    }))
    const wrapper = mount(CaptureView, {
      props: { photo: photoProp() },
      attachTo: document.body,
    })
    await flushPromises()
    await vi.waitFor(() => {
      expect(wrapper.get('.shutter').attributes('data-mode')).toBe('finding')
      expect(locateTable).toHaveBeenCalled()
    })

    expect(wrapper.find('.title').exists()).toBe(false)
    expect(wrapper.find('.restore').exists()).toBe(false)
    expect(wrapper.find('.rotate').exists()).toBe(false)
    expect(wrapper.get('.shutter').element.disabled).toBe(true)

    finishLocate(TABLE_SIDES)
    await flushPromises()
    await waitForConfirmReady(wrapper)
    expect(wrapper.get('.title').text()).toBe('调整选框')
    wrapper.unmount()
  })

  it('keeps confirm controls disabled until the confirm chrome fade-in finishes', async () => {
    let finishLocate
    locateTable.mockImplementation(() => new Promise((resolve) => {
      finishLocate = resolve
    }))
    const wrapper = mount(CaptureView, {
      props: { photo: photoProp() },
      attachTo: document.body,
    })
    await flushPromises()
    await vi.waitFor(() => {
      expect(locateTable).toHaveBeenCalled()
    })
    finishLocate(TABLE_SIDES)
    await flushPromises()
    await vi.waitFor(() => {
      expect(wrapper.get('.shutter').attributes('data-mode')).toBe('confirm')
    })

    expect(wrapper.get('.shell').classes()).toContain('entering')
    expect(wrapper.get('.shutter').element.disabled).toBe(true)
    expect(wrapper.get('.restore').element.disabled).toBe(true)
    expect(wrapper.get('.rotate').element.disabled).toBe(true)
    expect(wrapper.get('.overlay').classes()).not.toContain('editable')
    expect(wrapper.get('.title').text()).toBe('调整选框')
    await wrapper.get('.shutter').trigger('click')
    expect(recognize).not.toHaveBeenCalled()

    await waitForConfirmReady(wrapper)
    expect(wrapper.get('.shell').classes()).not.toContain('entering')
    expect(wrapper.get('.restore').element.disabled).toBe(false)
    expect(wrapper.get('.rotate').element.disabled).toBe(false)
    expect(wrapper.get('.overlay').classes()).toContain('editable')
    wrapper.unmount()
  })

  it('disables shutter, restore, and rotate while a handle is dragged', async () => {
    const wrapper = await mountAlbum()
    await flushPromises()
    const overlay = wrapper.get('.overlay')
    const start = albumPoint(40, 30)
    await overlay.trigger('pointerdown', { ...start, pointerId: 1 })
    await flushPromises()

    expect(wrapper.get('.shutter').element.disabled).toBe(true)
    expect(wrapper.get('.restore').element.disabled).toBe(true)
    expect(wrapper.get('.rotate').element.disabled).toBe(true)
    expect(wrapper.get('.shutter').classes()).toContain('dragging')
    await wrapper.get('.shutter').trigger('click')
    await wrapper.get('.restore').trigger('click')
    await wrapper.get('.rotate').trigger('click')
    expect(recognize).not.toHaveBeenCalled()

    await overlay.trigger('pointerup', { ...start, pointerId: 1 })
    await flushPromises()
    expect(wrapper.get('.shutter').element.disabled).toBe(false)
    expect(wrapper.get('.restore').element.disabled).toBe(false)
    expect(wrapper.get('.rotate').element.disabled).toBe(false)
    wrapper.unmount()
  })

  it('uses the edited table corners when confirming after a drag', async () => {
    recognize.mockResolvedValue(TABLE_RESULT)
    const wrapper = await mountAlbum()
    await flushPromises()
    const overlay = wrapper.get('.overlay')
    const start = albumPoint(40, 30)
    const end = { clientX: start.clientX + 16, clientY: start.clientY + 12 }
    await overlay.trigger('pointerdown', { ...start, pointerId: 1 })
    await overlay.trigger('pointermove', { ...end, pointerId: 1 })
    await overlay.trigger('pointerup', { ...end, pointerId: 1 })
    await confirmAlbum(wrapper)
    await vi.waitFor(() => {
      expect(recognize).toHaveBeenCalled()
    })

    const rect = fittedPhotoRect(200, 150, 320, 420, PHOTO_INSET, 320)
    const sides = recognize.mock.calls[0][2]
    expect(sides[0].start[0]).toBeCloseTo(40 + 16 / (rect.width / 200), 0)
    expect(sides[0].start[1]).toBeCloseTo(30 + 12 / (rect.height / 150), 0)
    wrapper.unmount()
  })

  it('disables confirm while the table quad is concave', async () => {
    const wrapper = await mountAlbum()
    await flushPromises()
    const overlay = wrapper.get('.overlay')
    const start = albumPoint(160, 30)
    const end = { clientX: start.clientX - 100, clientY: start.clientY + 64 }
    await overlay.trigger('pointerdown', { ...start, pointerId: 1 })
    await overlay.trigger('pointermove', { ...end, pointerId: 1 })
    await overlay.trigger('pointerup', { ...end, pointerId: 1 })
    await flushPromises()

    expect(wrapper.get('.shutter').element.disabled).toBe(true)
    expect(wrapper.get('.shutter').attributes('data-mode')).toBe('confirm')
    expect(wrapper.get('.shutter').classes()).toContain('invalid')
    expect(wrapper.get('.shutter-check').exists()).toBe(true)
    await wrapper.get('.shutter').trigger('click')
    expect(recognize).not.toHaveBeenCalled()
    wrapper.unmount()
  })

  it('shows the restore button on the confirm page', async () => {
    const wrapper = await mountAlbum()
    expect(wrapper.get('.restore').attributes('aria-label')).toBe('重置')
    expect(wrapper.get('.restore').text()).toBe('重置')
    expect(wrapper.get('.rotate').attributes('aria-label')).toBe('旋转')
    expect(wrapper.get('.rotate').text()).toBe('旋转')
    expect(wrapper.find('.album').exists()).toBe(false)
    wrapper.unmount()
  })

  it('restores the original table corners without detecting again', async () => {
    recognize.mockResolvedValue(TABLE_RESULT)
    const wrapper = await mountAlbum()
    await flushPromises()
    const overlay = wrapper.get('.overlay')
    const start = albumPoint(40, 30)
    const end = { clientX: start.clientX + 16, clientY: start.clientY + 12 }
    await overlay.trigger('pointerdown', { ...start, pointerId: 1 })
    await overlay.trigger('pointermove', { ...end, pointerId: 1 })
    await overlay.trigger('pointerup', { ...end, pointerId: 1 })
    await wrapper.get('.restore').trigger('click')
    await confirmAlbum(wrapper)
    await vi.waitFor(() => {
      expect(recognize).toHaveBeenCalled()
    })

    expect(locateTable).toHaveBeenCalledTimes(1)
    const sides = recognize.mock.calls[0][2]
    expect(sides[0].start[0]).toBeCloseTo(40, 0)
    expect(sides[0].start[1]).toBeCloseTo(30, 0)
    wrapper.unmount()
  })

  it('rotates the photo and table corners counterclockwise', async () => {
    recognize.mockResolvedValue({
      ...TABLE_RESULT,
      imageWidth: 150,
      imageHeight: 200,
      corners: [[30, 160], [30, 40], [120, 40], [120, 160]],
    })
    const wrapper = await mountAlbum()
    await wrapper.get('.rotate').trigger('click')
    await flushPromises()
    expect(wrapper.get('.shell').classes()).toContain('snap')
    expect(wrapper.get('.shutter').classes()).toContain('rotating')
    expect(wrapper.get('.restore').element.disabled).toBe(true)
    expect(wrapper.get('.rotate').element.disabled).toBe(true)
    await vi.waitFor(() => {
      expect(wrapper.get('.overlay').classes()).toContain('editable')
    })
    await confirmAlbum(wrapper)
    await vi.waitFor(() => {
      expect(recognize).toHaveBeenCalled()
    })

    const canvas = recognize.mock.calls[0][0]
    const sides = recognize.mock.calls[0][2]
    expect(canvas.width).toBe(150)
    expect(canvas.height).toBe(200)
    expect(sides[0].start).toEqual([30, 160])
    expect(sides[1].start).toEqual([30, 40])
    expect(sides[2].start).toEqual([120, 40])
    expect(sides[3].start).toEqual([120, 160])
    wrapper.unmount()
  })

  it('re-enables confirm after restoring a concave table quad', async () => {
    const wrapper = await mountAlbum()
    await flushPromises()
    const overlay = wrapper.get('.overlay')
    const start = albumPoint(160, 30)
    const end = { clientX: start.clientX - 100, clientY: start.clientY + 64 }
    await overlay.trigger('pointerdown', { ...start, pointerId: 1 })
    await overlay.trigger('pointermove', { ...end, pointerId: 1 })
    await overlay.trigger('pointerup', { ...end, pointerId: 1 })
    await flushPromises()
    expect(wrapper.get('.shutter').element.disabled).toBe(true)

    await wrapper.get('.restore').trigger('click')
    await flushPromises()
    expect(wrapper.get('.shutter').element.disabled).toBe(false)
    expect(wrapper.get('.shutter').classes()).not.toContain('invalid')
    wrapper.unmount()
  })

  it('returns an album table search to the home page and ignores a late table result', async () => {
    let finishWorker
    startDetectWorker.mockImplementation(() => new Promise((resolve) => {
      finishWorker = resolve
    }))
    const wrapper = mount(CaptureView, {
      props: { photo: photoProp() },
      attachTo: document.body,
    })
    await flushPromises()
    await vi.waitFor(() => {
      expect(wrapper.get('.shutter').attributes('data-mode')).toBe('finding')
      expect(startDetectWorker).toHaveBeenCalled()
    })
    expect(wrapper.find('.album').exists()).toBe(false)
    expect(wrapper.find('.title').exists()).toBe(false)
    expect(wrapper.find('.restore').exists()).toBe(false)
    expect(wrapper.find('.rotate').exists()).toBe(false)

    await wrapper.get('.back').trigger('click')
    expect(wrapper.emitted('back')).toHaveLength(1)
    expect(cancelDetectWork).toHaveBeenCalled()
    wrapper.unmount()
    finishWorker()
    await flushPromises()
    await new Promise((resolve) => setTimeout(resolve, 50))

    expect(locateTable).not.toHaveBeenCalled()
  })

  it('returns an album confirm page to the home page', async () => {
    const wrapper = await mountAlbum()
    await wrapper.get('.back').trigger('click')
    expect(wrapper.emitted('back')).toHaveLength(1)
    wrapper.unmount()
  })

  it('opens the result page after album ball detection finds balls', async () => {
    recognize.mockResolvedValue({
      ...TABLE_RESULT,
      balls: [{ label: 'r', classIndex: 0, color: '#f00', score: 0.9, tableX: 0.4, tableY: 0.5 }],
    })
    const wrapper = await mountAlbum()
    await confirmAlbum(wrapper)
    await vi.waitFor(() => {
      expect(wrapper.emitted('result')).toHaveLength(1)
    })

    expect(wrapper.emitted('result')[0][0].result.balls).toHaveLength(1)
    wrapper.unmount()
  })

  it('opens an empty result page when album ball detection finds no balls', async () => {
    recognize.mockResolvedValue(TABLE_RESULT)
    const wrapper = await mountAlbum()
    await confirmAlbum(wrapper)
    await vi.waitFor(() => {
      expect(wrapper.emitted('result')).toHaveLength(1)
    })

    expect(wrapper.emitted('result')[0][0].result.balls).toEqual([])
    wrapper.unmount()
  })

  it('cancels ball detection during the start animation and stays on confirm', async () => {
    recognize.mockImplementation(() => new Promise(() => {}))
    const wrapper = await mountAlbum()
    await waitForConfirmReady(wrapper)
    await wrapper.get('.shutter').trigger('click')
    await flushPromises()
    expect(wrapper.get('.shutter').attributes('data-mode')).toBe('working')
    expect(wrapper.get('.shell').classes()).toContain('detecting')
    expect(wrapper.get('.title').text()).toBe('调整选框')
    expect(wrapper.get('.restore').element.disabled).toBe(true)
    expect(wrapper.get('.rotate').element.disabled).toBe(true)

    await wrapper.get('.back').trigger('click')
    await flushPromises()

    expect(wrapper.get('.shutter').attributes('data-mode')).toBe('confirm')
    expect(wrapper.get('.shutter').attributes('aria-label')).toBe('确认')
    expect(wrapper.emitted('back')).toBeUndefined()
    expect(wrapper.emitted('result')).toBeUndefined()
    expect(cancelDetectWork).toHaveBeenCalled()
    wrapper.unmount()
  })

  it('keeps restore and rotate visible but disabled while ball detection runs', async () => {
    recognize.mockImplementation(() => new Promise(() => {}))
    const wrapper = await mountAlbum()
    await confirmAlbum(wrapper)

    expect(wrapper.get('.shell').classes()).toContain('detecting')
    expect(wrapper.get('.title').text()).toBe('调整选框')
    expect(wrapper.get('.restore').element.disabled).toBe(true)
    expect(wrapper.get('.rotate').element.disabled).toBe(true)
    await wrapper.get('.restore').trigger('click')
    await wrapper.get('.rotate').trigger('click')
    expect(wrapper.get('.shutter').attributes('data-mode')).toBe('working')
    expect(recognize).toHaveBeenCalledTimes(1)
    wrapper.unmount()
  })

  it('cancels ball detection after recognition has started and stays on confirm', async () => {
    recognize.mockImplementation(() => new Promise(() => {}))
    const wrapper = await mountAlbum()
    await confirmAlbum(wrapper)

    await wrapper.get('.back').trigger('click')
    await flushPromises()

    expect(wrapper.get('.shutter').attributes('data-mode')).toBe('confirm')
    expect(wrapper.get('.shutter').attributes('aria-label')).toBe('确认')
    expect(wrapper.emitted('back')).toBeUndefined()
    expect(wrapper.emitted('result')).toBeUndefined()
    expect(cancelDetectWork).toHaveBeenCalled()
    wrapper.unmount()
  })

  it('rotates the photo after ball detection was cancelled', async () => {
    recognize.mockImplementation(() => new Promise(() => {}))
    const wrapper = await mountAlbum()
    await confirmAlbum(wrapper)
    await wrapper.get('.back').trigger('click')
    await flushPromises()

    await wrapper.get('.rotate').trigger('click')
    await flushPromises()
    await vi.waitFor(() => {
      expect(wrapper.get('.overlay').classes()).toContain('editable')
    })

    recognize.mockReset()
    recognize.mockResolvedValue({
      ...TABLE_RESULT,
      imageWidth: 150,
      imageHeight: 200,
    })
    await confirmAlbum(wrapper)
    await vi.waitFor(() => {
      expect(recognize).toHaveBeenCalled()
    })
    const canvas = recognize.mock.calls[0][0]
    expect(canvas.width).toBe(150)
    expect(canvas.height).toBe(200)
    wrapper.unmount()
  })

  it('cancels the finish animation and stays on confirm', async () => {
    recognize.mockResolvedValue(TABLE_RESULT)
    const wrapper = await mountAlbum()
    await confirmAlbum(wrapper)
    await vi.waitFor(() => {
      expect(wrapper.get('.shutter').attributes('data-mode')).toBe('finishing')
    })

    await wrapper.get('.back').trigger('click')
    await flushPromises()

    expect(wrapper.get('.shutter').attributes('data-mode')).toBe('confirm')
    expect(wrapper.emitted('back')).toBeUndefined()
    wrapper.unmount()
  })

  it('cancels the collapse animation and stays on confirm', async () => {
    recognize.mockResolvedValue(TABLE_RESULT)
    const wrapper = await mountAlbum()
    await confirmAlbum(wrapper)
    await vi.waitFor(() => {
      expect(wrapper.get('.shutter').attributes('data-mode')).toBe('collapsing')
    })
    expect(wrapper.get('.shell').classes()).toContain('leaving')
    expect(wrapper.get('.title').text()).toBe('调整选框')
    expect(wrapper.get('.restore').element.disabled).toBe(true)
    expect(wrapper.get('.rotate').element.disabled).toBe(true)

    await wrapper.get('.back').trigger('click')
    await flushPromises()

    expect(wrapper.get('.shutter').attributes('data-mode')).toBe('confirm')
    expect(wrapper.emitted('back')).toBeUndefined()
    wrapper.unmount()
  })

  it('closes the result handoff when finishing is interrupted', async () => {
    recognize.mockResolvedValue(TABLE_RESULT)
    const wrapper = await mountAlbum()
    await confirmAlbum(wrapper)
    await vi.waitFor(() => {
      expect(wrapper.emitted('result')).toHaveLength(1)
    })
    await wrapper.setProps({ handoff: true })

    await wrapper.get('.back').trigger('click')
    await flushPromises()

    expect(wrapper.emitted('cancel')).toHaveLength(1)
    expect(wrapper.get('.shutter').attributes('data-mode')).toBe('confirm')
    wrapper.unmount()
  })

  it('returns from the result handoff to the confirm page', async () => {
    recognize.mockResolvedValue(TABLE_RESULT)
    const wrapper = await mountAlbum()
    await confirmAlbum(wrapper)
    await vi.waitFor(() => {
      expect(wrapper.get('.shutter').attributes('data-mode')).toBe('confirm')
      expect(wrapper.get('.shutter').element.disabled).toBe(false)
    }, { timeout: 2000 })
    await wrapper.setProps({ handoff: true })
    await wrapper.setProps({ handoff: false })
    await flushPromises()

    expect(wrapper.get('.shell').classes()).toContain('snap')
    expect(wrapper.get('.title').text()).toBe('调整选框')
    expect(wrapper.get('.restore').element.disabled).toBe(false)
    expect(wrapper.get('.rotate').element.disabled).toBe(false)
    expect(wrapper.get('.shutter').attributes('data-mode')).toBe('confirm')
    expect(wrapper.get('.shutter').attributes('aria-label')).toBe('确认')
    wrapper.unmount()
  })

  it('ignores a late recognition result after detection was cancelled', async () => {
    let finishRecognize
    recognize.mockImplementation(() => new Promise((resolve) => {
      finishRecognize = resolve
    }))
    const wrapper = await mountAlbum()
    await waitForConfirmReady(wrapper)
    await wrapper.get('.shutter').trigger('click')
    await flushPromises()
    await new Promise((resolve) => setTimeout(resolve, 500))
    await flushPromises()

    await wrapper.get('.back').trigger('click')
    finishRecognize({
      ok: true,
      corners: [[40, 30], [160, 30], [160, 120], [40, 120]],
      balls: [],
      imageWidth: 200,
      imageHeight: 150,
      table: { aspect: 2, ballOnWidth: 0.03, length: 3570, width: 1780 },
    })
    await flushPromises()
    await new Promise((resolve) => setTimeout(resolve, 50))

    expect(wrapper.get('.shutter').attributes('data-mode')).toBe('confirm')
    expect(wrapper.emitted('result')).toBeUndefined()
    wrapper.unmount()
  })

  it('shows a retry button when ball detection throws', async () => {
    recognize.mockRejectedValue(new Error('模型推理失败'))
    const wrapper = await mountAlbum()
    await confirmAlbum(wrapper)
    await vi.waitFor(() => {
      expect(wrapper.find('.notice').exists()).toBe(true)
    })

    expect(wrapper.get('.notice').text()).toBe('识别失败')
    expect(wrapper.get('.shutter').attributes('data-mode')).toBe('retry')
    expect(wrapper.get('.shutter').attributes('aria-label')).toBe('重试')
    expect(wrapper.get('.title').text()).toBe('调整选框')
    expect(wrapper.get('.restore').attributes('aria-label')).toBe('重置')
    expect(wrapper.get('.rotate').attributes('aria-label')).toBe('旋转')
    expect(wrapper.emitted('result')).toBeUndefined()
    wrapper.unmount()
  })

  it('shows the recognition message when ball detection returns a failure', async () => {
    recognize.mockResolvedValue({ ok: false, message: '没有找到台面' })
    const wrapper = await mountAlbum()
    await confirmAlbum(wrapper)
    await vi.waitFor(() => {
      expect(wrapper.find('.notice').exists()).toBe(true)
    })

    expect(wrapper.get('.notice').text()).toBe('没有找到台面')
    expect(wrapper.get('.shutter').attributes('data-mode')).toBe('retry')
    expect(wrapper.get('.shutter').attributes('aria-label')).toBe('重试')
    expect(wrapper.emitted('result')).toBeUndefined()
    wrapper.unmount()
  })

  it('keeps the album photo after a ball detection failure notice disappears', async () => {
    recognize.mockRejectedValue(new Error('模型推理失败'))
    const wrapper = await mountAlbum()
    await confirmAlbum(wrapper)
    await vi.waitFor(() => {
      expect(wrapper.find('.notice').exists()).toBe(true)
    })

    await new Promise((resolve) => setTimeout(resolve, 700))
    await flushPromises()

    expect(wrapper.find('.notice').exists()).toBe(false)
    expect(wrapper.get('.shutter').attributes('data-mode')).toBe('retry')
    expect(wrapper.get('.shutter').attributes('aria-label')).toBe('重试')
    expect(wrapper.get('.title').text()).toBe('调整选框')
    expect(wrapper.find('.restore').exists()).toBe(true)
    expect(wrapper.emitted('back')).toBeUndefined()
    expect(wrapper.emitted('result')).toBeUndefined()
    wrapper.unmount()
  })

  it('runs ball detection again after an album ball detection failure', async () => {
    recognize.mockRejectedValue(new Error('模型推理失败'))
    const wrapper = await mountAlbum()
    await confirmAlbum(wrapper)
    await vi.waitFor(() => {
      expect(wrapper.get('.shutter').attributes('aria-label')).toBe('重试')
    })

    recognize.mockReset()
    recognize.mockImplementation(() => new Promise(() => {}))
    locateTable.mockClear()
    await wrapper.get('.shutter').trigger('click')
    await flushPromises()
    await vi.waitFor(() => {
      expect(recognize).toHaveBeenCalled()
    })

    expect(locateTable).not.toHaveBeenCalled()
    expect(wrapper.get('.shutter').attributes('data-mode')).toBe('working')
    expect(wrapper.emitted('result')).toBeUndefined()
    wrapper.unmount()
  })

  it('opens the confirm page with a full-image box when an album photo has no table', async () => {
    recognize.mockResolvedValue(TABLE_RESULT)
    const wrapper = await mountAlbumMissingTable()

    expect(wrapper.find('.notice').exists()).toBe(false)
    expect(wrapper.get('.shutter').attributes('aria-label')).toBe('确认')
    expect(wrapper.get('.title').text()).toBe('调整选框')
    expect(wrapper.find('.album').exists()).toBe(false)
    expect(wrapper.find('.restore').exists()).toBe(true)
    await confirmAlbum(wrapper)
    await vi.waitFor(() => {
      expect(recognize).toHaveBeenCalled()
    })
    const sides = recognize.mock.calls[0][2]
    expect(sides[0].start).toEqual([0, 0])
    expect(sides[1].start).toEqual([200, 0])
    expect(sides[2].start).toEqual([200, 150])
    expect(sides[3].start).toEqual([0, 150])
    wrapper.unmount()
  })

  it('shows the table detection error when locating an album table throws', async () => {
    locateTable.mockImplementation(() => {
      throw new Error('台面检测失败')
    })
    const wrapper = mount(CaptureView, {
      props: { photo: photoProp() },
      attachTo: document.body,
    })
    await flushPromises()
    await vi.waitFor(() => {
      expect(wrapper.find('.notice').exists()).toBe(true)
    })

    expect(wrapper.get('.notice').text()).toBe('台面检测失败')
    expect(wrapper.get('.shutter').attributes('data-mode')).toBe('retry')
    expect(wrapper.get('.shutter').attributes('aria-label')).toBe('重试')
    wrapper.unmount()
  })

  it('returns an album fallback confirm page to the home page', async () => {
    const wrapper = await mountAlbumMissingTable()
    await wrapper.get('.back').trigger('click')
    expect(wrapper.emitted('back')).toHaveLength(1)
    wrapper.unmount()
  })

  it('ignores a late recognition error after detection was cancelled', async () => {
    let failRecognize
    recognize.mockImplementation(() => new Promise((_, reject) => {
      failRecognize = reject
    }))
    const wrapper = await mountAlbum()
    await confirmAlbum(wrapper)

    await wrapper.get('.back').trigger('click')
    failRecognize(new Error('模型推理失败'))
    await flushPromises()
    await new Promise((resolve) => setTimeout(resolve, 50))

    expect(wrapper.get('.shutter').attributes('data-mode')).toBe('confirm')
    expect(wrapper.find('.notice').exists()).toBe(false)
    expect(wrapper.emitted('result')).toBeUndefined()
    wrapper.unmount()
  })
})

describe('CaptureView camera', () => {
  beforeEach(() => {
    stubBrowser()
    startDetectWorker.mockReset()
    startDetectWorker.mockResolvedValue()
    locateTable.mockReset()
    locateTable.mockReturnValue(TABLE_SIDES)
    recognize.mockReset()
    cancelDetectWork.mockReset()
    openCamera.mockReset()
    openCamera.mockResolvedValue(fakeStream())
    vi.spyOn(console, 'error').mockImplementation(() => {})
  })

  afterEach(() => {
    document.body.innerHTML = ''
    vi.unstubAllGlobals()
    vi.restoreAllMocks()
  })

  it('shows the shutter after the camera stream is ready', async () => {
    const wrapper = await mountCamera()
    expect(wrapper.get('.shutter').attributes('data-mode')).toBe('ready')
    expect(wrapper.get('.album').attributes('aria-label')).toBe('打开')
    expect(wrapper.get('.album').text()).toBe('打开')
    expect(wrapper.find('.title').exists()).toBe(false)
    expect(wrapper.find('video').exists()).toBe(true)
    wrapper.unmount()
  })

  it('emits a photo when an album image is chosen on the camera page', async () => {
    const wrapper = await mountCamera()
    const input = wrapper.get('input[type=file]')
    const file = new File(['sample'], 'table.png', { type: 'image/png' })
    Object.defineProperty(input.element, 'files', { configurable: true, value: [file] })
    await input.trigger('change')
    await flushPromises()
    await vi.waitFor(() => {
      expect(wrapper.emitted('photo')).toHaveLength(1)
    })
    expect(wrapper.emitted('photo')[0][0].url).toBe('blob:sample')
    wrapper.unmount()
  })

  it('returns the live camera to the home page', async () => {
    const wrapper = await mountCamera()
    await wrapper.get('.back').trigger('click')
    expect(wrapper.emitted('back')).toHaveLength(1)
    wrapper.unmount()
  })

  it('shows an error when the camera cannot be opened', async () => {
    openCamera.mockRejectedValue(new Error('无法使用摄像头'))
    const wrapper = mount(CaptureView, { attachTo: document.body })
    await flushPromises()
    await vi.waitFor(() => {
      expect(wrapper.find('.notice').exists()).toBe(true)
    })

    expect(wrapper.get('.notice').text()).toBe('无法使用摄像头')
    expect(wrapper.get('.shutter').attributes('data-mode')).toBe('unavailable')
    wrapper.unmount()
  })

  it('returns a camera table search to the live camera', async () => {
    let finishWorker
    startDetectWorker.mockImplementation(() => new Promise((resolve) => {
      finishWorker = resolve
    }))
    const wrapper = await mountCamera()
    await wrapper.get('.shutter').trigger('click')
    await flushPromises()
    await vi.waitFor(() => {
      expect(wrapper.get('.shutter').attributes('data-mode')).toBe('finding')
      expect(startDetectWorker).toHaveBeenCalled()
    })
    expect(wrapper.find('.title').exists()).toBe(false)
    expect(wrapper.find('.restore').exists()).toBe(false)
    expect(wrapper.find('.rotate').exists()).toBe(false)

    await wrapper.get('.back').trigger('click')
    await flushPromises()
    finishWorker()
    await flushPromises()

    expect(wrapper.get('.shutter').attributes('aria-label')).toBe('拍照')
    expect(wrapper.emitted('back')).toBeUndefined()
    expect(cancelDetectWork).toHaveBeenCalled()
    wrapper.unmount()
  })

  it('finds a table after pressing the camera shutter', async () => {
    const wrapper = await mountCameraConfirm()
    expect(wrapper.get('.shutter').attributes('aria-label')).toBe('确认')
    expect(wrapper.find('.album').exists()).toBe(false)
    expect(wrapper.find('.notice').exists()).toBe(false)
    wrapper.unmount()
  })

  it('does not replay the shutter press animation after rotating a camera photo', async () => {
    const wrapper = await mountCameraConfirm()
    await new Promise((resolve) => setTimeout(resolve, 200))
    expect(wrapper.get('.shutter-core').classes()).not.toContain('is-pressed')

    await wrapper.get('.rotate').trigger('click')
    await flushPromises()
    await vi.waitFor(() => {
      expect(wrapper.get('.overlay').classes()).toContain('editable')
    })

    expect(wrapper.get('.shutter-core').classes()).not.toContain('is-pressed')
    wrapper.unmount()
  })

  it('darkens an icon button while the pointer is down and restores it after leaving', async () => {
    const wrapper = await mountCameraConfirm()
    const restore = wrapper.get('.restore')
    await restore.trigger('pointerdown', { pointerType: 'touch', button: 0 })
    expect(restore.classes()).toContain('pressed')
    await restore.trigger('pointerleave')
    expect(restore.classes()).not.toContain('pressed')
    wrapper.unmount()
  })

  it('opens the confirm page with a full-image box when a camera photo has no table', async () => {
    locateTable.mockReturnValue(null)
    const wrapper = await mountCamera()
    await wrapper.get('.shutter').trigger('click')
    await flushPromises()
    await waitForConfirmReady(wrapper)

    expect(wrapper.find('.notice').exists()).toBe(false)
    expect(wrapper.get('.title').text()).toBe('调整选框')
    await wrapper.get('.back').trigger('click')
    await flushPromises()

    expect(wrapper.get('.shutter').attributes('aria-label')).toBe('拍照')
    expect(wrapper.emitted('back')).toBeUndefined()
    wrapper.unmount()
  })

  it('returns a camera confirm page to the live camera', async () => {
    const wrapper = await mountCameraConfirm()
    await wrapper.get('.back').trigger('click')
    await flushPromises()

    expect(wrapper.get('.shutter').attributes('aria-label')).toBe('拍照')
    expect(wrapper.emitted('back')).toBeUndefined()
    wrapper.unmount()
  })

  it('cancels camera ball detection and stays on confirm', async () => {
    recognize.mockImplementation(() => new Promise(() => {}))
    const wrapper = await mountCameraConfirm()
    await waitForConfirmReady(wrapper)
    await wrapper.get('.shutter').trigger('click')
    await flushPromises()
    await vi.waitFor(() => {
      expect(recognize).toHaveBeenCalled()
    })

    await wrapper.get('.back').trigger('click')
    await flushPromises()

    expect(wrapper.get('.shutter').attributes('data-mode')).toBe('confirm')
    expect(wrapper.emitted('back')).toBeUndefined()
    expect(wrapper.emitted('result')).toBeUndefined()
    expect(cancelDetectWork).toHaveBeenCalled()
    wrapper.unmount()
  })

  it('shows a retry button when camera ball detection throws', async () => {
    recognize.mockRejectedValue(new Error('模型推理失败'))
    const wrapper = await mountCameraConfirm()
    await waitForConfirmReady(wrapper)
    await wrapper.get('.shutter').trigger('click')
    await flushPromises()
    await vi.waitFor(() => {
      expect(wrapper.find('.notice').exists()).toBe(true)
    })

    expect(wrapper.get('.notice').text()).toBe('识别失败')
    expect(wrapper.get('.shutter').attributes('data-mode')).toBe('retry')
    expect(wrapper.get('.shutter').attributes('aria-label')).toBe('重试')
    expect(wrapper.get('.title').text()).toBe('调整选框')
    expect(wrapper.get('.restore').attributes('aria-label')).toBe('重置')
    expect(wrapper.get('.rotate').attributes('aria-label')).toBe('旋转')
    wrapper.unmount()
  })

  it('opens the result page after camera ball detection succeeds', async () => {
    recognize.mockResolvedValue(TABLE_RESULT)
    const wrapper = await mountCameraConfirm()
    await waitForConfirmReady(wrapper)
    await wrapper.get('.shutter').trigger('click')
    await flushPromises()
    await vi.waitFor(() => {
      expect(wrapper.emitted('result')).toHaveLength(1)
    })

    expect(wrapper.emitted('result')[0][0].result.ok).toBe(true)
    wrapper.unmount()
  })
})

async function confirmAlbum(wrapper) {
  await waitForConfirmReady(wrapper)
  await wrapper.get('.shutter').trigger('click')
  await flushPromises()
  await vi.waitFor(() => {
    expect(recognize).toHaveBeenCalled()
  })
}
