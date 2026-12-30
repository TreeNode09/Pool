import * as THREE from 'three'
import { describe, expect, it } from 'vitest'
import { alignedView, createCamera, obliqueView, placeCamera, revealProgress } from '../scene/camera-path.js'
import { buildScene, disposeScene } from '../scene/table-model.js'
import { MOTION } from '../ui/motion.js'
import baseline from './baseline.json'

const TABLE = { aspect: 2, ballOnWidth: 0.03, length: 3570, width: 1780 }

describe('scene camera path', () => {
  it('projects the table corners back onto the photo', () => {
    const { pose, corners } = baseline['01.png']
    const camera = createCamera()
    placeCamera(camera, alignedView(pose), obliqueView(TABLE.length, TABLE.width, 0.5), 0)
    camera.aspect = pose.width / pose.height
    camera.updateProjectionMatrix()
    const x = TABLE.length / 2
    const y = TABLE.width / 2
    ;[[-x, -y], [-x, y], [x, y], [x, -y]].forEach(([px, py], index) => {
      const ndc = new THREE.Vector3(px, py, 0).project(camera)
      expect(Math.abs((ndc.x + 1) / 2 * pose.width - corners[index][0])).toBeLessThan(5)
      expect(Math.abs((1 - ndc.y) / 2 * pose.height - corners[index][1])).toBeLessThan(5)
    })
  })

  it('fits the oblique view to the screen shape', () => {
    const wide = obliqueView(TABLE.length, TABLE.width, 0.75)
    const tall = obliqueView(TABLE.length, TABLE.width, 0.46)
    expect(tall.position.length()).toBeGreaterThan(wide.position.length())
  })

  it('uses the final view when there is no pose', () => {
    const camera = createCamera()
    const finish = obliqueView(TABLE.length, TABLE.width, 0.5)
    placeCamera(camera, alignedView(null), finish, 0)
    expect(camera.position.distanceTo(finish.position)).toBeLessThan(1e-6)
  })

  it('scans first and moves afterwards', () => {
    const scanEnd = MOTION.scanHold + MOTION.scan
    expect(revealProgress(0, MOTION)).toEqual({ scan: 0, move: 0, done: false })
    const mid = revealProgress(MOTION.scanHold + MOTION.scan / 2, MOTION)
    expect(mid.scan).toBeCloseTo(0.5)
    expect(mid.move).toBe(0)
    expect(revealProgress(scanEnd + MOTION.move / 2, MOTION).move).toBeGreaterThan(0.5)
    expect(revealProgress(scanEnd + MOTION.move, MOTION)).toEqual({ scan: 1, move: 1, done: true })
  })

  it('builds one sphere per ball', () => {
    const count = (balls) => {
      const scene = buildScene({ table: TABLE, balls })
      let meshes = 0
      scene.traverse((child) => { if (child.isMesh) meshes += 1 })
      disposeScene(scene)
      return meshes
    }
    expect(count([{ color: '#f00', tableX: 0.5, tableY: 1 }])).toBe(count([]) + 1)
  })
})
