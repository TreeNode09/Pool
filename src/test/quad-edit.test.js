import { describe, expect, it } from 'vitest'
import {
  isBowtie,
  isConvexQuad,
  moveCorner,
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
})
