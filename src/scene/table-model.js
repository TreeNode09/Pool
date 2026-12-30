import * as THREE from 'three'

// 台面在 z = 0，原点在台心，长边沿 X，短边沿 Y。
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
