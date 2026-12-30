// 检测算法的对外接口，只在后台线程里运行。
// image 是 { width, height, data }，data 为 RGBA 像素。检测框统一用四个角点 [[x, y], ...]。
import {
  applyHomography,
  homography,
  mergeOnTable,
  nearCorners,
  PATCH_SIZE,
  tableRectangle,
  windowPeaks,
} from './balls.js'
import { getCandidates, toLightness } from './coarse.js'
import { SNOOKER } from './game.js'
import { inferHeatmaps } from './model.js'
import { solveAlignedPose } from './pose.js'
import { detectTable } from './table.js'

// 找台面。找不到时返回整张图的四个角。
export async function locateTable(image, { cancelled } = {}) {
  checkCancelled(cancelled)
  const cv = requireCv()
  const src = readSource(cv, image)
  try {
    await checkpoint(cancelled)
    const sides = detectTable(cv, src, Math.min(src.rows, src.cols))
    checkCancelled(cancelled)
    if (sides) return sides.map((side) => [side.start[0], side.start[1]])
    const { width, height } = image
    return [[0, 0], [width, 0], [width, height], [0, height]]
  } finally {
    release(src)
  }
}

// 识别球，并一并估计相机位姿。
export async function recognizeBalls(image, tableCorners, { cancelled, onTiming, profile = SNOOKER } = {}) {
  const cv = requireCv()
  const timing = createTiming(onTiming, cancelled)
  timing.mark('开始')
  checkCancelled(cancelled)
  const quadrilateral = tableCorners.map(([x, y]) => ({ start: [x, y] }))
  const src = readSource(cv, image)
  let lightness = null
  try {
    await timing.stage('读图')
    lightness = toLightness(cv, src)
    await timing.stage('台面亮度')
    const candidates = getCandidates(cv, src, { quadrilateral, lightness })
    await timing.stage('粗检测')
    const peaks = []
    if (candidates.length > 0) {
      const logits = await inferHeatmaps(candidates.map((candidate) => candidate.patch))
      await timing.stage('模型推理')
      const channels = profile.classes.length
      for (let index = 0; index < candidates.length; index++) {
        peaks.push(...windowPeaks(candidates[index], logits, index, channels, PATCH_SIZE, profile.peakScore))
      }
      await timing.stage('热图找峰')
    }
    const corners = nearCorners(quadrilateral)
    const toTable = homography(corners, tableRectangle(profile.tableAspect))
    if (!toTable) {
      timing.mark('结束')
      return { ok: false, message: '没有找到台面', timing: timing.snapshot() }
    }
    const placed = peaks.map((peak) => applyHomography(toTable, peak.imageX, peak.imageY))
    const kept = peaks.length ? mergeOnTable(peaks, placed, profile.ballOnWidth) : []
    await timing.stage('投影去重')
    const pose = estimatePose(cv, corners, profile, image.width, image.height)
    timing.mark('相机位姿')
    checkCancelled(cancelled)

    return {
      ok: true,
      imageWidth: image.width,
      imageHeight: image.height,
      corners,
      pose,
      balls: kept.map((index) => {
        const peak = peaks[index]
        const [tableX, tableY] = placed[index]
        return {
          label: profile.classes[peak.classIndex],
          classIndex: peak.classIndex,
          color: profile.colors[peak.classIndex],
          score: peak.score,
          tableX,
          tableY,
        }
      }),
      table: {
        aspect: profile.tableAspect,
        ballOnWidth: profile.ballOnWidth,
        length: profile.length,
        width: profile.width,
      },
      timing: timing.snapshot(),
    }
  } finally {
    release(lightness)
    release(src)
  }
}

// 位姿估不出来不影响识别，三维场景会直接用默认视角。
function estimatePose(cv, corners, bed, width, height) {
  if (typeof cv.solvePnP !== 'function' && typeof cv.solvePnPGeneric !== 'function') return null
  try {
    return solveAlignedPose(cv, corners, bed, width, height)
  } catch (error) {
    console.error(error)
    return null
  }
}

function createTiming(onTiming, cancelled) {
  const started = performance.now()
  const marks = []
  let last = started
  const snapshot = () => marks.map((mark) => ({ ...mark }))
  const mark = (label) => {
    const now = performance.now()
    marks.push({ label, elapsed: now - started, step: marks.length ? now - last : 0 })
    last = now
    onTiming?.(snapshot())
  }
  return {
    mark,
    snapshot,
    async stage(label) {
      mark(label)
      await checkpoint(cancelled)
      last = performance.now()
    },
  }
}

// 让出一次事件循环，取消消息才有机会送达。
async function checkpoint(cancelled) {
  checkCancelled(cancelled)
  await new Promise((resolve) => {
    if (typeof MessageChannel !== 'function') {
      setTimeout(resolve, 0)
      return
    }
    const { port1, port2 } = new MessageChannel()
    port1.onmessage = () => {
      port1.close()
      resolve()
    }
    port2.postMessage(null)
  })
  checkCancelled(cancelled)
}

function checkCancelled(cancelled) {
  if (!cancelled?.()) return
  const error = new Error('识别已取消')
  error.cancelled = true
  throw error
}

function requireCv() {
  const cv = globalThis.cv
  if (typeof cv?.Mat !== 'function') throw new Error('OpenCV 还没有就绪')
  return cv
}

function readSource(cv, { width, height, data }) {
  const mat = new cv.Mat(height, width, cv.CV_8UC4)
  mat.data.set(data)
  return mat
}

function release(mat) {
  if (mat && !mat.isDeleted?.()) mat.delete()
}
