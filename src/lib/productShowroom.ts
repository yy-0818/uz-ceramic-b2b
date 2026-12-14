import * as T from 'three'
import { OrbitControls } from 'three/addons/controls/OrbitControls.js'
import { RoundedBoxGeometry } from 'three/addons/geometries/RoundedBoxGeometry.js'
import { analyzeTilePreviewImage, createTilePreviewTexture } from './tilePreviewTexture'
import { tileFaces, type FaceSplit } from './tilePreviewFaces'
import { patternFace } from './tilePreviewLayout'

export type Setting = 'tile' | 'floor' | 'wall'

export function createShowroom(host: HTMLElement, image: HTMLImageElement, split: FaceSplit, fail: () => void) {
  const a = analyzeTilePreviewImage(image, true)
  const faces = tileFaces(a.columns, a.rows, a.sourceWidth, a.sourceHeight, split.columns, split.rows)
  const ratio = T.MathUtils.clamp(faces[0]!.width / faces[0]!.height, 1 / 6, 6)
  const maps = faces.map((face) => {
    const tex = new T.CanvasTexture(
      createTilePreviewTexture(a.source, {
        face,
        ratio,
        maxEdge: Math.round(2048 / Math.sqrt(faces.length)),
        zoom: 1,
        x: 0.5,
        y: 0.5,
      }),
    )
    tex.colorSpace = T.SRGBColorSpace
    tex.anisotropy = 4
    return tex
  })
  const renderer = new T.WebGLRenderer({ antialias: true, alpha: true })
  renderer.shadowMap.enabled = true
  renderer.shadowMap.type = T.PCFShadowMap
  renderer.setPixelRatio(Math.min(window.devicePixelRatio, 1.75))
  const canvas = renderer.domElement
  host.append(canvas)
  canvas.addEventListener('webglcontextlost', fail)
  const scene = new T.Scene()
  const camera = new T.PerspectiveCamera(40, 1, 0.025, 50)
  const controls = new OrbitControls(camera, canvas)
  controls.enablePan = false
  controls.touches.TWO = T.TOUCH.DOLLY_ROTATE
  controls.rotateSpeed = 0.65
  controls.zoomSpeed = 0.85
  const studio = new T.Group(),
    room = new T.Group(),
    floor = new T.Group(),
    wall = new T.Group()
  scene.add(studio, room, floor, wall)
  const sun = new T.DirectionalLight(0xfff3da, 2.2)
  sun.position.set(-4, 6, 3)
  sun.castShadow = true
  sun.shadow.mapSize.set(1024, 1024)
  Object.assign(sun.shadow.camera, { left: -6, right: 6, top: 6, bottom: -6, near: 0.1, far: 18 })
  sun.shadow.radius = 5
  sun.shadow.normalBias = 0.009
  sun.shadow.bias = -0.0002
  const sky = new T.HemisphereLight(0xf6fcff, 0xffefe0, 2.05)
  const glow = new T.PointLight(0xffbc71, 0, 5)
  glow.position.set(1.8, 1.55, -1.7)
  scene.add(sun, sky, glow)
  const materials = new Map<string, T.MeshStandardMaterial>()
  function paint(color: string) {
    if (!materials.has(color)) materials.set(color, new T.MeshStandardMaterial({ color, roughness: 0.74 }))
    return materials.get(color)!
  }
  function put(
    group: T.Group,
    geometry: T.BufferGeometry,
    material: string | T.Material | T.Material[],
    x: number,
    y: number,
    z: number,
  ) {
    const mesh = new T.Mesh(geometry, typeof material === 'string' ? paint(material) : material)
    mesh.position.set(x, y, z)
    mesh.castShadow = mesh.receiveShadow = true
    group.add(mesh)
    return mesh
  }
  function box(g: T.Group, c: string, w: number, h: number, d: number, x: number, y: number, z: number, r = 0) {
    return put(g, r ? new RoundedBoxGeometry(w, h, d, 3, r) : new T.BoxGeometry(w, h, d), c, x, y, z)
  }
  function round(g: T.Group, c: string, r: number, h: number, x: number, y: number, z: number, base = r) {
    return put(g, new T.CylinderGeometry(r, base, h, 48), c, x, y, z)
  }
  const glazes = maps.map((map) => new T.MeshStandardMaterial({ map, roughness: 0.46 }))
  const rim = paint('#c4b8a5')
  const porcelain = paint('#ded7ca')
  const w = Math.min(1, ratio),
    h = Math.min(1, 1 / ratio)
  const slab = put(
    studio,
    new RoundedBoxGeometry(w, h, 0.017, 2, 0.002),
    [rim, rim, rim, rim, glazes[0]!, porcelain],
    0,
    0,
    0,
  )
  // A diffuse contact shadow stays below the floating slab even when viewed edge-on.
  const shadowCanvas = document.createElement('canvas')
  shadowCanvas.width = shadowCanvas.height = 128
  const ctx = shadowCanvas.getContext('2d')!
  const gradient = ctx.createRadialGradient(64, 64, 0, 64, 64, 64)
  gradient.addColorStop(0, 'rgba(23,31,26,.35)')
  gradient.addColorStop(0.5, 'rgba(23,31,26,.13)')
  gradient.addColorStop(1, 'rgba(23,31,26,0)')
  ctx.fillStyle = gradient
  ctx.fillRect(0, 0, 128, 128)
  const shadowMap = new T.CanvasTexture(shadowCanvas)
  const shadow = new T.MeshBasicMaterial({ map: shadowMap, transparent: true, depthWrite: false })
  const contact = put(studio, new T.PlaneGeometry(w * 1.55, 0.48), shadow, 0, -h / 2 - 0.07, 0)
  contact.rotation.x = -Math.PI / 2
  contact.castShadow = false
  // Architectural shell, open towards the camera and clerestory.
  const plaster = '#e7e3da',
    wood = '#785039',
    bronze = '#493a2d'
  box(floor, '#908c83', 16, 0.06, 15, 0, -0.03, 1)
  box(wall, '#908c83', 16, 5, 0.06, 0, 2.5, -3.03)
  const plainFloor = box(room, '#d1cabd', 16, 0.08, 15, 0, -0.04, 1)
  const plainWall = box(room, plaster, 16, 5, 0.12, 0, 2.5, -3.06)
  box(room, plaster, 0.12, 5, 16, 4.06, 2.5, 0)
  // Oak fins and a recessed light frame the tiled wall.
  box(room, '#503c31', 2.15, 5, 0.08, 2.95, 2.5, -2.94)
  for (let i = 0; i < 20; i++) box(room, '#a27b59', 0.075, 5, 0.095, 1.92 + i * 0.11, 2.5, -2.865, 0.006)
  box(room, '#a5865e', 0.03, 5, 0.08, 1.87, 2.5, -2.9)
  box(room, '#aa9c87', 8, 0.065, 0.045, 0, 0.0325, -2.96)
  for (let i = 0; i < 7; i++) box(room, bronze, 0.08, 4, 0.065, -4, 2, -3 + i * 1.1)
  const light = new T.MeshBasicMaterial({ color: 0xfff8e6 })
  const windowPane = put(room, new T.PlaneGeometry(16, 8), light, -4.1, 2, 0)
  windowPane.rotation.y = Math.PI / 2
  windowPane.castShadow = false
  put(room, new T.PlaneGeometry(0.045, 5), light, 1.83, 2.5, -2.91)
  // Framed relief above the sofa.
  box(floor, bronze, 1.95, 1.14, 0.045, -0.75, 1.85, -2.96)
  box(floor, '#ede7d8', 1.91, 1.1, 0.012, -0.75, 1.85, -2.93)
  put(floor, new T.CircleGeometry(0.38, 64), '#bc8158', -1.04, 1.88, -2.92)
  put(floor, new T.CircleGeometry(0.43, 64, 0, Math.PI), '#426459', -0.49, 1.55, -2.91)
  box(floor, bronze, 0.012, 0.87, 0.01, -0.6, 1.86, -2.9)
  for (const [x, y] of [
    [1.52, 1.96],
    [1.94, 1.56],
    [2.24, 2.18],
  ] as const) {
    round(room, bronze, 0.009, 4 - y, x, (4 + y) / 2, -1.66)
    round(room, '#af8557', 0.06, 0.14, x, y + 0.14, -1.66)
    put(room, new T.SphereGeometry(0.135, 32, 20), light, x, y, -1.66)
  }
  // Lounge with curved upholstery, separate seat cushions and stone coffee table.
  box(floor, wood, 3, 0.16, 1, -0.75, 0.14, -1.95, 0.045)
  box(floor, '#27554a', 3.12, 0.58, 0.27, -0.75, 0.62, -2.36, 0.12)
  for (let i = 0; i < 3; i++) {
    const x = -1.7 + i * 0.95
    box(floor, '#477568', 0.94, 0.24, 0.86, x, 0.33, -1.84, 0.105)
    box(floor, '#396659', 0.95, 0.59, 0.24, x, 0.7, -2.16, 0.115).rotation.x = -0.18
  }
  for (const x of [-2.28, 0.78]) box(floor, '#305e50', 0.21, 0.5, 1.11, x, 0.46, -1.94, 0.1)
  box(floor, '#c48653', 0.47, 0.46, 0.18, -1.89, 0.68, -1.9, 0.08).rotation.z = 0.26
  round(floor, wood, 0.26, 0.32, -0.44, 0.16, -0.46, 0.36)
  round(floor, '#e9dfc8', 0.64, 0.07, -0.44, 0.355, -0.46)
  round(floor, bronze, 0.16, 0.06, -0.42, 0.42, -0.5, 0.085)
  box(floor, '#eadfcc', 0.45, 0.42, 0.19, 0.36, 0.66, -1.9, 0.085).rotation.z = -0.23
  box(floor, '#ac714e', 0.36, 0.31, 0.19, 0.15, 0.59, -1.74, 0.085).rotation.z = 0.08
  // Gallery bench and ceramic vessels.
  box(wall, wood, 3, 0.1, 0.58, -0.32, 0.47, -2.18, 0.025)
  for (const x of [-1.53, 0.89]) box(wall, bronze, 0.09, 0.44, 0.5, x, 0.22, -2.18)
  for (const [x, y, r, c] of [
    [-1.48, 0.45, 0.145, '#244f44'],
    [-1.16, 0.25, 0.12, '#b67950'],
  ] as const) {
    round(wall, c, r, y * 0.63, x, 0.52 + y * 0.315, -2.18, r * 0.72)
    round(wall, c, r * 0.35, y * 0.37, x, 0.52 + y * 0.815, -2.18, r)
  }
  for (let i = 0; i < 5; i++) {
    const angle = (i - 2) * 0.32
    const stem = round(
      wall,
      '#526548',
      0.005,
      0.52,
      -1.48 + Math.sin(angle) * 0.24,
      0.94 + Math.cos(angle) * 0.26,
      -2.18,
    )
    stem.rotation.z = -angle
    const leaf = put(
      wall,
      new T.SphereGeometry(1, 12, 8),
      i % 2 ? '#53684d' : '#718867',
      -1.48 + Math.sin(angle) * 0.54,
      0.94 + Math.cos(angle) * 0.54,
      -2.18,
    )
    leaf.scale.set(0.06, 0.19, 0.025)
    leaf.rotation.z = -angle
  }
  // A single instanced draw per face keeps the room inexpensive on phones.
  for (const group of [floor, wall]) {
    const flat = group === floor
    const tw = w * 1.18,
      th = h * 1.18
    const poses = maps.map(() => [] as T.Matrix4[])
    for (let i = -Math.ceil(4 / tw); i < Math.ceil(4 / tw); i++) {
      for (let j = 0; j < (flat ? 10 : 5) / th; j++) {
        const m = new T.Matrix4().makeRotationX(flat ? -Math.PI / 2 : 0)
        m.setPosition((i + 0.5) * tw, flat ? 0.002 : (j + 0.5) * th, flat ? -3 + (j + 0.5) * th : -2.99)
        poses[patternFace(i, j, maps.length)]!.push(m)
      }
    }
    poses.forEach((list, i) => {
      const batch = new T.InstancedMesh(new T.PlaneGeometry(tw - 0.004, th - 0.004), glazes[i], list.length)
      list.forEach((m, k) => batch.setMatrixAt(k, m))
      batch.receiveShadow = true
      group.add(batch)
    })
  }
  const views = new Map<Setting, T.Spherical>()
  let baseDistance = 0
  let mode: Setting = 'tile'
  let frame = 0
  const motion = matchMedia('(prefers-reduced-motion: reduce)')
  let visible = true
  let paused = false
  let disposed = false
  function canRender() {
    return !disposed && !paused && visible && !document.hidden
  }
  function draw() {
    frame = 0
    if (!canRender()) return
    if (studio.visible) {
      slab.position.y = motion.matches ? 0 : 0.013 * Math.sin(performance.now() * 0.0016)
      contact.scale.setScalar(1 + slab.position.y * 3)
      if (!motion.matches) invalidate()
    }
    renderer.render(scene, camera)
  }
  function invalidate() {
    if (!canRender()) {
      if (frame) cancelAnimationFrame(frame)
      frame = 0
    } else if (!frame) frame = requestAnimationFrame(draw)
  }
  // Save orientation and zoom relative to the fitted view, including across fullscreen resizes.
  function saveView() {
    if (!baseDistance) return
    const view = new T.Spherical().setFromVector3(camera.position.clone().sub(controls.target))
    view.radius /= baseDistance
    views.set(mode, view)
  }
  function frameView() {
    const single = mode === 'tile'
    const ground = mode === 'floor'
    studio.visible = single
    room.visible = !single
    floor.visible = ground
    wall.visible = mode === 'wall'
    plainFloor.visible = !ground
    plainWall.visible = ground
    renderer.shadowMap.enabled = !single
    scene.background = single ? null : new T.Color(0xf1ede4)
    controls.minAzimuthAngle = single ? -Infinity : -0.54
    controls.maxAzimuthAngle = single ? Infinity : 0.54
    controls.minPolarAngle = single ? 0.4 : ground ? 0.72 : 1.05
    controls.maxPolarAngle = single ? 1.63 : 1.55
    const portrait = T.MathUtils.clamp((1.25 - camera.aspect) / 0.7, 0, 1)
    controls.target.set(single ? 0 : -0.1, single ? -0.025 : ground ? 0.4 : 1.29, single ? 0 : ground ? -0.3 : -2.35)
    const direction = single
      ? new T.Vector3(0.36, 0.19, 1)
      : ground
        ? new T.Vector3(1.02, 2.34, 4.18)
        : new T.Vector3(-0.85, 0.44, 5.05)
    baseDistance = single ? Math.max(h, w / camera.aspect, 0.66) * 1.92 : direction.length()
    camera.zoom = single ? 1 : 1 - portrait * 0.44
    controls.minDistance = baseDistance * (single ? 0.38 : 0.54)
    controls.maxDistance = baseDistance * (single ? 1.6 : 1.12)
    const view = views.get(mode) ?? new T.Spherical().setFromVector3(direction.normalize())
    camera.position.setFromSpherical(view).multiplyScalar(baseDistance).add(controls.target)
    camera.updateProjectionMatrix()
    controls.update()
    invalidate()
  }
  function resize() {
    if (disposed) return
    const { clientWidth: x, clientHeight: y } = host
    if (!x || !y) return
    renderer.setSize(x, y)
    saveView()
    camera.aspect = x / y
    frameView()
  }
  const observer = new ResizeObserver(resize)
  observer.observe(host)
  const intersection = new IntersectionObserver((entries) => {
    visible = !!entries[0]?.isIntersecting
    invalidate()
  })
  intersection.observe(host)
  controls.addEventListener('change', invalidate)
  motion.addEventListener('change', invalidate)
  document.addEventListener('visibilitychange', invalidate)
  resize()
  return {
    faceCount: faces.length,
    lightTile: a.lightTile,
    showFace(index: number) {
      if (Array.isArray(slab.material)) slab.material[4] = glazes[index]!
      invalidate()
    },
    pause(value: boolean) {
      paused = value
      invalidate()
    },
    warm(value: boolean) {
      sun.intensity = value ? 1.75 : 2.2
      sun.color.setHex(value ? 0xffca9d : 0xfffbf5)
      sun.position.x = value ? 2 : -4
      sky.intensity = value ? 1.65 : 2.05
      glow.intensity = value ? 5 : 0
      invalidate()
    },
    orbit(direction: number) {
      const offset = camera.position.clone().sub(controls.target)
      offset.applyAxisAngle(new T.Vector3(0, 1, 0), direction * 0.18)
      camera.position.copy(controls.target).add(offset)
      controls.update()
    },
    switchTo(next: Setting) {
      if (next === mode) return
      saveView()
      mode = next
      frameView()
    },
    reset() {
      views.delete(mode)
      frameView()
    },
    zoom(delta: number) {
      if (delta > 0) controls.dollyIn(1 - delta)
      else controls.dollyOut(1 + delta)
    },
    dispose() {
      if (disposed) return
      disposed = true
      observer.disconnect()
      intersection.disconnect()
      document.removeEventListener('visibilitychange', invalidate)
      motion.removeEventListener('change', invalidate)
      cancelAnimationFrame(frame)
      canvas.removeEventListener('webglcontextlost', fail)
      controls.dispose()
      scene.traverse((o) => {
        if (o instanceof T.Mesh) o.geometry.dispose()
        if (o instanceof T.InstancedMesh) o.dispose()
      })
      for (const resource of [...materials.values(), ...glazes, ...maps, shadow, shadowMap, light, sun.shadow])
        resource.dispose()
      renderer.dispose()
      renderer.forceContextLoss()
      canvas.remove()
    },
  }
}
