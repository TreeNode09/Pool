import { describe, expect, it } from 'vitest'
import { centerCrop, fitLongEdge, MAX_PHOTO_LONG_EDGE, photoRect } from '../ui/layout.js'

describe('photo layout', () => {
  it('keeps images whose long edge is within the limit', () => {
    expect(fitLongEdge(200, 150)).toEqual({ width: 200, height: 150 })
    expect(fitLongEdge(MAX_PHOTO_LONG_EDGE, 800)).toEqual({ width: MAX_PHOTO_LONG_EDGE, height: 800 })
  })

  it('scales the long edge down to 2560 and keeps the aspect ratio', () => {
    expect(fitLongEdge(5120, 1280)).toEqual({ width: 2560, height: 640 })
    expect(fitLongEdge(900, 4500)).toEqual({ width: 512, height: 2560 })
  })

  it('leaves 18px around a fitted photo', () => {
    expect(photoRect(300, 400, 336, 436)).toEqual({ x: 18, y: 18, width: 300, height: 400 })
  })

  it('crops the camera frame to 3:4', () => {
    expect(centerCrop(720, 1080)).toEqual({ sx: 0, sy: 60, sw: 720, sh: 960 })
    expect(centerCrop(1000, 800)).toEqual({ sx: 200, sy: 0, sw: 600, sh: 800 })
  })
})
