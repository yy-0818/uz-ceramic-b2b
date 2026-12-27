import { patioStairs, type PatioView, roomBounds, type RoomSize, type Space } from './roomPlan'
import { batchBoxes, decor } from './showroomDecor'
import { tileReflection } from './tileReflection'
import { finishes, type Finish } from './tileFinish'
import * as T from 'three'
import { OrbitControls } from 'three/addons/controls/OrbitControls.js'
import { RoundedBoxGeometry } from 'three/addons/geometries/RoundedBoxGeometry.js'
import {
  type analyzeTilePreviewImage,
  createTilePreviewTexture,
  previewTextureEdge,
  previewPixelRatio,
} from './tilePreviewTexture'
import { tileFaces, type ShowroomLayout } from './tilePreviewFaces'
import { boardSurface, boardDistance, tileGeometry } from './tileGeometry'
import { createTilePreviewLayout, tileFaceIndex, patternFace } from './tilePreviewLayout'

type View = Setting | 'board'
export type Setting = 'tile' | 'floor' | 'wall' | 'exterior'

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
  finish: Finish = 'satin',
  nominalSpan = 600,
  onFirstFrame?: () => void,
  pairedWall?: { image: ReturnType<typeof analyzeTilePreviewImage>; width: number; height: number; finish: Finish },
  space: Space = 'living',
  roomSize?: RoomSize,
) {
  const bounds = roomSize && roomBounds(roomSize)
  const breadth = roomSize?.length ?? 8,
    depth = roomSize?.width ?? 10,
    elevation = roomSize?.height ?? 5
  const faces = tileFaces(a.columns, a.rows, a.sourceWidth, a.sourceHeight, split.columns, split.rows)
  const settings = split.settings
  const size = settings?.size ?? faces[0]!
  const ratio =
    bounds && settings?.size ? size.width / size.height : T.MathUtils.clamp(size.width / size.height, 1 / 6, 6)
  const mobile = matchMedia('(pointer: coarse)').matches
  const maxEdge = previewTextureEdge(faces.length, ratio, mobile)
  const maps = faces.map((face) => {
    const tex = new T.CanvasTexture(
      createTilePreviewTexture(a.source, {
        face,
        ratio,
        maxEdge,
        zoom: settings?.cropZoom ?? 1,
        x: (settings?.cropX ?? 50) / 100,
        y: (settings?.cropY ?? 50) / 100,
      }),
    )
    tex.colorSpace = T.SRGBColorSpace
    return tex
  })
  const renderer = previous?.renderer ?? new T.WebGLRenderer({ antialias: true, alpha: true })
  const anisotropy = Math.min(mobile ? 8 : 16, renderer.capabilities.getMaxAnisotropy())
  for (const map of maps) map.anisotropy = anisotropy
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
    exterior = new T.Group(),
    wall = new T.Group()
  scene.add(studio, room, floor, wall, exterior)
  const sun = new T.DirectionalLight(0xffffff, 0.97)
  sun.position.set(-4, 6, 3)
  sun.castShadow = true
  // Architecture stays fixed during orbit and zoom. Only scene switches change casters.
  sun.shadow.autoUpdate = false
  const shadowEdge = bounds ? (mobile ? 1024 : 2048) : mobile ? 768 : 1024
  sun.shadow.mapSize.set(shadowEdge, shadowEdge)
  Object.assign(sun.shadow.camera, { left: -6, right: 6, top: 6, bottom: -6, near: 0.1, far: 18 })
  sun.shadow.radius = bounds ? (mobile ? 2.8 : 4) : 2.5
  sun.shadow.normalBias = 0.005
  sun.shadow.bias = -0.0002
  let warmLight = false
  function roomSun() {
    if (space === 'terrace') {
      sun.position.set(-4.8, warmLight ? 2.7 : reflecting ? 6 : 4.1, 3.6)
    } else if (warmLight) sun.position.set(-5, 2.35, 4.8)
    else if (reflecting) sun.position.set(-3.6, 5, 3.9)
    else sun.position.set(-6, 3.4, 2.7)
    sun.shadow.needsUpdate = true
  }
  const sky = new T.HemisphereLight(0xffffff, 0xf4f3f1, 2.24)
  const glow = new T.PointLight(0xffc58a, 1.15, 2.6)
  glow.position.set(2.57, 1.86, -2.18)
  scene.add(sun, sky)
  if (space === 'kitchen') glow.position.set(-0.33, 1.9, -0.8)
  if (space === 'bath') glow.position.set(-0.32, 2.4, -1.6)
  if (space === 'shop') glow.position.set(0, 2, -1.8)
  if (space === 'bedroom') glow.position.set(1.04, 1.13, -2.28)
  room.add(glow)
  const rake = new T.DirectionalLight(0xffffff, 1.05)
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
    return put(g, r ? new RoundedBoxGeometry(w, h, d, 2, r) : new T.BoxGeometry(w, h, d), c, x, y, z)
  }
  function round(g: T.Group, c: string | T.Material, r: number, h: number, x: number, y: number, z: number, base = r) {
    return put(g, new T.CylinderGeometry(r, base, h, 32), c, x, y, z)
  }
  const environment = studioLight()
  const glazes = maps.map((map) => new T.MeshPhysicalMaterial({ map, envMap: environment }))
  const windowLight = { value: 0 }
  let reflecting = !!settings?.reflection
  function updateFinish(value: Finish = 'satin') {
    finish = value
    const { reflection, ...params } = finishes[value]
    windowLight.value = reflecting ? reflection : 0
    for (const glaze of glazes) glaze.setValues(params)
  }
  updateFinish(finish)
  const grout = new T.MeshStandardMaterial({ color: settings?.grout ?? '#b4b0a8', roughness: 0.93 })
  renderer.localClippingEnabled = !!bounds
  const limits = bounds
    ? [
        new T.Plane(new T.Vector3(1, 0, 0), bounds.half),
        new T.Plane(new T.Vector3(-1, 0, 0), bounds.half),
        new T.Plane(new T.Vector3(0, 0, -1), bounds.front),
        new T.Plane(new T.Vector3(0, 0, 1), 3),
        new T.Plane(new T.Vector3(0, -1, 0), bounds.top),
      ]
    : null
  for (const mat of glazes) mat.clippingPlanes = limits
  const outside = { value: false }
  const pavedRoom = { value: false }
  const jointWidth = { value: (settings?.gap ?? 4) / 1000 }
  const dimensions = { value: new T.Vector2() }
  const gardenMap = { value: null as T.Texture | null }
  for (const glaze of glazes) {
    glaze.onBeforeCompile = (shader) => {
      shader.uniforms.measuredRoom = { value: !!bounds }
      shader.uniforms.roomHalf = { value: breadth / 2 }
      shader.uniforms.outside = outside
      shader.uniforms.courtyard = gardenMap
      shader.uniforms.windowLight = windowLight
      shader.uniforms.tileSize = dimensions
      shader.uniforms.pavedRoom = pavedRoom
      shader.uniforms.jointWidth = jointWidth
      shader.uniforms.jointColor = { value: grout.color }
      shader.fragmentShader =
        'uniform bool measuredRoom; uniform float roomHalf; uniform sampler2D courtyard; uniform bool outside; uniform bool pavedRoom; uniform float windowLight; uniform vec2 tileSize; uniform float jointWidth; uniform vec3 jointColor;\n' +
        shader.fragmentShader
          .replace(
            '#include <color_fragment>',
            `
          #include <color_fragment>
          // Trim perimeter tiles at the facade edge without stretching their UVs.
          if(outside){
            vec3 facade = cameraPosition + (vec4(-vViewPosition,0.) * viewMatrix).xyz;
            if(abs(facade.x)>3.6 || facade.y>5.95 || facade.y<.16) discard;
          }
          if(pavedRoom && !outside){
            vec3 roomPoint=cameraPosition+(vec4(-vViewPosition,0.)*viewMatrix).xyz;
            if(abs(roomPoint.x)>roomHalf)discard;
          }
          float jointCoverage = 0.;
          if (pavedRoom) {
            // Integrate the recessed joint across a pixel, even when it is narrower than a pixel.
            vec2 edge = min(vMapUv,1.-vMapUv)*(tileSize+jointWidth);
            vec2 pixel = max(fwidth(vMapUv)* (tileSize+jointWidth),vec2(.00001));
            vec2 coverage = clamp((.5*(pixel+jointWidth)-edge)/pixel,vec2(0.),min(vec2(1.),jointWidth/pixel));
            jointCoverage = max(coverage.x,coverage.y);
            vec2 bevel = 1.-smoothstep(vec2(0.),pixel+.001,edge-.5*jointWidth);
            bevel *= min(vec2(1.),.002/pixel);
            diffuseColor.rgb = mix(diffuseColor.rgb,jointColor*.88,jointCoverage)*(1.-.18*max(bevel.x,bevel.y));
          }
        `,
          )
          .replace(
            '#include <roughnessmap_fragment>',
            `
          #include <roughnessmap_fragment>
          roughnessFactor = mix(roughnessFactor,.96,jointCoverage);
        `,
          )
          .replace(
            '#include <opaque_fragment>',
            `
        // The left window stays fixed in world space as the camera orbits.
        vec3 eye = normalize(vViewPosition);
        vec3 ray = inverseTransformDirection(reflect(-eye,normal),viewMatrix);
        if(windowLight>0. && !pavedRoom && ray.z>.05){
          // Studio softbox on the camera side of a vertical tile. The
          // reflected direction moves across the panel as the viewer orbits.
          vec2 uv = ray.xy / ray.z + vec2(.22,.16);
          uv = mat2(.96,.28,-.28,.96)*uv;
          float pane = 1.-smoothstep(.085,.125,abs(uv.x));
          float feather = 1.-smoothstep(.19,.38,abs(uv.y));
          float mullion = smoothstep(.004,.016,abs(uv.x+.036));
          float softbox = pane*feather*mullion;
          outgoingLight *= 1.-.17*windowLight;
          outgoingLight += vec3(.42)*softbox*windowLight;
        }
        if(windowLight>0. && outside){
          float horizon = smoothstep(-.08,.16,ray.y);
          vec3 skyColor = mix(vec3(.09,.13,.08),vec3(.68,.85,1.),horizon);
          vec3 courtyardColor=texture2D(courtyard,equirectUv(ray),3.).rgb;
          outgoingLight = mix(outgoingLight,mix(skyColor,courtyardColor,.55),
            windowLight*(1.-jointCoverage)*(.075+.16*pow(1.-abs(ray.z),3.)));
        }
        if(windowLight>0. && pavedRoom && !outside && ray.x < -.05 && !measuredRoom){
          vec3 world = cameraPosition + (vec4(-vViewPosition,0.) * viewMatrix).xyz;
          vec2 hit = world.zy + ray.zy * (roomHalf+.1+world.x)/(-ray.x);
          vec2 pane = abs(hit-vec2(.3,2.)) / vec2(3.3,2.);
          float mask = 1.-smoothstep(.76,1.,max(pane.x,pane.y));
          float bars = smoothstep(.01,.095,abs(fract((hit.x+3.)/1.1+.5)-.5));
          vec3 garden=texture2D(courtyard,equirectUv(ray),2.5).rgb;
          float falloff=smoothstep(.05,.58,-ray.x);
          outgoingLight += (.016+.13*garden)*(1.-jointCoverage)*windowLight*mask*(.16+.84*bars)*falloff;
        }
        if(pavedRoom){
          vec3 pos=cameraPosition+(vec4(-vViewPosition,0.)*viewMatrix).xyz;
          float edgeDistance=outside?pos.y:min(pos.y+max(0.,pos.z+3.),roomHalf-abs(pos.x));
          outgoingLight*=.66+.34*smoothstep(.0,.48,edgeDistance);
          if(!outside && pos.y<.01){
            float perimeter=min(pos.z+3.,roomHalf-abs(pos.x));
            outgoingLight*=.74+.26*smoothstep(.0,.13,perimeter);
          }
        }
        // Compress specular peaks without tinting the glaze.
        float peak=max(outgoingLight.r,max(outgoingLight.g,outgoingLight.b));
        if(peak>.78) outgoingLight *= (.78+.21*(1.-exp(-4.76*(peak-.78))))/peak;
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
  const span = settings?.size ? Math.max(size.width, size.height) : nominalSpan
  dimensions.value.set((w * span) / 1000, (h * span) / 1000)
  let patternSeed = settings?.patternSeed ?? 0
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
  const shadow = new T.MeshBasicMaterial({
    clippingPlanes: limits,
    map: shadowMap,
    transparent: true,
    depthWrite: false,
  })
  const contact = put(studio, new T.PlaneGeometry(w * 1.55, 0.48), shadow, 0, -h / 2 - 0.07, 0)
  contact.rotation.x = -Math.PI / 2
  contact.castShadow = false
  let plainFloor: T.Mesh, plainWall: T.Mesh
  const light = new T.MeshBasicMaterial({ color: 0xfff8e6 })
  const lamp = new T.MeshStandardMaterial({ color: 0xe2d6bd, emissive: 0xffcf91, emissiveIntensity: 0.38 })
  function contactPatch(group: T.Group, x: number, z: number, width: number, depth: number) {
    const patch = put(group, new T.PlaneGeometry(width, depth), shadow, x, 0.003, z)
    patch.renderOrder = 1
    patch.rotation.x = -Math.PI / 2
    patch.castShadow = false
  }

  let skyDome: T.Mesh<T.SphereGeometry, T.MeshBasicMaterial> | undefined
  const mirrors: { surface: ReturnType<typeof tileReflection>; paired: boolean }[] = []
  camera.layers.enable(1)
  function reflectPlane(group: T.Group, flat = false) {
    const paired = group === backdrop || group === returnWall
    const width = group === returnWall ? depth : breadth
    const resolution = flat ? (mobile ? 384 : 768) : mobile ? 256 : 512
    const surface = tileReflection(
      width,
      flat ? depth : elevation,
      flat,
      resolution,
      renderer.extensions.has('EXT_color_buffer_float'),
    )
    const plane = surface.mirror
    if (flat) plane.rotation.x = -Math.PI / 2
    plane.position.set(0, flat ? 0.0025 : elevation / 2, flat ? (bounds?.center ?? 2) : -2.9975)
    group.add(plane)
    mirrors.push({ surface, paired })
  }
  const furnishings = decor(
    materials,
    () => {
      if (disposed) return
      if (pavedRoom.value) updateGarden()
      invalidate()
    },
    mobile,
  )
  const { surface, tree, vase, cushion } = furnishings
  const detailMap = { value: null as T.Texture | null }
  const detailReady = { value: false }
  function updateGarden() {
    const detail = furnishings.texture(outside.value ? 'courtyard' : 'window')
    detailReady.value = !!detail.image
    detailMap.value = detailReady.value ? detail : null
    const garden = furnishings.texture('garden')
    scene.background = new T.Color(0xe7edf0)
    if (garden.image && !skyDome) {
      // Share the panorama with the windows without allocating a second cube map.
      const material = new T.MeshBasicMaterial({ map: garden, side: T.FrontSide, depthWrite: false })
      // The side window crosses the panorama seam. Roll by 1024/8192
      // before mapping rows 1280..3583 from top-down pixels to bottom-up UVs.
      // The exterior uses the left half of the panorama, rows 896..2431.
      material.onBeforeCompile = (shader) => {
        shader.uniforms.detailMap = detailMap
        shader.uniforms.detailReady = detailReady
        shader.uniforms.exteriorView = outside
        shader.fragmentShader =
          'uniform sampler2D detailMap; uniform bool detailReady; uniform bool exteriorView;\n' +
          shader.fragmentShader.replace(
            '#include <map_fragment>',
            `
          vec2 detailUV=exteriorView
            ? (vMapUv-vec2(0.,.40625))*vec2(2.,8./3.)
            : vec2(fract(vMapUv.x+.125),vMapUv.y-.125)*vec2(8./3.,16./9.);
          vec2 border=min(detailUV,1.-detailUV);
          float blend=detailReady?smoothstep(0.,.045,min(border.x,border.y)):0.;
          vec4 backdrop=texture2D(map,vMapUv);
          if(detailReady) backdrop=mix(backdrop,texture2D(detailMap,detailUV),blend);
          diffuseColor*=backdrop;
          `,
          )
      }
      skyDome = new T.Mesh(new T.SphereGeometry(32, 48, 24).scale(1, 1, -1), material)
      skyDome.renderOrder = 100
      skyDome.frustumCulled = false
      scene.add(skyDome)
    }
    if (skyDome) skyDome.material.color.setScalar(outside.value ? 0.93 : 1.13)
    gardenMap.value = garden.image ? garden : null
  }
  // Pair the wall and floor in furnished rooms. Individual wall and exterior
  // views still inspect the primary tile.
  const wallMaterials: T.MeshPhysicalMaterial[] = []
  const backdrop = new T.Group()
  const leftShell = new T.Group(),
    rightShell = new T.Group()
  const returnWall = new T.Group()
  function buildPair() {
    if (!pairedWall) return
    const { image, width, height, finish } = pairedWall
    const faces = tileFaces(image.columns, image.rows, image.sourceWidth, image.sourceHeight).slice(0, 6)
    for (const face of faces) {
      const map = new T.CanvasTexture(
        createTilePreviewTexture(image.source, {
          face,
          ratio: width / height,
          maxEdge: mobile ? 512 : 1024,
          zoom: 1,
          x: 0.5,
          y: 0.5,
        }),
      )
      map.colorSpace = T.SRGBColorSpace
      map.anisotropy = anisotropy
      const profile = finishes[finish]
      wallMaterials.push(
        new T.MeshPhysicalMaterial({
          map,
          clippingPlanes: limits,
          roughness: profile.roughness,
          clearcoat: profile.clearcoat,
          clearcoatRoughness: profile.clearcoatRoughness,
          envMap: environment,
          envMapIntensity: profile.envMapIntensity,
        }),
      )
    }
    box(floor, grout, breadth, elevation, 0.04, 0, elevation / 2, -3.02)
    if (bounds && space !== 'terrace') {
      returnWall.rotation.y = -Math.PI / 2
      returnWall.position.set(bounds.half - 3, 0, bounds.center)
      floor.add(returnWall)
    }
    floor.add(backdrop)
  }
  function buildTerrace() {
    const half = breadth / 2,
      center = -3 + depth / 2
    const oak = surface('oak', '#edc79a'),
      stone = surface('mineral', '#cabfae', 2)
    const frame = '#343331',
      linen = '#d1cac0'
    const trim = Math.min(0.06, breadth * 0.02, depth * 0.02, elevation * 0.03)
    box(floor, grout, breadth, 0.16, depth, 0, -0.08, center)
    plainFloor = box(room, stone, breadth, 0.16, depth, 0, -0.08, center)
    plainWall = box(room, surface('soft', '#fff6e6'), breadth, elevation, 0.1, 0, elevation / 2, -3.05)
    room.add(leftShell, rightShell)
    // Sliding doors and a shallow timber canopy along the house.
    const glass = paint('#566366')
    glass.envMap = environment
    glass.metalness = 0.68
    glass.roughness = 0.16
    box(rightShell, glass, trim, elevation, depth, half + trim, elevation / 2, center)
    for (let i = 0; i <= 4; i++) {
      const z = -3 + (depth * i) / 4
      box(rightShell, frame, trim * 1.7, elevation, trim, half, elevation / 2, z)
      if (i === 2) box(rightShell, oak, trim, elevation * 0.17, trim * 0.45, half - trim, elevation * 0.38, z)
    }
    for (const y of [trim, elevation - trim]) box(rightShell, frame, trim * 2, trim * 2, depth, half, y, center)
    const eave = Math.min(0.66, breadth * 0.17)
    for (let i = 0; i < 8; i++)
      box(rightShell, oak, (eave / 8) * 0.97, trim, depth, half - (eave * (i + 0.5)) / 8, elevation, center)
    for (let i = 0; i <= 6; i++)
      box(rightShell, oak, eave, trim * 1.4, trim, half - eave / 2, elevation - trim, -3 + (depth * i) / 6)
    // Open garden edge, staggered cedar screen and built-in planter.
    const rail = Math.min(1, elevation * 0.45)
    for (let i = 0; i < 5; i++)
      box(leftShell, frame, trim * 0.7, rail, trim * 0.7, -half, rail / 2, -3 + (i * depth) / 4)
    box(leftShell, frame, trim, trim, depth, -half, rail, center)
    const panel = paint('#a8c4c1')
    panel.transparent = true
    panel.opacity = 0.16
    panel.depthWrite = false
    box(leftShell, panel, 0.01, rail, depth, -half, rail / 2, center).castShadow = false
    // Keep the measured back wall intact behind a timber privacy screen.
    if (!pairedWall) {
      const screen = breadth * 0.34
      for (let i = 0; i < 24; i++)
        box(room, oak, screen, elevation / 32, trim, half - screen / 2, ((i + 0.5) * elevation) / 24, -2.905)
      for (const x of [half - screen + trim, half - trim])
        box(room, frame, trim, elevation, trim, x, elevation / 2, -2.96)
    }
    for (let i = 0; i < 5; i++) box(room, oak, breadth, trim, trim, 0, elevation + trim * (i * 1.55 + 0.6), -3.05)
    for (const x of [-half, 0, half]) box(room, frame, trim, trim * 7.3, trim, x, elevation + trim * 3.6, -3.11)
    const scale = Math.min(1, breadth / 5, depth / 4, elevation / 2.8)
    // Recessed risers, projecting stone nosings and planted cheek walls.
    const front = depth - 3
    const { width, run, rise, count, landingWidth, landingDepth } = patioStairs(breadth)
    const landing = front + run * count
    const base = -(count + 1) * rise
    box(room, surface('soft', '#738648', 9), breadth + 15, 0.1, depth + 16, 0, base - 0.065, center)
    const concrete = surface('mineral', '#827f79')
    const coping = surface('mineral', '#ded2bd')
    box(room, concrete, breadth, -base - 0.16, depth, 0, (base - 0.16) / 2, center)
    for (let i = 0; i <= count; i++) {
      const y = -i * rise
      const z = front + i * run
      if (i) box(room, concrete, width, y - base, run, 0, (y + base) / 2, z - run / 2)
      box(room, coping, width, 0.032, 0.047, 0, y - 0.016, z + 0.011, 0.003)
    }
    const cheek = (breadth - width) / 2
    for (const sign of [-1, 1]) {
      const x = (sign * (width + cheek)) / 2
      const d = run * count + 0.07
      box(room, concrete, cheek, 0.32 - base, d, x, (base + 0.32) / 2, front + d / 2)
      box(room, coping, cheek + 0.026, 0.045, d + 0.04, x, 0.342, front + d / 2, 0.005)
      box(room, '#423931', cheek * 0.86, 0.015, d * 0.91, x, 0.37, front + d / 2)
      for (let j = 0; j < 3; j++)
        tree(room, x, 0.37, front + 0.2 + j * 0.35, scale * (0.62 + 0.16 * (j % 2)), j + 7 + sign)
      box(room, frame, 0.135, 0.135, 0.024, x, -0.06, landing + 0.082)
      box(room, light, 0.095, 0.038, 0.026, x, -0.08, landing + 0.086)
    }
    box(room, concrete, landingWidth, 0.095, landingDepth, 0, base - 0.0475, landing + landingDepth / 2)
    const lounge = new T.Group()
    lounge.scale.setScalar(scale)
    lounge.position.set(0, 0, -3)
    floor.add(lounge)
    box(lounge, stone, 4.85, 0.38, 0.51, 0, 0.19, 0.27, 0.024)
    box(lounge, '#493d2c', 4.75, 0.02, 0.43, 0, 0.38, 0.27)
    // Layer alpha-tested grasses at different depths so they occlude one another as the camera orbits.
    const leaves = surface('meadow', '#c9d1b2')
    leaves.alphaTest = 0.42
    leaves.side = T.DoubleSide
    const bed = (g: T.Group, x: number, y: number, z: number, w: number, h: number, angle: number) => {
      const clump = put(g, new T.PlaneGeometry(w, h), leaves, x, y + h / 2, z)
      clump.rotation.y = angle
    }
    for (const sign of [-1, 1]) {
      const x = (sign * (width + cheek)) / 2
      bed(room, x, 0.37, front + (run * count) / 2, run * count, 0.55, Math.PI / 2)
      for (let row = 0; row < 3; row++) {
        bed(
          room,
          sign * (half + 1.25),
          base - 0.02,
          landing - 0.22 - row * 0.62,
          2.45,
          1.15 + row * 0.35,
          sign * (row - 1) * 0.16,
        )
      }
      const spread = Math.min(cheek, 1.1)
      for (let i = 0; i < 7; i++) {
        const offset = Math.sin(i * 4.1 + sign)
        bed(
          room,
          x + offset * spread * 0.14,
          0.36,
          front + run * count * (0.18 + i * 0.11),
          spread * 0.83,
          0.41 + offset * 0.09,
          sign * Math.cos(i * 2.3) * 0.6,
        )
      }
    }
    bed(lounge, 0, 0.35, 0.18, 4.84, 1.29, 0)
    bed(lounge, 0.86, 0.36, 0.42, 3.04, 0.81, Math.PI)
    bed(lounge, -1.52, 0.36, 0.41, 1.76, 0.74, 0)
    bed(leftShell, -half - 0.35, -0.46, center, depth, 1.75, Math.PI / 2)
    bed(leftShell, -half - 0.65, -0.46, center, depth, 2.1, -Math.PI / 2)
    for (const [x, z, r, h] of [
      [-2.21, 0.91, 0.245, 2.26],
      [1.65, 0.91, 0.295, 1.88],
      [1.98, 1.54, 0.19, 0.64],
      [1.08, 0.85, 0.205, 0.52],
    ] as const) {
      round(lounge, stone, r, r * 1.6, x, r * 0.8, z, r * 0.69)
      round(lounge, '#413729', r * 0.92, 0.018, x, r * 1.6, z)
      tree(lounge, x, r * 1.6, z, h, Math.round(h * 100))
      contactPatch(lounge, x, z, r * 3, r * 3)
    }
    // Teak sectional with a chaise and individually stitched back panels.
    const sofa = new T.Group()
    sofa.position.set(-0.68, 0, 1.1)
    lounge.add(sofa)
    const fabric = surface('soft', linen)
    const seat = (x: number, d: number) => {
      const z = d / 2 - 0.51
      for (const dx of [-0.39, 0.39])
        for (const dz of [-1, 1]) box(sofa, frame, 0.042, 0.16, 0.042, x + dx, 0.08, z + dz * (d / 2 - 0.085))
      box(sofa, oak, 0.932, 0.075, d, x, 0.18, z, 0.012)
      box(sofa, fabric, 0.93, 0.24, d - 0.055, x, 0.325, z + 0.015, 0.079)
      box(sofa, oak, 0.91, 0.45, 0.073, x, 0.51, -0.46, 0.026)
      for (let j = 0; j < 19; j++) box(sofa, oak, 0.028, 0.52, 0.085, x - 0.414 + j * 0.046, 0.52, -0.45)
      cushion(sofa, '#b8b0a5', 0.89, 0.465, 0.175, x, 0.65, -0.285, 0, -0.18)
      contactPatch(sofa, x, z, 1.62, d * 1.45)
    }
    seat(-0.94, 0.99)
    seat(0, 0.99)
    seat(0.94, 1.47)
    cushion(sofa, '#777874', 0.43, 0.435, 0.165, -0.97, 0.65, -0.035, -0.16)
    cushion(sofa, '#a29b90', 0.435, 0.44, 0.17, -0.43, 0.65, -0.068, 0.075)
    cushion(sofa, '#e6d8c3', 0.455, 0.42, 0.175, 0.79, 0.64, -0.06, -0.18)
    // Fold the woven throw over the rounded front of the chaise.
    const cloth = new T.PlaneGeometry(1, 1, 52, 44)
    const pos = cloth.attributes.position!
    const weave = []
    const drape = new T.CatmullRomCurve3([
      new T.Vector3(0, 0.46, 0.05),
      new T.Vector3(0, 0.466, 0.69),
      new T.Vector3(0, 0.456, 0.885),
      new T.Vector3(0, 0.391, 0.963),
      new T.Vector3(0, 0.09, 1.01),
    ])
    for (let i = 0; i < pos.count; i++) {
      const u = pos.getX(i),
        v = 0.5 - pos.getY(i)
      const point = drape.getPointAt(v)
      const fold = 0.009 * Math.sin(u * 32 + v * 2) + 0.006 * Math.cos(u * 19 - v)
      pos.setXYZ(i, 0.665 + u * 0.34 + 0.1 * v, point.y + fold, point.z + fold * v)
      const stripe = i % 53
      const shade = stripe % 6 < 2 || Math.floor(i / 53) % 8 === 0 ? 0.55 : 0.054
      weave.push(shade, shade * 0.91, shade * 0.75)
    }
    cloth.setAttribute('color', new T.Float32BufferAttribute(weave, 3))
    cloth.computeVertexNormals()
    const woven = paint('#ece7de')
    woven.vertexColors = true
    woven.side = T.DoubleSide
    put(sofa, cloth, woven, 0, 0, 0)
    batchBoxes(sofa)
    const table = new T.Group()
    table.position.set(-0.39, 0, 2.46)
    table.rotation.y = -0.08
    lounge.add(table)
    for (const x of [-0.62, 0.62]) for (const z of [-0.315, 0.315]) box(table, oak, 0.039, 0.24, 0.039, x, 0.12, z)
    box(table, oak, 1.32, 0.065, 0.69, 0, 0.248, 0, 0.012)
    for (let i = 0; i < 3; i++) box(table, oak, 0.433, 0.038, 0.688, (i - 1) * 0.438, 0.301, 0, 0.006)
    box(table, frame, 0.43, 0.05, 0.66, 0.431, 0.346, 0, 0.008)
    box(table, stone, 0.423, 0.04, 0.65, 0.431, 0.39, 0, 0.006)
    for (let i = 0; i < 2; i++)
      box(table, i ? '#ede6da' : '#574d42', 0.22, 0.033, 0.155, -0.405, 0.338 + i * 0.035, -0.04, 0.004).rotation.y =
        0.13 * i
    contactPatch(table, 0, 0, 1.83, 1.07)
    round(table, stone, 0.094, 0.118, -0.067, 0.38, 0.104, 0.072)
    tree(table, -0.067, 0.421, 0.104, 0.219, 12)
    vase(table, 0.4, 0.41, -0.042, 0.058, 0.16, '#fffaef')
    round(table, '#fff8e8', 0.041, 0.086, 0.51, 0.453, 0.08, 0.034)
    round(table, '#62351c', 0.036, 0.002, 0.51, 0.4965, 0.08)
    put(table, new T.TorusGeometry(0.023, 0.005, 6, 16), '#fff8e8', 0.55, 0.455, 0.08)
    round(table, '#efece5', 0.078, 0.006, 0.51, 0.413, 0.08)
    batchBoxes(table)
    const chair = new T.Group()
    lounge.add(chair)
    chair.position.set(1.55, 0, 2.15)
    chair.rotation.y = -1.94
    for (const x of [-0.361, 0.361]) {
      for (const z of [-0.318, 0.318]) box(chair, oak, 0.043, 0.62, 0.043, x, 0.31, z)
      box(chair, oak, 0.063, 0.048, 0.76, x, 0.61, 0, 0.012)
    }
    box(chair, oak, 0.76, 0.062, 0.75, 0, 0.262, 0)
    box(chair, fabric, 0.68, 0.17, 0.74, 0, 0.378, 0, 0.06)
    cushion(chair, '#b9b0a3', 0.69, 0.522, 0.18, 0, 0.626, -0.267, 0, -0.19)
    contactPatch(chair, 0, 0, 1.34, 1.32)
    batchBoxes(chair)
    const cable = new T.CatmullRomCurve3([
      new T.Vector3(-2.47, 2.74, 0.62),
      new T.Vector3(0, 2.29, 0.62),
      new T.Vector3(2.47, 2.74, 0.62),
    ])
    put(lounge, new T.TubeGeometry(cable, 32, 0.007, 5, false), frame, 0, 0, 0)
    for (let i = 0; i < 9; i++) {
      const p = cable.getPointAt((i + 0.5) / 9)
      round(lounge, frame, 0.022, 0.065, p.x, p.y - 0.03, p.z)
      put(lounge, new T.SphereGeometry(0.046, 12, 8), lamp, p.x, p.y - 0.098, p.z)
    }
    glow.position.set(-1.12 * scale, 2.16 * scale, -3 + 0.62 * scale)
    batchBoxes(lounge)
    batchBoxes(leftShell)
    batchBoxes(rightShell)
    batchBoxes(room, [plainFloor, plainWall])
    buildPair()
    reflectPlane(floor, true)
    if (pairedWall) reflectPlane(backdrop)
  }
  function buildRoom() {
    if (space === 'terrace') return buildTerrace()
    const firstFitting = floor.children.length
    if (!bounds && (space === 'living' || space === 'bedroom')) furnishings.curtains(room)
    if (space === 'living') {
      vase(room, -3.05, 0, -2, 0.32, 0.57, '#c4b59e')
      tree(room, -3.05, 0.49, -2, 1.88, 15)
      contactPatch(room, -3.05, -2, 1.15, 0.92)
    }
    contactPatch(wall, -0.32, -2.28, 4.3, 1.65)
    if (space === 'living') {
      for (const x of [-1.68, -0.75, 0.18]) contactPatch(floor, x, -1.89, 2.55, 1.8)
      contactPatch(floor, -0.75, -1.95, 4.6, 1.85)
      contactPatch(floor, -0.44, -0.46, 1.42, 1.42)
    }
    for (const x of [-1.53, 0.89]) contactPatch(wall, x, -2.18, 0.42, 0.95)
    // Architectural shell, open towards the camera and clerestory.
    const plaster = surface('soft', '#fffbf3'),
      wood = surface('oak', '#ba8968'),
      bronze = '#493a2d'
    if (space === 'living') for (const x of [-2.08, 0.58]) box(floor, wood, 0.13, 0.07, 0.76, x, 0.035, -1.95)

    if (!bounds) {
      box(floor, grout, 8, 0.06, 15, 0, -0.03, 1)
      box(wall, grout, 8, 5, 0.06, 0, 2.5, -3.03)
      plainFloor = box(room, surface('planks', '#ede6d5', 7), 8, 0.08, 15, 0, -0.04, 1)
      plainWall = box(room, plaster, 8, 5, 0.12, 0, 2.5, -3.06)
      box(room, plaster, 0.12, 5, 16, 4.06, 2.5, 0)
    }
    if (space === 'living') {
      if (!bounds) {
        // Oak fins and a recessed light frame the tiled wall.
        box(room, '#503c31', 2.15, 5, 0.08, 2.95, 2.5, -2.94)
        for (let i = 0; i < 20; i++) box(room, surface('oak', '#e6b887'), 0.075, 5, 0.095, 1.92 + i * 0.11, 2.5, -2.865)
        box(room, '#a5865e', 0.03, 5, 0.08, 1.87, 2.5, -2.9)
        box(room, '#aa9c87', 8, 0.065, 0.045, 0, 0.0325, -2.96)
        for (let i = 0; i < 7; i++) box(room, bronze, 0.08, 4, 0.065, -4, 2, -3 + i * 1.1)
        for (const y of [0.055, 3.22]) box(room, bronze, 0.09, 0.09, 7, -4, y, 0.35)
        put(room, new T.PlaneGeometry(0.045, 5), light, 1.83, 2.5, -2.91)
      }
      // Framed relief above the sofa.
      box(floor, bronze, 1.95, 1.14, 0.045, -0.75, 1.85, -2.96)
      box(floor, '#ede7d8', 1.91, 1.1, 0.012, -0.75, 1.85, -2.93)
      put(floor, new T.PlaneGeometry(1.75, 0.95), surface('print', '#fffaf2'), -0.75, 1.85, -2.918).castShadow = false
    }
    if (space === 'living')
      for (const [x, y] of [
        [1.52, 1.96],
        [1.94, 1.56],
        [2.24, 2.18],
      ] as const) {
        round(room, bronze, 0.009, 4 - y, x, (4 + y) / 2, -1.66)
        round(room, '#af8557', 0.06, 0.14, x, y + 0.14, -1.66)
        put(room, new T.SphereGeometry(0.135, 20, 14), lamp, x, y, -1.66)
      }
    const stone = surface('mineral', '#eee8de')
    const white = '#fcf7ee',
      green = '#536758'
    if (space === 'bedroom') {
      // Upholstered alcove with a recessed strip, bedside pendants and a low bench.
      const velvet = surface('soft', '#806556')
      for (let i = 0; i < 15; i++) box(floor, velvet, 0.277, 1.36, 0.17, -2.46 + 0.28 * i, 0.68, -2.86, 0.045)
      box(floor, lamp, 4.21, 0.025, 0.04, -0.5, 1.375, -2.78)
      for (const x of [-2.72, 1.72]) {
        box(floor, wood, 0.22, 3.6, 0.34, x, 1.8, -2.81)
        box(floor, bronze, 0.016, 3.6, 0.04, x, 1.8, -2.63)
      }
      if (!bounds)
        for (let i = 0; i < 5; i++) {
          box(floor, '#766859', 0.57, 3.25, 0.62, 2.2 + i * 0.58, 1.625, -2.64, 0.012)
          box(floor, bronze, 0.025, 0.61, 0.06, 1.99 + i * 0.58, 1.15, -2.31)
        }
      for (const x of [-1.2, 0.2]) box(floor, bronze, 0.06, 0.38, 0.43, x, 0.2, -0.08)
      box(floor, velvet, 1.72, 0.15, 0.53, -0.5, 0.43, -0.08, 0.065)
      contactPatch(floor, -0.5, -0.08, 2.15, 0.9)
      contactPatch(floor, -0.5, -1.6, 3.1, 3.3)
      box(floor, wood, 2.4, 1.1, 0.15, -0.5, 0.57, -2.85, 0.05)
      box(floor, wood, 2.13, 0.3, 2.2, -0.5, 0.19, -1.65, 0.04)
      box(floor, white, 2.08, 0.27, 2.14, -0.5, 0.47, -1.65, 0.1)
      box(floor, surface('soft', '#e5ddd1'), 2.16, 0.22, 1.68, -0.5, 0.6, -1.34, 0.095)
      box(floor, green, 2.17, 0.06, 0.49, -0.5, 0.71, -0.86, 0.025)
      for (const x of [-1.02, 0.02]) cushion(floor, white, 0.93, 0.21, 0.52, x, 0.72, -2.44, 0.16)
      for (const x of [-0.88, -0.12]) cushion(floor, '#806556', 0.62, 0.25, 0.38, x, 0.82, -2.15, 0.6)
      for (const x of [-2.04, 1.04]) {
        box(floor, wood, 0.65, 0.47, 0.57, x, 0.24, -2.6, 0.025)
        round(floor, bronze, 0.009, 3, x, 2.6, -2.55)
        round(floor, lamp, 0.16, 0.32, x, 1.08, -2.55, 0.22)
      }
    } else if (space === 'kitchen') {
      // Full-height appliance bank, return counter and linear task lights.
      for (const x of [2.1, 2.84, 3.58]) {
        box(floor, green, 0.73, 2.48, 0.75, x, 1.24, -2.585, 0.012)
        box(floor, bronze, 0.023, 0.64, 0.04, x - 0.28, 1.22, -2.19)
      }
      for (const y of [0.96, 1.55]) {
        box(floor, '#21282a', 0.69, 0.56, 0.07, 2.1, y, -2.17, 0.016)
        box(floor, '#586366', 0.54, 0.31, 0.025, 2.1, y - 0.04, -2.13)
        box(floor, '#beb9ac', 0.55, 0.026, 0.067, 2.1, y + 0.16, -2.09)
      }
      box(floor, lamp, 4.52, 0.024, 0.12, -0.53, 1.68, -2.68)
      box(floor, green, 0.68, 0.89, 2.2, -3.14, 0.45, -1.82)
      box(floor, stone, 0.76, 0.06, 2.27, -3.14, 0.91, -1.82)
      for (const x of [-1.22, 0.55]) round(floor, bronze, 0.009, 2, x, 3.06, -0.8)
      box(floor, bronze, 2.45, 0.08, 0.12, -0.33, 2.08, -0.8)
      box(floor, lamp, 2.42, 0.025, 0.1, -0.33, 2.03, -0.8)
      if (!bounds) for (let i = 0; i < 3; i++) box(floor, wood, 0.04, 3.1, 0.04, -3.83, 1.55, -2.7 + i * 1.6)
      for (let i = 0; i < 7; i++) {
        const x = -2.48 + i * 0.65
        box(floor, green, 0.642, 0.86, 0.68, x, 0.45, -2.61, 0.012)
        box(floor, bronze, 0.31, 0.023, 0.04, x, 0.79, -2.26)
        box(floor, wood, 0.642, 0.77, 0.38, x, 2.08, -2.78, 0.01)
      }
      box(floor, stone, 4.6, 0.065, 0.76, -0.53, 0.91, -2.6)
      box(floor, bronze, 0.75, 0.018, 0.44, 0.51, 0.95, -2.56, 0.008)
      box(floor, '#384442', 0.69, 0.01, 0.38, 0.51, 0.96, -2.56)
      round(floor, bronze, 0.022, 0.26, 0.51, 1.08, -2.83)
      put(floor, new T.TorusGeometry(0.11, 0.022, 8, 24, Math.PI), bronze, 0.51, 1.21, -2.72).rotation.y = -Math.PI / 2
      round(floor, bronze, 0.024, 0.09, 0.51, 1.17, -2.61)
      box(floor, '#242624', 0.87, 0.015, 0.48, -1.6, 0.955, -2.57)
      for (const x of [-1.82, -1.4]) round(floor, '#525352', 0.16, 0.01, x, 0.965, -2.57)
      box(floor, wood, 2.25, 0.94, 0.84, -0.33, 0.47, -0.95)
      box(floor, stone, 2.43, 0.07, 1.08, -0.33, 0.98, -0.9, 0.02)
      vase(floor, 0.27, 1.02, -0.91, 0.14, 0.27, green)
      for (const x of [-0.95, 0.28]) {
        round(floor, bronze, 0.06, 0.68, x, 0.34, -0.15, 0.19)
        round(floor, wood, 0.26, 0.08, x, 0.72, -0.15)
      }
      contactPatch(floor, -0.33, -0.95, 3, 1.6)
    } else if (space === 'bath') {
      // Walk-in wet room with frameless glass, rain head and brass fixtures.
      const glass = new T.MeshPhysicalMaterial({
        color: 0x9cd8d9,
        transparent: true,
        opacity: 0.19,
        roughness: 0.09,
        depthWrite: false,
        side: T.DoubleSide,
      })
      const brass = '#ad8751'
      box(floor, glass, 0.02, 2.34, 1.95, 1.15, 1.17, -1.96).castShadow = false
      box(floor, glass, 1.25, 2.34, 0.02, 2.95, 1.17, -0.98).castShadow = false
      for (const x of [1.15, 2.33, 3.57]) box(floor, brass, 0.025, 2.36, 0.025, x, 1.18, -0.98)
      box(floor, brass, 2.45, 0.03, 0.035, 2.36, 2.35, -0.98)
      box(floor, brass, 0.032, 2.34, 0.032, 2.28, 1.18, -2.87)
      box(floor, brass, 0.032, 0.032, 0.63, 2.28, 2.33, -2.56)
      round(floor, brass, 0.25, 0.045, 2.28, 2.29, -2.27)
      box(floor, brass, 0.39, 0.08, 0.13, 2.28, 1.04, -2.85, 0.025)
      box(floor, bronze, 0.73, 0.014, 0.09, 2.28, 0.012, -2.75)
      if (!bounds) {
        box(floor, '#d5e6e4', 0.1, 1.07, 6, -3.31, 0.535, 0)
        for (let i = 0; i < 16; i++) box(floor, '#b7cdca', 0.05, 2.45, 0.022, -3.31, 2.3, -2.94 + i * 0.36)
      }
      for (const x of [-0.94, 0.3]) put(floor, new T.CircleGeometry(0.542, 48), lamp, x, 1.78, -2.965)

      box(floor, wood, 2.4, 0.44, 0.59, -0.32, 0.58, -2.65, 0.025)
      box(floor, stone, 2.46, 0.06, 0.65, -0.32, 0.83, -2.63)
      for (const x of [-0.94, 0.3]) {
        const mirror = put(floor, new T.CircleGeometry(0.5, 48), '#9dacac', x, 1.78, -2.94)
        mirror.castShadow = false
        put(floor, new T.TorusGeometry(0.51, 0.018, 8, 56), bronze, x, 1.78, -2.93)
        round(floor, white, 0.245, 0.15, x, 0.935, -2.57, 0.18)
        round(floor, bronze, 0.021, 0.32, x, 1.02, -2.85)
        box(floor, bronze, 0.038, 0.035, 0.22, x, 1.17, -2.75)
      }
      box(floor, white, 1.05, 0.58, 1.95, -2.05, 0.31, -1.59, 0.22)
      box(floor, '#b5d2ce', 0.85, 0.03, 1.62, -2.05, 0.6, -1.59, 0.014)
      box(floor, wood, 1.12, 0.035, 0.27, -2.05, 0.64, -1.9, 0.01)
      for (const x of [-2.31, -2.08]) {
        round(floor, white, 0.075, 0.13, x, 0.72, -1.9)
        round(floor, lamp, 0.013, 0.036, x, 0.8, -1.9)
      }
      contactPatch(floor, -2.05, -1.59, 1.54, 2.45)
      vase(floor, 0.75, 0.86, -2.55, 0.09, 0.22, green)
    } else if (space === 'shop') {
      // High retail arcade, cylindrical display islands and gallery track lights.
      const clay = surface('soft', '#ac674c')
      for (const x of [-2.4, 0, 2.4]) {
        put(floor, new T.TorusGeometry(1.105, 0.105, 12, 48, Math.PI), clay, x, 2.05, -2.47)
        for (const side of [-1, 1]) round(floor, clay, 0.105, 2.05, x + 1.105 * side, 1.025, -2.47)
        round(floor, bronze, 0.012, 2.38, x, 3.54, -2.02)
        round(floor, bronze, 0.24, 0.25, x, 2.26, -2.02, 0.42)
        round(floor, lamp, 0.39, 0.025, x, 2.13, -2.02)
      }
      for (const x of bounds ? [1.74] : [-2.55, 2.48]) {
        round(floor, stone, 0.51, 0.93, x, 0.465, 0.25)
        round(floor, bronze, 0.53, 0.034, x, 0.94, 0.25)
        vase(floor, x, 0.96, 0.25, 0.24, 0.57, '#ac674c')
        contactPatch(floor, x, 0.25, 1.7, 1.7)
      }
      for (const x of [-2.4, 0, 2.4]) {
        for (const dx of [-0.65, 0.65]) box(floor, bronze, 0.035, 1.7, 0.35, x + dx, 0.85, -2.69)
        for (const y of [0.42, 1.03, 1.63]) {
          box(floor, wood, 1.36, 0.045, 0.47, x, y, -2.69)
          if (y < 2) vase(floor, x, y + 0.025, -2.69, 0.14, 0.35, y === 1.03 ? green : '#d2a681')
        }
      }
      const desk = new T.Group()
      floor.add(desk)
      if (bounds) {
        // Turn the checkout along the left aisle; preserve the customer's circulation space.
        desk.rotation.y = Math.PI / 2
        desk.position.set(-0.81, 0, -0.7)
      }
      box(desk, stone, 2.95, 1, 0.79, -0.35, 0.51, -0.78, 0.03)
      box(desk, wood, 3.04, 0.065, 0.89, -0.35, 1.04, -0.78)
      for (let i = 0; i < 25; i++) box(desk, wood, 0.05, 0.98, 0.036, -1.74 + i * 0.06, 0.5, -0.37)
      box(desk, bronze, 0.49, 0.33, 0.055, -0.86, 1.25, -0.85, 0.02)
      vase(desk, 0.57, 1.08, -0.77, 0.13, 0.27, green)
      contactPatch(desk, -0.35, -0.78, 3.8, 1.65)
    } else {
      // Lounge with curved upholstery, separate seat cushions and stone coffee table.
      box(floor, wood, 3, 0.16, 1, -0.75, 0.14, -1.95, 0.045)
      const linen = surface('mineral', '#e6d7bb')
      box(floor, linen, 3.2, 0.65, 0.28, -0.75, 0.57, -2.35, 0.125)
      for (let i = 0; i < 3; i++) {
        const x = -1.7 + i * 0.95
        box(floor, linen, 0.95, 0.25, 0.88, x, 0.33, -1.84, 0.098)
        cushion(floor, '#f5e8cc', 0.97, 0.55, 0.26, x, 0.715, -2.13, 0.035 * (i - 1))
      }
      for (const x of [-2.29, 0.79]) box(floor, linen, 0.24, 0.58, 1.15, x, 0.43, -1.94, 0.115)
      cushion(floor, '#8e6b49', 0.49, 0.45, 0.185, -1.9, 0.699, -1.85, 0.31)
      cushion(floor, '#697864', 0.51, 0.46, 0.16, 0.34, 0.71, -1.86, -0.28)
      cushion(floor, '#c38460', 0.41, 0.34, 0.145, 0.1, 0.62, -1.65, 0.17)
      round(floor, wood, 0.23, 0.32, -0.44, 0.16, -0.46, 0.35)
      round(floor, bronze, 0.615, 0.025, -0.44, 0.314, -0.46)
      round(floor, surface('mineral', '#fff2d9'), 0.64, 0.055, -0.44, 0.354, -0.46, 0.63)
    }
    function books(g: T.Group, x: number, y: number, z: number) {
      for (const [i, c] of ['#44372c', '#e1d3ba', '#6a736a'].entries()) {
        const book = new T.Group()
        g.add(book)
        book.position.set(x, y + 0.017 + i * 0.034, z)
        book.rotation.y = 0.12 - i * 0.13
        box(book, c, 0.34, 0.034, 0.24, 0, 0, 0, 0.003)
        box(book, '#eae4d6', 0.331, 0.026, 0.24, 0, 0, 0.001)
      }
    }
    if (space === 'living') {
      books(floor, -0.64, 0.382, -0.38)
      vase(floor, -0.21, 0.382, -0.56, 0.109, 0.172, '#5d5843')
    }
    // Walnut credenza with recessed toe kick, shadow gaps and pulls.
    box(wall, bronze, 2.78, 0.135, 0.42, -0.32, 0.068, -2.37)
    box(wall, '#30221b', 3, 0.44, 0.54, -0.32, 0.346, -2.37, 0.012)
    for (let i = 0; i < 4; i++) {
      const x = -1.445 + 0.75 * i
      box(wall, wood, 0.741, 0.42, 0.038, x, 0.345, -2.09, 0.006)
      box(wall, '#b69869', 0.135, 0.012, 0.032, x, 0.48, -2.058, 0.004)
    }
    box(wall, surface('mineral', '#f5e3cb'), 3.04, 0.046, 0.62, -0.32, 0.582, -2.35, 0.007)
    vase(wall, -1.48, 0.605, -2.31, 0.149, 0.43, '#c1ac8e')
    tree(wall, -1.48, 1, -2.31, 0.92, 18)
    vase(wall, -1.15, 0.605, -2.23, 0.108, 0.214, '#524b41')
    books(wall, 0.66, 0.605, -2.36)
    round(wall, bronze, 0.134, 0.08, 0.69, 0.747, -2.36, 0.051)
    if (bounds) {
      // The furniture is authored in metres. Keep it anchored to the back wall,
      // and leave extra floor area free when the room grows.
      const fit = new T.Group()
      fit.add(...floor.children.slice(firstFitting), ...room.children)
      const [width, reach, high, cx] = {
        living: [6.3, 3.4, 2.52, -0.54],
        bedroom: [4.8, 3.25, 3.6, -0.5],
        kitchen: [8, 3.7, 2.5, 0],
        bath: [7, 2.63, 2.45, 0.15],
        shop: [7.5, 4.2, 3.28, 0],
      }[space]
      const crosswise = space === 'bedroom'
      const scale = Math.min(
        1,
        (crosswise ? depth : breadth) / width,
        (crosswise ? breadth : depth) / reach,
        elevation / high,
      )
      fit.scale.setScalar(scale)
      if (crosswise) {
        fit.rotation.y = Math.PI / 2
        fit.position.set(-bounds.half + 3 * scale, 0, bounds.center + cx * scale)
      } else fit.position.set(-cx * scale, 0, -3 + 3 * scale)
      // Trim pendant cables to the actual ceiling and extend them in tall spaces.
      for (const child of fit.children) {
        if (!(child instanceof T.Mesh)) continue
        if (child.material === shadow) child.position.y = 0.003 / scale
        if (child.geometry instanceof T.CylinderGeometry && child.geometry.parameters.radiusTop <= 0.012) {
          const bottom = child.position.y - child.geometry.parameters.height / 2
          const drop = elevation / scale - bottom
          if (drop > 0) {
            child.scale.y = drop / child.geometry.parameters.height
            child.position.y = bottom + drop / 2
          }
        }
      }
      batchBoxes(fit)
      floor.add(fit)
      const { half, center, front } = bounds
      const metal = space === 'bath' ? '#8d8676' : space === 'shop' ? '#564037' : '#484a44'
      const trim = Math.min(0.065, breadth * 0.03, depth * 0.03, elevation * 0.03)
      box(floor, grout, breadth, 0.08, depth, 0, -0.04, center)
      plainFloor = box(room, plaster, breadth, 0.08, depth, 0, -0.04, center)
      plainWall = box(room, plaster, breadth, elevation, 0.1, 0, elevation / 2, -3.05)
      room.add(leftShell, rightShell)
      box(rightShell, pairedWall ? grout : plaster, 0.1, elevation, depth, half + 0.05, elevation / 2, center)
      const view = surface('window', '#ffffff')
      // Each room has a different plan within the same measured perimeter.
      if (space === 'bedroom') {
        // Transverse sleeping alcove with a rear picture window and built-in storage.
        box(leftShell, surface('soft', '#d5c2a8'), trim, elevation, depth, -half - trim / 2, elevation / 2, center)
        const bay = breadth * 0.38
        const x = half - bay * 0.65
        const pane = put(room, new T.PlaneGeometry(bay, elevation * 0.69), view, x, elevation * 0.51, -3 + trim)
        pane.castShadow = false
        for (const f of [-0.5, 0, 0.5])
          box(room, wood, trim, elevation * 0.7, trim, x + f * bay, elevation * 0.51, -3 + trim * 1.5)
        for (const f of [0.16, 0.86]) box(room, wood, bay + trim, trim, trim * 3, x, elevation * f, -3 + trim)
        for (let i = 0; i < 4; i++) {
          const z = front - depth * (0.08 + i * 0.13)
          box(rightShell, wood, trim * 4, elevation, depth * 0.128, half - trim * 2, elevation / 2, z)
          box(rightShell, bronze, trim, 0.18 * elevation, trim * 0.5, half - trim * 4, elevation * 0.42, z)
        }
      } else {
        const sill = space === 'bath' ? 0.68 : space === 'kitchen' ? 0.36 : 0
        const head = space === 'kitchen' ? 0.78 : 1
        const divisions = space === 'bath' ? 3 : Math.min(16, Math.max(2, Math.round(depth / 1.35)))
        const pane = put(
          leftShell,
          new T.PlaneGeometry(depth, elevation * (head - sill)),
          view,
          -half - 0.02,
          (elevation * (head + sill)) / 2,
          center,
        )
        pane.rotation.y = Math.PI / 2
        pane.castShadow = false
        for (let i = 0; i <= divisions; i++)
          box(
            leftShell,
            metal,
            trim,
            elevation * (head - sill),
            trim,
            -half,
            (elevation * (head + sill)) / 2,
            -3 + (depth * i) / divisions,
          )
        if (sill) {
          box(leftShell, plaster, trim, elevation * sill, depth, -half - trim / 2, (elevation * sill) / 2, center)
          box(leftShell, stone, trim * 2, trim, depth, -half, elevation * sill, center)
        }
        if (head < 1)
          box(
            leftShell,
            plaster,
            trim,
            elevation * (1 - head),
            depth,
            -half - trim / 2,
            (elevation * (1 + head)) / 2,
            center,
          )
      }
      if (space === 'shop') {
        // Freestanding colonnade defines a central aisle in front of the sales counter.
        for (const side of [-1, 1]) {
          const x = breadth * 0.39 * side
          for (const f of [0.39, 0.84]) {
            round(room, stone, trim * 1.8, elevation, x, elevation / 2, -3 + depth * f)
            round(room, bronze, trim * 2, trim * 2, x, trim, -3 + depth * f)
          }
          box(room, wood, trim * 4, trim * 2, depth, x, elevation - trim, center)
          box(room, lamp, trim, trim / 3, depth, x - side * trim * 1.45, elevation - trim * 2, center)
        }
      } else if (space === 'bath') {
        // Privacy fin between the vanity and shower, with a lit reveal.
        const x = (1.15 - cx) * scale
        const run = 1.47 * scale
        box(room, stone, trim * 2, elevation, run, x, elevation / 2, -3 + run / 2)
        box(room, lamp, trim * 0.55, elevation * 0.85, trim, x, elevation / 2, -3 + run)
      } else if (space === 'kitchen') {
        // Slatted overhead raft outlines the island and separates the circulation zone.
        for (const z of [1.43, 2.86])
          box(room, bronze, 3.04 * scale, trim * 0.5, trim, -0.33 * scale, elevation - trim * 0.25, -3 + z * scale)
        for (let i = 0; i < 11; i++)
          box(
            room,
            wood,
            trim * 1.2,
            trim * 1.3,
            1.65 * scale,
            (i * 0.29 - 1.78) * scale,
            elevation - trim,
            -3 + 2.15 * scale,
          )
      }
      for (const y of [trim / 2, elevation - trim / 2]) {
        box(leftShell, metal, trim, trim, depth, -half, y, center)
        box(room, wood, breadth, trim, trim, 0, y, -3 + trim / 2)
        box(rightShell, wood, trim, trim, depth, half - trim / 2, y, center)
      }
      box(room, metal, breadth, trim, 0.02, 0, -trim / 2, front)
      box(room, light, breadth, trim * 0.28, trim, 0, elevation - trim * 1.3, -3 + trim * 0.55)
      // Distinct architectural details on the return wall.
      if (space === 'living') {
        const finish = wood
        const count = 14
        const pitch = (depth * 0.31) / count
        for (let i = 0; i < count; i++)
          box(
            rightShell,
            finish,
            trim,
            elevation,
            pitch * 0.76,
            half - trim * 0.65,
            elevation / 2,
            -3 + (i + 0.5) * pitch,
          )
      } else if (space === 'kitchen') {
        for (const y of [0.54, 0.69]) {
          box(rightShell, wood, trim * 3, trim * 0.55, depth * 0.46, half - trim * 1.5, elevation * y, center)
          box(rightShell, light, trim * 2, 0.012, depth * 0.45, half - trim, elevation * y - trim * 0.34, center)
        }
      } else if (space === 'bath') {
        for (let i = 0; i < 2; i++)
          box(
            rightShell,
            i ? '#eee8df' : '#889c98',
            trim,
            elevation * 0.29,
            depth * 0.11,
            half - trim,
            elevation * 0.43,
            center + i * depth * 0.14,
            0.018,
          )
        box(rightShell, metal, trim * 2, 0.035, depth * 0.32, half - trim, elevation * 0.58, center + depth * 0.07)
      } else if (space === 'shop') {
        for (const f of [0.25, 0.5, 0.75])
          box(rightShell, light, trim * 0.5, elevation * 0.78, trim * 0.4, half - trim, elevation * 0.5, -3 + depth * f)
      }
    }
    batchBoxes(leftShell)
    batchBoxes(rightShell)
    batchBoxes(room, [plainFloor, plainWall])
    batchBoxes(wall)
    batchBoxes(floor)
    buildPair()
    reflectPlane(floor, true)
    if (!bounds) reflectPlane(wall)
    if (pairedWall) {
      reflectPlane(backdrop)
      if (bounds) reflectPlane(returnWall)
    }
  }
  // A separate courtyard with a tiled two-storey volume and recessed wings.
  function buildExterior() {
    const metal = '#292e30',
      stone = surface('mineral', '#fffbed'),
      cedar = surface('oak', '#e4a16a')
    const block = (c: string | T.Material, w: number, h: number, d: number, x: number, y: number, z: number) =>
      box(exterior, c, w, h, d, x, y, z)
    // Continue the lawn around both wings, with a low boundary beyond the trees.
    block(surface('soil', '#9ab671', 12), 42, 0.12, 32, 0, -0.064, -1)
    for (const side of [-1, 1]) {
      block(stone, 12, 0.94, 0.32, side * 13.5, 0.45, -6.45)
      block(metal, 12, 0.045, 0.37, side * 13.5, 0.94, -6.45)
    }
    block(stone, 7.2, 6, 4.8, 0, 3, -5.4)
    block(metal, 7.23, 0.18, 4.84, 0, 0.09, -5.4)
    block(metal, 7.36, 0.105, 4.94, 0, 5.99, -5.4)
    block(stone, 15, 5.5, 4.2, 0, 2.75, -6.1)
    block('#d1cbbb', 15.4, 0.25, 5, 0, 5.55, -5.9)
    block(metal, 15.42, 0.065, 5.02, 0, 5.705, -5.9)
    // Recessed glazing, charcoal frames and projecting sills.
    const glass = new T.MeshStandardMaterial({
      color: 0x9db5c1,
      metalness: 0.94,
      roughness: 0.085,
      envMapIntensity: 0.91,
    })
    // Sample the full panorama directly so branch detail survives in the glazing.
    glass.onBeforeCompile = (shader) => {
      shader.uniforms.courtyard = gardenMap
      shader.fragmentShader =
        'uniform bool measuredRoom; uniform float roomHalf; uniform sampler2D courtyard;\n' +
        shader.fragmentShader.replace(
          '#include <opaque_fragment>',
          `
        vec3 ray=inverseTransformDirection(reflect(-normalize(vViewPosition),normal),viewMatrix);
        vec3 sky=texture2D(courtyard,equirectUv(ray)).rgb;
        outgoingLight=.18*outgoingLight+sky*vec3(.32,.41,.47)+vec3(.012,.023,.028);
        #include <opaque_fragment>
      `,
        )
    }
    materials.set('facadeGlass', glass)
    function windowBay(x: number, y: number, z: number, width: number, height: number, panes: number) {
      block(metal, width + 0.16, height + 0.16, 0.105, x, y, z)
      block(glass, width, height, 0.04, x, y, z + 0.066)
      for (let i = 0; i <= panes; i++)
        block(metal, 0.052, height + 0.08, 0.12, x - width / 2 + (i * width) / panes, y, z + 0.1)
      block('#363a39', width + 0.28, 0.08, 0.32, x, y - height / 2 - 0.065, z + 0.1)
      block(metal, width + 0.2, 0.085, 0.24, x, y + height / 2 + 0.05, z + 0.1)
    }
    for (const side of [-1, 1]) {
      for (const y of [1.5, 4.12]) windowBay(5.36 * side, y, -3.96, 3.24, 2.32, 3)
      block(stone, 3.98, 0.21, 1.75, 5.56 * side, 2.87, -3.36)
      for (let i = 0; i < 9; i++) block(cedar, 0.095, 5.36, 0.19, side * (6.18 + i * 0.14), 2.74, -3.58)
    }
    windowBay(-2.19, 3.79, -2.96, 1.56, 2.74, 2)
    // Timber entrance with a slim brass pull, canopy and three stone steps.
    block(metal, 1.94, 2.72, 0.18, 1.93, 1.71, -2.94)
    block(cedar, 1.36, 2.54, 0.065, 1.72, 1.67, -2.813)
    for (let i = 0; i < 12; i++) block('#70452b', 0.012, 2.53, 0.01, 1.1 + i * 0.111, 1.67, -2.775)
    block(glass, 0.37, 2.54, 0.07, 2.65, 1.67, -2.81)
    block('#cab48a', 0.037, 1.08, 0.085, 2.19, 1.54, -2.72)
    for (const x of [1.06, 2.91]) {
      round(exterior, metal, 0.091, 0.022, x, 2.965, -2.26)
      put(exterior, new T.CylinderGeometry(0.069, 0.069, 0.012, 24), light, x, 2.95, -2.26)
    }
    block(metal, 3.16, 0.115, 1.36, 1.98, 3.065, -2.36)
    block(cedar, 3.03, 0.035, 1.23, 1.98, 2.99, -2.36)
    for (let i = 0; i < 3; i++)
      block(
        surface('mineral', '#e1d8c9'),
        3.38 - i * 0.19,
        0.14,
        1.96 - i * 0.36,
        1.94,
        0.065 + 0.135 * i,
        -2.06 - 0.18 * i,
      )
    for (let i = 0; i < 10; i++) block(surface('mineral', '#f6eee1'), 3.42, 0.055, 0.965, 1.94, 0, -0.58 + i)
    for (const side of [-1, 1]) {
      const x = side < 0 ? -3.8 : 7.7

      block(surface('mineral', '#d5cdbb'), 7.8, 0.42, 1.22, x, 0.21, -2.18)
      block('#504834', 7.7, 0.04, 1.1, x, 0.43, -2.18)
    }
    // Group foliage under its own node so changing grout rebuilds only tile batches.
    const garden = new T.Group()
    exterior.add(garden)
    for (const side of [-1, 1]) {
      tree(garden, side * 6.12, 0.44, -2.19, 3.22, side + 33)
      tree(garden, side * 8.65, 0, -3.9, 5.55, side + 20)
    }
    const blade = new T.PlaneGeometry(0.054, 1, 1, 4)
    const vertices = blade.attributes.position!
    for (let i = 0; i < vertices.count; i++) {
      const t = vertices.getY(i) + 0.5
      vertices.setXYZ(i, vertices.getX(i) * (1 - t * t), t - 0.41 * t * t * t, 0.65 * t * t)
    }
    blade.computeVertexNormals()
    const leaf = paint('#819750')
    leaf.side = T.DoubleSide
    const blades = mobile ? 44 : 66
    const grass = new T.InstancedMesh(blade, leaf, blades * 34)
    const stem = new T.Object3D()
    const random = (n: number) => {
      const seed = Math.sin(37.17 * n + 3.24) * 43758.5453
      return seed - Math.floor(seed)
    }
    for (let i = 0; i < grass.count; i++) {
      const clump = Math.floor(i / blades)
      stem.position.set(
        (clump < 17 ? -7.36 : 4.13) + (clump % 17) * 0.44 + 0.12 * random(clump),
        0.44,
        -2.23 + 0.46 * random(clump + 2100),
      )
      stem.rotation.set(random(i) * 0.8 - 0.45, random(i + 4000) * 6.28, random(i + 6000) * 0.8 - 0.4, 'YXZ')
      stem.scale.set(1, 0.22 + random(i + 8000) * 0.4 + 0.24 * random(clump + 800), random(i + 321) * 0.68 + 0.12)
      stem.updateMatrix()
      grass.setMatrixAt(i, stem.matrix)
      grass.setColorAt(i, new T.Color().setScalar(0.36 + random(i + 10000) * 0.9))
    }
    grass.castShadow = grass.receiveShadow = true
    garden.add(grass)
    batchBoxes(exterior)
  }
  function pavedGroup(view: View) {
    return view === 'floor' ? floor : view === 'exterior' ? exterior : wall
  }
  // A single instanced draw per face keeps the room inexpensive on phones.
  const paved = new Set<T.Group>()
  const simplified = new Set<T.MeshStandardMaterial>()
  // Large rooms use a single plane. Pack a shuffled repeat into one map
  // so its GPU cost stays bounded regardless of the dimensions of the room.
  const repeats = new Map<T.CanvasTexture, () => void>()
  function repeatMap(surfaces: T.MeshPhysicalMaterial[], side: number) {
    if (side === 1) return surfaces[0]!.map
    const canvas = document.createElement('canvas')
    canvas.width = canvas.height = 1024
    const ctx = canvas.getContext('2d')!
    const map = new T.CanvasTexture(canvas)
    map.colorSpace = T.SRGBColorSpace
    const px = canvas.width / side
    const update = () => {
      for (let row = 0; row < side; row++) {
        for (let col = 0; col < side; col++) {
          const face = patternFace(col, row, surfaces.length, patternSeed)
          ctx.drawImage(surfaces[face]!.map!.image as HTMLCanvasElement, col * px, (side - 1 - row) * px, px, px)
        }
      }
      map.needsUpdate = true
    }
    repeats.set(map, update)
    update()
    return map
  }
  // Continue the deck's physical tile grid across each tread. Clip the tiles
  // at the two cheeks and at the nosing instead of stretching a full image.
  function paveSteps(tw: number, th: number) {
    const stairs = patioStairs(breadth)
    const { run, rise, count } = stairs
    // The final horizontal plane spans the full approach, including both planter ends.
    for (let level = 0; level <= count; level++) {
      const width = level === count ? stairs.landingWidth : stairs.width
      const length = level === count ? stairs.landingDepth : run
      const start = depth + level * run
      const planes = [
        new T.Plane(new T.Vector3(1, 0, 0), width / 2),
        new T.Plane(new T.Vector3(-1, 0, 0), width / 2),
        new T.Plane(new T.Vector3(0, 0, 1), 3 - start),
        new T.Plane(new T.Vector3(0, 0, -1), start + length - 3),
      ]
      const poses = glazes.map(() => [] as T.Matrix4[])
      for (let j = Math.floor(start / th); j < Math.ceil((start + length) / th); j++) {
        for (let i = -Math.ceil(width / (2 * tw)) - 1; i < Math.ceil(width / (2 * tw)); i++) {
          const m = new T.Matrix4().makeRotationX(-Math.PI / 2)
          if ((Math.imul(i, 73856093) ^ Math.imul(j, 19349663)) & 8) m.multiply(new T.Matrix4().makeRotationZ(Math.PI))
          m.setPosition(
            (i + 0.5 + (staggered && j % 2 ? 0.5 : 0)) * tw,
            0.002 - rise * (level + 1),
            -3 + (j + 0.5) * th,
          )
          poses[patternFace(i, j, glazes.length, patternSeed)]!.push(m)
        }
      }
      poses.forEach((list, i) => {
        if (!list.length) return
        const source = glazes[i]!
        const mat = source.clone()
        mat.onBeforeCompile = source.onBeforeCompile
        mat.clippingPlanes = planes
        simplified.add(mat)
        const mesh = new T.InstancedMesh(new T.PlaneGeometry(tw, th), mat, list.length)
        list.forEach((pose, k) => mesh.setMatrixAt(k, pose))
        mesh.receiveShadow = true
        floor.add(mesh)
      })
    }
  }
  function pave(group: T.Group) {
    paved.add(group)
    const flat = group === floor
    const pair = group === backdrop || group === returnWall ? pairedWall : undefined
    const across = group === returnWall ? depth : breadth
    const along = flat ? depth : group === exterior ? 6 : elevation
    const surfaces = pair ? wallMaterials : glazes
    const scale = span / 1000,
      joint = seam * scale,
      tw = (pair ? pair.width / 1000 : w * scale) + joint,
      th = (pair ? pair.height / 1000 : h * scale) + joint
    if (flat && space === 'terrace') paveSteps(tw, th)
    if (flat && wallMaterials.length) {
      pave(backdrop)
      if (bounds && space !== 'terrace') pave(returnWall)
    }
    // Bound CPU and GPU allocations for large halls and mosaic-size tiles.
    if (bounds && (Math.ceil(across / tw) + 3) * Math.ceil(along / th) > 12000) {
      const repeatSide = patternSeed && surfaces.length > 1 ? 8 : 1
      const material = new T.MeshStandardMaterial({
        map: repeatMap(surfaces, repeatSide),
        roughness: surfaces[0]!.roughness,
      })
      simplified.add(material)
      material.onBeforeCompile = (shader) => {
        shader.uniforms.repeatSide = { value: repeatSide }
        shader.uniforms.gridSize = { value: new T.Vector2(across / tw, along / th) }
        shader.uniforms.gridGap = { value: new T.Vector2(joint / tw, joint / th) }
        shader.uniforms.gridColor = { value: grout.color }
        shader.uniforms.gridShift = { value: staggered ? 0.5 : 0 }
        shader.fragmentShader =
          'uniform vec2 gridSize, gridGap; uniform vec3 gridColor; uniform float gridShift, repeatSide;\n' +
          shader.fragmentShader.replace(
            '#include <map_fragment>',
            `
          vec2 cell = vec2(vMapUv.x - 0.5, vMapUv.y) * gridSize;
          cell.x -= mod(floor(cell.y), 2.0)*gridShift;
          vec2 faceUV = fract(cell);
          vec2 edge = min(faceUV,1.0-faceUV);
          vec2 tileUV = (mod(floor(cell),repeatSide)+faceUV)/repeatSide;
          diffuseColor.rgb *= any(lessThan(edge,gridGap*0.5)) ? gridColor : texture2D(map,tileUV).rgb;
        `,
          )
      }
      const sheet = new T.InstancedMesh(new T.PlaneGeometry(across, along), material, 1)
      if (flat) sheet.rotation.x = -Math.PI / 2
      sheet.position.set(0, flat ? 0.002 : along / 2, flat ? bounds.center : -2.998)
      sheet.receiveShadow = true
      group.add(sheet)
      return
    }
    const poses = surfaces.map(() => [] as T.Matrix4[])
    for (let i = -Math.ceil(across / 2 / tw) - 1; i < Math.ceil(across / 2 / tw); i++) {
      for (let j = 0; j < along / th; j++) {
        const m = new T.Matrix4().makeRotationX(flat ? -Math.PI / 2 : 0)
        // Half turns preserve the grain axis and physical dimensions.
        if ((Math.imul(i, 73856093) ^ Math.imul(j, 19349663)) & 8) m.multiply(new T.Matrix4().makeRotationZ(Math.PI))
        m.setPosition(
          (i + 0.5 + (staggered && j % 2 ? 0.5 : 0)) * tw,
          flat ? 0.002 : (j + 0.5) * th,
          flat ? -3 + (j + 0.5) * th : -2.998,
        )
        poses[patternFace(i, j, surfaces.length, patternSeed)]!.push(m)
      }
    }
    poses.forEach((list, i) => {
      if (!list.length) return
      const batch = new T.InstancedMesh(
        new T.PlaneGeometry(pair ? tw - joint : tw, pair ? th - joint : th),
        surfaces[i],
        list.length,
      )
      list.forEach((m, k) => {
        batch.setMatrixAt(k, m)
        const seed = Math.sin(m.elements[12] * 127.1 + (m.elements[13] + m.elements[14]) * 311.7) * 43758.5453
        batch.setColorAt(k, new T.Color().setScalar(0.98 + 0.04 * (seed - Math.floor(seed))))
      })
      batch.receiveShadow = true
      group.add(batch)
    })
  }
  const views = previous?.views ?? new Map<View, T.Spherical>()
  let patioView: PatioView = 'garden'
  let baseDistance = 0
  let mode: View = 'tile'
  const ceiling = { value: 1 }
  const boardFaces = maps.map((map) => boardSurface(map, windowLight, ceiling, a.lightTile))
  const board = new T.Group()
  scene.add(board)
  let halfWidth = 0,
    halfDepth = 0
  let selectedFace = 0
  function updatePanelFaces() {
    pieces.forEach((piece, i) => {
      const face = patternSeed
        ? patternFace(i % 2, Math.floor(i / 2), maps.length, patternSeed)
        : (selectedFace + i) % maps.length
      if (Array.isArray(piece.material)) piece.material[4] = glazes[face]!
    })
  }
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
      patternSeed,
    )
    halfWidth = layout.width / 2000
    halfDepth = layout.height / 2000
    ceiling.value = Math.max(halfWidth, halfDepth) * 1.6
    put(board, new T.BoxGeometry(2 * halfWidth, 0.018, 2 * halfDepth), grout, 0, -0.009, 0)
    layout.tiles.forEach((tile, i) => {
      const index = ((patternSeed ? 0 : selectedFace) + tileFaceIndex(layout, i, maps.length)) % maps.length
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
  // OrbitControls retains the fitted destination, so limits never clamp an intermediate pose.
  const tweenCamera = camera.clone()
  let transition: { start: number; position: T.Vector3; target: T.Vector3; zoom: number; fov: number } | undefined
  const focus = new T.Vector3()
  let veil: Animation | undefined
  function transitionTo(change: () => void) {
    const from = transition ? tweenCamera : camera
    const pose = {
      position: from.position.clone(),
      target: (transition ? focus : controls.target).clone(),
      zoom: from.zoom,
      fov: from.fov,
    }
    veil?.cancel()
    veil = undefined
    if (!motion.matches && canRender() && camera.aspect) {
      veil = canvas.animate([{ opacity: 1 }, { opacity: 0.28 }], {
        duration: 100,
        easing: 'ease-out',
        fill: 'forwards',
      })
      veil.onfinish = invalidate
    }
    change()
    transition = undefined
    if (motion.matches || !canRender() || !camera.aspect) return
    // Limit travel when entering a different room to avoid passing through furniture.
    const offset = pose.position.clone().sub(pose.target)
    const distance = camera.position.distanceTo(controls.target)
    pose.target.lerp(controls.target, 0.68)
    pose.position
      .copy(offset.setLength(T.MathUtils.clamp(offset.length(), distance * 0.85, distance * 1.15)))
      .add(pose.target)
    tweenCamera.copy(camera)
    transition = { ...pose, start: performance.now() }
    invalidate()
  }
  // Render fewer fragments during orbit. Repaint the settled view at native quality.
  let moving = false
  function interactive(active: boolean) {
    if (!bounds || moving === active || disposed) return
    moving = active
    const { clientWidth: w, clientHeight: h } = host
    if (w && h)
      renderer.setDrawingBufferSize(
        w,
        h,
        previewPixelRatio(w, h, mobile, window.devicePixelRatio) * (active ? 0.72 : 1),
      )
    invalidate()
  }
  let settleTimer = 0
  controls.addEventListener('end', () => {
    clearTimeout(settleTimer)
    settleTimer = window.setTimeout(() => interactive(false), 120)
  })
  controls.addEventListener('start', () => {
    clearTimeout(settleTimer)
    interactive(true)
    transition = undefined
    invalidate()
  })
  let warmth = 0
  let lighting: { from: number; start: number } | undefined
  const white = new T.Color(0xffffff)
  const tint = new T.Color()
  function setWarmth(amount: number) {
    warmth = amount
    for (const surface of boardFaces) surface.color.lerpColors(white, tint.setHex(0xfff6ea), amount)
    sky.color.lerpColors(white, tint.setHex(0xfffaf2), amount)
    sun.color.lerpColors(white, tint.setHex(0xffdcac), amount)
    lamp.emissiveIntensity = 0.38 + amount * 0.4
    glow.intensity = 1.15 + amount * 2.45
    rake.color.lerpColors(white, tint.setHex(0xffdfb8), amount)
  }
  function draw() {
    frame = 0
    if (!canRender()) return
    // Keep the previous frame visible until the fade completes, even on a slow scene build.
    if (veil?.playState === 'running' && !motion.matches) return
    if (veil && transition) transition.start = performance.now()
    if (lighting) {
      const progress = motion.matches ? 1 : Math.min(1, (performance.now() - lighting.start) / 320)
      setWarmth(T.MathUtils.lerp(lighting.from, Number(warmLight), progress * progress * (3 - 2 * progress)))
      if (progress < 1) invalidate()
      else lighting = undefined
    }
    if (studio.visible) {
      panel.position.y = slab.position.y = motion.matches ? 0 : 0.013 * Math.sin(performance.now() * 0.0016)
      contact.scale.setScalar(1 + slab.position.y * 3)
      if (!motion.matches) idleTimer = window.setTimeout(invalidate, 20)
    }
    if (transition) {
      const t = motion.matches ? 1 : Math.min(1, (performance.now() - transition.start) / 420)
      const u = t * t * (3 - 2 * t)
      focus.lerpVectors(transition.target, controls.target, u)
      tweenCamera.position.lerpVectors(transition.position, camera.position, u)
      tweenCamera.lookAt(focus)
      tweenCamera.zoom = T.MathUtils.lerp(transition.zoom, camera.zoom, u)
      tweenCamera.fov = T.MathUtils.lerp(transition.fov, camera.fov, u)
      tweenCamera.updateProjectionMatrix()
      if (t === 1) transition = undefined
      else invalidate()
    }
    const activeCamera = transition ? tweenCamera : camera
    for (const { surface, paired } of mirrors) {
      const pair = paired ? pairedWall : undefined
      surface.update(
        activeCamera,
        pair?.finish ?? finish,
        reflecting,
        pair ? pair.width / 1000 : dimensions.value.x,
        pair ? pair.height / 1000 : dimensions.value.y,
        jointWidth.value,
        staggered,
        moving,
      )
    }
    if (skyDome) {
      skyDome.visible = (!bounds || space === 'terrace') && pavedRoom.value
      skyDome.position.copy(activeCamera.position)
    }
    // Cut away the near wall once the camera crosses its plane.
    if (bounds) {
      leftShell.visible = activeCamera.position.x > -bounds.half
      rightShell.visible = returnWall.visible = activeCamera.position.x < bounds.half
    }
    renderer.render(scene, activeCamera)
    onFirstFrame?.()
    onFirstFrame = undefined
    if (veil) {
      veil.cancel()
      veil = undefined
      if (!motion.matches) canvas.animate([{ opacity: 0.28 }, { opacity: 1 }], { duration: 240, easing: 'ease-out' })
    }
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
    const outdoor = mode === 'exterior'
    sun.shadow.needsUpdate = true
    exterior.visible = outside.value = outdoor
    sun.intensity = outdoor ? 2.72 : single || mode === 'board' ? 0.97 : 2.52
    sky.intensity = space === 'terrace' ? 1.12 : outdoor ? 1.31 : single || mode === 'board' ? 2.24 : 1.44
    const extent = outdoor ? 10 : 6
    Object.assign(sun.shadow.camera, {
      left: -extent,
      right: extent,
      top: extent,
      bottom: -extent,
      far: outdoor ? 26 : 18,
    })
    sun.shadow.camera.updateProjectionMatrix()
    if (outdoor) sun.position.set(-5, 8, 6)
    else if (single || mode === 'board') sun.position.set(-4, 6, 3)
    else roomSun()
    studio.visible = single
    for (const glaze of glazes) {
      glaze.color.setScalar(a.lightTile ? 0.9 : 1)
    }
    board.visible = mode === 'board'
    room.visible = !single && !board.visible && !outdoor
    pavedRoom.value = room.visible || outdoor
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
    if (outdoor) {
      if (!exterior.children.length) buildExterior()
      if (!paved.has(exterior)) pave(exterior)
    } else if (!single) {
      if (!plainFloor) buildRoom()
      const group = pavedGroup(mode)
      if (!paved.has(group)) pave(group)
      plainFloor.visible = !ground
      plainWall.visible = ground
    }
    renderer.shadowMap.enabled = !single
    if (single) scene.background = null
    else updateGarden()
    controls.minAzimuthAngle = single ? -Infinity : -0.54
    controls.maxAzimuthAngle = single ? Infinity : 0.54
    controls.minPolarAngle = single ? 0.4 : ground ? 0.72 : 1.05
    controls.maxPolarAngle = outdoor ? 1.78 : single ? 1.63 : 1.55
    const portrait = T.MathUtils.clamp((1.25 - camera.aspect) / 0.7, 0, 1)
    controls.target.set(single ? 0 : -0.1, single ? 0 : ground ? 0.76 : 1.29, single ? 0 : ground ? -0.3 : -2.35)
    const framing = {
      living: [-0.1, 0.76, -0.3, 0.42, 2.06, 4.72],
      bedroom: [-0.48, 0.88, -1.08, 1.75, 1.43, 4.38],
      kitchen: [-0.13, 1.08, -1.05, -1.85, 1.56, 4.26],
      bath: [0.25, 1.03, -1.22, 1.67, 1.32, 4.32],
      terrace: [0, 0.4, -1, -0.62, 1.4, 3.8],
      shop: [0, 1.27, -0.85, -0.32, 1.17, 5.57],
    } as const
    const [tx, ty, tz, dx, dy, dz] = framing[space]
    if (ground) controls.target.set(tx, ty, tz)
    if (outdoor) controls.target.set(0, 2.87, -3)
    const direction = outdoor
      ? new T.Vector3(2.48, -0.92, 9.9)
      : single
        ? new T.Vector3(0.36, 0.19, 1)
        : ground
          ? new T.Vector3(dx, dy, dz)
          : new T.Vector3(-0.85, 0.44, 5.05)
    // At the default angle a standing tile fills about 80% of the canvas. Leave both toolbars clear on short screens.
    const verticalFit = T.MathUtils.clamp((1 - 112 / host.clientHeight) / 0.8, 0.55, 1)
    baseDistance = single ? Math.max(h / verticalFit, w / camera.aspect, 0.66) * 1.92 : direction.length()
    camera.zoom = outdoor ? Math.min(0.92, camera.aspect * 0.82) : single ? 1 : (ground ? 0.82 : 0.87) - portrait * 0.33
    if (ground && bounds) {
      controls.target.set(0, elevation * 0.45, bounds.center)
      const angles: Record<Space, [number, number]> = {
        living: [0.18, 0.46],
        bedroom: [0.34, 0.51],
        kitchen: [-0.38, 0.66],
        bath: [0.3, 0.76],
        terrace: [-0.23, 0.34],
        shop: [-0.26, 0.44],
      }
      const [yaw, rise] = angles[space]
      direction.set(yaw, rise, 1)
      const radius = Math.hypot(breadth, depth, elevation)
      baseDistance = radius * 1.15
      const compact = matchMedia('(max-width: 767px)').matches
      const landscape = compact && camera.aspect > 1
      // Project every corner at the preset angle. Reserve space for floating controls.
      const axis = direction.clone().normalize()
      const right = new T.Vector3().crossVectors(camera.up, axis).normalize()
      const up = new T.Vector3().crossVectors(axis, right)
      const usableY = T.MathUtils.clamp(1 - (compact ? 212 : 158) / host.clientHeight, 0.54, 0.88)
      const tan = Math.tan(T.MathUtils.degToRad(camera.fov / 2))
      camera.zoom = Infinity
      for (const x of [-bounds.half, bounds.half])
        for (const y of [0, elevation])
          for (const z of [-3, bounds.front]) {
            const delta = new T.Vector3(x, y, z).sub(controls.target)
            const reach = (baseDistance - delta.dot(axis)) * tan
            camera.zoom = Math.min(
              camera.zoom,
              (reach * camera.aspect * 0.94) / Math.abs(delta.dot(right)),
              (reach * usableY) / Math.abs(delta.dot(up)),
            )
          }
      if (space === 'terrace') {
        const scale = Math.min(breadth / 5, depth / 4, elevation / 2.8)
        const stairs = patioView === 'steps'
        const detail = patioView === 'paving'
        direction.set(stairs ? 0.58 : detail ? -0.23 : -0.16, stairs ? 0.57 : detail ? 0.34 : 0.58, 1)
        controls.target.set(
          0,
          stairs ? -0.12 : detail ? 0.19 * scale : 0,
          stairs ? bounds.front + 0.33 : -3 + depth * (detail ? 0.57 : 0.83),
        )
        baseDistance = stairs ? 4.55 : detail ? 2.85 * scale : Math.max(7.05 * scale, depth * 0.86 + 2, 4.6)
        camera.zoom = T.MathUtils.clamp(camera.aspect * 0.9, detail ? 0.54 : stairs ? 0.44 : 0.49, stairs ? 0.91 : 0.86)
        canvas.dataset.patioView = patioView
      }
      controls.rotateSpeed = compact ? (landscape ? 0.42 : 0.86) : 0.65
      camera.far = Math.max(50, radius * 4)
      controls.minPolarAngle = 0.18
      controls.maxAzimuthAngle = 1.05
      controls.minAzimuthAngle = -1.05
      canvas.dataset.roomSize = [breadth, depth, elevation].join('x')
    }
    controls.minDistance = baseDistance * (single ? 0.38 : 0.54)
    controls.maxDistance = baseDistance * (single ? 1.6 : bounds ? 1.48 : 1.12)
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
    renderer.setDrawingBufferSize(x, y, previewPixelRatio(x, y, mobile, window.devicePixelRatio))
    canvas.style.width = canvas.style.height = '100%'
    saveView()
    transition = undefined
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
    finish(value?: Finish) {
      updateFinish(value)
      invalidate()
    },
    reflect(enabled: boolean) {
      reflecting = enabled
      if (room.visible) roomSun()
      updateFinish(finish)
      invalidate()
    },
    layout(gap: number, offset: boolean, seed = 0) {
      patternSeed = seed
      updatePanelFaces()
      jointWidth.value = gap / 1000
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
      for (const material of simplified) material.dispose()
      simplified.clear()
      for (const map of repeats.keys()) map.dispose()
      repeats.clear()
      paved.clear()
      clearBoard()
      if (mode === 'board') buildBoard()
      else if (mode !== 'tile') pave(pavedGroup(mode))
      invalidate()
    },
    crop(x: number, y: number, zoom: number) {
      maps.forEach((tex, i) => {
        createTilePreviewTexture(
          a.source,
          {
            face: faces[i]!,
            ratio,
            maxEdge,
            zoom,
            x: x / 100,
            y: y / 100,
          },
          tex.image,
        )
        tex.needsUpdate = true
      })
      for (const update of repeats.values()) update()
      invalidate()
    },
    recolor(color: string) {
      grout.color.set(color)
      invalidate()
    },
    overhead(enabled: boolean) {
      transitionTo(() => {
        if (mode === 'board') {
          fitBoard(enabled, false)
          return
        }
        if (!enabled) {
          views.delete(mode)
          frameView()
          return
        }
        if (mode !== 'exterior') {
          controls.minPolarAngle = 0.001
          controls.minAzimuthAngle = -Infinity
          controls.maxAzimuthAngle = Infinity
        }
        camera.position
          .copy(controls.target)
          .add(mode === 'floor' ? new T.Vector3(0, baseDistance, 0.01) : new T.Vector3(0, 0, baseDistance))
        controls.update()
        invalidate()
      })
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
      updatePanelFaces()
      if (Array.isArray(slab.material)) slab.material[4] = glazes[index]!
      invalidate()
    },
    pause(value: boolean) {
      paused = value
      invalidate()
    },
    warm(value: boolean, animate = true) {
      warmLight = value
      if (room.visible) roomSun()
      lighting = animate && !motion.matches && canRender() ? { from: warmth, start: performance.now() } : undefined
      if (!lighting) setWarmth(Number(value))
      invalidate()
    },
    // A single still at the fitted destination avoids running two WebGL contexts.
    snapshot(maxEdge: number) {
      if (!canRender() || !canvas.width || !canvas.height) return
      const target = document.createElement('canvas')
      const factor = Math.min(1, maxEdge / Math.max(canvas.width, canvas.height))
      target.width = Math.round(canvas.width * factor)
      target.height = Math.round(canvas.height * factor)
      const ctx = target.getContext('2d')
      if (!ctx) return
      try {
        lighting = undefined
        setWarmth(Number(warmLight))
        renderer.render(scene, camera)
        ctx.drawImage(canvas, 0, 0, target.width, target.height)
        return target
      } catch {
        return
      }
    },
    orbit(direction: number) {
      const offset = camera.position.clone().sub(controls.target)
      offset.applyAxisAngle(new T.Vector3(0, 1, 0), direction * 0.18)
      camera.position.copy(controls.target).add(offset)
      controls.update()
    },
    patio(next: PatioView) {
      if (space !== 'terrace' || next === patioView) return
      patioView = next
      views.delete('floor')
      if (mode === 'floor') transitionTo(frameView)
    },
    switchTo(next: View) {
      if (next === mode) return
      saveView()
      mode = next
      transitionTo(frameView)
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
      veil?.cancel()
      observer.disconnect()
      intersection.disconnect()
      document.removeEventListener('visibilitychange', invalidate)
      motion.removeEventListener('change', invalidate)
      cancelAnimationFrame(frame)
      clearTimeout(idleTimer)
      canvas.removeEventListener('webglcontextlost', fail)
      clearTimeout(settleTimer)
      controls.dispose()
      skyDome?.material.dispose()
      for (const { surface } of mirrors) surface.mirror.dispose()
      furnishings.dispose()
      scene.traverse((o) => {
        if (o instanceof T.Mesh) o.geometry.dispose()
        if (o instanceof T.InstancedMesh) o.dispose()
      })
      for (const resource of [
        ...simplified,
        ...repeats.keys(),
        ...materials.values(),
        ...wallMaterials,
        ...wallMaterials.map((m) => m.map!),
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
        lamp,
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
