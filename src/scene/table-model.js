import * as THREE from 'three'

// 台面在 z = 0，原点在台心，长边沿 X，短边沿 Y。
// 木边内侧凸起台呢的宽度。平移范围停在这圈台呢以内。
export const CUSHION_WIDTH = 46

export function buildScene(result) {
  const scene = new THREE.Scene()
  scene.add(buildTable(result))
  scene.add(new THREE.HemisphereLight(0xfff6e8, 0x16301c, 0.72))
  const sun = new THREE.DirectionalLight(0xffffff, 1.25)
  sun.position.set(-result.table.length * 0.35, result.table.width * 0.2, result.table.length * 0.8)
  scene.add(sun)
  return scene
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

  // 木边内侧一圈高于桌面的台呢。尺寸是暂定的，之后按实测再调。
  const cushionW = CUSHION_WIDTH
  const cushionH = 36
  const cushion = colored(0x0c6a36, 0.86)
  const cushionAlong = new THREE.BoxGeometry(bedL, cushionW, cushionH)
  const cushionAcross = new THREE.BoxGeometry(cushionW, bedW - cushionW * 2, cushionH)
  for (const side of [-1, 1]) {
    const long = new THREE.Mesh(cushionAlong, cushion)
    long.position.set(0, side * (bedW / 2 - cushionW / 2), cushionH / 2)
    const short = new THREE.Mesh(cushionAcross, cushion)
    short.position.set(side * (bedL / 2 - cushionW / 2), 0, cushionH / 2)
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
  const ballMeshes = []
  for (const ball of balls) {
    const mesh = new THREE.Mesh(sphere, colored(ball.color, 0.38))
    mesh.position.set(
      (ball.tableY / table.aspect - 0.5) * bedL,
      (ball.tableX - 0.5) * bedW,
      radius,
    )
    group.add(mesh)
    ballMeshes.push(mesh)
  }
  // 描边是朝向相机的圆环。半径每帧按屏幕轮廓重算，所以这里先放一个占位圆环。
  const outline = new THREE.Mesh(
    new THREE.RingGeometry(radius, radius * 1.08, 64),
    new THREE.MeshBasicMaterial({
      color: 0xd4af37,
      side: THREE.DoubleSide,
      depthWrite: false,
      polygonOffset: true,
      polygonOffsetFactor: -1,
      polygonOffsetUnits: -1,
    }),
  )
  outline.renderOrder = 1
  outline.visible = false
  group.add(outline)

  const pivot = new THREE.Mesh(
    new THREE.CircleGeometry(radius * 0.55, 28),
    new THREE.MeshBasicMaterial({
      color: 0xffffff,
      side: THREE.DoubleSide,
      transparent: true,
      opacity: 0.7,
      depthWrite: false,
    }),
  )
  pivot.position.z = 1.5
  pivot.visible = false
  group.add(pivot)

  group.userData.balls = ballMeshes
  group.userData.ballRadius = radius
  group.userData.outline = outline
  group.userData.pivot = pivot
  group.userData.panLimit = {
    x: Math.max(0, bedL / 2 - cushionW),
    y: Math.max(0, bedW / 2 - cushionW),
  }
  return group
}

function tableGroup(scene) {
  return scene.children.find((child) => child.userData?.balls)
}

const OUTLINE_PX = 2
const RING_SEGMENTS = 64

// 球面轮廓是相机切线擦过的那个圆，圆心比球心更靠近相机。
function sphereSilhouette(camera, center, radius) {
  const cameraPosition = camera.getWorldPosition(new THREE.Vector3())
  const toCenter = center.clone().sub(cameraPosition)
  const distance = toCenter.length()
  if (!(distance > radius)) return null
  const direction = toCenter.multiplyScalar(1 / distance)
  return {
    center: center.clone().addScaledVector(direction, -(radius * radius) / distance),
    radius: radius * Math.sqrt(1 - (radius * radius) / (distance * distance)),
    direction,
  }
}

// 圆环放在轮廓平面上，法线指向相机。正俯视时相机上方向和视线平行，改用相机右方向。
function ringBasis(camera, direction) {
  const normal = direction.clone().negate()
  const up = camera.up.clone()
  if (Math.abs(normal.dot(up)) > 0.999) up.setFromMatrixColumn(camera.matrixWorld, 0)
  const right = new THREE.Vector3().crossVectors(up, normal)
  if (right.lengthSq() < 1e-8) right.set(1, 0, 0)
  right.normalize()
  up.crossVectors(normal, right).normalize()
  return { right, up, normal }
}

function screenDistance(camera, from, to, viewWidth, viewHeight) {
  const a = from.clone().project(camera)
  const b = to.clone().project(camera)
  return Math.hypot((b.x - a.x) * 0.5 * viewWidth, (b.y - a.y) * 0.5 * viewHeight)
}

// 球在屏幕上的轮廓半径，单位 CSS 像素。斜视时也按真实轮廓算。
export function ballScreenRadius(camera, center, radius, viewWidth, viewHeight) {
  const shape = sphereSilhouette(camera, center, radius)
  if (!shape || viewWidth < 1 || viewHeight < 1) return 0
  const { right } = ringBasis(camera, shape.direction)
  return screenDistance(camera, shape.center, shape.center.clone().addScaledVector(right, shape.radius), viewWidth, viewHeight)
}

// 描边贴着当前相机看到的球轮廓，宽度固定为屏幕像素。
export function setBallHighlight(scene, index, camera, viewWidth, viewHeight) {
  const table = tableGroup(scene)
  const outline = table?.userData.outline
  const ball = table?.userData.balls?.[index]
  if (!outline) return
  outline.visible = !!ball && !!camera && viewWidth > 1 && viewHeight > 1
  if (!outline.visible) return

  const ballCenter = ball.getWorldPosition(new THREE.Vector3())
  const shape = sphereSilhouette(camera, ballCenter, table.userData.ballRadius)
  if (!shape) {
    outline.visible = false
    return
  }
  const { right, up, normal } = ringBasis(camera, shape.direction)
  const unit = screenDistance(camera, shape.center, shape.center.clone().add(right), viewWidth, viewHeight)
  if (unit < 1e-6) {
    outline.visible = false
    return
  }

  const inner = shape.radius
  const outer = shape.radius + OUTLINE_PX / unit
  const current = outline.geometry.parameters
  if (!current || Math.abs(current.innerRadius - inner) > 1e-4 || Math.abs(current.outerRadius - outer) > 1e-4) {
    outline.geometry.dispose()
    outline.geometry = new THREE.RingGeometry(inner, outer, RING_SEGMENTS)
  }

  table.updateWorldMatrix(true, false)
  outline.position.copy(table.worldToLocal(shape.center.clone()))
  const world = new THREE.Quaternion().setFromRotationMatrix(new THREE.Matrix4().makeBasis(right, up, normal))
  const parent = table.getWorldQuaternion(new THREE.Quaternion())
  outline.quaternion.copy(parent).invert().multiply(world)
  outline.scale.set(1, 1, 1)
}

export function setPivotMarker(scene, visible, x, y) {
  const pivot = tableGroup(scene)?.userData.pivot
  if (!pivot) return
  pivot.visible = visible
  if (visible) pivot.position.set(x, y, 1.5)
}

function colored(color, roughness) {
  return new THREE.MeshStandardMaterial({ color, roughness, metalness: 0.04 })
}

export function disposeScene(scene) {
  const geometries = new Set()
  const materials = new Set()
  scene.traverse((child) => {
    if (!child.isMesh) return
    geometries.add(child.geometry)
    materials.add(child.material)
  })
  for (const geometry of geometries) geometry.dispose()
  for (const material of materials) material.dispose()
}
