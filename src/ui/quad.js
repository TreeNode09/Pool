// 检测框编辑用到的几何规则。检测框是四个角点 [[x, y], ...]。

export function cloneCorners(corners) {
  return corners.map(([x, y]) => [x, y])
}

export function moveCorner(corners, index, point) {
  const next = cloneCorners(corners)
  next[index] = [point[0], point[1]]
  return next
}

export function clampPoint(point, width, height) {
  return [
    Math.min(width, Math.max(0, point[0])),
    Math.min(height, Math.max(0, point[1])),
  ]
}

// width 是旋转前的图像宽度。
export function rotateCornersCCW(corners, width) {
  return corners.map(([x, y]) => [y, width - x])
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

// 松手时把 8 字形纠正成不交叉的四边形。
export function settleCorners(corners) {
  const next = cloneCorners(corners)
  if (!isBowtie(next)) return next
  const cx = next.reduce((sum, point) => sum + point[0], 0) / 4
  const cy = next.reduce((sum, point) => sum + point[1], 0) / 4
  return next.sort((a, b) => Math.atan2(a[1] - cy, a[0] - cx) - Math.atan2(b[1] - cy, b[0] - cx))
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
