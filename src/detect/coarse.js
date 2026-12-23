// 从 coarse.py 移植的粗检测。只在拍照后跑。直径按点现算，不铺整幅浮点图。
import { detectTable } from './table.js'
import { PATCH_SIZE } from './balls.js'

const BALL_DIAMETER_RATIO = 1 / 40

const SPECULAR_KERNEL = 0.45
const SPECULAR_GAP = 90
const SPECULAR_OFFSET = 0.34
const SPECULAR_SEPARATION = 0.5
const BODY_ABOVE = 40
const CLOTH_WINDOW = 2
const CLOTH_STEP = 8
const POCKET_DIAMETERS = 1

const CROP_DIAMETERS = 2

const COMPACT_AREA_MIN = 0.25
const COMPACT_AREA_MAX = 2.2
const COMPACT_EXTENT = 1.8
const COMPACT_RADIUS = 0.18

export function readTable(cv, image) {
  const quadrilateral = detectTable(cv, image, Math.min(image.rows, image.cols))
  if (!quadrilateral) return null
  return { quadrilateral, lightness: toLightness(cv, image) }
}

export async function getCandidates(cv, image, table, pause) {
  if (!table?.quadrilateral || !table.lightness) return []
  const owned = []
  const keep = (mat) => {
    owned.push(mat)
    return mat
  }
  try {
    const { quadrilateral, lightness } = table
    const rows = lightness.rows
    const cols = lightness.cols
    const reference = ballDiameter(quadrilateral)
    const axes = diameterAxes(quadrilateral, reference)
    const bed = keep(tableMask(cv, rows, cols, quadrilateral))
    if (cv.countNonZero(bed) === 0) return []

    const scale = Math.max(medianDiameter(bed, axes), 1)
    await pause?.('台面掩膜')
    const pocket = odd(scale * POCKET_DIAMETERS)
    const kernel = keep(cv.getStructuringElement(cv.MORPH_ELLIPSE, new cv.Size(pocket, pocket)))
    const search = keep(new cv.Mat())
    cv.dilate(
      bed,
      search,
      kernel,
      new cv.Point(-1, -1),
      1,
      cv.BORDER_CONSTANT,
      cv.morphologyDefaultBorderValue(),
    )
    if (cv.countNonZero(search) === 0) return []
    await pause?.('台面区域')

    const bounds = ballBounds(rows, cols, quadrilateral, scale, reference)
    const width = bounds.x1 - bounds.x0
    const height = bounds.y1 - bounds.y0
    if (width < 2 || height < 2) return []

    const light = keep(cropClone(cv, lightness, bounds))
    const region = keep(cropClone(cv, search, bounds))
    const local = keep(localCloth(cv, light, region, reference))
    await pause?.('局部台呢')
    const centers = bodyCenters(cv, light, local, region, axes, bounds, owned)
    await pause?.('球体中心')
    for (const spot of await specularCenters(cv, light, region, axes, bounds, scale, owned, pause)) {
      const limit = spot.diameter * SPECULAR_SEPARATION
      const taken = centers.some((center) => (spot.x - center.x) ** 2 + (spot.y - center.y) ** 2 < limit ** 2)
      if (!taken) centers.push(spot)
    }
    await pause?.('高光中心')

    const candidates = []
    for (const center of centers) {
      const side = Math.max(PATCH_SIZE >> 2, rint(center.diameter * CROP_DIAMETERS))
      const patch = cropPatch(cv, image, center.x, center.y, side)
      if (!patch) continue
      candidates.push({
        patch: patch.data,
        center: [center.x, center.y],
        diameter: center.diameter,
        origin: patch.origin,
        side,
      })
    }
    await pause?.('裁切窗口')
    return candidates
  } finally {
    for (const mat of owned) release(mat)
  }
}

export function toLightness(cv, image) {
  const rgb = new cv.Mat()
  const hls = new cv.Mat()
  try {
    convertToHls(cv, image, rgb, hls)
    return copyLightness(hls)
  } finally {
    release(rgb)
    release(hls)
  }
}

export async function toLightnessAsync(cv, image, pause) {
  const rgb = new cv.Mat()
  const hls = new cv.Mat()
  try {
    convertToHls(cv, image, rgb, hls)
    await pause?.('色彩转换')
    const lightness = copyLightness(hls)
    await pause?.('亮度通道')
    return lightness
  } finally {
    release(rgb)
    release(hls)
  }
}

function convertToHls(cv, image, rgb, hls) {
  if (image.channels() === 4) cv.cvtColor(image, rgb, cv.COLOR_RGBA2RGB)
  else cv.cvtColor(image, rgb, cv.COLOR_BGR2RGB)
  cv.cvtColor(rgb, hls, cv.COLOR_RGB2HLS)
}

function copyLightness(hls) {
  const cv = globalThis.cv
  const lightness = new cv.Mat(hls.rows, hls.cols, cv.CV_8UC1)
  const source = hls.data
  const destination = lightness.data
  const pixels = hls.rows * hls.cols
  for (let index = 0; index < pixels; index++) destination[index] = source[index * 3 + 1]
  return lightness
}

function ballDiameter(quadrilateral) {
  let longest = 0
  for (let index = 0; index < 4; index++) {
    const start = quadrilateral[index].start
    const end = quadrilateral[(index + 1) % 4].start
    longest = Math.max(longest, Math.hypot(end[0] - start[0], end[1] - start[1]))
  }
  return Math.max(longest * BALL_DIAMETER_RATIO, 1)
}

function diameterAxes(quadrilateral, reference) {
  const corners = quadrilateral.map((side) => side.start)
  const lengths = corners.map((start, index) => {
    const end = corners[(index + 1) % 4]
    return Math.hypot(end[0] - start[0], end[1] - start[1])
  })
  const mids = corners.map((start, index) => {
    const end = corners[(index + 1) % 4]
    return [(start[0] + end[0]) / 2, (start[1] + end[1]) / 2]
  })
  const stretch = (pair) => {
    const short = Math.min(lengths[pair[0]], lengths[pair[1]])
    return Math.max(lengths[pair[0]], lengths[pair[1]]) / Math.max(short, 1e-6)
  }
  const pair = stretch([0, 2]) >= stretch([1, 3]) ? [0, 2] : [1, 3]
  const farIndex = lengths[pair[0]] <= lengths[pair[1]] ? pair[0] : pair[1]
  const nearIndex = farIndex === pair[0] ? pair[1] : pair[0]
  const far = mids[farIndex]
  const near = mids[nearIndex]
  const shrink = lengths[nearIndex] ? lengths[farIndex] / lengths[nearIndex] : 1
  const delta = [near[0] - far[0], near[1] - far[1]]
  return {
    far,
    delta,
    length2: delta[0] * delta[0] + delta[1] * delta[1],
    dFar: Math.max(reference * shrink, 1),
    dNear: reference,
  }
}

function diameterAt(axes, x, y) {
  if (axes.length2 < 1) return axes.dNear
  let t = ((x - axes.far[0]) * axes.delta[0] + (y - axes.far[1]) * axes.delta[1]) / axes.length2
  if (t < 0) t = 0
  else if (t > 1) t = 1
  return axes.dFar + t * (axes.dNear - axes.dFar)
}

function medianDiameter(mask, axes) {
  const values = []
  const data = mask.data
  const cols = mask.cols
  for (let index = 0; index < data.length; index++) {
    if (data[index] === 0) continue
    values.push(diameterAt(axes, index % cols, Math.floor(index / cols)))
  }
  values.sort((a, b) => a - b)
  const mid = values.length >> 1
  if (values.length % 2) return values[mid]
  return (values[mid - 1] + values[mid]) / 2
}

function tableMask(cv, rows, cols, quadrilateral) {
  const mask = cv.Mat.zeros(rows, cols, cv.CV_8UC1)
  const data = []
  for (const side of quadrilateral) data.push(rint(side.start[0]), rint(side.start[1]))
  const points = cv.matFromArray(4, 1, cv.CV_32SC2, data)
  const vectors = new cv.MatVector()
  try {
    vectors.push_back(points)
    cv.fillPoly(mask, vectors, new cv.Scalar(255))
  } finally {
    release(points)
    release(vectors)
  }
  return mask
}

function ballBounds(rows, cols, quadrilateral, scale, diameter) {
  let minX = Infinity
  let minY = Infinity
  let maxX = -Infinity
  let maxY = -Infinity
  for (const side of quadrilateral) {
    minX = Math.min(minX, side.start[0])
    minY = Math.min(minY, side.start[1])
    maxX = Math.max(maxX, side.start[0])
    maxY = Math.max(maxY, side.start[1])
  }
  const localKernel = odd(diameter * CLOTH_WINDOW)
  let pad = Math.max(
    localKernel >> 1,
    (odd(scale * SPECULAR_KERNEL) >> 1) + (odd(scale * SPECULAR_SEPARATION) >> 1),
  )
  pad += (odd(scale * POCKET_DIAMETERS) >> 1) + 1
  return {
    x0: Math.max(0, Math.floor(minX) - pad),
    y0: Math.max(0, Math.floor(minY) - pad),
    x1: Math.min(cols, Math.ceil(maxX) + pad + 1),
    y1: Math.min(rows, Math.ceil(maxY) + pad + 1),
  }
}

function cropClone(cv, image, bounds) {
  const roi = image.roi(new cv.Rect(bounds.x0, bounds.y0, bounds.x1 - bounds.x0, bounds.y1 - bounds.y0))
  try {
    return roi.clone()
  } finally {
    release(roi)
  }
}

function localCloth(cv, lightness, region, diameter) {
  const rows = lightness.rows
  const cols = lightness.cols
  const smallCols = Math.max(1, Math.floor(cols / CLOTH_STEP))
  const smallRows = Math.max(1, Math.floor(rows / CLOTH_STEP))
  const sampled = new cv.Mat()
  const regionSmall = new cv.Mat()
  let small = null
  try {
    cv.resize(lightness, sampled, new cv.Size(smallCols, smallRows), 0, 0, cv.INTER_AREA)
    cv.resize(region, regionSmall, new cv.Size(smallCols, smallRows), 0, 0, cv.INTER_AREA)
    const count = smallRows * smallCols
    const values = new Float32Array(count)
    const weights = new Float32Array(count)
    for (let index = 0; index < count; index++) {
      if (regionSmall.data[index] <= 127) continue
      values[index] = sampled.data[index]
      weights[index] = 1
    }
    const kernel = Math.max(3, Math.floor(odd(diameter * CLOTH_WINDOW) / CLOTH_STEP))
    const total = boxFilter(values, smallRows, smallCols, kernel)
    const cover = boxFilter(weights, smallRows, smallCols, kernel)
    const localSmall = new Float32Array(count)
    for (let index = 0; index < count; index++) {
      if (cover[index] >= 1) localSmall[index] = total[index] / cover[index]
    }
    small = cv.matFromArray(smallRows, smallCols, cv.CV_32FC1, localSmall)
    const local = new cv.Mat()
    cv.resize(small, local, new cv.Size(cols, rows), 0, 0, cv.INTER_LINEAR)
    return local
  } finally {
    release(sampled)
    release(regionSmall)
    release(small)
  }
}

function boxFilter(source, rows, cols, kernel) {
  const anchor = Math.floor((kernel - 1) / 2)
  const out = new Float32Array(rows * cols)
  const clampRow = (value) => value < 0 ? 0 : value >= rows ? rows - 1 : value
  const clampCol = (value) => value < 0 ? 0 : value >= cols ? cols - 1 : value
  for (let y = 0; y < rows; y++) {
    for (let x = 0; x < cols; x++) {
      let sum = 0
      for (let ky = 0; ky < kernel; ky++) {
        const row = clampRow(y - anchor + ky) * cols
        for (let kx = 0; kx < kernel; kx++) sum += source[row + clampCol(x - anchor + kx)]
      }
      out[y * cols + x] = sum
    }
  }
  return out
}

function bodyCenters(cv, lightness, local, region, axes, bounds, owned) {
  const bright = cv.Mat.zeros(lightness.rows, lightness.cols, cv.CV_8UC1)
  owned.push(bright)
  const level = lightness.data
  const average = local.data32F
  const inside = region.data
  const destination = bright.data
  for (let index = 0; index < destination.length; index++) {
    if (inside[index] && average[index] > 0 && level[index] >= average[index] + BODY_ABOVE) destination[index] = 255
  }
  const kept = compactBlobs(cv, bright, axes, bounds.x0, bounds.y0)
  owned.push(kept)
  return componentCenters(cv, kept, axes, bounds.x0, bounds.y0)
}

async function specularCenters(cv, lightness, region, axes, bounds, scale, owned, pause) {
  const spotSize = odd(scale * SPECULAR_KERNEL)
  const spanSize = odd(scale * SPECULAR_SEPARATION)
  const spot = cv.getStructuringElement(cv.MORPH_ELLIPSE, new cv.Size(spotSize, spotSize))
  const span = cv.getStructuringElement(cv.MORPH_ELLIPSE, new cv.Size(spanSize, spanSize))
  const hat = new cv.Mat()
  const dilated = new cv.Mat()
  owned.push(spot, span, hat, dilated)
  const anchor = new cv.Point(-1, -1)
  const border = cv.morphologyDefaultBorderValue()
  cv.morphologyEx(lightness, hat, cv.MORPH_TOPHAT, spot, anchor, 1, cv.BORDER_CONSTANT, border)
  cv.dilate(hat, dilated, span, anchor, 1, cv.BORDER_CONSTANT, border)
  await pause?.('高光形态')

  const hatData = hat.data
  const wide = dilated.data
  const inside = region.data
  const peaks = []
  for (let index = 0; index < hatData.length; index++) {
    if (hatData[index] < SPECULAR_GAP || !inside[index] || hatData[index] !== wide[index]) continue
    peaks.push({ index, value: hatData[index] })
  }
  peaks.sort((a, b) => b.value - a.value)

  const cols = hat.cols
  const kept = []
  for (const peak of peaks) {
    const x = (peak.index % cols) + bounds.x0
    const y = Math.floor(peak.index / cols) + bounds.y0
    const diameter = diameterAt(axes, x, y)
    const limit = diameter * SPECULAR_SEPARATION
    const taken = kept.some((other) => (x - other.x) ** 2 + (y - other.y) ** 2 < limit ** 2)
    if (taken) continue
    kept.push({ x, y, diameter })
  }
  return kept.map((center) => ({
    x: center.x,
    y: center.y + center.diameter * SPECULAR_OFFSET,
    diameter: center.diameter,
  }))
}

function compactBlobs(cv, mask, axes, originX, originY) {
  const kept = cv.Mat.zeros(mask.rows, mask.cols, cv.CV_8UC1)
  if (cv.countNonZero(mask) === 0) return kept
  const labels = new cv.Mat()
  const stats = new cv.Mat()
  const centroids = new cv.Mat()
  try {
    const count = cv.connectedComponentsWithStats(mask, labels, stats, centroids, 8, cv.CV_32S)
    const source = labels.data32S
    for (let label = 1; label < count; label++) {
      const area = stats.intAt(label, cv.CC_STAT_AREA)
      if (area < 4) continue
      const center = readCentroid(centroids, label)
      const diameter = diameterAt(axes, center[0] + originX, center[1] + originY)
      const ballArea = Math.PI * (diameter / 2) ** 2
      if (area < COMPACT_AREA_MIN * ballArea || area > COMPACT_AREA_MAX * ballArea) continue
      const longest = Math.max(stats.intAt(label, cv.CC_STAT_WIDTH), stats.intAt(label, cv.CC_STAT_HEIGHT))
      if (longest > COMPACT_EXTENT * diameter) continue
      if (thickest(cv, labels, source, stats, label) < COMPACT_RADIUS * diameter) continue
      paintLabel(kept, source, labels.cols, label)
    }
  } finally {
    release(labels)
    release(stats)
    release(centroids)
  }
  return kept
}

function thickest(cv, labels, source, stats, label) {
  const cols = labels.cols
  const rows = labels.rows
  const left = Math.max(0, stats.intAt(label, cv.CC_STAT_LEFT) - 1)
  const top = Math.max(0, stats.intAt(label, cv.CC_STAT_TOP) - 1)
  const right = Math.min(cols, stats.intAt(label, cv.CC_STAT_LEFT) + stats.intAt(label, cv.CC_STAT_WIDTH) + 1)
  const bottom = Math.min(rows, stats.intAt(label, cv.CC_STAT_TOP) + stats.intAt(label, cv.CC_STAT_HEIGHT) + 1)
  const width = right - left
  const height = bottom - top
  if (width < 1 || height < 1) return 0
  const local = cv.Mat.zeros(height, width, cv.CV_8UC1)
  const distance = new cv.Mat()
  try {
    const data = local.data
    for (let y = 0; y < height; y++) {
      const srcRow = (top + y) * cols
      const dstRow = y * width
      for (let x = 0; x < width; x++) {
        if (source[srcRow + left + x] === label) data[dstRow + x] = 255
      }
    }
    cv.distanceTransform(local, distance, cv.DIST_L2, 3)
    let max = 0
    const values = distance.data32F
    for (let index = 0; index < values.length; index++) if (values[index] > max) max = values[index]
    return max
  } finally {
    release(local)
    release(distance)
  }
}

function paintLabel(kept, source, cols, label) {
  const data = kept.data
  for (let index = 0; index < data.length; index++) {
    if (source[index] === label) data[index] = 255
  }
}

function componentCenters(cv, mask, axes, originX, originY) {
  const labels = new cv.Mat()
  const stats = new cv.Mat()
  const centroids = new cv.Mat()
  try {
    const count = cv.connectedComponentsWithStats(mask, labels, stats, centroids, 8, cv.CV_32S)
    const centers = []
    for (let label = 1; label < count; label++) {
      const center = readCentroid(centroids, label)
      const x = center[0] + originX
      const y = center[1] + originY
      centers.push({ x, y, diameter: diameterAt(axes, x, y) })
    }
    return centers
  } finally {
    release(labels)
    release(stats)
    release(centroids)
  }
}

function cropPatch(cv, image, centerX, centerY, side) {
  const half = side / 2
  const x0 = rint(centerX - half)
  const y0 = rint(centerY - half)
  const x1 = x0 + side
  const y1 = y0 + side
  const rows = image.rows
  const cols = image.cols
  const leftIn = Math.max(0, x0)
  const topIn = Math.max(0, y0)
  const rightIn = Math.min(cols, x1)
  const bottomIn = Math.min(rows, y1)
  const width = rightIn - leftIn
  const height = bottomIn - topIn
  if (width < 1 || height < 1) return null

  const roi = image.roi(new cv.Rect(leftIn, topIn, width, height))
  const bordered = new cv.Mat()
  const color = new cv.Mat()
  const fitted = new cv.Mat()
  const patch = new cv.Mat()
  try {
    const top = Math.max(0, -y0)
    const left = Math.max(0, -x0)
    const bottom = Math.max(0, y1 - rows)
    const right = Math.max(0, x1 - cols)
    if (top || bottom || left || right) {
      cv.copyMakeBorder(roi, bordered, top, bottom, left, right, cv.BORDER_REPLICATE)
    } else {
      roi.copyTo(bordered)
    }
    const code = image.channels() === 4 ? cv.COLOR_RGBA2BGR : cv.COLOR_RGB2BGR
    cv.cvtColor(bordered, color, code)
    let source = color
    if (color.rows !== side || color.cols !== side) {
      cv.resize(color, fitted, new cv.Size(side, side), 0, 0, cv.INTER_LINEAR)
      source = fitted
    }
    const interpolation = side > PATCH_SIZE ? cv.INTER_AREA : cv.INTER_LINEAR
    cv.resize(source, patch, new cv.Size(PATCH_SIZE, PATCH_SIZE), 0, 0, interpolation)
    return { data: Uint8Array.from(patch.data.subarray(0, PATCH_SIZE * PATCH_SIZE * 3)), origin: [x0, y0] }
  } finally {
    release(roi)
    release(bordered)
    release(color)
    release(fitted)
    release(patch)
  }
}

function readCentroid(centroids, label) {
  if (centroids.data64F) {
    const stride = Math.max(1, centroids.cols) * Math.max(1, centroids.channels())
    return [centroids.data64F[label * stride], centroids.data64F[label * stride + 1]]
  }
  const pointer = centroids.doublePtr(label, 0)
  return [pointer[0], pointer[1]]
}

function odd(size) {
  let value = Math.max(3, rint(size))
  if (value % 2 === 0) value += 1
  return value
}

function rint(value) {
  const negative = value < 0
  const abs = negative ? -value : value
  const floor = Math.floor(abs)
  const fraction = abs - floor
  let rounded = floor
  if (fraction > 0.5 || (fraction === 0.5 && floor % 2 !== 0)) rounded = floor + 1
  return negative ? -rounded : rounded
}

function release(mat) {
  if (mat && !mat.isDeleted?.()) mat.delete()
}
