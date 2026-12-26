import { describe, expect, it } from 'vitest'
import { fitLongEdge, MAX_PHOTO_LONG_EDGE } from '../render/photo-layout.js'

describe('photo layout', () => {
  it('keeps images whose long edge is within the limit', () => {
    expect(fitLongEdge(200, 150)).toEqual({ width: 200, height: 150 })
    expect(fitLongEdge(MAX_PHOTO_LONG_EDGE, 800)).toEqual({ width: MAX_PHOTO_LONG_EDGE, height: 800 })
  })

  it('scales the long edge down to 2560 and keeps the aspect ratio', () => {
    expect(fitLongEdge(5120, 1280)).toEqual({ width: 2560, height: 640 })
    expect(fitLongEdge(900, 4500)).toEqual({ width: 512, height: 2560 })
  })
})
