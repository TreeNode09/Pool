<template>
  <div class="shell">
    <div class="panel">
      <header class="top">
        <button type="button" class="back" aria-label="返回" @click="emit('back')">
          <svg viewBox="0 0 30 30" aria-hidden="true">
            <path d="M6 6l18 18M24 6L6 24" />
          </svg>
        </button>
      </header>

      <div class="stage">
        <div class="frame">
          <canvas ref="canvasEl" class="view"></canvas>
          <p v-if="errorText" class="notice">{{ errorText }}</p>
        </div>
      </div>

      <footer class="bottom"></footer>
    </div>
  </div>
</template>

<script setup>
import { onBeforeUnmount, onMounted, ref } from 'vue'
import * as THREE from 'three'
import { OrbitControls } from 'three/addons/controls/OrbitControls.js'
import { applyHomography, homography, tableRectangle } from './balls.js'

const props = defineProps({
  shot: { type: Object, required: true },
})
const emit = defineEmits(['back'])

const canvasEl = ref(null)
const errorText = ref('')

const RECTIFY_MS = 900
const HOLD_MS = 220
const FADE_MS = 700
const GRID = 24

let frameId = 0
let alive = true
let cleanup = null

onMounted(() => {
  const canvas = canvasEl.value
  const shot = props.shot
  if (!canvas || !shot?.canvas || !shot.result?.corners) {
    errorText.value = '无法显示球桌'
    return
  }
  try {
    start(canvas, shot)
  } catch (error) {
    errorText.value = '无法显示球桌'
    console.error(error)
  }
})

onBeforeUnmount(() => {
  alive = false
  cancelAnimationFrame(frameId)
  cleanup?.()
  cleanup = null
})

function start(canvas, shot) {
  const { result } = shot
  const view = canvas
  const renderer = new THREE.WebGLRenderer({ canvas: view, antialias: true, alpha: false })
  renderer.setClearColor(0x000000, 1)
  renderer.outputColorSpace = THREE.SRGBColorSpace
  renderer.autoClear = false

  const photo = new THREE.CanvasTexture(shot.canvas)
  photo.colorSpace = THREE.SRGBColorSpace
  photo.flipY = true
  photo.minFilter = THREE.LinearFilter
  photo.magFilter = THREE.LinearFilter
  photo.generateMipmaps = false

  const photoScene = new THREE.Scene()
  const ortho = new THREE.OrthographicCamera(0, 1, 1, 0, -10, 10)
  ortho.position.set(0, 0, 5)
  const background = new THREE.Mesh(
    new THREE.PlaneGeometry(1, 1),
    new THREE.MeshBasicMaterial({ map: photo, transparent: true, depthWrite: false }),
  )
  background.position.z = -1
  const grid = photoGrid(photo, result)
  photoScene.add(background, grid.mesh)
  const markers = result.balls.map((ball) => marker(ball.color))
  for (const item of markers) photoScene.add(item.ring, item.fill)

  const tableScene = new THREE.Scene()
  const persp = new THREE.PerspectiveCamera(36, 1, 10, result.table.length * 12)
  const table = buildTable(result)
  tableScene.add(table.group)
  tableScene.add(new THREE.HemisphereLight(0xfff6e8, 0x16301c, 0.72))
  const sun = new THREE.DirectionalLight(0xffffff, 1.25)
  sun.position.set(result.table.width * 0.35, result.table.length * 0.75, result.table.length * 0.5)
  tableScene.add(sun)

  persp.position.set(result.table.width * 0.15, result.table.length * 0.72, result.table.length * 0.95)
  persp.lookAt(0, 0, 0)
  const controls = new OrbitControls(persp, view)
  controls.target.set(0, 0, 0)
  controls.enableDamping = true
  controls.dampingFactor = 0.08
  controls.enablePan = false
  controls.minDistance = result.table.length * 0.4
  controls.maxDistance = result.table.length * 3.6
  controls.minPolarAngle = 0.2
  controls.maxPolarAngle = Math.PI / 2.05
  controls.touches.ONE = THREE.TOUCH.ROTATE
  controls.touches.TWO = THREE.TOUCH.DOLLY_PAN
  controls.enabled = false
  controls.update()

  const started = performance.now()
  let sealed = false
  let framedFor = ''
  const source = tableRectangle(result.table.aspect)
  const imageCorners = result.corners

  const stop = () => {
    controls.dispose()
    photo.dispose()
    disposeObject(photoScene)
    disposeObject(tableScene)
    renderer.dispose()
  }

  const tick = (now) => {
    if (!alive) return
    frameId = requestAnimationFrame(tick)
    const box = resize(renderer, ortho, persp, background)
    if (!box) return
    const frameKey = `${box.width}x${box.height}`
    if (!sealed && framedFor !== frameKey) {
      frameTable(persp, result.table.width, result.table.length)
      controls.update()
      framedFor = frameKey
    }
    const elapsed = now - started
    const rectify = elapsed >= RECTIFY_MS ? 1 : easeOutCubic(elapsed / RECTIFY_MS)
    const fadeStart = RECTIFY_MS + HOLD_MS
    const fade = elapsed <= fadeStart ? 0 : Math.min(1, (elapsed - fadeStart) / FADE_MS)
    const eased = fade === 0 || fade === 1 ? fade : easeOutCubic(fade)
    const start = imageToView(imageCorners, result.imageWidth, result.imageHeight, box.width, box.height)
    const end = endRectangle(box.width, box.height, start, result.table.aspect)
    const current = start.map((point, index) => [
      point[0] + (end[index][0] - point[0]) * rectify,
      point[1] + (end[index][1] - point[1]) * rectify,
    ])
    const placed = homography(source, current)
    if (placed) {
      grid.place(placed, box.height)
      placeMarkers(markers, result.balls, placed, box.height, result.table.ballOnWidth, 1 - eased)
    }
    background.material.opacity = (1 - rectify) * (1 - eased)
    grid.mesh.material.opacity = 1 - eased
    if (!sealed) setTableOpacity(table.materials, eased)
    if (eased === 1 && !sealed) {
      sealTable(table.materials)
      sealed = true
      controls.enabled = true
    }
    renderer.clear()
    if (eased < 1) renderer.render(photoScene, ortho)
    if (eased > 0) {
      if (eased < 1) renderer.clearDepth()
      renderer.render(tableScene, persp)
    }
    if (controls.enabled) controls.update()
  }
  cleanup = stop
  frameId = requestAnimationFrame(tick)
}

function resize(renderer, ortho, persp, background) {
  const frame = renderer.domElement.parentElement
  if (!frame) return null
  const width = Math.max(1, frame.clientWidth)
  const height = Math.max(1, frame.clientHeight)
  const ratio = Math.min(window.devicePixelRatio || 1, 2)
  if (renderer.domElement.width !== Math.round(width * ratio) || renderer.domElement.height !== Math.round(height * ratio)) {
    renderer.setPixelRatio(ratio)
    renderer.setSize(width, height, false)
  }
  ortho.left = 0
  ortho.right = width
  ortho.top = height
  ortho.bottom = 0
  ortho.updateProjectionMatrix()
  persp.aspect = width / height
  persp.updateProjectionMatrix()
  background.scale.set(width, height, 1)
  background.position.set(width / 2, height / 2, -1)
  return { width, height }
}

function photoGrid(texture, result) {
  const columns = GRID
  const rows = GRID
  const across = columns + 1
  const count = across * (rows + 1)
  const positions = new Float32Array(count * 3)
  const uvs = new Float32Array(count * 2)
  const indices = []
  const source = tableRectangle(result.table.aspect)
  const toImage = homography(source, result.corners)
  let vertex = 0
  for (let y = 0; y <= rows; y++) {
    const v = (y / rows) * result.table.aspect
    for (let x = 0; x <= columns; x++, vertex++) {
      const u = x / columns
      const point = toImage ? applyHomography(toImage, u, v) : [0, 0]
      uvs[vertex * 2] = point[0] / result.imageWidth
      uvs[vertex * 2 + 1] = 1 - point[1] / result.imageHeight
    }
  }
  for (let y = 0; y < rows; y++) {
    for (let x = 0; x < columns; x++) {
      const index = y * across + x
      indices.push(index, index + 1, index + across, index + 1, index + across + 1, index + across)
    }
  }
  const geometry = new THREE.BufferGeometry()
  geometry.setAttribute('position', new THREE.BufferAttribute(positions, 3))
  geometry.setAttribute('uv', new THREE.BufferAttribute(uvs, 2))
  geometry.setIndex(indices)
  const mesh = new THREE.Mesh(geometry, new THREE.MeshBasicMaterial({
    map: texture,
    transparent: true,
    side: THREE.DoubleSide,
    depthWrite: false,
  }))
  const samples = []
  vertex = 0
  for (let y = 0; y <= rows; y++) {
    const v = (y / rows) * result.table.aspect
    for (let x = 0; x <= columns; x++, vertex++) samples.push(x / columns, v)
  }
  return {
    mesh,
    place(matrix, viewHeight) {
      const attribute = geometry.attributes.position
      for (let index = 0; index < samples.length; index += 2) {
        const point = applyHomography(matrix, samples[index], samples[index + 1])
        const at = (index / 2) * 3
        attribute.array[at] = point[0]
        attribute.array[at + 1] = viewHeight - point[1]
      }
      attribute.needsUpdate = true
    },
  }
}

function marker(color) {
  const ring = new THREE.Mesh(
    new THREE.CircleGeometry(1, 24),
    new THREE.MeshBasicMaterial({ color: ringColor(color), transparent: true, depthWrite: false }),
  )
  const fill = new THREE.Mesh(
    new THREE.CircleGeometry(1, 24),
    new THREE.MeshBasicMaterial({ color, transparent: true, depthWrite: false }),
  )
  ring.position.z = 1
  fill.position.z = 1.1
  return { ring, fill }
}

function placeMarkers(markers, balls, matrix, viewHeight, ballOnWidth, opacity) {
  for (let index = 0; index < markers.length; index++) {
    const ball = balls[index]
    const center = applyHomography(matrix, ball.tableX, ball.tableY)
    const edge = applyHomography(matrix, ball.tableX + ballOnWidth / 2, ball.tableY)
    const radius = Math.max(1.5, Math.hypot(edge[0] - center[0], edge[1] - center[1]))
    const { ring, fill } = markers[index]
    ring.position.set(center[0], viewHeight - center[1], 1)
    fill.position.set(center[0], viewHeight - center[1], 1.1)
    ring.scale.set(radius * 1.28, radius * 1.28, 1)
    fill.scale.set(radius, radius, 1)
    ring.material.opacity = opacity
    fill.material.opacity = opacity
  }
}

function buildTable(result) {
  const { table, balls } = result
  const bedW = table.width
  const bedL = table.length
  const radius = table.ballOnWidth * bedW / 2
  const group = new THREE.Group()
  const materials = []
  const cloth = colored(0x0e6b38, 0.88)
  const wood = colored(0x5c3a22, 0.72)
  const hole = colored(0x070707, 0.95)
  materials.push(cloth, wood, hole)
  const bed = new THREE.Mesh(new THREE.BoxGeometry(bedW, 18, bedL), cloth)
  bed.position.y = -9
  group.add(bed)

  const railW = 54
  const railH = 40
  const railY = 14
  const along = new THREE.BoxGeometry(railW, railH, bedL + railW * 2)
  const across = new THREE.BoxGeometry(bedW, railH, railW)
  for (const side of [-1, 1]) {
    const long = new THREE.Mesh(along, wood)
    long.position.set(side * (bedW / 2 + railW / 2), railY, 0)
    const short = new THREE.Mesh(across, wood)
    short.position.set(0, railY, side * (bedL / 2 + railW / 2))
    group.add(long, short)
  }

  const pocket = new THREE.CylinderGeometry(radius * 1.55, radius * 1.45, 8, 24)
  const mouths = [
    [-bedW / 2, bedL / 2],
    [bedW / 2, bedL / 2],
    [-bedW / 2, -bedL / 2],
    [bedW / 2, -bedL / 2],
    [-bedW / 2, 0],
    [bedW / 2, 0],
  ]
  for (const [x, z] of mouths) {
    const mesh = new THREE.Mesh(pocket, hole)
    mesh.position.set(x, 4, z)
    group.add(mesh)
  }

  const sphere = new THREE.SphereGeometry(radius, 28, 18)
  const facing = endRectangle(100, 160, result.corners)
  const flipX = facing[1][0] >= facing[0][0] ? 1 : -1
  for (const ball of balls) {
    const material = colored(ball.color, 0.38)
    materials.push(material)
    const mesh = new THREE.Mesh(sphere, material)
    mesh.position.set(
      flipX * (ball.tableX - 0.5) * bedW,
      radius,
      (0.5 - ball.tableY / table.aspect) * bedL,
    )
    group.add(mesh)
  }
  setTableOpacity(materials, 0)
  return { group, materials }
}

function colored(color, roughness) {
  return new THREE.MeshStandardMaterial({ color, roughness, metalness: 0.04 })
}

function setTableOpacity(materials, opacity) {
  for (const material of materials) {
    material.transparent = true
    material.opacity = opacity
    material.depthWrite = opacity >= 1
  }
}

function sealTable(materials) {
  for (const material of materials) {
    material.opacity = 1
    material.transparent = false
    material.depthWrite = true
    material.needsUpdate = true
  }
}

function imageToView(corners, imageWidth, imageHeight, viewWidth, viewHeight) {
  const scaleX = viewWidth / imageWidth
  const scaleY = viewHeight / imageHeight
  return corners.map(([x, y]) => [x * scaleX, y * scaleY])
}

function endRectangle(viewWidth, viewHeight, start, aspect = 2) {
  const pad = Math.min(viewWidth, viewHeight) * 0.08
  const limitW = viewWidth - pad * 2
  const limitH = viewHeight - pad * 2
  // Near edge is the table width. Depth runs away from the camera and is `aspect` times longer.
  let rectW = limitW
  let rectH = rectW * aspect
  if (rectH > limitH) {
    rectH = limitH
    rectW = rectH / aspect
  }
  const left = (viewWidth - rectW) / 2
  const right = left + rectW
  const top = (viewHeight - rectH) / 2
  const bottom = top + rectH
  const nearGoesRight = start[1][0] >= start[0][0]
  let corners = nearGoesRight
    ? [[left, bottom], [right, bottom], [right, top], [left, top]]
    : [[right, bottom], [left, bottom], [left, top], [right, top]]
  if (signedArea(start) * signedArea(corners) < 0) {
    corners = corners.map(([x, y]) => [left + right - x, y])
  }
  return corners
}

function frameTable(camera, bedW, bedL) {
  const rail = 80
  const points = []
  for (const x of [-bedW / 2 - rail, bedW / 2 + rail]) {
    for (const y of [0, 50]) {
      for (const z of [-bedL / 2 - rail, bedL / 2 + rail]) {
        points.push(new THREE.Vector3(x, y, z))
      }
    }
  }
  const direction = new THREE.Vector3(0.16, 0.78, 1.05).normalize()
  const margin = 0.9
  const ndc = new THREE.Vector3()
  const fits = (distance) => {
    camera.position.copy(direction).multiplyScalar(distance)
    camera.lookAt(0, 0, 0)
    camera.updateMatrixWorld(true)
    for (const point of points) {
      ndc.copy(point).project(camera)
      if (Math.abs(ndc.x) > margin || Math.abs(ndc.y) > margin || ndc.z < -1 || ndc.z > 1) return false
    }
    return true
  }
  let low = Math.max(bedW, bedL) * 0.35
  let high = Math.max(bedW, bedL) * 5
  if (!fits(high)) return
  for (let step = 0; step < 16; step++) {
    const mid = (low + high) / 2
    if (fits(mid)) high = mid
    else low = mid
  }
  fits(high)
}

function signedArea(points) {
  let area = 0
  for (let index = 0; index < points.length; index++) {
    const current = points[index]
    const next = points[(index + 1) % points.length]
    area += current[0] * next[1] - next[0] * current[1]
  }
  return area
}

function ringColor(color) {
  const value = new THREE.Color(color)
  const luma = 0.3 * value.r + 0.59 * value.g + 0.11 * value.b
  return luma < 0.4 ? 0xf4f4f4 : 0x111111
}

function easeOutCubic(amount) {
  return 1 - (1 - amount) ** 3
}

function disposeObject(object) {
  const geometries = new Set()
  const materials = new Set()
  object.traverse((child) => {
    if (!child.isMesh) return
    if (child.geometry) geometries.add(child.geometry)
    const list = Array.isArray(child.material) ? child.material : [child.material]
    for (const material of list) if (material) materials.add(material)
  })
  for (const geometry of geometries) geometry.dispose()
  for (const material of materials) material.dispose()
}
</script>

<style scoped>
.shell {
  box-sizing: border-box;
  height: 100dvh;
  display: grid;
  grid-template-rows: minmax(0, 1fr) auto minmax(0, 1.2fr);
  justify-items: center;
  background: var(--black);
  color: var(--white);
  overflow: hidden;
  font-family: system-ui, sans-serif;
}

.panel {
  grid-row: 2;
  box-sizing: border-box;
  width: min(100dvw, calc(100dvh * 9 / 16));
  aspect-ratio: 9 / 16;
  max-height: 100dvh;
  display: flex;
  flex-direction: column;
  min-height: 0;
}

.top {
  flex: none;
  display: flex;
  align-items: center;
  height: 2.75rem;
  padding: 0 0.5rem;
  z-index: 1;
}

.back {
  width: 2.75rem;
  height: 2.75rem;
  display: grid;
  place-items: center;
  border: 0;
  padding: 0;
  background: transparent;
  color: var(--white);
  cursor: pointer;
  -webkit-tap-highlight-color: transparent;
}

.back svg {
  width: 1.5rem;
  height: 1.5rem;
}

.back path {
  fill: none;
  stroke: currentColor;
  stroke-width: 2;
  stroke-linecap: round;
}

.stage {
  flex: 1;
  min-height: 0;
  display: grid;
  place-items: center;
  container-type: size;
}

.frame {
  position: relative;
  width: min(100cqw, calc(100cqh * 3 / 4));
  aspect-ratio: 3 / 4;
  overflow: hidden;
  background: var(--black);
}

.view {
  display: block;
  width: 100%;
  height: 100%;
  touch-action: none;
}

.notice {
  position: absolute;
  inset: 0;
  display: flex;
  align-items: center;
  justify-content: center;
  margin: 0;
  padding: 1rem;
  text-align: center;
  font-size: 0.95rem;
  font-weight: 600;
  line-height: 1.5;
}

.bottom {
  flex: none;
  min-height: 5.25rem;
}
</style>
