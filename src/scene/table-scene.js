import * as THREE from 'three'
import { alignedView, createCamera, lerpRect, obliqueView, placeCamera, revealProgress, topView } from './camera-path.js'
import { MOTION } from '../ui/motion.js'
import { nearestBall } from './highlight.js'
import { ballScreenRadius, buildScene, disposeScene, setBallHighlight, setPivotMarker } from './table-model.js'

const PAN_SENSITIVITY = 0.5

// 全屏三维球桌。画布铺满 container，静止时不渲染。
// layout() 返回照片在 container 里的位置 { x, y, width, height }，单位 CSS 像素。
export function createTableScene(container, result, layout, notify) {
  const renderer = new THREE.WebGLRenderer({ antialias: true, alpha: true })
  renderer.setClearColor(0x000000, 0)
  renderer.outputColorSpace = THREE.SRGBColorSpace
  const canvas = renderer.domElement
  canvas.style.cssText = 'position:absolute;inset:0;display:block;width:100%;height:100%;touch-action:none'
  container.appendChild(canvas)

  const scene = buildScene(result)
  const camera = createCamera()
  const aligned = alignedView(result.pose)
  const { length, width: tableWidth } = result.table

  let size = null
  let finish = null
  let overhead = null
  let preset = 'oblique'
  let customView = null
  let move = 0
  let panning = false
  let flight = 0
  let frameId = 0
  let interactive = false
  let touched = false
  let disposed = false
  let stopReveal = null
  const target = new THREE.Vector3()
  const pointers = new Map()
  let pinch = 0
  let highlight = -1
  const table = scene.children.find((child) => child.userData?.balls)
  const ballMeshes = table?.userData.balls || []
  const ballRadius = table?.userData.ballRadius || 0
  const panLimit = table?.userData.panLimit || { x: length / 2, y: tableWidth / 2 }

  function resize() {
    const width = canvas.clientWidth
    const height = canvas.clientHeight
    if (width < 2 || height < 2) return false
    if (size?.width === width && size?.height === height) return true
    size = { x: 0, y: 0, width, height }
    renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 2))
    renderer.setSize(width, height, false)
    finish = obliqueView(length, tableWidth, width / height)
    overhead = topView(length, tableWidth, width / height)
    return true
  }

  function draw() {
    if (disposed || !resize()) return
    const rect = move >= 1 ? size : lerpRect(layout(), size, move)
    if (!touched) placeCamera(camera, aligned, finish, move)
    camera.aspect = rect.width / rect.height
    camera.updateProjectionMatrix()
    camera.updateMatrixWorld(true)
    updateHighlight()
    setPivotMarker(scene, panning && move >= 1, target.x, target.y)
    renderer.setViewport(rect.x, size.height - rect.y - rect.height, Math.max(1, rect.width), Math.max(1, rect.height))
    renderer.render(scene, camera)
  }

  // 瞄准点是屏幕中心。只在平移模式里挑选离它最近的球。
  function updateHighlight() {
    const next = panning && size ? pickBall() : -1
    setBallHighlight(scene, next, camera, size?.width || 0, size?.height || 0)
    if (next === highlight) return
    highlight = next
    notify?.({ view: preset, highlight })
  }

  function pickBall() {
    const projected = []
    const indexes = []
    ballMeshes.forEach((mesh, index) => {
      const world = mesh.getWorldPosition(new THREE.Vector3())
      const center = world.clone().project(camera)
      if (center.z <= -1 || center.z >= 1) return
      projected.push({
        x: (center.x * 0.5 + 0.5) * size.width,
        y: (-center.y * 0.5 + 0.5) * size.height,
        radius: ballScreenRadius(camera, world, ballRadius, size.width, size.height),
      })
      indexes.push(index)
    })
    const local = nearestBall(projected, size.width / 2, size.height / 2, 28)
    return local < 0 ? -1 : indexes[local]
  }

  // 交互期间逐帧推进阻尼，停下后不再请求下一帧。
  function requestDraw() {
    if (frameId || disposed || stopReveal) return
    frameId = requestAnimationFrame(() => {
      frameId = 0
      draw()
    })
  }

  function enableControls() {
    interactive = true
    target.set(0, 0, 0)
  }

  function offset() {
    return camera.position.clone().sub(target)
  }

  function placeOrbit(radius, theta, phi) {
    const clamped = Math.min(length * 4, Math.max(length * 0.35, radius))
    const polar = Math.min(Math.PI / 2.05, Math.max(0.04, phi))
    camera.up.set(0, 0, 1)
    camera.position.set(
      target.x + clamped * Math.sin(polar) * Math.cos(theta),
      target.y + clamped * Math.sin(polar) * Math.sin(theta),
      target.z + clamped * Math.cos(polar),
    )
    camera.lookAt(target)
    camera.updateMatrixWorld(true)
  }

  function orbitBy(dx, dy) {
    const current = offset()
    const radius = current.length()
    const theta = Math.atan2(current.y, current.x) - dx * 0.005
    const phi = Math.acos(THREE.MathUtils.clamp(current.z / radius, -1, 1)) - dy * 0.005
    placeOrbit(radius, theta, phi)
  }

  function zoomBy(scale) {
    const current = offset()
    placeOrbit(current.length() * scale, Math.atan2(current.y, current.x), Math.acos(THREE.MathUtils.clamp(current.z / current.length(), -1, 1)))
  }

  // 平移只在桌面平面内移动相机和目标，高度不变。
  function panBy(dx, dy) {
    if (!size) return
    const distance = offset().length()
    const span = 2 * Math.tan(THREE.MathUtils.degToRad(camera.fov) / 2) * distance
    const right = new THREE.Vector3().setFromMatrixColumn(camera.matrixWorld, 0)
    const forward = new THREE.Vector3().setFromMatrixColumn(camera.matrixWorld, 1)
    right.z = 0
    forward.z = 0
    if (right.lengthSq() < 1e-6) right.set(1, 0, 0)
    if (forward.lengthSq() < 1e-6) forward.set(0, 1, 0)
    right.normalize()
    forward.normalize()
    const shift = right.multiplyScalar(-dx / size.width * span).add(forward.multiplyScalar(dy / size.height * span))
    shift.multiplyScalar(PAN_SENSITIVITY)
    // 旋转中心停在凸起台呢的内沿以内，相机跟着同一段位移走。
    const nextX = THREE.MathUtils.clamp(target.x + shift.x, -panLimit.x, panLimit.x)
    const nextY = THREE.MathUtils.clamp(target.y + shift.y, -panLimit.y, panLimit.y)
    shift.set(nextX - target.x, nextY - target.y, 0)
    camera.position.add(shift)
    target.add(shift)
  }

  function rememberCustom() {
    customView = {
      position: camera.position.clone(),
      quaternion: camera.quaternion.clone(),
      target: target.clone(),
      fov: camera.fov,
      up: new THREE.Vector3(0, 0, 1),
      scale: new THREE.Vector3(1, 1, 1),
    }
  }

  const observer = new ResizeObserver(requestDraw)
  observer.observe(canvas)

  // 先画一帧，把着色器编译提前做完。
  try {
    draw()
  } catch (error) {
    dispose()
    throw error
  }

  function reveal(timing, onProgress) {
    return new Promise((resolve) => {
      cancelAnimationFrame(frameId)
      const started = performance.now()
      stopReveal = resolve
      const tick = (now) => {
        const progress = revealProgress(now - started, timing)
        move = progress.move
        draw()
        onProgress(progress)
        if (!progress.done) {
          frameId = requestAnimationFrame(tick)
          return
        }
        frameId = 0
        stopReveal = null
        if (finish) enableControls()
        resolve()
      }
      frameId = requestAnimationFrame(tick)
    })
  }

  function dispose() {
    if (disposed) return
    disposed = true
    cancelAnimationFrame(frameId)
    observer.disconnect()
    stopReveal?.()
    stopReveal = null
    disposeScene(scene)
    renderer.dispose()
    renderer.forceContextLoss()
    cancelAnimationFrame(flight)
    canvas.remove()
  }

  function snapshot() {
    return {
      position: camera.position.clone(),
      quaternion: camera.quaternion.clone(),
      scale: camera.scale.clone(),
      fov: camera.fov,
      up: camera.up.clone(),
    }
  }

  function flyTo(view) {
    cancelAnimationFrame(flight)
    const from = snapshot()
    const fromTarget = target.clone()
    const toTarget = view.target ? view.target.clone() : new THREE.Vector3()
    const started = performance.now()
    touched = true
    const tick = (now) => {
      const amount = Math.min(1, (now - started) / MOTION.view)
      const eased = amount < 0.5 ? 2 * amount * amount : 1 - ((-2 * amount + 2) ** 2) / 2
      camera.up.set(0, 0, 1)
      placeCamera(camera, from, view, eased)
      target.lerpVectors(fromTarget, toTarget, eased)
      camera.lookAt(target)
      draw()
      if (amount < 1) flight = requestAnimationFrame(tick)
      else flight = 0
    }
    flight = requestAnimationFrame(tick)
  }

  canvas.addEventListener('pointerdown', (event) => {
    if (!interactive || flight) return
    canvas.setPointerCapture?.(event.pointerId)
    pointers.set(event.pointerId, { x: event.clientX, y: event.clientY })
    if (pointers.size === 2) pinch = pointerDistance()
    if (!panning && preset !== 'custom' && preset !== 'locked') {
      preset = 'custom'
      notify?.(preset)
    }
    touched = true
  })
  canvas.addEventListener('pointermove', (event) => {
    const prev = pointers.get(event.pointerId)
    if (!prev) return
    const dx = event.clientX - prev.x
    const dy = event.clientY - prev.y
    prev.x = event.clientX
    prev.y = event.clientY
    if (pointers.size === 2) {
      const next = pointerDistance()
      if (pinch > 0) zoomBy(pinch / next)
      pinch = next
    } else if (panning) {
      panBy(dx, dy)
      if (preset !== 'custom' && (dx || dy)) {
        preset = 'custom'
        notify?.(preset)
      }
    } else orbitBy(dx, dy)
    requestDraw()
  })
  const endPointer = (event) => {
    pointers.delete(event.pointerId)
    if (pointers.size < 2) pinch = 0
    if (preset === 'custom') rememberCustom()
  }
  canvas.addEventListener('pointerup', endPointer)
  canvas.addEventListener('pointercancel', endPointer)
  canvas.addEventListener('wheel', (event) => {
    if (!interactive || flight || !event.deltaY) return
    event.preventDefault()
    // 没拖过时 draw() 会把镜头放回预设视角，滚轮缩放必须先记下已经动过相机。
    touched = true
    const step = event.deltaMode === 1 ? event.deltaY : event.deltaY / 100
    zoomBy(1.08 ** step)
    if (preset !== 'custom' && preset !== 'locked') {
      preset = 'custom'
      notify?.(preset)
    }
    if (preset === 'custom') rememberCustom()
    requestDraw()
  }, { passive: false })

  function pointerDistance() {
    const [a, b] = [...pointers.values()]
    return Math.hypot(a.x - b.x, a.y - b.y)
  }

  return {
    reveal,
    dispose,
    setView(name) {
      if (!interactive || !['oblique', 'top', 'custom'].includes(name)) return preset
      if (preset === 'custom') rememberCustom()
      preset = name
      if (name === 'custom') {
        if (customView) flyTo(customView)
      } else {
        flyTo({ ...(name === 'top' ? overhead : finish), target: new THREE.Vector3() })
      }
      notify?.(preset)
      return preset
    },
    cycleView() {
      // 锁定不在视角循环里。从锁定离开时回到斜俯视。
      if (preset === 'locked') return this.setView('oblique')
      const order = ['oblique', 'top', 'custom']
      return this.setView(order[(order.indexOf(preset) + 1) % order.length])
    },
    lockBall() {
      const ball = ballMeshes[highlight]
      if (!interactive || panning === false || !ball || flight) return preset
      panning = false
      pointers.clear()
      preset = 'locked'
      const center = ball.getWorldPosition(new THREE.Vector3())
      flyTo({ ...snapshot(), target: center })
      notify?.(preset)
      return preset
    },
    setPan(enabled) {
      panning = !!enabled
      pointers.clear()
      requestDraw()
    },
    viewName() {
      return preset
    },
  }
}

