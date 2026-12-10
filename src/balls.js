// 热图找峰，以及 python/net.py 里把峰投到台面再合并的那一段。不包含和标注比对的 _paired。

export const PATCH_SIZE = 32
export const TABLE_ASPECT = 2
export const BALL_ON_WIDTH = 52.5 / 1778
export const SPECULAR_SEPARATION = 0.5

export function tableRectangle(aspect = TABLE_ASPECT) {
  return [[0, 0], [1, 0], [1, aspect], [0, aspect]]
}

export function nearCorners(quadrilateral) {
  const corners = quadrilateral.map((side) => [side.start[0], side.start[1]])
  const lengths = corners.map((start, index) => {
    const end = corners[(index + 1) % 4]
    return Math.hypot(end[0] - start[0], end[1] - start[1])
  })
  const stretch = (pair) => {
    const short = Math.min(lengths[pair[0]], lengths[pair[1]])
    return Math.max(lengths[pair[0]], lengths[pair[1]]) / Math.max(short, 1e-6)
  }
  const pair = stretch([0, 2]) >= stretch([1, 3]) ? [0, 2] : [1, 3]
  const near = lengths[pair[0]] >= lengths[pair[1]] ? pair[0] : pair[1]
  return [0, 1, 2, 3].map((offset) => corners[(near + offset) % 4])
}

export function homography(from, to) {
  const src = normalizePoints(from)
  const dst = normalizePoints(to)
  const rows = []
  const values = []
  for (let index = 0; index < 4; index++) {
    const [x, y] = src.points[index]
    const [u, v] = dst.points[index]
    rows.push([x, y, 1, 0, 0, 0, -u * x, -u * y])
    values.push(u)
    rows.push([0, 0, 0, x, y, 1, -v * x, -v * y])
    values.push(v)
  }
  const solved = solveLinear(rows, values)
  if (!solved) return null
  const normalized = [solved[0], solved[1], solved[2], solved[3], solved[4], solved[5], solved[6], solved[7], 1]
  const dstInverse = invert3(dst.matrix)
  if (!dstInverse) return null
  return multiply3(dstInverse, multiply3(normalized, src.matrix))
}

export function applyHomography(matrix, x, y) {
  const weight = matrix[6] * x + matrix[7] * y + matrix[8]
  return [
    (matrix[0] * x + matrix[1] * y + matrix[2]) / weight,
    (matrix[3] * x + matrix[4] * y + matrix[5]) / weight,
  ]
}

export function windowPeaks(candidate, logits, offset, channels, size, peakScore) {
  const threshold = Math.log(peakScore / (1 - peakScore))
  const plane = size * size
  const base = offset * channels * plane
  const peaks = []
  for (let classIndex = 0; classIndex < channels; classIndex++) {
    const origin = base + classIndex * plane
    for (let y = 0; y < size; y++) {
      for (let x = 0; x < size; x++) {
        const value = logits[origin + y * size + x]
        if (value < threshold || !isLocalMax(logits, origin, x, y, size)) continue
        peaks.push({
          imageX: candidate.origin[0] + (x + 0.5) / size * candidate.side,
          imageY: candidate.origin[1] + (y + 0.5) / size * candidate.side,
          classIndex,
          score: 1 / (1 + Math.exp(-value)),
          diameter: candidate.diameter,
        })
      }
    }
  }
  return peaks
}

export function mergeOnTable(peaks, placed, ball, separation = SPECULAR_SEPARATION) {
  const limit = separation * ball
  const limit2 = limit * limit
  const order = peaks.map((_, index) => index).sort((a, b) => peaks[b].score - peaks[a].score)
  const kept = []
  for (const index of order) {
    const [x, y] = placed[index]
    const close = kept.some((other) => {
      const dx = x - placed[other][0]
      const dy = y - placed[other][1]
      return dx * dx + dy * dy < limit2
    })
    if (!close) kept.push(index)
  }
  return kept
}

function isLocalMax(logits, origin, x, y, size) {
  const center = logits[origin + y * size + x]
  for (let dy = -1; dy <= 1; dy++) {
    const yy = y + dy
    if (yy < 0 || yy >= size) continue
    for (let dx = -1; dx <= 1; dx++) {
      const xx = x + dx
      if (xx < 0 || xx >= size || (dx === 0 && dy === 0)) continue
      if (logits[origin + yy * size + xx] > center) return false
    }
  }
  return true
}

function normalizePoints(points) {
  let cx = 0
  let cy = 0
  for (const [x, y] of points) {
    cx += x
    cy += y
  }
  cx /= points.length
  cy /= points.length
  let dist = 0
  for (const [x, y] of points) dist += Math.hypot(x - cx, y - cy)
  const scale = Math.SQRT2 / Math.max(dist / points.length, 1e-8)
  return {
    points: points.map(([x, y]) => [(x - cx) * scale, (y - cy) * scale]),
    matrix: [scale, 0, -scale * cx, 0, scale, -scale * cy, 0, 0, 1],
  }
}

function solveLinear(matrix, values) {
  const n = values.length
  const rows = matrix.map((row, index) => row.concat(values[index]))
  for (let col = 0; col < n; col++) {
    let pivot = col
    let best = Math.abs(rows[col][col])
    for (let row = col + 1; row < n; row++) {
      const value = Math.abs(rows[row][col])
      if (value > best) {
        best = value
        pivot = row
      }
    }
    if (best < 1e-12) return null
    if (pivot !== col) {
      const swap = rows[col]
      rows[col] = rows[pivot]
      rows[pivot] = swap
    }
    const divisor = rows[col][col]
    for (let k = col; k <= n; k++) rows[col][k] /= divisor
    for (let row = 0; row < n; row++) {
      if (row === col) continue
      const factor = rows[row][col]
      if (factor === 0) continue
      for (let k = col; k <= n; k++) rows[row][k] -= factor * rows[col][k]
    }
  }
  return rows.map((row) => row[n])
}

function multiply3(a, b) {
  const out = new Array(9)
  for (let row = 0; row < 3; row++) {
    for (let col = 0; col < 3; col++) {
      out[row * 3 + col] = a[row * 3] * b[col] + a[row * 3 + 1] * b[3 + col] + a[row * 3 + 2] * b[6 + col]
    }
  }
  return out
}

function invert3(matrix) {
  const [a, b, c, d, e, f, g, h, i] = matrix
  const A = e * i - f * h
  const B = f * g - d * i
  const C = d * h - e * g
  const det = a * A + b * B + c * C
  if (Math.abs(det) < 1e-14) return null
  const inv = 1 / det
  return [
    A * inv, (c * h - b * i) * inv, (b * f - c * e) * inv,
    B * inv, (a * i - c * g) * inv, (c * d - a * f) * inv,
    C * inv, (b * g - a * h) * inv, (a * e - b * d) * inv,
  ]
}
