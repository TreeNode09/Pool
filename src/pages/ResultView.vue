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
          <canvas ref="photoEl" class="photo"></canvas>
          <canvas ref="canvasEl" class="view"></canvas>
          <div ref="scanEl" class="scan"></div>
          <p v-if="errorText" class="notice">{{ errorText }}</p>
        </div>
      </div>

      <footer class="bottom">
        <div class="shutter-space" aria-hidden="true"></div>
      </footer>
    </div>
  </div>
</template>

<script setup>
import { onBeforeUnmount, onMounted, ref, watch } from 'vue'
import * as THREE from 'three'
import { OrbitControls } from 'three/addons/controls/OrbitControls.js'
import { solveAlignedPose } from '../render/pose.js'
import { poseTransform } from '../render/table-view.js'

const props = defineProps({
  shot: { type: Object, required: true },
  reveal: { type: Boolean, default: true },
})
const emit = defineEmits(['back', 'ready'])

const canvasEl = ref(null)
const photoEl = ref(null)
const scanEl = ref(null)
const errorText = ref('')

const HOLD_MS = 80
const SCAN_MS = 1100
const MOVE_MS = 1100
const DIM_AMOUNT = 0.45

let frameId = 0
let alive = true
let cleanup = null

onMounted(() => {
  const canvas = canvasEl.value
  const photoCanvas = photoEl.value
  const scanLine = scanEl.value
  const shot = props.shot
  if (!canvas || !photoCanvas || !shot?.canvas || !shot.result?.corners) {
    errorText.value = '无法显示球桌'
    emit('ready')
    return
  }
  try {
    start(canvas, photoCanvas, scanLine, shot)
    emit('ready')
  } catch (error) {
    errorText.value = '无法显示球桌'
    console.error(error)
    emit('ready')
  }
})

onBeforeUnmount(() => {
  alive = false
  cancelAnimationFrame(frameId)
  cleanup?.()
  cleanup = null
})

function start(canvas, photoCanvas, scanLine, shot) {
  const { result } = shot
  const view = canvas
  const renderer = new THREE.WebGLRenderer({ canvas: view, antialias: true, alpha: true })
  renderer.setClearColor(0x000000, 0)
  renderer.outputColorSpace = THREE.SRGBColorSpace
  renderer.autoClear = false

  const imageAspect = result.imageWidth / result.imageHeight
  const tableScene = new THREE.Scene()
  const persp = new THREE.PerspectiveCamera(36, imageAspect, 10, 1e6)
  persp.up.set(0, 0, 1)
  tableScene.add(buildTable(result))
  tableScene.add(new THREE.HemisphereLight(0xfff6e8, 0x16301c, 0.72))
  const sun = new THREE.DirectionalLight(0xffffff, 1.25)
  sun.position.set(-result.table.length * 0.35, result.table.width * 0.2, result.table.length * 0.8)
  tableScene.add(sun)

  const aligned = alignCamera(result)
  let finish = null
  let finishSize = ''
  const controls = new OrbitControls(persp, view)
  controls.target.set(0, 0, 0)
  controls.enableDamping = true
  controls.dampingFactor = 0.08
  controls.enablePan = false
  controls.minDistance = result.table.length * 0.35
  controls.maxDistance = result.table.length * 4
  controls.minPolarAngle = 0.18
  controls.maxPolarAngle = Math.PI / 2.05
  controls.touches.ONE = THREE.TOUCH.ROTATE
  controls.touches.TWO = THREE.TOUCH.DOLLY_PAN
  controls.enabled = false
  let dragged = false
  view.addEventListener('pointerdown', () => {
    if (!dragged) controls.update()
    dragged = true
  })

  let started = props.reveal ? performance.now() : 0
  let revealed = props.reveal
  let settled = false
  let looping = false
  const tick = (now) => {
    if (!alive) return
    frameId = requestAnimationFrame(tick)
    paint(now)
  }
  const startLoop = () => {
    if (looping || !alive) return
    looping = true
    frameId = requestAnimationFrame(tick)
  }
  const stopReveal = watch(() => props.reveal, (reveal) => {
    if (!reveal || revealed) return
    revealed = true
    started = performance.now()
    paint(started)
    startLoop()
  })

  const stop = () => {
    stopReveal()
    controls.dispose()
    disposeObject(tableScene)
    renderer.dispose()
  }

  const paint = (now) => {
    const frame = resize(renderer)
    if (!frame) return
    const elapsed = revealed ? now - started : 0
    const scanStart = HOLD_MS
    const scanEnd = HOLD_MS + SCAN_MS
    const scanRaw = elapsed <= scanStart ? 0 : Math.min(1, (elapsed - scanStart) / SCAN_MS)
    const scan = easeInOutCubic(scanRaw)
    const move = elapsed <= scanEnd ? 0 : Math.min(1, (elapsed - scanEnd) / MOVE_MS)
    const eased = move === 0 || move === 1 ? move : easeOutCubic(move)
    revealScan(canvas, scanLine, scan)
    const photoRect = contain(frame.cssWidth, frame.cssHeight, imageAspect)
    const fullRect = { x: 0, y: 0, width: frame.cssWidth, height: frame.cssHeight }
    const viewRect = lerpRect(photoRect, fullRect, eased)
    drawPhoto(photoCanvas, shot, photoRect, frame)
    const sizeKey = `${frame.cssWidth}x${frame.cssHeight}`
    if (sizeKey !== finishSize) {
      persp.aspect = frame.cssWidth / frame.cssHeight
      persp.matrixAutoUpdate = true
      finish = obliqueView(persp, result.table.length, result.table.width)
      finishSize = sizeKey
      if (aligned?.matrix && eased === 0) {
        persp.matrixAutoUpdate = false
        persp.matrix.copy(aligned.matrix)
        persp.matrixWorldNeedsUpdate = true
        persp.fov = aligned.fov
      }
    }
    if (!settled && eased > 0 && finish) {
      if (aligned && eased < 1) blendView(persp, aligned, finish, eased)
      else applyView(persp, finish)
    }
    persp.aspect = viewRect.width / viewRect.height
    persp.updateProjectionMatrix()
    photoCanvas.style.opacity = String(1 - eased)
    if (eased === 1 && finish) {
      if (!dragged) {
        applyView(persp, finish)
        persp.aspect = frame.cssWidth / frame.cssHeight
        persp.updateProjectionMatrix()
      }
      if (!settled) {
        settled = true
        controls.enabled = true
      }
    }
    renderer.setScissorTest(false)
    renderer.setViewport(0, 0, frame.cssWidth, frame.cssHeight)
    renderer.clear()
    renderer.setViewport(
      viewRect.x,
      frame.cssHeight - viewRect.y - viewRect.height,
      Math.max(1, viewRect.width),
      Math.max(1, viewRect.height),
    )
    if (persp.matrixAutoUpdate) persp.updateMatrixWorld(true)
    renderer.render(tableScene, persp)
    if (controls.enabled && dragged) controls.update()
  }
  cleanup = stop
  paint(performance.now())
  if (revealed) startLoop()
}

function alignCamera(result) {
  const cv = globalThis.cv
  if (typeof cv?.solvePnP !== 'function' && typeof cv?.solvePnPGeneric !== 'function') return null
  const pose = solveAlignedPose(cv, result.corners, result.table, result.imageWidth, result.imageHeight)
  if (!pose) return null
  const transform = poseTransform(pose)
  transform.aspect = result.imageWidth / result.imageHeight
  return transform
}

function obliqueView(camera, length, width) {
  const rail = 80
  const points = []
  for (const x of [-length / 2 - rail, length / 2 + rail]) {
    for (const y of [-width / 2 - rail, width / 2 + rail]) {
      for (const z of [0, 50]) points.push(new THREE.Vector3(x, y, z))
    }
  }
  const direction = new THREE.Vector3(-1.05, 0.0, 0.78).normalize()
  camera.up.set(0, 0, 1)
  const saved = camera.fov
  camera.fov = 36
  const ndc = new THREE.Vector3()
  const margin = 0.78
  const place = (distance) => {
    camera.position.copy(direction).multiplyScalar(distance)
    camera.lookAt(0, 0, 0)
    camera.updateProjectionMatrix()
    camera.updateMatrixWorld(true)
  }
  const fits = (distance) => {
    place(distance)
    for (const point of points) {
      ndc.copy(point).project(camera)
      if (Math.abs(ndc.x) > margin || Math.abs(ndc.y) > margin || ndc.z < -1 || ndc.z > 1) return false
    }
    return true
  }
  let low = Math.max(length, width) * 0.35
  let high = Math.max(length, width) * 6
  if (!fits(high)) high = Math.max(length, width) * 12
  for (let step = 0; step < 18; step++) {
    const mid = (low + high) / 2
    if (fits(mid)) high = mid
    else low = mid
  }
  place(high)
  const view = {
    position: camera.position.clone(),
    quaternion: camera.quaternion.clone(),
    scale: new THREE.Vector3(1, 1, 1),
    fov: camera.fov,
    aspect: camera.aspect,
  }
  camera.fov = saved
  return view
}

function blendView(camera, from, to, amount) {
  camera.matrixAutoUpdate = true
  camera.up.set(0, 0, 1)
  camera.position.lerpVectors(from.position, to.position, amount)
  camera.quaternion.slerpQuaternions(from.quaternion, to.quaternion, amount)
  camera.scale.lerpVectors(from.scale, to.scale, amount)
  camera.fov = from.fov + (to.fov - from.fov) * amount
}

function applyView(camera, view) {
  camera.matrixAutoUpdate = true
  camera.up.set(0, 0, 1)
  camera.scale.set(1, 1, 1)
  camera.position.copy(view.position)
  camera.lookAt(0, 0, 0)
  camera.fov = view.fov
  camera.updateMatrixWorld(true)
}

function resize(renderer) {
  const frame = renderer.domElement.parentElement
  if (!frame) return null
  const cssWidth = frame.clientWidth
  const cssHeight = frame.clientHeight
  if (cssWidth < 2 || cssHeight < 2) return null
  const ratio = Math.min(window.devicePixelRatio || 1, 2)
  const bufferWidth = Math.max(1, Math.round(cssWidth * ratio))
  const bufferHeight = Math.max(1, Math.round(cssHeight * ratio))
  if (renderer.domElement.width !== bufferWidth || renderer.domElement.height !== bufferHeight) {
    renderer.setPixelRatio(ratio)
    renderer.setSize(cssWidth, cssHeight, false)
  }
  return { cssWidth, cssHeight, bufferWidth, bufferHeight }
}

function contain(frameWidth, frameHeight, imageAspect) {
  const frameAspect = frameWidth / frameHeight
  const width = frameAspect > imageAspect ? frameHeight * imageAspect : frameWidth
  const height = frameAspect > imageAspect ? frameHeight : frameWidth / imageAspect
  return {
    x: (frameWidth - width) / 2,
    y: (frameHeight - height) / 2,
    width,
    height,
  }
}

function lerpRect(from, to, amount) {
  const mix = (start, end) => start + (end - start) * amount
  return {
    x: mix(from.x, to.x),
    y: mix(from.y, to.y),
    width: mix(from.width, to.width),
    height: mix(from.height, to.height),
  }
}

function revealScan(view, line, amount) {
  if (amount <= 0) {
    view.style.clipPath = 'inset(0 0 100% 0)'
  } else if (amount >= 1) {
    view.style.clipPath = ''
  } else {
    view.style.clipPath = `inset(0 0 ${(1 - amount) * 100}% 0)`
  }
  if (!line) return
  const running = amount > 0 && amount < 1
  line.style.opacity = running ? '1' : '0'
  line.style.top = `${amount * 100}%`
}

function drawPhoto(dest, shot, rect, frame) {
  const source = shot.canvas
  const ratio = frame.bufferWidth / frame.cssWidth
  if (dest.width !== frame.bufferWidth || dest.height !== frame.bufferHeight) {
    dest.width = frame.bufferWidth
    dest.height = frame.bufferHeight
  }
  const ctx = dest.getContext('2d')
  if (!ctx) return
  ctx.setTransform(ratio, 0, 0, ratio, 0, 0)
  ctx.clearRect(0, 0, frame.cssWidth, frame.cssHeight)
  ctx.drawImage(source, rect.x, rect.y, rect.width, rect.height)
  const corners = detectionCorners(shot, rect)
  ctx.fillStyle = `rgba(0, 0, 0, ${DIM_AMOUNT})`
  ctx.fillRect(0, 0, frame.cssWidth, frame.cssHeight)
  if (corners) {
    ctx.save()
    traceQuad(ctx, corners)
    ctx.clip()
    ctx.drawImage(source, rect.x, rect.y, rect.width, rect.height)
    ctx.restore()
  }
  if (corners) drawDetectionFrame(ctx, corners, frame)
}

function detectionCorners(shot, rect) {
  if (shot.frame?.length === 4) return shot.frame.map((side) => side.start)
  if (!shot.result?.corners) return null
  const { imageWidth, imageHeight } = shot.result
  return shot.result.corners.map(([x, y]) => [
    rect.x + (x / imageWidth) * rect.width,
    rect.y + (y / imageHeight) * rect.height,
  ])
}

function drawDetectionFrame(ctx, corners, frame) {
  const shortSide = Math.min(frame.cssWidth, frame.cssHeight)
  ctx.save()
  ctx.strokeStyle = '#fff'
  ctx.lineJoin = 'round'
  ctx.lineCap = 'round'
  ctx.lineWidth = Math.max(1.5, shortSide * 0.004)
  traceQuad(ctx, corners)
  ctx.stroke()
  const cx = corners.reduce((sum, point) => sum + point[0], 0) / corners.length
  const cy = corners.reduce((sum, point) => sum + point[1], 0) / corners.length
  ctx.lineWidth = Math.max(2.5, shortSide * 0.012)
  for (let index = 0; index < corners.length; index += 1) {
    const corner = corners[index]
    const previous = corners[(index + corners.length - 1) % corners.length]
    const next = corners[(index + 1) % corners.length]
    const ox = corner[0] - cx
    const oy = corner[1] - cy
    const span = Math.hypot(ox, oy) || 1
    const travel = shortSide * 0.028
    const x = corner[0] + (ox / span) * travel
    const y = corner[1] + (oy / span) * travel
    const arm = Math.min(span * 0.28, shortSide * 0.07)
    const towardPrevious = unit(corner, previous)
    const towardNext = unit(corner, next)
    ctx.beginPath()
    ctx.moveTo(x + towardPrevious.x * arm, y + towardPrevious.y * arm)
    ctx.lineTo(x, y)
    ctx.lineTo(x + towardNext.x * arm, y + towardNext.y * arm)
    ctx.stroke()
  }
  ctx.restore()
}

function traceQuad(ctx, corners) {
  ctx.beginPath()
  corners.forEach((point, index) => {
    if (index === 0) ctx.moveTo(point[0], point[1])
    else ctx.lineTo(point[0], point[1])
  })
  ctx.closePath()
}

function unit(from, to) {
  const x = to[0] - from[0]
  const y = to[1] - from[1]
  const length = Math.hypot(x, y) || 1
  return { x: x / length, y: y / length }
}

function buildTable(result) {
  const { table, balls } = result
  const bedW = table.width
  const bedL = table.length
  const radius = table.ballOnWidth * bedW / 2
  const group = new THREE.Group()
  const cloth = colored(0x0e6b38, 0.88)
  const wood = colored(0x5c3a22, 0.72)
  const hole = colored(0x070707, 0.95)
  const bed = new THREE.Mesh(new THREE.BoxGeometry(bedL, bedW, 18), cloth)
  bed.position.z = -9
  group.add(bed)

  const railW = 54
  const railH = 40
  const along = new THREE.BoxGeometry(bedL + railW * 2, railW, railH)
  const across = new THREE.BoxGeometry(railW, bedW, railH)
  for (const side of [-1, 1]) {
    const long = new THREE.Mesh(along, wood)
    long.position.set(0, side * (bedW / 2 + railW / 2), railH / 2)
    const short = new THREE.Mesh(across, wood)
    short.position.set(side * (bedL / 2 + railW / 2), 0, railH / 2)
    group.add(long, short)
  }

  const pocket = new THREE.CylinderGeometry(radius * 1.55, radius * 1.45, 8, 24)
  pocket.rotateX(Math.PI / 2)
  const mouths = [
    [-bedL / 2, -bedW / 2],
    [bedL / 2, -bedW / 2],
    [-bedL / 2, bedW / 2],
    [bedL / 2, bedW / 2],
    [0, -bedW / 2],
    [0, bedW / 2],
  ]
  for (const [x, y] of mouths) {
    const mesh = new THREE.Mesh(pocket, hole)
    mesh.position.set(x, y, 4)
    group.add(mesh)
  }

  const sphere = new THREE.SphereGeometry(radius, 28, 18)
  for (const ball of balls) {
    const mesh = new THREE.Mesh(sphere, colored(ball.color, 0.38))
    mesh.position.set(
      (ball.tableY / table.aspect - 0.5) * bedL,
      (ball.tableX - 0.5) * bedW,
      radius,
    )
    group.add(mesh)
  }
  return group
}

function colored(color, roughness) {
  return new THREE.MeshStandardMaterial({ color, roughness, metalness: 0.04 })
}

function easeOutCubic(amount) {
  return 1 - (1 - amount) ** 3
}

function easeInOutCubic(amount) {
  return amount < 0.5 ? 4 * amount * amount * amount : 1 - ((-2 * amount + 2) ** 3) / 2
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

.photo,
.view {
  position: absolute;
  inset: 0;
  display: block;
  width: 100%;
  height: 100%;
}

.view {
  touch-action: none;
}

.scan {
  position: absolute;
  left: 0;
  right: 0;
  z-index: 2;
  height: 2px;
  margin-top: -1px;
  background: #fff;
  box-shadow: 0 0 16px 4px #fff;
  pointer-events: none;
  opacity: 0;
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
  display: flex;
  align-items: center;
  justify-content: center;
  min-height: 5.25rem;
  padding: 0.35rem 0 0.6rem;
}

.shutter-space {
  width: clamp(4rem, 18vw, 5.25rem);
  height: clamp(4rem, 18vw, 5.25rem);
}
</style>
