import { mount } from '@vue/test-utils'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { locateTable, recognizeBalls } from '../runtime/detector.js'
import { createTableScene } from '../scene/table-scene.js'
import { openCamera } from '../ui/camera.js'
import CapturePage from '../ui/CapturePage.vue'
import { photoRect } from '../ui/layout.js'
import { MOTION } from '../ui/motion.js'
import { useFlow } from '../ui/use-flow.js'
import {
  advance, browser, chooseFile, CORNERS, deferred, fakeScene, fakeStream, pointAt, RESULT, restoreBrowser, REVEAL_MS, stubBrowser,
} from './helpers.js'

vi.mock('../runtime/detector.js', () => ({ locateTable: vi.fn(), recognizeBalls: vi.fn() }))
vi.mock('../ui/camera.js', () => ({ openCamera: vi.fn(), cameraErrorText: () => '无法使用摄像头' }))
vi.mock('../scene/table-scene.js', () => ({ createTableScene: vi.fn() }))

let wrapper
let store
let stream
let scene

async function open(props = {}) {
  store = useFlow('camera')
  wrapper = mount(CapturePage, { props: { store, ...props }, attachTo: document.body })
  await advance()
  return wrapper
}

const state = () => store.flow.value.state
const shutter = () => wrapper.get('.shutter')
const disabled = (selector) => wrapper.get(selector).element.disabled
const has = (selector) => wrapper.find(selector).exists()
const shown = (selector) => wrapper.get(selector).element.style.display !== 'none'
const click = async (selector) => {
  await wrapper.get(selector).trigger('click')
  await advance()
}
const pointer = (type, at) => wrapper.get('.quad').trigger(type, at)

async function shoot() {
  await click('.shutter')
  await advance(50)
}

async function toAdjust(source = 'album') {
  await open()
  if (source === 'album') await chooseFile(wrapper)
  else await shoot()
  await advance(MOTION.fade)
  expect(state()).toBe('adjust')
}

async function drag([x, y], dx, dy) {
  await pointer('pointerdown', pointAt(x, y))
  await pointer('pointermove', pointAt(x, y, dx, dy))
  await pointer('pointerup', pointAt(x, y, dx, dy))
}

async function toResult() {
  await click('.shutter')
  await advance(MOTION.shrink + MOTION.expand + REVEAL_MS + 10)
  expect(state()).toBe('result')
}

const usedCorners = () => recognizeBalls.mock.calls.at(-1)[1]

beforeEach(() => {
  stubBrowser()
  stream = fakeStream()
  scene = fakeScene()
  openCamera.mockReset().mockResolvedValue(stream)
  locateTable.mockReset().mockResolvedValue(CORNERS)
  recognizeBalls.mockReset().mockResolvedValue(RESULT)
  createTableScene.mockReset().mockReturnValue(scene)
})

afterEach(() => {
  wrapper?.unmount()
  wrapper = null
  restoreBrowser()
})

describe('camera', () => {
  it('shows the shutter and album button once the camera is ready', async () => {
    await open()
    expect(shutter().attributes()).toMatchObject({ 'data-mode': 'ready', 'aria-label': '拍照' })
    expect(wrapper.get('.album').text()).toBe('打开')
    expect(has('.album svg')).toBe(true)
    expect(has('.title')).toBe(false)
    expect(shown('video')).toBe(true)
  })

  it('goes home from the camera', async () => {
    await open()
    await click('.back')
    expect(state()).toBe('home')
  })

  it('explains a missing camera and still accepts a photo', async () => {
    openCamera.mockRejectedValue(new Error('no'))
    await open()
    expect(wrapper.get('.notice').text()).toBe('无法使用摄像头')
    expect(shutter().attributes('data-mode')).toBe('unavailable')
    expect(disabled('.shutter')).toBe(true)
    await chooseFile(wrapper)
    await advance(MOTION.fade)
    expect(state()).toBe('adjust')
    await click('.back')
    expect(state()).toBe('camera')
    expect(wrapper.get('.notice').text()).toBe('无法使用摄像头')
  })

  it('closes the camera in the background and reopens it', async () => {
    await open()
    window.dispatchEvent(new Event('pagehide'))
    await advance()
    expect(stream.track.stop).toHaveBeenCalled()
    expect(disabled('.shutter')).toBe(true)
    window.dispatchEvent(new Event('pageshow'))
    await advance()
    expect(openCamera).toHaveBeenCalledTimes(2)
    expect(disabled('.shutter')).toBe(false)
  })

  it('reports an unreadable photo briefly', async () => {
    browser.imageFails = true
    await open()
    await chooseFile(wrapper)
    expect(wrapper.get('.notice').text()).toBe('无法读取图片')
    expect(disabled('.album')).toBe(false)
    await advance(MOTION.notice)
    expect(has('.notice')).toBe(false)
  })
})

describe.each(['camera', 'album'])('entering from %s', (source) => {
  const enter = () => (source === 'album' ? chooseFile(wrapper) : shoot())

  it('flashes only for a camera shot', async () => {
    locateTable.mockReturnValue(new Promise(() => {}))
    await open()
    await enter()
    expect(has('.flash')).toBe(source === 'camera')
    expect(browser.animations.length).toBe(source === 'camera' ? 1 : 0)
    const [canvas] = locateTable.mock.calls[0]
    expect([canvas.width, canvas.height]).toEqual(source === 'camera' ? [720, 960] : [200, 150])
  })

  it('shows only the still photo while locating', async () => {
    locateTable.mockReturnValue(new Promise(() => {}))
    await open()
    await enter()
    expect(state()).toBe('locating')
    expect(shown('.still')).toBe(true)
    expect(shown('.quad')).toBe(false)
    for (const selector of ['.title', '.reset', '.rotate', '.album']) expect(has(selector)).toBe(false)
    expect(disabled('.shutter')).toBe(true)
  })

  it('locks controls until the fade-in ends', async () => {
    await open()
    await enter()
    expect(state()).toBe('entering')
    for (const selector of ['.shutter', '.reset', '.rotate']) expect(disabled(selector)).toBe(true)
    expect(wrapper.get('.quad').classes()).not.toContain('editable')
    expect(wrapper.get('.title').text()).toBe('调整选框')
    expect(wrapper.get('.shutter-arrow').attributes('data-motion')).toBe('fade-in')
    expect(wrapper.get('.shutter-retry').attributes('data-motion')).toBe('none')
    expect(wrapper.get('.shutter-retry').classes()).not.toContain('shown')
    expect(wrapper.get('.hint').element.disabled).toBe(true)
    await advance(MOTION.fade)
    for (const selector of ['.shutter', '.reset', '.rotate']) expect(disabled(selector)).toBe(false)
    expect(wrapper.get('.quad').classes()).toContain('editable')
    expect(shutter().attributes('aria-label')).toBe('确认')
  })

  it('cancels locating and ignores a late result', async () => {
    const late = deferred()
    locateTable.mockReturnValue(late.promise)
    await open()
    await enter()
    await click('.back')
    expect(locateTable.mock.calls[0][1].signal.aborted).toBe(true)
    late.resolve(CORNERS)
    await advance(MOTION.fade)
    expect(state()).toBe('camera')
    expect(has('.title')).toBe(false)
  })

  it('returns to the camera with a brief notice when locating fails', async () => {
    locateTable.mockRejectedValue(new Error('台面检测失败'))
    await open()
    await enter()
    expect(state()).toBe('camera')
    expect(wrapper.get('.notice').text()).toBe('台面检测失败')
    expect(disabled('.shutter')).toBe(false)
    await advance(MOTION.notice)
    expect(has('.notice')).toBe(false)
  })

  it('returns from adjusting to the camera', async () => {
    await toAdjust(source)
    await click('.back')
    expect(state()).toBe('camera')
    expect(shutter().attributes('aria-label')).toBe('拍照')
    expect(disabled('.shutter')).toBe(false)
  })

  it('reaches the result and comes back to adjusting', async () => {
    await toAdjust(source)
    await toResult()
    expect(createTableScene.mock.calls[0][1]).toBe(RESULT)
    expect(has('.result-overlay')).toBe(true)
    expect(wrapper.get('.result-title').text()).toBe('球桌')
    expect(wrapper.findAll('.back')).toHaveLength(1)
    await click('.back')
    expect(state()).toBe('adjust')
    expect(scene.dispose).toHaveBeenCalled()
    expect(has('.result-overlay')).toBe(false)
  })
})

describe('adjusting', () => {
  it('scales down an oversized album photo', async () => {
    Object.assign(browser, { imageWidth: 5120, imageHeight: 1280 })
    await open()
    await chooseFile(wrapper)
    const [canvas] = locateTable.mock.calls[0]
    expect([canvas.width, canvas.height]).toEqual([2560, 640])
  })

  it('explains how to align the detection box', async () => {
    await toAdjust()
    expect(wrapper.find('.hint-tip').exists()).toBe(false)
    await click('.hint')
    expect(wrapper.get('.hint-tip').text()).toBe('请尽量将框线对齐木边与台呢交界线')
    await click('.hint')
    expect(wrapper.find('.hint-tip').exists()).toBe(false)
  })

  it('does not repaint the quad while idle', async () => {
    await toAdjust()
    const before = browser.paints
    await advance(2000)
    expect(browser.paints).toBe(before)
  })

  it('disables buttons while a handle is held', async () => {
    await toAdjust()
    await pointer('pointerdown', pointAt(40, 30))
    for (const selector of ['.shutter', '.reset', '.rotate']) {
      expect(wrapper.get(selector).attributes('data-look')).toBe('dim')
      expect(disabled(selector)).toBe(true)
    }
    await pointer('pointerup', pointAt(40, 30))
    for (const selector of ['.shutter', '.reset', '.rotate']) expect(disabled(selector)).toBe(false)
  })

  it('drags relative to the grab point and shows the magnifier', async () => {
    await toAdjust()
    await pointer('pointerdown', pointAt(40, 30, 5, 5))
    expect(shown('.magnifier')).toBe(false)
    await pointer('pointermove', pointAt(40, 30, 21, 17))
    expect(shown('.magnifier')).toBe(true)
    await pointer('pointerup', pointAt(40, 30, 21, 17))
    expect(shown('.magnifier')).toBe(false)
    await click('.shutter')
    const scale = photoRect(200, 150, 320, 420).width / 200
    expect(usedCorners()[0][0]).toBeCloseTo(40 + 16 / scale)
    expect(usedCorners()[0][1]).toBeCloseTo(30 + 12 / scale)
  })

  it('blocks a concave quad and recovers with reset', async () => {
    await toAdjust()
    await drag([160, 30], -100, 64)
    expect(disabled('.shutter')).toBe(true)
    expect(wrapper.get('.shutter-arrow').classes()).toContain('shown')
    await click('.reset')
    expect(disabled('.shutter')).toBe(false)
    await click('.shutter')
    expect(usedCorners()).toEqual(CORNERS)
    expect(locateTable).toHaveBeenCalledTimes(1)
  })

  it('uncrosses a bowtie on release', async () => {
    locateTable.mockResolvedValue([[40, 30], [160, 30], [100, 120], [40, 120]])
    await toAdjust()
    const scale = photoRect(200, 150, 320, 420).width / 200
    await pointer('pointerdown', pointAt(160, 30))
    await pointer('pointermove', pointAt(160, 30, -80 * scale, 110 * scale))
    expect(store.flow.value.valid).toBe(false)
    await pointer('pointerup', pointAt(160, 30, -80 * scale, 110 * scale))
    expect(store.flow.value.valid).toBe(true)
    expect(disabled('.shutter')).toBe(false)
  })

  it('rotates the photo and corners counterclockwise', async () => {
    await toAdjust()
    await click('.rotate')
    expect(state()).toBe('rotating')
    expect(wrapper.get('.reset').attributes()).toMatchObject({ 'data-look': 'dim', 'data-motion': 'none' })
    await advance(MOTION.rotate)
    expect(state()).toBe('adjust')
    expect(browser.animations.at(-1).cancelled).toBe(true)
    await drag([30, 160], 0, 0)
    await click('.reset')
    await click('.shutter')
    const [canvas, corners] = recognizeBalls.mock.calls[0]
    expect([canvas.width, canvas.height]).toEqual([150, 200])
    expect(corners).toEqual([[30, 160], [30, 40], [120, 40], [120, 160]])
  })

  it('interrupts a rotation with back', async () => {
    await toAdjust()
    await click('.rotate')
    await click('.back')
    expect(browser.animations.at(-1).cancelled).toBe(true)
    await advance(MOTION.rotate)
    expect(state()).toBe('camera')
  })

  it('does not replay the shutter press after rotating', async () => {
    await toAdjust('camera')
    await click('.rotate')
    await advance(MOTION.rotate)
    expect(browser.animations.filter((item) => item.target.classList.contains('shutter-core'))).toHaveLength(1)
  })

  it('darkens a pressed button until the pointer leaves', async () => {
    await toAdjust()
    const reset = wrapper.get('.reset')
    await reset.trigger('pointerdown', { pointerType: 'touch', button: 0 })
    expect(reset.classes()).toContain('pressed')
    await reset.trigger('pointerleave')
    expect(reset.classes()).not.toContain('pressed')
  })
})

describe('detecting', () => {
  it('fades the title and dims side buttons', async () => {
    recognizeBalls.mockReturnValue(new Promise(() => {}))
    await toAdjust()
    await click('.shutter')
    expect(shutter().attributes('data-mode')).toBe('detecting')
    expect(wrapper.get('.title').classes()).toContain('faded')
    expect(wrapper.get('.hint').classes()).toContain('faded')
    expect(wrapper.get('.reset').attributes()).toMatchObject({ 'data-look': 'dim', 'data-motion': 'fade' })
    expect(disabled('.rotate')).toBe(true)
  })

  it.each([0, MOTION.shrink + 100])('cancels detection after %ims', async (elapsed) => {
    const late = deferred()
    recognizeBalls.mockReturnValue(late.promise)
    await toAdjust()
    await click('.shutter')
    await advance(elapsed)
    await click('.back')
    expect(recognizeBalls.mock.calls[0][2].signal.aborted).toBe(true)
    expect(browser.animations.every((item) => item.cancelled)).toBe(true)
    expect(wrapper.get('.reset').attributes()).toMatchObject({ 'data-look': 'bright', 'data-motion': 'none' })
    late.resolve(RESULT)
    await advance(MOTION.shrink)
    expect(state()).toBe('adjust')
    expect(createTableScene).not.toHaveBeenCalled()

    await click('.rotate')
    await advance(MOTION.rotate)
    expect(wrapper.get('.still').element.width).toBe(150)
  })

  it('ignores a late error after cancelling', async () => {
    const late = deferred()
    recognizeBalls.mockReturnValue(late.promise)
    await toAdjust()
    await click('.shutter')
    await advance(MOTION.shrink)
    await click('.back')
    late.reject(new Error('late'))
    await advance()
    expect(has('.notice')).toBe(false)
    expect(shutter().attributes('data-mode')).toBe('confirm')
  })

  it.each([
    [() => Promise.reject(new Error('boom')), '识别失败'],
    [() => Promise.resolve({ ok: false, message: '没有找到台面' }), '没有找到台面'],
  ])('offers a retry after a failure (%#)', async (fail, text) => {
    recognizeBalls.mockImplementationOnce(fail)
    await toAdjust()
    await click('.shutter')
    await advance(MOTION.shrink)
    expect(wrapper.get('.notice').text()).toBe(text)
    expect(shutter().attributes('aria-label')).toBe('重试')
    await advance(MOTION.notice)
    expect(has('.notice')).toBe(false)
    await drag([40, 30], 10, 10)
    await click('.rotate')
    await advance(MOTION.rotate)
    expect(shutter().attributes('data-mode')).toBe('retry')
    await toResult()
    expect(locateTable).toHaveBeenCalledTimes(1)
  })

  it('waits for the scene before revealing', async () => {
    await toAdjust()
    createTableScene.mockImplementation(() => {
      expect(state()).toBe('detecting')
      return scene
    })
    await toResult()
    expect(createTableScene).toHaveBeenCalledTimes(1)
  })

  it.each([
    [50, 'expanding', 'dim'],
    [MOTION.expand + 100, 'collapsing', 'gone'],
  ])('cancels the reveal after %ims', async (elapsed, mode, look) => {
    await toAdjust()
    await click('.shutter')
    await advance(MOTION.shrink + elapsed)
    expect(shutter().attributes('data-mode')).toBe(mode)
    expect(wrapper.get('.reset').attributes('data-look')).toBe(look)
    await click('.back')
    expect(scene.dispose).toHaveBeenCalled()
    await advance(REVEAL_MS)
    expect(state()).toBe('adjust')
    expect(disabled('.shutter')).toBe(false)
  })

  it('keeps edited corners after returning from the result', async () => {
    await toAdjust()
    await drag([40, 30], 16, 12)
    await toResult()
    const edited = usedCorners()
    await click('.back')
    expect(wrapper.get('.shot').element.style.opacity).toBe('1')
    await click('.shutter')
    expect(usedCorners()).toEqual(edited)
  })

  it('shows a message when the scene cannot be built', async () => {
    createTableScene.mockImplementation(() => { throw new Error('webgl') })
    await toAdjust()
    await click('.shutter')
    await advance(MOTION.shrink + MOTION.expand + MOTION.collapse + 10)
    expect(state()).toBe('result')
    expect(wrapper.get('.scene-error').text()).toBe('无法显示球桌')
  })

  it('switches view, pan, and fullscreen on the result', async () => {
    await toAdjust()
    await click('.shutter')
    await advance(MOTION.shrink + MOTION.expand + REVEAL_MS - MOTION.fade + MOTION.resultFadeDelay)
    expect(state()).toBe('revealing')
    expect(wrapper.get('.result-title').attributes('data-motion')).toBe('fade-in')
    expect(wrapper.get('.result-title').classes()).not.toContain('faded')
    expect(wrapper.get('.result-view').element.disabled).toBe(true)
    expect(wrapper.get('.result-view').attributes('data-look')).toBe('bright')
    expect(wrapper.get('.result-pan').element.disabled).toBe(true)
    expect(wrapper.get('.result-pan').attributes('data-look')).toBe('bright')
    expect(wrapper.get('.share').element.disabled).toBe(true)
    expect(wrapper.get('.result-full').element.disabled).toBe(true)
    expect(wrapper.get('.result-full').classes()).not.toContain('dim')
    await advance(MOTION.fade + 10)
    expect(state()).toBe('result')
    expect(wrapper.get('.result-view').element.disabled).toBe(false)
    expect(wrapper.get('.share').element.disabled).toBe(false)
    expect(wrapper.get('.result-full').element.disabled).toBe(false)
    expect(wrapper.get('.result-view').text()).toBe('斜俯视')
    expect(wrapper.get('.result-pan').html()).toContain('M14.2227 37.471')
    expect(wrapper.find('.result-lock').exists()).toBe(false)
    expect(wrapper.get('.share').attributes('aria-label')).toBe('分享')
    expect(wrapper.get('.result-full').text()).toBe('')
    await click('.result-view')
    expect(scene.cycleView).toHaveBeenCalled()
    expect(wrapper.get('.result-view').text()).toBe('正俯视')
    await click('.result-pan')
    expect(scene.setPan).toHaveBeenCalledWith(true)
    expect(wrapper.find('.result-view').exists()).toBe(false)
    expect(wrapper.get('.result-pan').classes()).toContain('accent')
    expect(wrapper.get('.result-pan').html()).toContain('M34 41C28.1693')
    expect(wrapper.get('.result-lock').element.disabled).toBe(true)
    expect(wrapper.get('.result-lock').text()).toBe('锁定')
    expect(wrapper.get('.result-full').element.disabled).toBe(true)
    await click('.result-full')
    expect(wrapper.get('.result-title').text()).toBe('球桌')
    await click('.result-pan')
    expect(wrapper.find('.result-view').exists()).toBe(true)
    await click('.result-full')
    expect(wrapper.find('.result-title').exists()).toBe(false)
    expect(wrapper.find('.share').exists()).toBe(false)
    expect(wrapper.get('.exit-full').attributes('aria-label')).toBe('退出全屏')
    expect(wrapper.get('.exit-full').text()).toBe('')
    await click('.exit-full')
    expect(wrapper.get('.result-title').text()).toBe('球桌')
    expect(wrapper.get('.result-title').attributes('data-motion')).toBe('none')
    expect(wrapper.get('.result-bar').attributes('data-motion')).toBe('none')
  })

  it('locks the highlighted ball and shows the locked view', async () => {
    createTableScene.mockImplementation((_container, _result, _layout, notify) => {
      scene.notify = notify
      return scene
    })
    scene.cycleView.mockReset().mockReturnValue('oblique')
    await toAdjust()
    await toResult()
    await click('.result-pan')
    scene.notify({ highlight: 0 })
    await advance()
    expect(wrapper.get('.result-lock').element.disabled).toBe(false)
    await click('.result-lock')
    expect(scene.lockBall).toHaveBeenCalled()
    expect(wrapper.get('.result-view').text()).toBe('锁定')
    expect(wrapper.get('.result-view').classes()).toContain('accent')
    expect(wrapper.get('.result-pan').classes()).not.toContain('accent')
    expect(wrapper.find('.result-lock').exists()).toBe(false)
    expect(wrapper.get('.result-view').element.disabled).toBe(false)
    await click('.result-view')
    expect(wrapper.get('.result-view').text()).toBe('斜俯视')
  })

  it('shows timing only in debug mode', async () => {
    recognizeBalls.mockImplementation(async (_canvas, _corners, { onTiming }) => {
      onTiming?.([{ label: '读图', elapsed: 12, step: 12 }])
      return RESULT
    })
    await open({ debug: true })
    await chooseFile(wrapper)
    await advance(MOTION.fade)
    await click('.shutter')
    expect(wrapper.get('.timing').text()).toContain('读图 12.0ms')
  })
})
