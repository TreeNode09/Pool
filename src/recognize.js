import {
  applyHomography,
  homography,
  mergeOnTable,
  nearCorners,
  PATCH_SIZE,
  tableRectangle,
  windowPeaks,
} from './balls.js'
import { getCandidates, readTable } from './coarse.js'
import { SNOOKER } from './game.js'
import { inferHeatmaps } from './model.js'

export async function recognize(canvas, profile = SNOOKER) {
  const cv = globalThis.cv
  if (typeof cv?.imread !== 'function') throw new Error('OpenCV 还没有就绪')
  const src = cv.imread(canvas)
  let table = null
  try {
    table = readTable(cv, src)
    if (!table) return { ok: false, message: '没有找到台面' }
    const candidates = getCandidates(cv, src, table)
    if (candidates.length === 0) return { ok: false, message: '没有找到球' }

    const logits = await inferHeatmaps(candidates.map((candidate) => candidate.patch), profile.modelUrl)
    const channels = profile.classes.length
    const peaks = []
    for (let index = 0; index < candidates.length; index++) {
      peaks.push(...windowPeaks(candidates[index], logits, index, channels, PATCH_SIZE, profile.peakScore))
    }
    const corners = nearCorners(table.quadrilateral)
    const toTable = homography(corners, tableRectangle(profile.tableAspect))
    if (!toTable) return { ok: false, message: '没有找到台面' }
    const placed = peaks.map((peak) => applyHomography(toTable, peak.imageX, peak.imageY))
    const kept = mergeOnTable(peaks, placed, profile.ballOnWidth)
    if (kept.length === 0) return { ok: false, message: '没有找到球' }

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
    }
  } finally {
    release(table?.lightness)
    release(src)
  }
}

function release(mat) {
  if (mat && !mat.isDeleted?.()) mat.delete()
}
