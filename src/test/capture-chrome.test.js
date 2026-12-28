import { describe, expect, it } from 'vitest'
import { chromeButtons, deriveCaptureChrome } from '../capture-chrome.js'

function chrome(overrides = {}) {
  return deriveCaptureChrome({
    phase: 'live',
    dragging: false,
    rotating: false,
    entering: false,
    boxInvalid: false,
    handoff: false,
    ready: true,
    cameraError: false,
    photo: false,
    hasTable: false,
    picking: false,
    ...overrides,
  })
}

function expectBrightIffClickable(result) {
  for (const button of chromeButtons(result)) {
    expect(button.enabled).toBe(button.bright)
    if (button.enabled) {
      expect(button.visible).toBe(true)
      expect(button.motion).toBe('none')
    }
    if (button.visible && button.bright) {
      expect(button.enabled).toBe(true)
    }
  }
}

describe('deriveCaptureChrome', () => {
  it('keeps bright controls clickable on the live camera', () => {
    const result = chrome()
    expect(result.shutter.enabled).toBe(true)
    expect(result.album.enabled).toBe(true)
    expect(result.title.visible).toBe(false)
    expect(result.restore.visible).toBe(false)
    expectBrightIffClickable(result)
  })

  it('hides confirm chrome while the table is being found', () => {
    const result = chrome({ phase: 'finding', photo: true, ready: true })
    expect(result.title.visible).toBe(false)
    expect(result.restore.visible).toBe(false)
    expect(result.rotate.visible).toBe(false)
    expect(result.overlay.visible).toBe(false)
    expect(result.shutter.enabled).toBe(false)
    expect(result.shutter.bright).toBe(false)
    expectBrightIffClickable(result)
  })

  it('shows confirm chrome during fade-in but keeps every control unclickable', () => {
    const result = chrome({
      phase: 'review',
      photo: true,
      hasTable: true,
      entering: true,
    })
    expect(result.title.visible).toBe(true)
    expect(result.restore.visible).toBe(true)
    expect(result.rotate.visible).toBe(true)
    expect(result.overlay.visible).toBe(true)
    expect(result.overlay.handlesVisible).toBe(true)
    expect(result.overlay.editable).toBe(false)
    expect(result.shutter.enabled).toBe(false)
    expect(result.restore.enabled).toBe(false)
    expect(result.rotate.enabled).toBe(false)
    expect(result.shell.entering).toBe(true)
    expectBrightIffClickable(result)
  })

  it('enables bright confirm controls after fade-in', () => {
    const result = chrome({ phase: 'review', photo: true, hasTable: true })
    expect(result.shutter.enabled).toBe(true)
    expect(result.restore.enabled).toBe(true)
    expect(result.rotate.enabled).toBe(true)
    expect(result.overlay.editable).toBe(true)
    expect(result.overlay.handlesVisible).toBe(true)
    expectBrightIffClickable(result)
  })

  it('disables confirm when the table quad is invalid', () => {
    const result = chrome({
      phase: 'review',
      photo: true,
      hasTable: true,
      boxInvalid: true,
    })
    expect(result.shutter.enabled).toBe(false)
    expect(result.shutter.bright).toBe(false)
    expect(result.restore.enabled).toBe(true)
    expectBrightIffClickable(result)
  })

  it('dims shutter, restore, and rotate while a handle is dragged', () => {
    const result = chrome({
      phase: 'review',
      photo: true,
      hasTable: true,
      dragging: true,
    })
    expect(result.shutter.enabled).toBe(false)
    expect(result.restore.enabled).toBe(false)
    expect(result.rotate.enabled).toBe(false)
    expect(result.overlay.editable).toBe(true)
    expect(result.overlay.handlesVisible).toBe(false)
    expectBrightIffClickable(result)
  })

  it('snap-disables confirm controls while rotating', () => {
    const result = chrome({
      phase: 'review',
      photo: true,
      hasTable: true,
      rotating: true,
    })
    expect(result.shutter.enabled).toBe(false)
    expect(result.restore.enabled).toBe(false)
    expect(result.rotate.enabled).toBe(false)
    expect(result.overlay.editable).toBe(false)
    expect(result.overlay.handlesVisible).toBe(false)
    expectBrightIffClickable(result)
  })

  it('keeps restore and rotate visible but dim while ball detection runs', () => {
    const result = chrome({ phase: 'working', photo: true, hasTable: true })
    expect(result.restore.visible).toBe(true)
    expect(result.rotate.visible).toBe(true)
    expect(result.restore.enabled).toBe(false)
    expect(result.rotate.enabled).toBe(false)
    expect(result.shutter.enabled).toBe(false)
    expect(result.shell.detecting).toBe(true)
    expectBrightIffClickable(result)
  })

  it('enables retry chrome after a ball detection failure', () => {
    const result = chrome({ phase: 'failed', photo: true, hasTable: true })
    expect(result.shutter.enabled).toBe(true)
    expect(result.restore.enabled).toBe(true)
    expect(result.title.visible).toBe(true)
    expectBrightIffClickable(result)
  })

  it('enables retry without confirm chrome when table detection fails', () => {
    const result = chrome({ phase: 'failed', photo: true, hasTable: false })
    expect(result.shutter.enabled).toBe(true)
    expect(result.title.visible).toBe(false)
    expect(result.restore.visible).toBe(false)
    expectBrightIffClickable(result)
  })

  it('locks confirm chrome during the result handoff', () => {
    const result = chrome({
      phase: 'review',
      photo: true,
      hasTable: true,
      handoff: true,
    })
    expect(result.shutter.enabled).toBe(false)
    expect(result.restore.enabled).toBe(false)
    expect(result.overlay.editable).toBe(false)
    expectBrightIffClickable(result)
  })
})
