import { mount } from '@vue/test-utils'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { locateTable, recognizeBalls, startDetector } from '../runtime/detector.js'
import { createTableScene } from '../scene/table-scene.js'
import App from '../ui/App.vue'
import { openCamera } from '../ui/camera.js'
import { MOTION } from '../ui/motion.js'
import { advance, chooseFile, CORNERS, deferred, fakeScene, fakeStream, RESULT, restoreBrowser, REVEAL_MS, stubBrowser } from './helpers.js'

let progress
vi.mock('../runtime/assets.js', () => ({
  subscribeLoadProgress: (listener) => {
    progress = listener
    listener({ loaded: 5 * 1048576, total: 20 * 1048576 })
    return () => {}
  },
}))
vi.mock('../runtime/detector.js', () => ({ startDetector: vi.fn(), locateTable: vi.fn(), recognizeBalls: vi.fn() }))
vi.mock('../ui/camera.js', () => ({ openCamera: vi.fn(), cameraErrorText: () => '无法使用摄像头' }))
vi.mock('../scene/table-scene.js', () => ({ createTableScene: vi.fn() }))

let wrapper
let stream

async function open() {
  wrapper = mount(App, { attachTo: document.body })
  await advance()
}

async function click(selector) {
  await wrapper.get(selector).trigger('click')
  await advance()
}

const state = () => wrapper.get('.capture').attributes('data-state')

describe('App', () => {
  beforeEach(() => {
    stubBrowser()
    stream = fakeStream()
    startDetector.mockReset().mockResolvedValue()
    locateTable.mockReset().mockResolvedValue(CORNERS)
    recognizeBalls.mockReset().mockResolvedValue(RESULT)
    openCamera.mockReset().mockResolvedValue(stream)
    createTableScene.mockReset().mockReturnValue(fakeScene())
  })

  afterEach(() => {
    wrapper.unmount()
    restoreBrowser()
  })

  it('shows download progress and enables start when ready', async () => {
    const loading = deferred()
    startDetector.mockReturnValue(loading.promise)
    await open()
    expect(wrapper.get('.status').text()).toBe('正在下载 25%')
    expect(wrapper.get('.bytes').text()).toBe('5.0 MB / 20.0 MB')
    expect(wrapper.get('button').element.disabled).toBe(true)
    progress({ loaded: 20 * 1048576, total: 20 * 1048576 })
    await advance()
    expect(wrapper.get('.status').text()).toBe('正在加载')
    loading.resolve()
    await advance()
    expect(wrapper.get('.status').text()).toBe('已就绪')
    expect(wrapper.get('button').element.disabled).toBe(false)
  })

  it('shows a loading failure', async () => {
    startDetector.mockRejectedValue(new Error('模型加载失败'))
    await open()
    expect(wrapper.get('.status').text()).toBe('加载失败')
    expect(wrapper.get('.error').text()).toBe('模型加载失败')
    expect(wrapper.get('button').element.disabled).toBe(true)
  })

  it('walks the whole flow on one capture page', async () => {
    await open()
    await wrapper.get('input[type=checkbox]').setValue(true)
    await click('button')
    expect(state()).toBe('camera')
    const page = wrapper.get('.capture').element

    await chooseFile(wrapper)
    await advance(MOTION.fade)
    expect(state()).toBe('adjust')
    expect(wrapper.get('.capture').element).toBe(page)

    await click('.shutter')
    expect(recognizeBalls.mock.calls[0][2].onTiming).toBeTypeOf('function')
    await advance(MOTION.shrink + MOTION.expand + REVEAL_MS + 10)
    expect(state()).toBe('result')

    await click('.back')
    expect(state()).toBe('adjust')
    await click('.back')
    expect(state()).toBe('camera')
    await click('.back')
    expect(wrapper.find('.home').exists()).toBe(true)
    expect(stream.track.stop).toHaveBeenCalled()
  })
})
