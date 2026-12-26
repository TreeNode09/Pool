import { describe, expect, it } from 'vitest'
import {
  fullImageSides,
  isBowtie,
  isConvexQuad,
  moveCorner,
  rotateSidesCCW,
  settleCorners,
  sidesFromCorners,
} from '../detect/quad-edit.js'

const CONVEX = [[40, 30], [160, 30], [160, 120], [40, 120]]
const CONCAVE = [[40, 30], [160, 30], [90, 70], [40, 120]]
const BOWTIE = [[40, 30], [160, 120], [160, 30], [40, 120]]

describe('quad edit geometry', () => {
  it('accepts a convex table quad', () => {
    expect(isConvexQuad(CONVEX)).toBe(true)
    expect(isBowtie(CONVEX)).toBe(false)
  })

  it('marks a concave quad as invalid', () => {
    expect(isConvexQuad(CONCAVE)).toBe(false)
    expect(isBowtie(CONCAVE)).toBe(false)
  })

  it('uncrosses a bowtie into a simple quad', () => {
    expect(isBowtie(BOWTIE)).toBe(true)
    const settled = settleCorners(BOWTIE)
    expect(isBowtie(settled)).toBe(false)
    expect(isConvexQuad(settled)).toBe(true)
  })

  it('moves one corner without changing the others', () => {
    const sides = sidesFromCorners(CONVEX)
    const moved = moveCorner(sides, 0, [50, 36])
    expect(moved[0].start).toEqual([50, 36])
    expect(moved[3].end).toEqual([50, 36])
    expect(moved[1].start).toEqual([160, 30])
  })

  it('builds a fallback quad that covers the whole image', () => {
    const sides = fullImageSides(200, 150)
    expect(sides.map((side) => side.start)).toEqual([[0, 0], [200, 0], [200, 150], [0, 150]])
    expect(isConvexQuad(sides.map((side) => side.start))).toBe(true)
  })

  it('rotates table corners counterclockwise with the image', () => {
    const sides = rotateSidesCCW(sidesFromCorners(CONVEX), 200)
    expect(sides.map((side) => side.start)).toEqual([[30, 160], [30, 40], [120, 40], [120, 160]])
  })
})
