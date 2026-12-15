import { previewPixelRatio } from './tilePreviewTexture'
import * as T from 'three'
import { OrbitControls } from 'three/addons/controls/OrbitControls.js'
import { tileFaceIndex, type TilePreviewLayout } from './tilePreviewLayout'

import { boardSurface, boardDistance, tileGeometry } from './tileGeometry'

export function createTilePreviewScene(host: HTMLElement, onFailure: () => void, onView: (top: boolean) => void) {
  const renderer = new T.WebGLRenderer({ antialias: true, alpha: true })
  const coarse = window.matchMedia('(pointer: coarse)').matches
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
  let fitted = false
  const perspective = new T.Vector3(0.26, 1, 0.96)
  let activeLayout: TilePreviewLayout | undefined
  let previousSize = ''
  let halfWidth = 1
  let halfDepth = 1
  const render = () => {
    if (!disposed && document.visibilityState !== 'hidden') renderer.render(scene, camera)
  }
  let animation = 0
  function stopTransition() {
    cancelAnimationFrame(animation)
  }
  controls.addEventListener('start', stopTransition)
  const fit = (reframe = true, preset?: T.Vector3) => {
    const direction = (preset ?? (fitted ? camera.position : perspective)).clone().normalize()
    const distance = boardDistance(camera, direction, halfWidth, halfDepth)
    controls.minDistance = Math.max(0.05, distance * 0.25)
    controls.maxDistance = distance * 2.5
    camera.far = Math.max(100, distance * 5)
    if (reframe) camera.position.copy(direction.multiplyScalar(distance))
    camera.updateProjectionMatrix()
    controls.update()
    fitted = true
    render()
  }
  const change = () => {
    // Zoom at the chosen angle so close inspection never tilts the layout.
    onView(controls.getPolarAngle() < 0.01)
    render()
  }
  const clear = () => {
    for (const child of group.children) (child as T.Mesh).geometry.dispose()
    group.clear()
    tiles = []
  }
  const resize = () => {
    if (disposed) return
    stopTransition()
    const width = host.clientWidth
    const height = host.clientHeight
    if (!width || !height) return
    camera.aspect = width / height
    renderer.setDrawingBufferSize(width, height, previewPixelRatio(width, height, coarse, devicePixelRatio))
    renderer.domElement.style.width = renderer.domElement.style.height = '100%'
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
    setView(top: boolean) {
      if (disposed) return
      stopTransition()
      const from = camera.position.clone()
      const direction = top ? new T.Vector3(0, 1, 0.005) : perspective
      if (matchMedia('(prefers-reduced-motion: reduce)').matches) return fit(true, direction)
      const start = performance.now()
      const dest = direction.clone().normalize()
      dest.multiplyScalar(boardDistance(camera, dest, halfWidth, halfDepth))
      const step = (now: number) => {
        const t = Math.min(1, Math.max(0, (now - start) / 400))
        if (t === 1) return fit(true, direction)
        camera.position.lerpVectors(from, dest, t * t * (3 - 2 * t))
        controls.update()
        animation = requestAnimationFrame(step)
      }
      animation = requestAnimationFrame(step)
    },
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
    setTextures(canvases: HTMLCanvasElement[], pale = false) {
      if (disposed) return
      releaseFaces()
      faces = canvases.map((canvas) => {
        const texture = new T.CanvasTexture(canvas)
        texture.colorSpace = T.SRGBColorSpace
        texture.anisotropy = Math.min(coarse ? 8 : 16, renderer.capabilities.getMaxAnisotropy())
        return boardSurface(texture, reflection, ceiling, pale)
      })
      const layout = activeLayout
      if (layout)
        tiles.forEach((tile, index) => (tile.material[0] = faces[tileFaceIndex(layout, index, faces.length)] ?? face))
      render()
    },
    setReflection(strength: number) {
      reflection.value = strength
      render()
    },
    setGrout(color: string) {
      grout.color.set(color)
      render()
    },
    dispose() {
      if (disposed) return
      stopTransition()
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
