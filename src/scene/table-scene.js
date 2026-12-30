import * as THREE from 'three'
import { OrbitControls } from 'three/addons/controls/OrbitControls.js'
import { alignedView, createCamera, lerpRect, obliqueView, placeCamera, revealProgress } from './camera-path.js'
import { buildScene, disposeScene } from './table-model.js'

// 全屏三维球桌。画布铺满 container，静止时不渲染。
// layout() 返回照片在 container 里的位置 { x, y, width, height }，单位 CSS 像素。
export function createTableScene(container, result, layout) {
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
  let move = 0
  let frameId = 0
  let controls = null
  let touched = false
  let inFrame = false
  let disposed = false
  let stopReveal = null

  function resize() {
    const width = canvas.clientWidth
    const height = canvas.clientHeight
    if (width < 2 || height < 2) return false
    if (size?.width === width && size?.height === height) return true
    size = { x: 0, y: 0, width, height }
    renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 2))
    renderer.setSize(width, height, false)
    finish = obliqueView(length, tableWidth, width / height)
    return true
  }

  function draw() {
    if (disposed || !resize()) return
    const rect = move >= 1 ? size : lerpRect(layout(), size, move)
    if (!touched) placeCamera(camera, aligned, finish, move)
    camera.aspect = rect.width / rect.height
    camera.updateProjectionMatrix()
    renderer.setViewport(rect.x, size.height - rect.y - rect.height, Math.max(1, rect.width), Math.max(1, rect.height))
    renderer.render(scene, camera)
  }

  // 交互期间逐帧推进阻尼，停下后不再请求下一帧。
  function requestDraw() {
    if (frameId || disposed || stopReveal) return
    frameId = requestAnimationFrame(() => {
      frameId = 0
      if (controls && touched) {
        inFrame = true
        controls.update()
        inFrame = false
      }
      draw()
    })
  }

  function enableControls() {
    controls = new OrbitControls(camera, canvas)
    controls.target.set(0, 0, 0)
    controls.enableDamping = true
    controls.dampingFactor = 0.08
    controls.enablePan = false
    controls.minDistance = length * 0.35
    controls.maxDistance = length * 4
    controls.minPolarAngle = 0.18
    controls.maxPolarAngle = Math.PI / 2.05
    controls.touches.ONE = THREE.TOUCH.ROTATE
    controls.touches.TWO = THREE.TOUCH.DOLLY_PAN
    controls.update()
    controls.addEventListener('start', () => {
      touched = true
    })
    const last = camera.position.clone()
    controls.addEventListener('change', () => {
      touched = true
      // 阻尼末尾的位移肉眼看不出来，提前停下。
      const moved = last.distanceTo(camera.position)
      if (moved < camera.position.length() * 2e-4 && inFrame) return
      last.copy(camera.position)
      requestDraw()
    })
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
    controls?.dispose()
    disposeScene(scene)
    renderer.dispose()
    renderer.forceContextLoss()
    canvas.remove()
  }

  return { reveal, dispose }
}
