import { describe, expect, it } from 'vitest'
import { canTransition, createFlow, STATES } from '../flow/machine.js'
import { deriveView, viewButtons } from '../flow/view.js'

function view(state, flags = {}, context = {}) {
  return deriveView({ ...createFlow(state), ...flags }, { cameraReady: true, ...context })
}

describe('flow view', () => {
  it('keeps every bright button clickable and the back button always available', () => {
    for (const state of STATES) {
      for (const valid of [true, false]) {
        for (const retry of [true, false]) {
          for (const expanded of [true, false]) {
            const flow = { state, valid, retry }
            const result = deriveView(flow, { cameraReady: true, expanded })
            for (const button of viewButtons(result)) {
              expect(button.enabled).toBe(button.look === 'bright')
              if (button.enabled) {
                expect(button.visible).toBe(true)
                expect(button.motion).toBe('none')
              }
            }
            expect(result.back.enabled).toBe(canTransition(flow, 'back'))
            if (state !== 'camera') expect(result.shutter.enabled).toBe(canTransition(flow, 'detect'))
            expect(result.rotate.enabled).toBe(canTransition(flow, 'rotate'))
          }
        }
      }
    }
  })

  it('shows the shutter and album button on the camera', () => {
    const result = view('camera')
    expect(result.image).toBe('live')
    expect(result.shutter).toMatchObject({ enabled: true, mode: 'ready', label: '拍照', icon: null })
    expect(result.album.enabled).toBe(true)
    expect(result.title.visible).toBe(false)
    expect(result.reset.visible).toBe(false)
    expect(result.hint.visible).toBe(false)
  })

  it('still allows picking a photo without a camera', () => {
    const result = view('camera', {}, { cameraReady: false })
    expect(result.shutter).toMatchObject({ enabled: false, look: 'dim', mode: 'unavailable' })
    expect(result.album.enabled).toBe(true)
  })

  it('shows only the still photo while locating', () => {
    const result = view('locating')
    expect(result.image).toBe('still')
    expect(result.title.visible).toBe(false)
    expect(result.reset.visible).toBe(false)
    expect(result.rotate.visible).toBe(false)
    expect(result.quad.visible).toBe(false)
    expect(result.shutter.enabled).toBe(false)
  })

  it('fades controls in together and locks them meanwhile', () => {
    const result = view('entering')
    for (const part of [result.title, result.reset, result.rotate, result.shutter, result.quad]) {
      expect(part).toMatchObject({ visible: true, motion: 'fade-in' })
    }
    expect(result.quad).toMatchObject({ handles: true, editable: false })
    expect(result.shutter.enabled).toBe(false)
    expect(result.reset.enabled).toBe(false)
    expect(result.hint).toMatchObject({ visible: true, enabled: false, motion: 'fade-in' })
  })

  it('enables all controls while adjusting', () => {
    const result = view('adjust')
    expect(result.shutter).toMatchObject({ enabled: true, mode: 'confirm', icon: 'arrow', label: '确认' })
    expect(result.reset.enabled).toBe(true)
    expect(result.rotate.enabled).toBe(true)
    expect(result.quad).toMatchObject({ editable: true, handles: true, invalid: false })
    expect(result.hint.enabled).toBe(true)
  })

  it('marks an invalid quad and blocks confirming', () => {
    const result = view('adjust', { valid: false })
    expect(result.quad.invalid).toBe(true)
    expect(result.shutter).toMatchObject({ enabled: false, look: 'dim', icon: 'arrow' })
    expect(result.reset.enabled).toBe(true)
  })

  it('dims buttons and shows the magnifier while dragging', () => {
    const result = view('dragging')
    for (const button of [result.shutter, result.reset, result.rotate]) {
      expect(button).toMatchObject({ look: 'dim', enabled: false, motion: 'none' })
    }
    expect(result.quad).toMatchObject({ editable: true, handles: false, magnifier: true })
  })

  it('dims buttons immediately while rotating', () => {
    const result = view('rotating')
    for (const button of [result.shutter, result.reset, result.rotate]) {
      expect(button).toMatchObject({ look: 'dim', enabled: false, motion: 'none' })
    }
    expect(result.quad).toMatchObject({ editable: false, handles: false })
  })

  it('shows the retry icon after a failure', () => {
    expect(view('adjust', { retry: true }).shutter).toMatchObject({ enabled: true, mode: 'retry', icon: 'retry', label: '重试' })
  })

  it('fades the title and dims side buttons while detecting', () => {
    const result = view('detecting')
    expect(result.title).toMatchObject({ faded: true, motion: 'fade' })
    expect(result.reset).toMatchObject({ visible: true, look: 'dim', motion: 'fade' })
    expect(result.shutter).toMatchObject({ mode: 'detecting', enabled: false })
    expect(result.quad).toMatchObject({ visible: true, editable: false, handles: false })
    expect(result.hint).toMatchObject({ visible: true, enabled: false, motion: 'fade' })
  })

  it('splits the reveal into expanding and collapsing', () => {
    const expanding = view('revealing')
    expect(expanding.shutter.mode).toBe('expanding')
    expect(expanding.reset.look).toBe('dim')
    expect(expanding.scene).toEqual({ visible: true, interactive: false })
    const collapsing = view('revealing', {}, { expanded: true })
    expect(collapsing.shutter.mode).toBe('collapsing')
    expect(collapsing.reset).toMatchObject({ look: 'gone', motion: 'fade-out' })
  })

  it('leaves only the scene and the back button on the result', () => {
    const result = view('result')
    expect(result.scene).toEqual({ visible: true, interactive: true })
    expect(result.result.visible).toBe(true)
    expect(result.image).toBe('none')
    expect(result.shutter.visible).toBe(false)
    expect(result.title.visible).toBe(false)
    expect(result.back.enabled).toBe(true)
  })
})
