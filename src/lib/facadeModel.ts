import { Reflector } from 'three/addons/objects/Reflector.js'
import { finishes, type Finish } from './tileFinish'
import * as T from 'three'
import { OrbitControls } from 'three/addons/controls/OrbitControls.js'
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js'
import { bays, type Elevation, type Swatch } from './facade'
import { previewPixelRatio } from './tilePreviewTexture'

// A repeating four-tile module. Geometry UVs are in metres, including reveals.
function tileMap(s: Swatch) {
  const canvas = document.createElement('canvas')
  canvas.width = s.tiles[0]!.width * 2
  canvas.height = s.tiles[0]!.height * 2
  const ctx = canvas.getContext('2d')!
  ctx.fillStyle = '#746f67'
  ctx.fillRect(0, 0, canvas.width, canvas.height)
  for (let i = 0; i < 4; i++) {
    const tile = s.tiles[i % s.tiles.length]!
    ctx.drawImage(tile, (i % 2) * tile.width, Math.floor(i / 2) * tile.height, tile.width - 1, tile.height - 1)
  }
  const map = new T.CanvasTexture(canvas)
  map.colorSpace = T.SRGBColorSpace
  map.wrapS = map.wrapT = T.RepeatWrapping
  map.repeat.set(500 / s.width, 500 / s.height)
  map.anisotropy = 8
  return map
}

export function building(host: HTMLElement) {
  const renderer = new T.WebGLRenderer({ antialias: true, alpha: true })
  host.append(renderer.domElement)
  const scene = new T.Scene()
  const camera = new T.PerspectiveCamera(36, 1, 0.1, 500)
  const controls = new OrbitControls(camera, renderer.domElement)
  controls.maxPolarAngle = Math.PI * 0.6
  controls.minPolarAngle = Math.PI * 0.28
  let frame = 0,
    disposed = false
  function draw() {
    if (!frame && !disposed)
      frame = requestAnimationFrame(() => {
        frame = 0
        renderer.render(scene, camera)
      })
  }
  controls.addEventListener('change', draw)
  const sun = new T.DirectionalLight(0xffefda, 2.25)
  sun.position.set(-28, 48, 36)
  sun.castShadow = true
  Object.assign(sun.shadow.camera, { left: -36, right: 36, bottom: -36, top: 45, far: 110 })
  sun.shadow.mapSize.setScalar(2048)
  sun.shadow.normalBias = 0.025
  sun.shadow.autoUpdate = false
  sun.shadow.needsUpdate = true
  renderer.shadowMap.enabled = true
  renderer.shadowMap.type = T.PCFShadowMap
  const ambient = new T.HemisphereLight(0xeaf4ff, 0xffead6, 1.85)
  scene.add(sun, ambient)
  // The glazing reflects an analytic sky and skyline. No panorama or photo sampler.
  const illumination = { value: 0 }
  const glass = new T.ShaderMaterial({
    uniforms: { illumination },
    vertexShader: `
      varying vec3 point,axis;
      void main(){
        point=position;
        axis=normal;
        gl_Position=projectionMatrix*modelViewMatrix*vec4(position,1.);
      }`,
    fragmentShader: `
      varying vec3 point,axis;
      uniform float illumination;
      float hash(float v){return fract(sin(v*43.7)*1743.31);}
      void main(){
        vec3 eye=normalize(cameraPosition-point);
        vec3 ray=reflect(-eye,axis);
        float tangent=dot(ray,vec3(axis.z,0.,-axis.x));
        float u=dot(point,vec3(axis.z,0.,-axis.x));
        float level=floor((point.y-4.4)/3.3);
        float seed=hash(floor(u/2.2)+level*19.);
        float y=ray.y+.012*seed;
        float skyline=floor(tangent*21.);
        float horizon=.038*hash(skyline)-.035;
        vec3 sky=mix(vec3(.51,.58,.67),vec3(.12,.27,.52),smoothstep(.0,.58,y));
        sky+=.075*sin(tangent*14.+y*21.)*sin(y*36.+tangent*7.);
        vec3 city=vec3(.048,.059,.074)*(.45+hash(skyline));
        vec3 exterior=mix(city,sky,smoothstep(horizon-.028,horizon+.09,y));
        float fresnel=pow(1.-abs(dot(eye,axis)),3.);
        vec3 office=mix(vec3(.023,.032,.046),vec3(.207,.14,.078),smoothstep(.62,1.,seed));
        if(point.y<4.4)office=vec3(.12,.079,.046)*(.62+.3*cos(u*2.+tangent*6.));
        float strips=fract((u+tangent*4.)*.68);
        float ceiling=point.y<4.4 ? (point.y+ray.y*1.3)/3.95 : fract((point.y+ray.y*3.-4.4)/3.3);
        office+=vec3(.84,.64,.36)*step(.98,ceiling)*step(ceiling,1.)*step(.24,strips)*step(strips,.76);
        float fins=smoothstep(.88,.98,fract((u+2.*tangent)*1.8));
        office*=1.-.38*fins;
        vec3 color=mix(office,exterior,.28+.41*fresnel+.1*seed);
        color*=.78+.22*smoothstep(0.,.85,point.y);
        if(illumination==1.)color+=vec3(.032,.015,.004)*smoothstep(-.08,.20,y);
        if(illumination==2.)color=mix(color,exterior*vec3(.78,.95,1.25),.52);
        gl_FragColor=vec4(color,1.);
        #include <colorspace_fragment>
      }`,
  })
  // Capture the forecourt once per draw for the common front plane. Exclude
  // the sampling materials from the reflected camera to prevent GPU feedback.
  const edge = matchMedia('(pointer:coarse)').matches ? 256 : 512
  const probe = new Reflector(new T.PlaneGeometry(42, 34), { textureWidth: edge, textureHeight: edge, multisample: 0 })
  probe.position.set(0, 16, 9.43)
  const capture = probe.material as T.ShaderMaterial
  capture.colorWrite = capture.depthWrite = false
  probe.renderOrder = -10
  const buffer = probe.getRenderTarget().texture
  if (!renderer.extensions.has('EXT_color_buffer_float')) buffer.type = T.UnsignedByteType
  buffer.generateMipmaps = true
  buffer.minFilter = T.LinearMipmapLinearFilter
  camera.layers.enable(1)
  probe.getReflectionCamera(camera).layers.set(0)
  scene.add(probe)
  // Evaluate the skyline along the reflected viewing ray on each cladding
  // face. Rough finishes broaden the horizon and reduce the specular lobe.
  function cladding() {
    const material = new T.MeshPhysicalMaterial()
    const polish = { value: 0 }
    material.onBeforeCompile = (shader) => {
      shader.uniforms.illumination = illumination
      shader.uniforms.polish = polish
      shader.uniforms.forecourt = { value: buffer }
      shader.uniforms.projection = capture.uniforms.textureMatrix!
      shader.fragmentShader =
        'uniform sampler2D forecourt; uniform mat4 projection; uniform float illumination,polish;\n' +
        shader.fragmentShader.replace(
          '#include <opaque_fragment>',
          `
        #ifdef USE_MAP
        vec3 eye=normalize(vViewPosition);
        vec3 ray=inverseTransformDirection(reflect(-eye,normal),viewMatrix);
        vec3 face=inverseTransformDirection(normal,viewMatrix);
        float tangent=dot(ray,vec3(face.z,0.,-face.x));
        float skyline=floor(tangent*21.);
        float seed=fract(sin(skyline*43.7)*1743.31);
        float spread=.012+.28*roughnessFactor*roughnessFactor;
        float horizon=.038*seed-.035;
        float elevation=ray.y;
        vec3 sky=mix(vec3(.51,.58,.67),vec3(.12,.27,.52),smoothstep(0.,.58,elevation));
        sky+=.075*polish*sin(tangent*14.+elevation*21.)*sin(elevation*36.+tangent*7.);
        if(illumination==1.)sky=mix(sky,vec3(.82,.63,.43),.32);
        vec3 city=vec3(.048,.059,.074)*(.45+seed);
        vec3 environment=mix(city,sky,smoothstep(horizon-spread,horizon+spread,elevation));
        if(face.z>.99 && cameraPosition.z>9.43){
          vec3 world=cameraPosition+inverseTransformDirection(-eye,viewMatrix)*length(vViewPosition);
          vec4 coord=projection*vec4(world-vec3(0.,16.,9.43),1.);
          vec4 nearby=textureLod(forecourt,coord.xy/coord.w,roughnessFactor*5.);
          environment=environment*(1.-nearby.a)+nearby.rgb;
        }
        float facing=clamp(dot(eye,normal),0.,1.);
        float fresnel=.055+.65*pow(1.-facing,4.);
        vec2 cell=fract(vMapUv*2.);
        vec2 edge=min(cell,1.-cell);
        vec2 footprint=max(fwidth(vMapUv)*2.,vec2(.00001));
        vec2 grout=clamp((.5*footprint+.0025-edge)/footprint,vec2(0.),min(vec2(1.),.005/footprint));
        float intensity=illumination==2.?2.8:1.45;
        outgoingLight+=environment*polish*fresnel*intensity*(1.-max(grout.x,grout.y));
        #endif
        #include <opaque_fragment>
      `,
        )
    }
    function apply(value: Finish) {
      const { reflection, ...params } = finishes[value]
      material.setValues(params)
      polish.value = reflection
      material.needsUpdate = true
    }
    return { material, apply }
  }
  const primaryGlaze = cladding(),
    secondaryGlaze = cladding()
  const main = primaryGlaze.material,
    accent = secondaryGlaze.material
  const metal = new T.MeshStandardMaterial({ color: 0x292e35 })
  const bronze = new T.MeshStandardMaterial({ color: 0xbb9264 })
  const glow = new T.MeshBasicMaterial({ color: 0xffedbe })
  const stone = new T.MeshStandardMaterial({ color: 0xc6c1b9 })
  const batches = new Map<T.Material, T.BoxGeometry[]>()
  let yaw = 0
  function box(m: T.Material, x: number, y: number, z: number, w: number, h: number, d: number) {
    const g = new T.BoxGeometry(w, h, d)
    const uv = g.getAttribute('uv')
    for (let i = 0; i < uv.count; i++) {
      const face = Math.floor(i / 4)
      uv.setXY(i, uv.getX(i) * (face < 2 ? d : w), uv.getY(i) * (face === 2 || face === 3 ? d : h))
    }
    g.translate(x, y, z).rotateY(yaw)
    if (!batches.has(m)) batches.set(m, [])
    batches.get(m)!.push(g)
  }
  const entry = 14.3
  const top = 4.4 + 8 * 3.3
  box(metal, 0, top / 2, 0, 39.56, top, 17.96)
  box(stone, 0, -0.16, 0, 46, 0.32, 26)
  for (let side = 0; side < 4; side++) {
    yaw = (side * Math.PI) / 2
    const end = side % 2 === 1
    const z = end ? 19.8 : 9
    const span = end ? 18 : 39.6
    // Continuous tiled cornice and a recessed metal band at each slab.
    for (let floor = 0; floor < 8; floor++) {
      const y = 4.4 + floor * 3.3
      const windows = bays(side, floor)
      let start = -span / 2
      function pier(right: number, trim: boolean) {
        const width = right - start
        const depth = end ? 0.19 : trim ? 0.32 : 0.43
        box(trim ? accent : main, start + width / 2, y + 1.65, z + depth / 2, width - 0.014, 3.282, depth)
      }
      for (const { x, width, accent: trim } of windows) {
        pier(x - width / 2, trim)
        box(glass, x, y + 1.43, z + 0.032, width, 2.86, 0.045)
        box(metal, x, y + 3.08, z + 0.08, width, 0.44, 0.17)
        box(metal, x, y + 0.035, z + 0.12, width, 0.07, 0.26)
        box(metal, x, y + 0.68, z + 0.08, width, 0.036, 0.06)
        for (const sign of [-1, 1]) box(metal, x + sign * (width / 2 - 0.032), y + 1.43, z + 0.09, 0.064, 2.86, 0.15)
        start = x + width / 2
      }
      pier(span / 2, false)
    }
    for (const sign of [-1, 1]) box(main, sign * (span / 2 + 0.215), 17.6, z + 0.215, 0.43, 26.4, 0.43)
    box(metal, 0, top + 0.13, z + 0.18, span + 0.92, 0.26, 0.55)
    box(metal, 0, 4.18, z + 0.48, span + 1.1, 0.32, 1.14)
    box(glow, 0, 4, z + 0.94, span, 0.032, 0.05)
    // Shopfront glazing is confined to the ground floor.
    const count = end ? 5 : 11
    for (let i = 0; i < count; i++) {
      const x = (i - (count - 1) / 2) * 3.6
      const door = side === 0 && i === 9
      if (end && i !== 2) {
        box(accent, x, 2, z + 0.16, 3.59, 4, 0.34)
        continue
      }
      box(glass, x, 2, z + 0.04, 3.6, 4, 0.06)
      box(metal, x, 3.16, z + 0.1, 3.6, 0.09, 0.15)
      box(metal, x, 2, z + 0.1, 0.075, 4, 0.15)
      if (!door) box(metal, x - 1.18, 2, z + 0.09, 0.05, 4, 0.12)
      box(accent, x - 1.8, 2, z + 0.23, 0.57, 4, 0.5)
    }
    box(accent, span / 2, 2, z + 0.24, 0.6, 4, 0.52)
  }
  yaw = 0
  box(metal, 0, top + 0.1, 0, 39.6, 0.2, 18)
  // A taller wraparound frame distinguishes the entrance from the staggered wing.
  box(accent, entry, top + 0.63, 4.5, 12.25, 1.36, 10.6)
  box(accent, 8.68, 15.45, 9.58, 1.15, 30.9, 0.55)
  box(accent, 20, 15.45, 9.55, 0.82, 30.9, 0.5)
  box(metal, entry, top + 1.35, 4.5, 12.4, 0.09, 10.74)
  box(metal, entry, 4.12, 10.66, 12.6, 0.28, 3.48)
  box(bronze, entry, 4.18, 12.41, 12.62, 0.075, 0.05)
  for (let i = -5; i <= 5; i++) box(glow, entry + i, 3.97, 11.42, 0.065, 0.04, 0.62)
  for (let i = 0; i < 4; i++) box(metal, entry, 0.05 + i * 0.1, 10.72 - i * 0.18, 10.2 - i * 0.23, 0.1, 3.44 - i * 0.36)
  for (const sign of [-1, 1]) {
    box(bronze, 14.4 + sign * 0.15, 1.62, 9.24, 0.045, 1.26, 0.06)
    box(metal, 14.4 + sign * 1.42, 1.78, 9.14, 0.08, 2.81, 0.18)
    box(metal, 14.4 + sign * 1.8, 2.4, 9.54, 0.14, 0.6, 0.14)
    box(glow, 14.4 + sign * 1.8, 2.08, 9.54, 0.13, 0.045, 0.12)
  }
  // Paving joints on the forecourt.
  for (let i = -22; i <= 22; i++) box(metal, i, 0, 11, 0.013, 0.005, 4)
  for (let i = 0; i < 6; i++) box(metal, 0, 0, 9.6 + i * 0.6, 46, 0.005, 0.012)
  // Low planted borders flank the stair without hiding the sample panels.
  const foliage = new T.MeshStandardMaterial({ roughness: 0.95 })
  const leaves = new T.InstancedMesh(new T.IcosahedronGeometry(1, 0), foliage, 1200)
  const leaf = new T.Object3D()
  let seed = 19
  const random = () => (seed = (seed * 16807) % 2147483647) / 2147483647
  for (const x of [7.45, 19.86]) box(metal, x, 0.28, 10.74, 1.55, 0.56, 1.5)
  for (let i = 0; i < leaves.count; i++) {
    const a = random() * Math.PI * 2,
      r = Math.sqrt(random()) * 0.78
    leaf.position.set(
      (i % 2 ? 7.45 : 19.86) + Math.cos(a) * r,
      0.57 + (1 - r) * random() * 1.19,
      10.74 + Math.sin(a) * r,
    )
    leaf.rotation.set(random() - 0.5, a, r * 1.28)
    leaf.scale.set(0.055, 0.13 + random() * 0.17, 0.043)
    leaf.updateMatrix()
    leaves.setMatrixAt(i, leaf.matrix)
    leaves.setColorAt(i, new T.Color().setHSL(0.19 + random() * 0.08, 0.41, 0.12 + random() * 0.23))
  }
  leaves.castShadow = leaves.receiveShadow = true
  scene.add(leaves)
  const meshes: T.Mesh[] = []
  for (const [material, items] of batches) {
    const mesh = new T.Mesh(mergeGeometries(items), material)
    if (material === main || material === accent) mesh.layers.set(1)
    items.forEach((g) => g.dispose())
    mesh.castShadow = mesh.receiveShadow = true
    scene.add(mesh)
    meshes.push(mesh)
  }
  let current: '3D' | Elevation = '3D'
  function fit(view: typeof current) {
    const lobby = view === 'lobby'
    const distance = lobby
      ? Math.max(13, 24 / camera.aspect)
      : view === '3D'
        ? Math.max(82, 83 / camera.aspect, 60 / Math.max(0.54, 1 - 148 / host.clientHeight))
        : Math.max(71, 77 / camera.aspect, 54 / Math.max(0.54, 1 - 148 / host.clientHeight))
    controls.minDistance = lobby ? 5 : 23
    controls.maxDistance = distance * 1.6
    return distance
  }
  let flight = 0
  function stopFlight() {
    if (flight) fit(current)
    cancelAnimationFrame(flight)
    flight = 0
  }
  controls.addEventListener('start', stopFlight)
  function reset(view: typeof current, animate = false) {
    stopFlight()
    const origin = controls.target.clone()
    const start = new T.Spherical().setFromVector3(camera.position.clone().sub(origin))

    current = view
    const lobby = view === 'lobby'
    const distance = fit(view)
    controls.target.set(lobby ? entry : 0, lobby ? 3.7 : 16.4, lobby ? 9 : 0)
    camera.position
      .set(
        view === '3D' ? 0.65 : lobby ? -0.17 : 0,
        lobby ? -0.12 : view === '3D' ? -0.16 : 0,
        view === 'rear' ? -1 : 1,
      )
      .setLength(distance)
      .add(controls.target)
    camera.position.y = Math.max(2, camera.position.y)
    if (animate && !matchMedia('(prefers-reduced-motion: reduce)').matches) {
      const destination = controls.target.clone()
      const end = new T.Spherical().setFromVector3(camera.position.clone().sub(destination))
      const arc = Math.atan2(Math.sin(end.theta - start.theta), Math.cos(end.theta - start.theta))
      // Keep the starting radius in range when moving between the lobby and the full building.
      controls.minDistance = Math.min(controls.minDistance, start.radius)
      controls.maxDistance = Math.max(controls.maxDistance, start.radius + Math.abs(arc) * 4)
      const begin = performance.now()
      const step = (now: number) => {
        const progress = T.MathUtils.clamp((now - begin) / 650, 0, 1)
        const t = progress * progress * (3 - 2 * progress)
        controls.target.lerpVectors(origin, destination, t)
        camera.position
          .setFromSphericalCoords(
            T.MathUtils.lerp(start.radius, end.radius, t) + Math.sin(t * Math.PI) * Math.abs(arc) * 4,
            T.MathUtils.lerp(start.phi, end.phi, t),
            start.theta + arc * t,
          )
          .add(controls.target)
        if (progress === 1) fit(view)
        controls.update()
        draw()
        flight = progress < 1 ? requestAnimationFrame(step) : 0
      }
      step(begin)
      return
    }
    controls.update()
    draw()
  }
  const observer = new ResizeObserver(() => {
    const { clientWidth: w, clientHeight: h } = host
    if (!w || !h) return
    stopFlight()
    renderer.setSize(w, h)
    renderer.setDrawingBufferSize(
      w,
      h,
      previewPixelRatio(w, h, matchMedia('(pointer:coarse)').matches, devicePixelRatio),
    )
    const previous = fit(current)
    camera.aspect = w / h
    camera.updateProjectionMatrix()
    camera.position
      .sub(controls.target)
      .multiplyScalar(fit(current) / previous)
      .add(controls.target)
    camera.position.y = Math.max(2, camera.position.y)
    controls.update()
    draw()
  })
  observer.observe(host)
  return {
    reset,
    lighting(index: number) {
      illumination.value = index
      const warm = index === 1,
        sky = index === 2
      sun.color.set(warm ? 0xffdfbf : sky ? 0xe2efff : 0xffefda)
      sun.position.set(warm ? 38 : -28, warm ? 23 : 48, 36)
      sun.intensity = warm ? 2.08 : sky ? 1.5 : 2.25
      ambient.color.set(warm ? 0xf3f5ff : sky ? 0xcde6ff : 0xeaf4ff)
      ambient.intensity = warm ? 1.79 : sky ? 2.25 : 1.85
      sun.shadow.needsUpdate = true
      draw()
    },
    zoom(inward: boolean) {
      stopFlight()
      if (inward) controls.dollyIn(0.8)
      else controls.dollyOut(0.8)
      controls.update()
    },
    set(primary: Swatch, secondary?: Swatch) {
      main.map?.dispose()
      accent.map?.dispose()
      main.map = tileMap(primary)
      accent.map = secondary ? tileMap(secondary) : null
      accent.color.set(secondary ? 0xffffff : 0x404249)
      primaryGlaze.apply(primary.finish)
      secondaryGlaze.apply(secondary?.finish ?? 'matte')
      draw()
    },
    dispose() {
      stopFlight()
      disposed = true
      observer.disconnect()
      controls.dispose()
      cancelAnimationFrame(frame)
      main.map?.dispose()
      accent.map?.dispose()

      probe.geometry.dispose()
      probe.dispose()
      leaves.dispose()
      leaves.geometry.dispose()
      foliage.dispose()
      sun.shadow.dispose()
      meshes.forEach((mesh) => mesh.geometry.dispose())
      batches.forEach((_, material) => material.dispose())
      renderer.dispose()
      renderer.domElement.remove()
    },
  }
}
