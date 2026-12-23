import {
  applyHomography,
  homography,
  mergeOnTable,
  nearCorners,
  PATCH_SIZE,
  tableRectangle,
  windowPeaks,
} from './balls.js'
import { getCandidates, readTable, toLightnessAsync } from './coarse.js'
import { detectTable } from './table.js'
import { SNOOKER } from './game.js'
import { inferHeatmaps } from './model.js'

export function locateTable(canvas) {
  const cv = globalThis.cv
  if (typeof cv?.imread !== 'function') throw new Error('OpenCV 还没有就绪')
  const src = cv.imread(canvas)
  try {
    return detectTable(cv, src, Math.min(src.rows, src.cols))
  } finally {
    release(src)
  }
}

export async function recognize(canvas, profile = SNOOKER, quadrilateral = null, onTiming) {
  // throw new Error('识别失败')
  const cv = globalThis.cv
  if (typeof cv?.imread !== 'function') throw new Error('OpenCV 还没有就绪')
  const timing = createTiming(onTiming)
  timing.mark('开始')
  const src = cv.imread(canvas)
  let table = null
  const pause = (label) => timing.pause(label)
  try {
    await pause('读图')
    if (quadrilateral) {
      table = { quadrilateral, lightness: await toLightnessAsync(cv, src, pause) }
    } else {
      table = readTable(cv, src)
      await pause('台面亮度')
    }
    if (!table) {
      timing.mark('结束')
      return { ok: false, message: '没有找到台面', timing: timing.snapshot() }
    }
    const candidates = await getCandidates(cv, src, table, pause)
    const peaks = []
    if (candidates.length > 0) {
      const logits = await inferHeatmaps(candidates.map((candidate) => candidate.patch), profile.modelUrl)
      timing.mark('模型推理')
      const channels = profile.classes.length
      for (let index = 0; index < candidates.length; index++) {
        peaks.push(...windowPeaks(candidates[index], logits, index, channels, PATCH_SIZE, profile.peakScore))
      }
      await pause('找峰')
    }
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

function yieldToUi() {
  return new Promise((resolve) => {
    requestAnimationFrame(() => resolve())
  })
}

function release(mat) {
  if (mat && !mat.isDeleted?.()) mat.delete()
}
