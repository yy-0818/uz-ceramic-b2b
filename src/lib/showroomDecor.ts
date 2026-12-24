import * as T from 'three'
import { RoundedBoxGeometry } from 'three/addons/geometries/RoundedBoxGeometry.js'

// Local textures are only requested when an architectural scene is opened.
export function decor(materials: Map<string, T.MeshStandardMaterial>, refresh: () => void, mobile: boolean) {
  const textures = new Map<string, T.Texture>()
  function texture(name: string, repeat = 1) {
    if (!textures.has(name)) {
      const detail = name === 'courtyard' || name === 'window'
      const map = new T.TextureLoader().load(
        '/showroom/' + (mobile && (name === 'garden' || detail) ? name + '-small' : name) + '.webp',
        refresh,
      )
      map.colorSpace = T.SRGBColorSpace
      if (name === 'garden') map.wrapS = T.RepeatWrapping
      else if (detail || name === 'meadow') map.anisotropy = 2
      else {
        map.wrapS = map.wrapT = T.RepeatWrapping
        map.repeat.setScalar(repeat)
        map.anisotropy = 4
      }
      textures.set(name, map)
    }
    return textures.get(name)!
  }
  function surface(name: string, color: string, repeat = 1) {
    const key = name + color
    if (!materials.has(key)) {
      const map = texture(name, repeat)
      const mat = new T.MeshStandardMaterial({ map, color, roughness: 0.79 })
      if (!mobile && (name === 'mineral' || name === 'soil')) {
        mat.bumpMap = map
        mat.bumpScale = name === 'soil' ? 0.09 : 0.018
      }
      materials.set(key, mat)
    }
    return materials.get(key)!
  }
  function curtains(room: T.Group) {
    const voile = surface('mineral', '#fff7eb')
    Object.assign(voile, { transparent: true, opacity: 0.76, side: T.DoubleSide, depthWrite: false })
    for (const center of [-2.37, 2.9]) {
      const geo = new T.PlaneGeometry(1.36, 4, 96, 6)
      const p = geo.attributes.position!
      for (let i = 0; i < p.count; i++) {
        const x = p.getX(i),
          y = p.getY(i),
          t = 47 * x + 0.36 * Math.sin(2 * y + 6 * x)
        p.setXYZ(i, x * (1 - 0.055 * y), y + 0.012 * Math.cos(t), 0.045 * Math.sin(t) + 0.009 * Math.sin(2 * t))
      }
      geo.computeVertexNormals()
      const panel = new T.Mesh(geo, voile)
      panel.position.set(-3.84, 2.03, center)
      panel.rotation.y = Math.PI / 2
      panel.receiveShadow = true
      room.add(panel)
    }
  }
  function cushion(
    group: T.Group,
    color: string,
    w: number,
    h: number,
    d: number,
    x: number,
    y: number,
    z: number,
    tilt: number,
    pitch = -0.22,
  ) {
    const geo = new RoundedBoxGeometry(w, h, d, mobile ? 3 : 5, Math.min(w, h, d) * 0.41)
    const p = geo.attributes.position!
    for (let i = 0; i < p.count; i++) {
      const u = (2 * p.getX(i)) / w,
        v = (2 * p.getY(i)) / h
      const puff = (1 - u * u) * (1 - v * v)
      const folds = 0.012 * Math.sin(u * 19 + v * 2) * v ** 6
      p.setZ(i, p.getZ(i) * (1 + 0.64 * puff) + folds)
      p.setY(i, p.getY(i) * (1 + 0.07 * (1 - u * u)))
    }
    geo.computeVertexNormals()
    const mesh = new T.Mesh(geo, surface('mineral', color))
    mesh.position.set(x, y, z)
    mesh.rotation.set(pitch, tilt * 0.65, tilt)
    mesh.castShadow = mesh.receiveShadow = true
    group.add(mesh)
  }
  // Rotational profiles include a recessed rim and an interior.
  function vase(group: T.Group, x: number, y: number, z: number, r: number, h: number, color: string) {
    const profile = new T.SplineCurve(
      [
        [0.55, 0],
        [0.73, 0.04],
        [1, 0.39],
        [0.91, 0.61],
        [0.34, 0.89],
        [0.33, 1],
        [0.26, 0.99],
        [0.26, 0.89],
        [0.64, 0.51],
        [0, 0.14],
      ].map(([a, b]) => new T.Vector2(a! * r, b! * h)),
    )
    const mesh = new T.Mesh(new T.LatheGeometry(profile.getPoints(24), mobile ? 20 : 32), surface('mineral', color))
    mesh.position.set(x, y, z)
    mesh.castShadow = mesh.receiveShadow = true
    group.add(mesh)
  }
  // Curved leaves and tapered branches share two draw calls per plant.
  function tree(group: T.Group, x: number, y: number, z: number, size: number, seed: number) {
    const plant = new T.Group()
    plant.position.set(x, y, z)
    plant.scale.setScalar(size)
    group.add(plant)
    const random = () => {
      seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0
      return seed / 4294967296
    }
    const geometry = new T.PlaneGeometry(1, 1, 1, 4)
    const p = geometry.attributes.position!
    for (let i = 0; i < p.count; i++) {
      const u = p.getX(i),
        v = p.getY(i) + 0.5
      p.setXYZ(i, u * Math.sin(Math.PI * v), v, 0.09 * Math.abs(u) - 0.32 * v * v)
    }
    geometry.computeVertexNormals()
    const foliage = surface('soft', '#91ad65')
    const density = mobile ? 7 : 10
    foliage.side = T.DoubleSide
    const leaves = new T.InstancedMesh(geometry, foliage, 81 * density)
    const stems = new T.InstancedMesh(new T.CylinderGeometry(0.54, 1, 1, 5, 1, true), surface('oak', '#937659'), 121)
    const pose = new T.Object3D(),
      up = new T.Vector3(0, 1, 0)
    let s = 0,
      l = 0
    function branch(start: T.Vector3, dir: T.Vector3, level: number) {
      pose.position.copy(start).addScaledVector(dir, 0.5)
      pose.quaternion.setFromUnitVectors(up, dir.clone().normalize())
      const r = 0.012 * 0.57 ** level
      pose.scale.set(r, dir.length(), r)
      pose.updateMatrix()
      stems.setMatrixAt(s++, pose.matrix)
      const end = start.clone().add(dir)
      if (level < 4) {
        for (let i = 0; i < 3; i++) {
          const angle = i * 2.094 + random() * 2
          const next = new T.Vector3(Math.cos(angle), random() * 2.2 - 0.47, Math.sin(angle)).addScaledVector(dir, 3)
          branch(end, next.setLength((0.14 + 0.19 * random()) * 0.82 ** level), level + 1)
        }
      } else
        for (let i = 0; i < density; i++) {
          pose.position.copy(start).addScaledVector(dir, random())
          pose.rotation.set(0.6 + random() * 1.6, i * 2.4, random() - 0.5, 'YXZ')
          pose.scale.set(0.028 + random() * 0.022, 0.048 + random() * 0.05, 0.07)
          pose.updateMatrix()
          leaves.setMatrixAt(l, pose.matrix)
          leaves.setColorAt(l++, new T.Color().setScalar(0.22 + 0.85 * random()))
        }
    }
    branch(new T.Vector3(), new T.Vector3(0.02, 0.27, 0), 0)
    for (const mesh of [stems, leaves]) {
      mesh.castShadow = mesh.receiveShadow = true
      plant.add(mesh)
    }
  }
  return { surface, texture, curtains, cushion, vase, tree, dispose: () => textures.forEach((t) => t.dispose()) }
}

// Keep the static batches separate from the removable tile instances.
export function batchBoxes(group: T.Group, exclude: T.Mesh[] = []) {
  const batches = new Map<T.Material, T.Mesh<T.BoxGeometry, T.Material>[]>()
  for (const child of group.children) {
    if (!(child instanceof T.Mesh) || child.geometry.constructor !== T.BoxGeometry || exclude.includes(child)) continue
    const list = batches.get(child.material) ?? []
    list.push(child)
    batches.set(child.material, list)
  }
  const architecture = new T.Group()
  group.add(architecture)
  for (const [material, boxes] of batches) {
    if (boxes.length < 2) continue
    const mesh = new T.InstancedMesh(new T.BoxGeometry(), material, boxes.length)
    mesh.castShadow = mesh.receiveShadow = true
    boxes.forEach((box, index) => {
      const { width, height, depth } = box.geometry.parameters
      box.updateMatrix()
      mesh.setMatrixAt(index, box.matrix.scale(new T.Vector3(width, height, depth)))
      group.remove(box)
      box.geometry.dispose()
    })
    architecture.add(mesh)
  }
}
