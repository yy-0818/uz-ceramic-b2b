import * as T from 'three'
import { OrbitControls } from 'three/addons/controls/OrbitControls.js'
import { RoundedBoxGeometry } from 'three/addons/geometries/RoundedBoxGeometry.js'
import { type analyzeTilePreviewImage, createTilePreviewTexture } from './tilePreviewTexture'
import { tileFaces, type ShowroomLayout } from './tilePreviewFaces'
import { boardSurface, boardDistance, tileGeometry } from './tileGeometry'
import { createTilePreviewLayout, tileFaceIndex, patternFace } from './tilePreviewLayout'

type View = Setting | 'board'
export type Setting = 'tile' | 'floor' | 'wall'

// One repeatable pressed-clay cell. The height map responds to both lighting presets.
function backing(w: number, h: number) {
  const n = 128,
    data = new Uint8Array(n * n * 4)
  let seed = 12
  for (let y = 0; y < n; y++)
    for (let x = 0; x < n; x++) {
      const u = Math.abs(x - 64),
        v = Math.abs(y - 64)
      const d = Math.max(u, v) - 54
      const rib = T.MathUtils.smoothstep(d, -6, 3)
      seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0
      const c = 148 + rib * 89 + (seed >>> 28)
      data.set([c, c, c, 255], 4 * (y * n + x))
    }
  const tex = new T.DataTexture(data, n, n)
  tex.wrapS = tex.wrapT = T.RepeatWrapping
  tex.repeat.set(Math.round(24 * w), Math.round(24 * h))
  tex.magFilter = T.LinearFilter
  tex.minFilter = T.LinearMipmapLinearFilter
  tex.generateMipmaps = true
  tex.needsUpdate = true
  return tex
}
function studioLight() {
  const canvas = document.createElement('canvas')
  canvas.width = 512
  canvas.height = 256
  const ctx = canvas.getContext('2d')!
  ctx.fillStyle = '#25272a'
  ctx.fillRect(0, 0, 512, 256)
  ctx.fillStyle = '#fffaf0'
  ctx.fillRect(38, 40, 72, 97)
  ctx.fillRect(115, 40, 12, 97)
  ctx.fillRect(318, 88, 35, 115)
  ctx.fillRect(360, 88, 8, 115)
  ctx.fillRect(0, 12, 512, 20)
  const tex = new T.CanvasTexture(canvas)
  tex.mapping = T.EquirectangularReflectionMapping
  tex.colorSpace = T.SRGBColorSpace
  return tex
}

export function createShowroom(
  host: HTMLElement,
  a: ReturnType<typeof analyzeTilePreviewImage>,
  split: ShowroomLayout,
  fail: () => void,
  onBoardView: (top: boolean) => void,
  previous?: { renderer: T.WebGLRenderer; views: Map<View, T.Spherical> },
) {
  const faces = tileFaces(a.columns, a.rows, a.sourceWidth, a.sourceHeight, split.columns, split.rows)
  const settings = split.settings
  const size = settings?.size ?? faces[0]!
  const ratio = T.MathUtils.clamp(size.width / size.height, 1 / 6, 6)
  const mobile = matchMedia('(pointer: coarse)').matches
  const maps = faces.map((face) => {
    const tex = new T.CanvasTexture(
      createTilePreviewTexture(a.source, {
        face,
        ratio,
        maxEdge: Math.round((mobile ? 1024 : 1792) / Math.sqrt(faces.length)),
        zoom: settings?.cropZoom ?? 1,
        x: (settings?.cropX ?? 50) / 100,
        y: (settings?.cropY ?? 50) / 100,
      }),
    )
    tex.colorSpace = T.SRGBColorSpace
    tex.anisotropy = 4
    return tex
  })
  const renderer = previous?.renderer ?? new T.WebGLRenderer({ antialias: true, alpha: true })
  renderer.shadowMap.enabled = true
  renderer.shadowMap.type = T.PCFShadowMap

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
  const rake = new T.DirectionalLight(0xfff5e6, 1.85)
  rake.position.set(4, 3, -2.5)
  studio.add(rake)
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
  function box(
    g: T.Group,
    c: string | T.Material,
    w: number,
    h: number,
    d: number,
    x: number,
    y: number,
    z: number,
    r = 0,
  ) {
    return put(g, r ? new RoundedBoxGeometry(w, h, d, 3, r) : new T.BoxGeometry(w, h, d), c, x, y, z)
  }
  function round(g: T.Group, c: string, r: number, h: number, x: number, y: number, z: number, base = r) {
    return put(g, new T.CylinderGeometry(r, base, h, 48), c, x, y, z)
  }
  const environment = studioLight()
  const glazes = maps.map(
    (map) =>
      new T.MeshPhysicalMaterial({
        map,
        roughness: 0.36,
        clearcoat: settings?.reflection ? 1 : 0.56,
        clearcoatRoughness: settings?.reflection ? 0.09 : 0.21,
        envMap: environment,
        envMapIntensity: 0.9,
      }),
  )
  // Project a soft four-pane window in view space so the highlight moves with the viewing angle.
  const windowLight = { value: settings?.reflection ? 1 : 0 }
  for (const glaze of glazes) {
    glaze.onBeforeCompile = (shader) => {
      shader.uniforms.windowLight = windowLight
      shader.fragmentShader =
        'uniform float windowLight;\n' +
        shader.fragmentShader.replace(
          '#include <opaque_fragment>',
          `
        if(windowLight>0.5){
          vec3 ray=reflect(-normalize(vViewPosition),normal);
          vec2 uv=vec2(ray.x+0.53*ray.y,ray.y);
          vec2 pane=abs(fract(uv*vec2(3.6,2.1))-.5);
          float mullion=1.-smoothstep(.40,.50,max(pane.x,pane.y));
          float halo=1.-smoothstep(.1,.64,length(uv-vec2(-.34,.24)));
          outgoingLight+=vec3(1.,.956,.89)*halo*(.045+.32*mullion);
        }
        #include <opaque_fragment>
      `,
        )
    }
  }
  const rim = paint('#c4b8a5')

  const w = Math.min(1, ratio),
    h = Math.min(1, 1 / ratio)
  const relief = backing(w, h)
  const porcelain = new T.MeshStandardMaterial({
    color: 0xe2cdb0,
    roughness: 0.93,
    map: relief,
    bumpMap: relief,
    bumpScale: 0.004,
  })
  const grout = new T.MeshStandardMaterial({ color: settings?.grout ?? '#b4b0a8', roughness: 0.93 })
  const span = settings?.size ? Math.max(size.width, size.height) : 600
  let staggered = !!settings?.staggered
  let seam = (settings?.gap ?? 4) / span
  const slab = put(
    studio,
    new RoundedBoxGeometry(w, h, 0.017, 2, 0.002),
    [rim, rim, rim, rim, glazes[0]!, porcelain],
    0,
    0,
    0,
  )
  const panel = new T.Group()
  studio.add(panel)
  panel.visible = false

  const pieces = Array.from({ length: 4 }, (_, i) => {
    const piece = slab.clone()
    piece.material = [rim, rim, rim, rim, glazes[i % maps.length]!, porcelain]
    panel.add(piece)
    return piece
  })
  const centerJoint = box(panel, grout, 1, 1, 0.014, 0, 0, 0)
  const sideJoints = [-1, 1].map((sign) => ({ sign, mesh: box(panel, grout, 1, h, 0.014, 0, 0, 0) }))
  function arrange() {
    const shift = staggered ? (w + seam) / 2 : 0
    pieces.forEach((piece, i) => {
      piece.position.set(
        ((i % 2) - 0.5) * (w + seam) + ((i < 2 ? -1 : 1) * shift) / 2,
        (i < 2 ? -0.5 : 0.5) * (h + seam),
        0,
      )
    })
    centerJoint.scale.set(2 * w + seam - shift, seam, 1)
    for (const { sign, mesh } of sideJoints) {
      mesh.scale.x = seam
      mesh.position.set((sign * shift) / 2, (sign * (h + seam)) / 2, 0)
    }
    panel.scale.setScalar(1 / (2 + shift / w + seam))
  }
  arrange()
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
  let plainFloor: T.Mesh, plainWall: T.Mesh
  const light = new T.MeshBasicMaterial({ color: 0xfff8e6 })
  function buildRoom() {
    // Architectural shell, open towards the camera and clerestory.
    const plaster = '#e7e3da',
      wood = '#785039',
      bronze = '#493a2d'
    box(floor, grout, 16, 0.06, 15, 0, -0.03, 1)
    box(wall, grout, 16, 5, 0.06, 0, 2.5, -3.03)
    plainFloor = box(room, '#d1cabd', 16, 0.08, 15, 0, -0.04, 1)
    plainWall = box(room, plaster, 16, 5, 0.12, 0, 2.5, -3.06)
    box(room, plaster, 0.12, 5, 16, 4.06, 2.5, 0)
    // Oak fins and a recessed light frame the tiled wall.
    box(room, '#503c31', 2.15, 5, 0.08, 2.95, 2.5, -2.94)
    for (let i = 0; i < 20; i++) box(room, '#a27b59', 0.075, 5, 0.095, 1.92 + i * 0.11, 2.5, -2.865, 0.006)
    box(room, '#a5865e', 0.03, 5, 0.08, 1.87, 2.5, -2.9)
    box(room, '#aa9c87', 8, 0.065, 0.045, 0, 0.0325, -2.96)
    for (let i = 0; i < 7; i++) box(room, bronze, 0.08, 4, 0.065, -4, 2, -3 + i * 1.1)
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
  }
  // A single instanced draw per face keeps the room inexpensive on phones.
  const paved = new Set<T.Group>()
  function pave(group: T.Group) {
    paved.add(group)
    const flat = group === floor
    const scale = span / 1000,
      joint = seam * scale,
      tw = w * scale + joint,
      th = h * scale + joint
    const poses = maps.map(() => [] as T.Matrix4[])
    for (let i = -Math.ceil(4 / tw) - 1; i < Math.ceil(4 / tw); i++) {
      for (let j = 0; j < (flat ? 10 : 5) / th; j++) {
        const m = new T.Matrix4().makeRotationX(flat ? -Math.PI / 2 : 0)
        m.setPosition(
          (i + 0.5 + (staggered && j % 2 ? 0.5 : 0)) * tw,
          flat ? 0.002 : (j + 0.5) * th,
          flat ? -3 + (j + 0.5) * th : -2.99,
        )
        poses[patternFace(i, j, maps.length)]!.push(m)
      }
    }
    poses.forEach((list, i) => {
      if (!list.length) return
      const batch = new T.InstancedMesh(new T.PlaneGeometry(tw - joint, th - joint), glazes[i], list.length)
      list.forEach((m, k) => batch.setMatrixAt(k, m))
      batch.receiveShadow = true
      group.add(batch)
    })
  }
  const views = previous?.views ?? new Map<View, T.Spherical>()
  let baseDistance = 0
  let mode: View = 'tile'
  const ceiling = { value: 1 }
  const boardFaces = maps.map((map) => boardSurface(map, windowLight, ceiling))
  const board = new T.Group()
  scene.add(board)
  let halfWidth = 0,
    halfDepth = 0
  let selectedFace = 0
  function clearBoard() {
    for (const item of board.children) if (item instanceof T.Mesh) item.geometry.dispose()
    board.clear()
  }
  function buildBoard() {
    const layout = createTilePreviewLayout(
      Math.max(50, Math.round(w * span)),
      Math.max(50, Math.round(h * span)),
      Math.round(seam * span),
      staggered,
    )
    halfWidth = layout.width / 2000
    halfDepth = layout.height / 2000
    ceiling.value = Math.max(halfWidth, halfDepth) * 1.6
    put(board, new T.BoxGeometry(2 * halfWidth, 0.018, 2 * halfDepth), grout, 0, -0.009, 0)
    layout.tiles.forEach((tile, i) => {
      const index = (selectedFace + tileFaceIndex(layout, i, maps.length)) % maps.length
      put(
        board,
        tileGeometry(tile, layout),
        [boardFaces[index]!, rim],
        (tile.x - layout.width / 2) / 1000,
        0,
        (tile.y - layout.height / 2) / 1000,
      )
    })
  }
  function fitBoard(top: boolean, restore: boolean) {
    const saved = restore ? views.get('board') : undefined
    const direction = saved
      ? new T.Vector3().setFromSpherical(saved).normalize()
      : top
        ? new T.Vector3(0, 1, 0.005).normalize()
        : new T.Vector3(0.26, 1, 0.96).normalize()
    controls.target.set(0, 0, 0)
    controls.minAzimuthAngle = -Infinity
    controls.maxAzimuthAngle = Infinity
    controls.minPolarAngle = 0.005
    controls.maxPolarAngle = Math.PI * 0.46
    camera.zoom = 1
    camera.fov = 38
    const verticalFit = host.clientWidth < 640 ? Math.max(0.45, 1 - 100 / host.clientHeight) : 0.93
    baseDistance = boardDistance(camera, direction, halfWidth, halfDepth, verticalFit)
    controls.minDistance = baseDistance * 0.25
    controls.maxDistance = baseDistance * 2.5
    camera.far = Math.max(100, baseDistance * 5)
    camera.position.copy(direction).multiplyScalar(baseDistance * (saved?.radius ?? 1))
    camera.updateProjectionMatrix()
    controls.update()
    invalidate()
  }
  let frame = 0
  let idleTimer = 0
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
      panel.position.y = slab.position.y = motion.matches ? 0 : 0.013 * Math.sin(performance.now() * 0.0016)
      contact.scale.setScalar(1 + slab.position.y * 3)
      if (!motion.matches) idleTimer = window.setTimeout(invalidate, 20)
    }
    renderer.render(scene, camera)
  }
  function invalidate() {
    clearTimeout(idleTimer)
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
    for (const glaze of glazes) {
      glaze.color.setScalar(ground && a.lightTile ? 0.77 : 1)
      glaze.envMapIntensity = ground ? 0.52 : 0.9
    }
    board.visible = mode === 'board'
    room.visible = !single && !board.visible
    floor.visible = ground
    wall.visible = mode === 'wall'
    if (board.visible) {
      renderer.shadowMap.enabled = false
      scene.background = null
      if (!board.children.length) buildBoard()
      fitBoard(false, true)
      return
    }
    camera.fov = 40
    camera.far = 50
    if (!single) {
      if (!room.children.length) buildRoom()
      const group = ground ? floor : wall
      if (!paved.has(group)) pave(group)
      plainFloor.visible = !ground
      plainWall.visible = ground
    }
    renderer.shadowMap.enabled = !single
    scene.background = single ? null : new T.Color(0xf1ede4)
    controls.minAzimuthAngle = single ? -Infinity : -0.54
    controls.maxAzimuthAngle = single ? Infinity : 0.54
    controls.minPolarAngle = single ? 0.4 : ground ? 0.72 : 1.05
    controls.maxPolarAngle = single ? 1.63 : 1.55
    const portrait = T.MathUtils.clamp((1.25 - camera.aspect) / 0.7, 0, 1)
    controls.target.set(single ? 0 : -0.1, single ? 0 : ground ? 0.4 : 1.29, single ? 0 : ground ? -0.3 : -2.35)
    const direction = single
      ? new T.Vector3(0.36, 0.19, 1)
      : ground
        ? new T.Vector3(1.02, 2.34, 4.18)
        : new T.Vector3(-0.85, 0.44, 5.05)
    // At the default angle a standing tile fills about 80% of the canvas. Leave both toolbars clear on short screens.
    const verticalFit = T.MathUtils.clamp((1 - 112 / host.clientHeight) / 0.8, 0.55, 1)
    baseDistance = single ? Math.max(h / verticalFit, w / camera.aspect, 0.66) * 1.92 : direction.length()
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
    renderer.setDrawingBufferSize(
      x,
      y,
      Math.min(window.devicePixelRatio, 1.75, Math.sqrt((mobile ? 1100000 : 2400000) / (x * y))),
    )
    canvas.style.width = canvas.style.height = '100%'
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
  controls.addEventListener('change', () => {
    if (mode === 'board') onBoardView(controls.getPolarAngle() < 0.01)
    invalidate()
  })
  motion.addEventListener('change', invalidate)
  document.addEventListener('visibilitychange', invalidate)
  resize()
  return {
    release() {
      saveView()
      this.dispose(true)
      return { renderer, views }
    },
    aspect: faces[0]!.width / faces[0]!.height,
    faceCount: faces.length,
    lightTile: a.lightTile,
    reflect(enabled: boolean) {
      windowLight.value = enabled ? 1 : 0
      for (const glaze of glazes) {
        glaze.clearcoat = enabled ? 1 : 0.56
        glaze.clearcoatRoughness = enabled ? 0.09 : 0.21
      }
      invalidate()
    },
    layout(gap: number, offset: boolean) {
      seam = gap / span
      staggered = offset
      arrange()
      for (const group of paved) {
        for (const child of [...group.children]) {
          if (!(child instanceof T.InstancedMesh)) continue
          group.remove(child)
          child.geometry.dispose()
          child.dispose()
        }
      }
      paved.clear()
      clearBoard()
      if (mode === 'board') buildBoard()
      else if (mode !== 'tile') pave(mode === 'floor' ? floor : wall)
      invalidate()
    },
    crop(x: number, y: number, zoom: number) {
      maps.forEach((tex, i) => {
        createTilePreviewTexture(
          a.source,
          {
            face: faces[i]!,
            ratio,
            maxEdge: Math.round((mobile ? 1024 : 1792) / Math.sqrt(faces.length)),
            zoom,
            x: x / 100,
            y: y / 100,
          },
          tex.image,
        )
        tex.needsUpdate = true
      })
      invalidate()
    },
    recolor(color: string) {
      grout.color.set(color)
      invalidate()
    },
    overhead(enabled: boolean) {
      if (mode === 'board') {
        fitBoard(enabled, false)
        return
      }
      if (!enabled) {
        views.delete(mode)
        frameView()
        return
      }
      controls.minPolarAngle = 0.001
      controls.minAzimuthAngle = -Infinity
      controls.maxAzimuthAngle = Infinity
      camera.position
        .copy(controls.target)
        .add(mode === 'floor' ? new T.Vector3(0, baseDistance, 0.01) : new T.Vector3(0, 0, baseDistance))
      controls.update()
      invalidate()
    },
    panel(enabled: boolean) {
      panel.visible = enabled
      slab.visible = !enabled
      invalidate()
    },
    showFace(index: number) {
      selectedFace = index
      clearBoard()
      if (mode === 'board') buildBoard()
      pieces.forEach((piece, i) => {
        if (Array.isArray(piece.material)) piece.material[4] = glazes[(index + i) % maps.length]!
      })
      if (Array.isArray(slab.material)) slab.material[4] = glazes[index]!
      invalidate()
    },
    pause(value: boolean) {
      paused = value
      invalidate()
    },
    warm(value: boolean) {
      for (const surface of boardFaces) surface.color.setHex(value ? 0xffe3c6 : 0xffffff)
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
    switchTo(next: View) {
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
      controls.update()
    },
    dispose(reuse = false) {
      if (disposed) return
      disposed = true
      observer.disconnect()
      intersection.disconnect()
      document.removeEventListener('visibilitychange', invalidate)
      motion.removeEventListener('change', invalidate)
      cancelAnimationFrame(frame)
      clearTimeout(idleTimer)
      canvas.removeEventListener('webglcontextlost', fail)
      controls.dispose()
      scene.traverse((o) => {
        if (o instanceof T.Mesh) o.geometry.dispose()
        if (o instanceof T.InstancedMesh) o.dispose()
      })
      for (const resource of [
        ...materials.values(),
        ...boardFaces,
        ...glazes,
        ...maps,
        grout,
        porcelain,
        relief,
        environment,
        shadow,
        shadowMap,
        light,
        sun.shadow,
      ])
        resource.dispose()
      if (reuse) return
      renderer.dispose()
      renderer.forceContextLoss()
      canvas.remove()
    },
  }
}
