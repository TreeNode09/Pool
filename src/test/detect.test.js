import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { locateTable, recognizeBalls } from '../detect/index.js'
import { getCandidates } from '../detect/coarse.js'
import { inferHeatmaps } from '../detect/model.js'
import { solveAlignedPose } from '../detect/pose.js'
import { detectTable } from '../detect/table.js'

vi.mock('../detect/table.js', () => ({ detectTable: vi.fn() }))
vi.mock('../detect/coarse.js', () => ({
  getCandidates: vi.fn(),
  toLightness: () => ({ delete() {} }),
}))
vi.mock('../detect/model.js', () => ({ inferHeatmaps: vi.fn() }))
vi.mock('../detect/pose.js', () => ({ solveAlignedPose: vi.fn() }))

const IMAGE = { width: 200, height: 150, data: new Uint8Array(0) }
const CORNERS = [[60, 30], [140, 30], [180, 120], [20, 120]]

describe('detect interface', () => {
  beforeEach(() => {
    vi.clearAllMocks()
    class Mat {
      constructor(rows, cols) {
        this.rows = rows
        this.cols = cols
        this.data = new Uint8Array(0)
      }

      delete() {}
    }
    vi.stubGlobal('cv', { Mat, solvePnP() {} })
    getCandidates.mockReturnValue([])
    solveAlignedPose.mockReturnValue({ focalLength: 100 })
  })

  afterEach(() => {
    vi.unstubAllGlobals()
  })

  it('locates the table at full resolution and returns four corners', async () => {
    detectTable.mockReturnValue(CORNERS.map((start) => ({ start, kind: 'wood' })))
    await expect(locateTable(IMAGE)).resolves.toEqual(CORNERS)
    expect(detectTable.mock.calls[0][2]).toBe(150)
  })

  it('falls back to the whole image when no table is found', async () => {
    detectTable.mockReturnValue(null)
    await expect(locateTable(IMAGE)).resolves.toEqual([[0, 0], [200, 0], [200, 150], [0, 150]])
  })

  it('succeeds without balls and includes the camera pose', async () => {
    const onTiming = vi.fn()
    const result = await recognizeBalls(IMAGE, CORNERS, { onTiming })
    expect(result.ok).toBe(true)
    expect(result.balls).toEqual([])
    expect(result.corners[0]).toEqual([180, 120])
    expect(result.pose).toEqual({ focalLength: 100 })
    expect(inferHeatmaps).not.toHaveBeenCalled()
    expect(result.timing.at(-1).label).toBe('相机位姿')
    expect(onTiming).toHaveBeenCalled()
  })

  it('reports failure for a degenerate quad', async () => {
    const flat = [[0, 0], [0, 0], [0, 0], [0, 0]]
    await expect(recognizeBalls(IMAGE, flat)).resolves.toMatchObject({ ok: false, message: '没有找到台面' })
  })

  it('stops between stages when cancelled', async () => {
    let cancelled = false
    getCandidates.mockImplementation(() => {
      cancelled = true
      return [{ patch: [] }]
    })
    await expect(recognizeBalls(IMAGE, CORNERS, { cancelled: () => cancelled }))
      .rejects.toMatchObject({ cancelled: true })
    expect(inferHeatmaps).not.toHaveBeenCalled()
  })
})
