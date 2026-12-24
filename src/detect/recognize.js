import {
  applyHomography,
  homography,
  mergeOnTable,
  nearCorners,
  PATCH_SIZE,
  tableRectangle,
  windowPeaks,
} from './balls.js'
import { getCandidates, readTable, toLightness } from './coarse.js'
import { detectTable } from './table.js'
import { SNOOKER } from './game.js'
import { inferHeatmaps } from './model.js'

export function locateTable(canvas, shouldCancel) {
  throwIfCancelled(shouldCancel)
  const cv = globalThis.cv
  if (typeof cv?.Mat !== 'function') throw new Error('OpenCV 还没有就绪')
  const src = readSource(cv, canvas)
  try {
    const sides = detectTable(cv, src, Math.min(src.rows, src.cols))
    throwIfCancelled(shouldCancel)
    return sides
  } finally {
    release(src)
  }
}

export async function recognize(canvas, profile = SNOOKER, quadrilateral = null, onTiming, shouldCancel) {
  // throw new Error('识别失败')
  const cv = globalThis.cv
  if (typeof cv?.Mat !== 'function') throw new Error('OpenCV 还没有就绪')
  const timing = createTiming(onTiming)
  timing.mark('开始')
  throwIfCancelled(shouldCancel)
  const src = readSource(cv, canvas)
  let table = null
  try {
    await timing.pause('读图')
    throwIfCancelled(shouldCancel)
    table = quadrilateral
      ? { quadrilateral, lightness: toLightness(cv, src) }
      : readTable(cv, src)
    throwIfCancelled(shouldCancel)
    if (!table) {
      timing.mark('结束')
      return { ok: false, message: '没有找到台面', timing: timing.snapshot() }
    }
    await timing.pause('台面亮度')
    throwIfCancelled(shouldCancel)
    const candidates = getCandidates(cv, src, table)
    throwIfCancelled(shouldCancel)
    const peaks = []
    if (candidates.length > 0) {
      const logits = await inferHeatmaps(candidates.map((candidate) => candidate.patch), profile.modelUrl)
      throwIfCancelled(shouldCancel)
      timing.mark('模型推理')
      const channels = profile.classes.length
      for (let index = 0; index < candidates.length; index++) {
        peaks.push(...windowPeaks(candidates[index], logits, index, channels, PATCH_SIZE, profile.peakScore))
      }
    }
    throwIfCancelled(shouldCancel)
    const corners = nearCorners(table.quadrilateral)
    const toTable = homography(corners, tableRectangle(profile.tableAspect))
    if (!toTable) {
      timing.mark('结束')
      return { ok: false, message: '没有找到台面', timing: timing.snapshot() }
    }
    const placed = peaks.map((peak) => applyHomography(toTable, peak.imageX, peak.imageY))
    const kept = peaks.length ? mergeOnTable(peaks, placed, profile.ballOnWidth) : []
    timing.mark('结束')

    return {
      ok: true,
      imageWidth: canvas.width,
      imageHeight: canvas.height,
      corners,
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
    release(table?.lightness)
    release(src)
  }
}

function createTiming(onTiming) {
  const started = performance.now()
  const marks = []
  const publish = () => onTiming?.(marks.map((mark) => ({ ...mark })))
  return {
    mark(label) {
      const now = performance.now()
      marks.push({
        label,
        elapsed: now - started,
        step: marks.length ? now - marks[marks.length - 1].at : 0,
        at: now,
      })
      publish()
    },
    async pause(label) {
      this.mark(label)
      await yieldToUi()
      this.mark(`让出 ${label}`)
    },
    snapshot() {
      return marks.map(({ label, elapsed, step }) => ({ label, elapsed, step }))
    },
  }
}

function throwIfCancelled(shouldCancel) {
  if (!shouldCancel?.()) return
  const error = new Error('识别已取消')
  error.cancelled = true
  throw error
}

function yieldToUi() {
  return new Promise((resolve) => {
    requestAnimationFrame(() => resolve())
  })
}

function readSource(cv, source) {
  if (source?.data && source.width > 0 && source.height > 0) {
    const mat = new cv.Mat(source.height, source.width, cv.CV_8UC4)
    mat.data.set(source.data)
    return mat
  }
  if (typeof cv.imread !== 'function') throw new Error('OpenCV 还没有就绪')
  return cv.imread(source)
}

function release(mat) {
  if (mat && !mat.isDeleted?.()) mat.delete()
}
