export function cornersFromSides(sides) {
  return sides.map((side) => [side.start[0], side.start[1]])
}

export function fullImageSides(width, height) {
  return sidesFromCorners([
    [0, 0],
    [width, 0],
    [width, height],
    [0, height],
  ])
}

export function sidesFromCorners(corners, previousSides = []) {
  return corners.map((start, index) => ({
    start: [start[0], start[1]],
    end: [corners[(index + 1) % corners.length][0], corners[(index + 1) % corners.length][1]],
    kind: previousSides[index]?.kind || 'wood',
  }))
}

export function moveCorner(sides, index, point) {
  const corners = cornersFromSides(sides)
  corners[index] = [point[0], point[1]]
  return sidesFromCorners(corners, sides)
}

export function clampPoint(point, width, height) {
  return [
    Math.min(width, Math.max(0, point[0])),
    Math.min(height, Math.max(0, point[1])),
  ]
}

export function rotatePointCCW(point, width) {
  return [point[1], width - point[0]]
}

export function rotateSidesCCW(sides, width) {
  return sidesFromCorners(
    cornersFromSides(sides).map((point) => rotatePointCCW(point, width)),
    sides,
  )
}

export function isBowtie(corners) {
  if (!corners || corners.length !== 4) return false
  return segmentsIntersect(corners[0], corners[1], corners[2], corners[3])
    || segmentsIntersect(corners[1], corners[2], corners[3], corners[0])
}

export function isConvexQuad(corners) {
  if (!corners || corners.length !== 4 || isBowtie(corners)) return false
  let sign = 0
  for (let index = 0; index < 4; index += 1) {
    const cross = orient(corners[index], corners[(index + 1) % 4], corners[(index + 2) % 4])
    if (Math.abs(cross) < 1e-6) return false
    const next = Math.sign(cross)
    if (!sign) sign = next
    else if (sign !== next) return false
  }
  return true
}

export function uncrossCorners(corners) {
  const cx = corners.reduce((sum, point) => sum + point[0], 0) / corners.length
  const cy = corners.reduce((sum, point) => sum + point[1], 0) / corners.length
  return [...corners]
    .map((point) => [point[0], point[1]])
    .sort((a, b) => Math.atan2(a[1] - cy, a[0] - cx) - Math.atan2(b[1] - cy, b[0] - cx))
}

export function settleCorners(corners) {
  const next = isBowtie(corners) ? uncrossCorners(corners) : corners.map((point) => [point[0], point[1]])
  return next
}

function orient(a, b, c) {
  return (b[0] - a[0]) * (c[1] - a[1]) - (b[1] - a[1]) * (c[0] - a[0])
}

function segmentsIntersect(a, b, c, d) {
  const o1 = orient(a, b, c)
  const o2 = orient(a, b, d)
  const o3 = orient(c, d, a)
  const o4 = orient(c, d, b)
  return o1 * o2 < 0 && o3 * o4 < 0
}
