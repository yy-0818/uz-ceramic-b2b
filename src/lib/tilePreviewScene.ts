import * as T from 'three'
import { OrbitControls } from 'three/addons/controls/OrbitControls.js'
import { tileFaceIndex, type TilePreviewLayout, type PreviewTile } from './tilePreviewLayout'

/** A shallow chamfer catches light without pretending to reproduce a measured material. */
function tileGeometry(tile: PreviewTile, layout: TilePreviewLayout) {
  const w = tile.width / 1000
  const h = tile.height / 1000
  const bevel = 0.0005
  const left = tile.offsetX === 0 ? bevel : 0
  const right = tile.offsetX + tile.width >= layout.tileWidth - 0.01 ? bevel : 0
  const front = tile.offsetY === 0 ? bevel : 0
  const back = tile.offsetY + tile.height >= layout.tileHeight - 0.01 ? bevel : 0
  const positions: number[] = []
  const uvs: number[] = []
  const indices: number[] = []
  const geometry = new T.BufferGeometry()
  const top = [
    [left, 0.009, front],
    [left, 0.009, h - back],
    [w - right, 0.009, h - back],
    [w - right, 0.009, front],
  ]
  const rim = [
    [0, 0.0085, 0],
    [0, 0.0085, h],
    [w, 0.0085, h],
    [w, 0.0085, 0],
  ]
  const bottom = [
    [0, 0, 0],
    [0, 0, h],
    [w, 0, h],
    [w, 0, 0],
  ]
  const quad = (points: number[][]) => {
    const start = positions.length / 3
    for (const [x, y, z] of points) {
      positions.push(x, y, z)
      uvs.push((x * 1000 + tile.offsetX) / layout.tileWidth, 1 - (z * 1000 + tile.offsetY) / layout.tileHeight)
    }
    indices.push(start, start + 1, start + 2, start, start + 2, start + 3)
  }
  quad(top)
  geometry.addGroup(0, 6, 0)
  for (let i = 0; i < 4; i++) {
    const j = (i + 1) % 4
    quad([top[i], rim[i], rim[j], top[j]])
    quad([rim[i], bottom[i], bottom[j], rim[j]])
  }
  geometry.addGroup(6, indices.length - 6, 1)
  geometry.setAttribute('position', new T.Float32BufferAttribute(positions, 3))
  geometry.setAttribute('uv', new T.Float32BufferAttribute(uvs, 2))
  geometry.setIndex(indices)
  geometry.computeVertexNormals()
  return geometry
}

export function createTilePreviewScene(host: HTMLElement, onFailure: () => void) {
  const renderer = new T.WebGLRenderer({ antialias: true, alpha: true })
  const coarse = window.matchMedia('(pointer: coarse)').matches
  renderer.setPixelRatio(Math.min(devicePixelRatio, coarse ? 1.5 : 2))
  renderer.outputColorSpace = T.SRGBColorSpace
  renderer.toneMapping = T.NeutralToneMapping
  const scene = new T.Scene()
  const camera = new T.PerspectiveCamera(38, 1, 0.01, 200)
  const controls = new OrbitControls(camera, renderer.domElement)
  controls.enablePan = false
  controls.touches.TWO = T.TOUCH.DOLLY_ROTATE
  controls.minPolarAngle = 0.005
  controls.maxPolarAngle = Math.PI * 0.46
  controls.target.set(0, 0, 0)
  scene.add(new T.HemisphereLight(0xffffff, 0xc4c0b8, 2.4))
  const light = new T.DirectionalLight(0xffffff, 2)
  light.position.set(-3, 7, 4)
  scene.add(light)
  const group = new T.Group()
  scene.add(group)
  // Product photographs already contain lighting; preserve their sRGB colour on the top face.
  // Intersect the reflected view ray with a virtual skylight above the board.
  // Shared uniforms keep panes continuous across tiles, even after texture changes.
  const reflection = { value: 0 }
  const ceiling = { value: 1 }
  const face = new T.MeshBasicMaterial({ toneMapped: false })
  const edge = new T.MeshStandardMaterial({ color: 0xccc8c0, roughness: 0.95 })
  const grout = new T.MeshBasicMaterial({ color: 0xb4b0a8, toneMapped: false })
  let faces: T.MeshBasicMaterial[] = []
  let tiles: T.Mesh<T.BufferGeometry, T.Material[]>[] = []
  const releaseFaces = () => {
    for (const material of faces) {
      material.map?.dispose()
      material.dispose()
    }
  }
  let disposed = false
  let fitting = false
  let adjusting = false
  let previousDistance = 0
  let activeLayout: TilePreviewLayout | undefined
  let previousSize = ''
  let halfWidth = 1
  let halfDepth = 1
  let distance = 5
  const render = () => {
    if (!disposed && document.visibilityState !== 'hidden') renderer.render(scene, camera)
  }
  const fit = (reframe = true) => {
    fitting = true
    const direction = previousDistance ? camera.position.clone().normalize() : new T.Vector3(0.26, 1, 0.96).normalize()
    const right = new T.Vector3().crossVectors(camera.up, direction).normalize()
    const up = new T.Vector3().crossVectors(direction, right)
    const vertical = Math.tan(T.MathUtils.degToRad(camera.fov) / 2) * 0.93
    const horizontal = vertical * camera.aspect
    // Fit the projected corners instead of reserving space for a bounding sphere.
    distance = Math.max(
      ...[-halfWidth, halfWidth].flatMap((x) =>
        [-halfDepth, halfDepth].map((z) => {
          const corner = new T.Vector3(x, 0, z)
          return (
            corner.dot(direction) +
            Math.max(Math.abs(corner.dot(right)) / horizontal, Math.abs(corner.dot(up)) / vertical)
          )
        }),
      ),
    )
    controls.minDistance = Math.max(0.05, distance * 0.25)
    controls.maxDistance = distance * 2.5
    camera.far = Math.max(100, distance * 5)
    if (reframe) camera.position.copy(direction.multiplyScalar(distance))
    camera.updateProjectionMatrix()
    controls.update()
    previousDistance = camera.position.length()
    fitting = false
    render()
  }
  const change = () => {
    const current = camera.position.length()
    // Pinch/wheel zoom gradually brings the board overhead; dragging still rotates freely.
    if (!fitting && !adjusting && previousDistance > 0 && Math.abs(current - previousDistance) > 0.00001) {
      const spherical = new T.Spherical().setFromVector3(camera.position)
      spherical.phi = T.MathUtils.lerp(0.005, Math.PI / 4, T.MathUtils.clamp((current / distance - 0.3) / 0.7, 0, 1))
      camera.position.setFromSpherical(spherical)
      adjusting = true
      controls.update()
      adjusting = false
    }
    previousDistance = current
    render()
  }
  const clear = () => {
    for (const child of group.children) (child as T.Mesh).geometry.dispose()
    group.clear()
    tiles = []
  }
  const resize = () => {
    if (disposed) return
    const width = host.clientWidth
    const height = host.clientHeight
    if (!width || !height) return
    camera.aspect = width / height
    renderer.setSize(width, height)
    fit()
  }
  const lost = (event: Event) => {
    event.preventDefault()
    onFailure()
  }
  renderer.domElement.setAttribute('aria-hidden', 'true')
  renderer.domElement.addEventListener('webglcontextlost', lost)
  host.appendChild(renderer.domElement)
  controls.addEventListener('change', change)
  document.addEventListener('visibilitychange', render)
  const observer = new ResizeObserver(resize)
  observer.observe(host)
  resize()
  return {
    setLayout(layout: TilePreviewLayout) {
      if (disposed) return
      clear()
      activeLayout = layout
      const base = new T.Mesh(new T.BoxGeometry(layout.width / 1000, 0.018, layout.height / 1000), grout)
      base.position.y = -0.009
      group.add(base)
      for (const [index, tile] of layout.tiles.entries()) {
        const mesh = new T.Mesh(tileGeometry(tile, layout), [
          faces[tileFaceIndex(layout, index, faces.length)] ?? face,
          edge,
        ])
        mesh.position.set((tile.x - layout.width / 2) / 1000, 0, (tile.y - layout.height / 2) / 1000)
        group.add(mesh)
        tiles.push(mesh)
      }
      halfWidth = layout.width / 2000
      halfDepth = layout.height / 2000
      ceiling.value = Math.max(halfWidth, halfDepth) * 1.6
      const size = `${layout.tileWidth}:${layout.tileHeight}`
      fit(size !== previousSize)
      previousSize = size
    },
    setTextures(canvases: HTMLCanvasElement[]) {
      if (disposed) return
      releaseFaces()
      faces = canvases.map((canvas) => {
        const texture = new T.CanvasTexture(canvas)
        texture.colorSpace = T.SRGBColorSpace
        texture.anisotropy = Math.min(coarse ? 4 : 8, renderer.capabilities.getMaxAnisotropy())
        const material = new T.MeshBasicMaterial({ map: texture, toneMapped: false })
        material.onBeforeCompile = (shader) => {
          shader.uniforms.uReflection = reflection
          shader.uniforms.uCeiling = ceiling
          shader.vertexShader =
            'varying vec3 vTileWorld;\n' +
            shader.vertexShader.replace(
              '#include <project_vertex>',
              `
            #include <project_vertex>
            vTileWorld=(modelMatrix*vec4(transformed,1.0)).xyz;
          `,
            )
          shader.fragmentShader =
            `varying vec3 vTileWorld;
            uniform float uReflection;
            uniform float uCeiling;
          ` +
            shader.fragmentShader.replace(
              '#include <opaque_fragment>',
              `
            if(uReflection>0.0){
              vec3 eye=normalize(cameraPosition-vTileWorld);
              vec3 ray=reflect(-eye,vec3(0.,1.,0.));
              vec2 hit=vTileWorld.xz/uCeiling+ray.xz/max(ray.y,0.03);
              vec2 uv=mat2(.96,.28,-.28,.96)*hit;
              vec2 frame=abs(fract(uv*vec2(2.2,1.25))-.5);
              float pane=1.-smoothstep(.42,.5,max(frame.x,frame.y));
              float falloff=1.-smoothstep(.48,1.25,length((uv-vec2(-.45,-.88))*vec2(.8,1.)));
              float fresnel=.095+.62*pow(1.-max(eye.y,0.),5.);
              outgoingLight=mix(outgoingLight,vec3(1.,.964,.88),fresnel*(.12+pane*falloff));
            }
            #include <opaque_fragment>
          `,
            )
        }
        return material
      })
      const layout = activeLayout
      if (layout)
        tiles.forEach((tile, index) => (tile.material[0] = faces[tileFaceIndex(layout, index, faces.length)] ?? face))
      render()
    },
    setReflection(enabled: boolean) {
      reflection.value = enabled ? 1 : 0
      render()
    },
    setGrout(color: string) {
      grout.color.set(color)
      render()
    },
    dispose() {
      if (disposed) return
      disposed = true
      observer.disconnect()
      renderer.domElement.removeEventListener('webglcontextlost', lost)
      document.removeEventListener('visibilitychange', render)
      controls.dispose()
      clear()
      face.dispose()
      edge.dispose()
      grout.dispose()
      releaseFaces()
      renderer.dispose()
      renderer.forceContextLoss()
      renderer.domElement.remove()
    },
  }
}
