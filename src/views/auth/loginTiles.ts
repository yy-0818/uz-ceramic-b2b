import * as T from 'three'
import { tileGeometry } from '@/lib/tileGeometry'
import { createTilePreviewLayout } from '@/lib/tilePreviewLayout'

function faceTexture(image: HTMLImageElement, sheet: boolean) {
  const canvas = document.createElement('canvas')
  canvas.width = 1024
  canvas.height = 512
  const ctx = canvas.getContext('2d')!
  if (sheet) {
    ctx.translate(1024, 0)
    ctx.rotate(Math.PI / 2)
    ctx.drawImage(image, 540, 6, 520, 1030, 0, 0, 512, 1024)
  } else ctx.drawImage(image, 8, 6, 1584, 782, 0, 0, 1024, 512)
  const texture = new T.CanvasTexture(canvas)
  texture.colorSpace = T.SRGBColorSpace
  texture.anisotropy = 4
  return texture
}

export function mountTiles(
  host: HTMLElement,
  images: HTMLImageElement[],
  pointer: { x: number; y: number },
  fallback: () => void,
) {
  const renderer = new T.WebGLRenderer({ alpha: true, antialias: true })
  const scene = new T.Scene()
  const camera = new T.OrthographicCamera(-0.84, 0.84, 0.545, -0.545, 0.1, 10)
  camera.position.set(0, 3, 4)
  camera.lookAt(0, 0, 0)
  const layout = createTilePreviewLayout(1200, 600, 2, false)
  const geometry = tileGeometry(layout.tiles[0]!, layout)
  geometry.center()
  const edge = new T.MeshStandardMaterial({ color: 0xccc8c0, roughness: 0.58 })
  const shadedEdge = new T.MeshBasicMaterial({ color: 0xaca699 })
  const group = new T.Group()
  const key = new T.DirectionalLight(0xfff9ed, 1.65)
  key.position.set(-3, 5, 2)
  // A grazing studio light gives the glaze a moving reflection without bleaching the image.
  const gloss = new T.PointLight(0xf3fbff, 0.24)
  scene.add(group, key, gloss, new T.HemisphereLight(0xffffff, 0xb6ae9e, 1.8))
  const tiles = images.map((image, i) => {
    const face = new T.MeshPhysicalMaterial({
      map: faceTexture(image, i === 0),
      roughness: i === 0 ? 0.46 : 0.36,
      clearcoat: i === 0 ? 0.5 : 0.85,
      clearcoatRoughness: i === 0 ? 0.31 : 0.25,
    })
    // Buried tiles share the texture but receive no direct studio light.
    const shaded = new T.MeshBasicMaterial({ map: face.map })
    const litMaterials = [face, edge]
    const shadedMaterials = [shaded, shadedEdge]
    const mesh = new T.Mesh<T.BufferGeometry, T.Material[]>(geometry, litMaterials)
    group.add(mesh)
    return { mesh, face, shaded, litMaterials, shadedMaterials }
  })
  const motion = matchMedia('(prefers-reduced-motion: reduce)')
  let frame = 0
  const start = performance.now()
  let pitch = 0
  function render(now: number) {
    const elapsed = motion.matches ? 0 : Math.max(0, now - start)
    const cycle = Math.floor(elapsed / 5000)
    const t = Math.max(0, 1 - (5000 - (elapsed % 5000)) / 480)
    // Accelerate into an edge-on cut, then brake with a short overshoot.
    const cut = 0.4
    const release = Math.max(0, (t - cut) / (1 - cut))
    const snap = t < cut ? (t / cut) ** 2 : (1 - release) ** 3 * (1 - 5 * release)
    const order = cycle + (t >= cut ? 1 : 0)
    group.rotation.y += (-0.49 + pointer.x * 0.32 - group.rotation.y) * 0.1
    pitch += (pointer.y * 0.14 - pitch) * 0.1
    // Independent studio sweep, out of phase with the five-second tile cycle.
    const phase = (elapsed / 8400) * 2 * Math.PI
    gloss.position.set(-0.06 + 0.34 * Math.sin(phase), 0.89, -1.08 + 0.09 * Math.cos(phase))
    group.rotation.x = pitch - (Math.atan2(3, 4) + pitch) * snap
    group.position.y = 0.009 * Math.sin(elapsed / 1000)
    tiles.forEach(({ mesh, shaded, litMaterials, shadedMaterials }, i) => {
      const level = 1 - ((i - (order % 3) + 3) % 3)
      mesh.position.y = level * (0.143 - 0.108 * snap)
      mesh.rotation.y = level * 0.065 * (1 - snap)
      mesh.material = level === 1 ? litMaterials : shadedMaterials
      shaded.color.setScalar(level === 0 ? 0.85 : 0.75)
    })
    renderer.render(scene, camera)
  }
  group.rotation.y = -0.49
  function tick(now: number) {
    if (!onScreen || document.hidden || motion.matches) return
    render(now)
    frame = requestAnimationFrame(tick)
  }
  let onScreen = false
  const intersection = new IntersectionObserver(([entry]) => {
    onScreen = entry.isIntersecting
    refresh()
  })
  intersection.observe(host)
  function refresh() {
    cancelAnimationFrame(frame)
    if (!onScreen || document.hidden || !host.clientWidth || !host.clientHeight) return
    const ratio = Math.min(devicePixelRatio, 2)
    renderer.setSize(host.clientWidth * ratio, host.clientHeight * ratio, false)
    render(performance.now())
    if (!motion.matches) frame = requestAnimationFrame(tick)
  }
  const observer = new ResizeObserver(refresh)
  observer.observe(host)
  document.addEventListener('visibilitychange', refresh)
  motion.addEventListener('change', refresh)
  host.append(renderer.domElement)
  function dispose() {
    observer.disconnect()
    intersection.disconnect()
    document.removeEventListener('visibilitychange', refresh)
    motion.removeEventListener('change', refresh)
    cancelAnimationFrame(frame)
    renderer.domElement.removeEventListener('webglcontextlost', lost)
    renderer.domElement.remove()
    tiles.forEach(({ face, shaded }) => {
      face.map?.dispose()
      face.dispose()
      shaded.dispose()
    })
    shadedEdge.dispose()
    edge.dispose()
    geometry.dispose()
    renderer.dispose()
  }
  function lost() {
    dispose()
    fallback()
  }
  renderer.domElement.addEventListener('webglcontextlost', lost)
  refresh()
  return dispose
}
