import * as THREE from 'three'
import { describe, expect, it } from 'vitest'
import { alignedView, createCamera, obliqueView, placeCamera, revealProgress, topView } from '../scene/camera-path.js'
import { ballScreenRadius, buildScene, CUSHION_WIDTH, disposeScene, setBallHighlight } from '../scene/table-model.js'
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

  it('keeps the near end of the oblique view at the bottom of the top view', () => {
    const oblique = obliqueView(TABLE.length, TABLE.width, 0.5)
    const top = topView(TABLE.length, TABLE.width, 0.5)
    const screenY = (view, x) => {
      const camera = createCamera()
      camera.up.copy(view.up)
      camera.position.copy(view.position)
      camera.quaternion.copy(view.quaternion)
      camera.aspect = 0.5
      camera.updateProjectionMatrix()
      camera.updateMatrixWorld(true)
      return new THREE.Vector3(x, 0, 0).project(camera).y
    }
    expect(screenY(oblique, -TABLE.length / 2)).toBeLessThan(0)
    expect(screenY(top, -TABLE.length / 2)).toBeLessThan(0)
  })

  it('places the top view above the table', () => {
    const view = topView(TABLE.length, TABLE.width, 0.5)
    expect(view.position.x).toBeLessThan(0)
    expect(Math.abs(view.position.x)).toBeLessThan(view.position.z * 0.01)
    expect(view.position.y).toBeCloseTo(0)
    expect(view.position.z).toBeGreaterThan(TABLE.length)
    expect(view.up.z).toBeCloseTo(1)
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

  it('measures the ball silhouette from an oblique camera', () => {
    const camera = createCamera()
    const view = obliqueView(TABLE.length, TABLE.width, 0.5)
    placeCamera(camera, view, view, 1)
    camera.aspect = 0.5
    camera.updateProjectionMatrix()
    camera.updateMatrixWorld(true)
    const radius = TABLE.ballOnWidth * TABLE.width / 2
    const center = new THREE.Vector3(0, 0, radius)
    const silhouette = ballScreenRadius(camera, center, radius, 400, 800)
    const alongX = center.clone()
    alongX.x += radius
    const projected = center.clone().project(camera)
    const edge = alongX.project(camera)
    const axisRadius = Math.hypot((edge.x - projected.x) * 0.5 * 400, (edge.y - projected.y) * 0.5 * 800)
    expect(silhouette).toBeGreaterThan(1)
    expect(Math.abs(silhouette - axisRadius)).toBeGreaterThan(0.2)
  })

  it('places a screen-sized ring on the highlighted ball', () => {
    const scene = buildScene({
      table: TABLE,
      balls: [{ color: '#f00', tableX: 0.5, tableY: 1 }],
    })
    const camera = createCamera()
    const view = obliqueView(TABLE.length, TABLE.width, 0.5)
    placeCamera(camera, view, view, 1)
    camera.aspect = 0.5
    camera.updateProjectionMatrix()
    camera.updateMatrixWorld(true)
    setBallHighlight(scene, 0, camera, 400, 800)
    const outline = scene.children.find((child) => child.userData?.outline).userData.outline
    const ball = scene.children.find((child) => child.userData?.balls).userData.balls[0]
    const radius = TABLE.ballOnWidth * TABLE.width / 2
    expect(outline.visible).toBe(true)
    expect(outline.geometry.type).toBe('RingGeometry')
    expect(outline.geometry.parameters.innerRadius).toBeGreaterThan(radius * 0.98)
    expect(outline.geometry.parameters.outerRadius).toBeGreaterThan(outline.geometry.parameters.innerRadius)
    expect(outline.position.distanceTo(ball.position)).toBeLessThan(radius)
    setBallHighlight(scene, -1, camera, 400, 800)
    expect(outline.visible).toBe(false)
    disposeScene(scene)
  })

  it('adds a raised cloth cushion inside the wooden rails', () => {
    const scene = buildScene({ table: TABLE, balls: [] })
    const cushions = []
    scene.traverse((child) => {
      if (child.isMesh && child.position.z === 18) cushions.push(child)
    })
    expect(cushions).toHaveLength(4)
    disposeScene(scene)
  })

  it('keeps the pan target inside the raised cushions', () => {
    const scene = buildScene({ table: TABLE, balls: [] })
    const table = scene.children.find((child) => child.userData?.balls)
    expect(table.userData.panLimit).toEqual({
      x: TABLE.length / 2 - CUSHION_WIDTH,
      y: TABLE.width / 2 - CUSHION_WIDTH,
    })
    expect(table.userData.pivot.material.opacity).toBe(0.7)
    expect(table.userData.pivot.material.transparent).toBe(true)
    disposeScene(scene)
  })
})
