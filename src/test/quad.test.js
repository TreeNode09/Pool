import { describe, expect, it } from 'vitest'
import { clampPoint, isBowtie, isConvexQuad, moveCorner, rotateCornersCCW, settleCorners } from '../ui/quad.js'

const CONVEX = [[40, 30], [160, 30], [160, 120], [40, 120]]
const CONCAVE = [[40, 30], [160, 30], [90, 70], [40, 120]]
const BOWTIE = [[40, 30], [160, 120], [160, 30], [40, 120]]

describe('quad geometry', () => {
  it('accepts a convex quad', () => {
    expect(isConvexQuad(CONVEX)).toBe(true)
    expect(isBowtie(CONVEX)).toBe(false)
  })

  it('marks a concave quad as invalid and leaves it alone', () => {
    expect(isConvexQuad(CONCAVE)).toBe(false)
    expect(isBowtie(CONCAVE)).toBe(false)
    expect(settleCorners(CONCAVE)).toEqual(CONCAVE)
  })

  it('uncrosses a bowtie into a simple quad', () => {
    expect(isBowtie(BOWTIE)).toBe(true)
    const settled = settleCorners(BOWTIE)
    expect(isBowtie(settled)).toBe(false)
    expect(isConvexQuad(settled)).toBe(true)
  })

  it('moves one corner without changing the others or the original', () => {
    const moved = moveCorner(CONVEX, 0, [50, 36])
    expect(moved[0]).toEqual([50, 36])
    expect(moved[1]).toEqual([160, 30])
    expect(CONVEX[0]).toEqual([40, 30])
  })

  it('keeps points inside the image', () => {
    expect(clampPoint([-5, 400], 200, 150)).toEqual([0, 150])
  })

  it('rotates corners counterclockwise with the image', () => {
    expect(rotateCornersCCW(CONVEX, 200)).toEqual([[30, 160], [30, 40], [120, 40], [120, 160]])
  })
})
