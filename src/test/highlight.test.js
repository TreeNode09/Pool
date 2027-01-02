import { describe, expect, it } from 'vitest'
import { nearestBall } from '../scene/highlight.js'

describe('nearestBall', () => {
  const balls = [
    { x: 100, y: 100, radius: 8 },
    { x: 118, y: 100, radius: 8 },
    { x: 200, y: 200, radius: 8 },
  ]

  it('returns -1 when no ball is near the aim point', () => {
    expect(nearestBall(balls, 160, 160, 28)).toBe(-1)
  })

  it('picks the nearest ball inside the capture range', () => {
    expect(nearestBall(balls, 104, 100, 28)).toBe(0)
    expect(nearestBall(balls, 114, 100, 28)).toBe(1)
  })

  it('still catches a large ball whose edge reaches the aim point', () => {
    expect(nearestBall([{ x: 0, y: 0, radius: 30 }], 36, 0, 28)).toBe(0)
  })
})
