import * as THREE from 'three'

const OBLIQUE_FOV = 36

export function createCamera() {
  const camera = new THREE.PerspectiveCamera(OBLIQUE_FOV, 1, 10, 1e6)
  camera.up.set(0, 0, 1)
  return camera
}

// OpenCV 相机 X 朝右、Y 朝下、Z 朝前。Three.js 相机 X 朝右、Y 朝上、看着 -Z。
export function alignedView(pose) {
  if (!pose) return null
  const r = pose.rotation
  const p = pose.position
  const matrix = new THREE.Matrix4().set(
    r[0], -r[3], -r[6], p[0],
    r[1], -r[4], -r[7], p[1],
    r[2], -r[5], -r[8], p[2],
    0, 0, 0, 1,
  )
  const position = new THREE.Vector3()
  const quaternion = new THREE.Quaternion()
  const scale = new THREE.Vector3()
  matrix.decompose(position, quaternion, scale)
  return {
    position,
    quaternion,
    scale,
    fov: 2 * Math.atan(pose.height / (2 * pose.focalLength)) * 180 / Math.PI,
  }
}

export function obliqueView(length, width, aspect) {
  return fitView(length, width, aspect, new THREE.Vector3(-1.05, 0.0, 0.78).normalize(), new THREE.Vector3(0, 0, 1))
}

// 正俯视。长边沿屏幕上下。相机略微偏离法线，转动时才能一直以桌面法线为轴。
export function topView(length, width, aspect) {
  // 斜俯视从 -X 一侧看过去，近端在屏幕下方。正俯视也停在同一侧，否则台面会转过 180 度。
  return fitView(length, width, aspect, new THREE.Vector3(-0.001, 0, 1).normalize(), new THREE.Vector3(0, 0, 1))
}

// 沿给定方向放置相机，距离算到刚好装下整张球桌。
function fitView(length, width, aspect, direction, up) {
  const camera = createCamera()
  camera.aspect = aspect
  camera.up.copy(up)
  camera.updateProjectionMatrix()
  const rail = 80
  const points = []
  for (const x of [-length / 2 - rail, length / 2 + rail]) {
    for (const y of [-width / 2 - rail, width / 2 + rail]) {
      for (const z of [0, 50]) points.push(new THREE.Vector3(x, y, z))
    }
  }
  const ndc = new THREE.Vector3()
  const margin = 0.78
  const place = (distance) => {
    camera.position.copy(direction).multiplyScalar(distance)
    camera.lookAt(0, 0, 0)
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
  return {
    position: camera.position.clone(),
    quaternion: camera.quaternion.clone(),
    scale: new THREE.Vector3(1, 1, 1),
    fov: OBLIQUE_FOV,
    up: up.clone(),
  }
}

export function placeCamera(camera, from, to, amount) {
  if (!from || amount >= 1) {
    camera.scale.set(1, 1, 1)
    camera.position.copy(to.position)
    camera.lookAt(to.target || new THREE.Vector3())
    camera.fov = to.fov
  } else {
    camera.position.lerpVectors(from.position, to.position, amount)
    camera.quaternion.slerpQuaternions(from.quaternion, to.quaternion, amount)
    camera.scale.lerpVectors(from.scale || camera.scale, to.scale || camera.scale, amount)
    camera.fov = from.fov + (to.fov - from.fov) * amount
  }
  camera.updateMatrixWorld(true)
}

export function lerpRect(from, to, amount) {
  const mix = (start, end) => start + (end - start) * amount
  return {
    x: mix(from.x, to.x),
    y: mix(from.y, to.y),
    width: mix(from.width, to.width),
    height: mix(from.height, to.height),
  }
}

const clamp01 = (value) => Math.min(1, Math.max(0, value))
const easeOutCubic = (t) => 1 - (1 - t) ** 3
const easeInOutCubic = (t) => (t < 0.5 ? 4 * t * t * t : 1 - ((-2 * t + 2) ** 3) / 2)

// 完成动画的时间线：先扫描，再移动镜头。
export function revealProgress(elapsed, { scanHold, scan, move }) {
  const scanned = clamp01((elapsed - scanHold) / scan)
  const moved = clamp01((elapsed - scanHold - scan) / move)
  return {
    scan: easeInOutCubic(scanned),
    move: moved === 0 || moved === 1 ? moved : easeOutCubic(moved),
    done: moved === 1,
  }
}
