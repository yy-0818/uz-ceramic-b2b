import * as T from 'three'
import type { PreviewTile, TilePreviewLayout } from './tilePreviewLayout'

/** A shallow chamfer catches light without pretending to reproduce a measured material. */
export function tileGeometry(tile: PreviewTile, layout: TilePreviewLayout) {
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

// Fit the four corners of a horizontal board in either preview.
export function boardDistance(
  camera: T.PerspectiveCamera,
  direction: T.Vector3,
  halfWidth: number,
  halfDepth: number,
  verticalFit = 0.93,
) {
  const right = new T.Vector3().crossVectors(camera.up, direction).normalize()
  const up = new T.Vector3().crossVectors(direction, right)
  const tangent = Math.tan(T.MathUtils.degToRad(camera.fov) / 2)
  const vertical = tangent * verticalFit
  const horizontal = tangent * 0.93 * camera.aspect
  // Fit the projected corners instead of reserving space for a bounding sphere.
  return Math.max(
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
}

export function boardSurface(
  texture: T.Texture,
  reflection: { value: number },
  ceiling: { value: number },
  lightTile = false,
) {
  const material = new T.MeshBasicMaterial({ map: texture, toneMapped: false })
  material.onBeforeCompile = (shader) => {
    shader.uniforms.uPale = { value: lightTile ? 1 : 0 }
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
            uniform float uPale; uniform float uReflection;
            uniform float uCeiling;
          ` +
      shader.fragmentShader.replace(
        '#include <opaque_fragment>',
        `
            // Leave headroom for white stone and increase contrast in faint veins.
            outgoingLight *= mix(vec3(1.),.94*pow(max(outgoingLight,vec3(.001)),vec3(.32)),uPale);
            if(uReflection>0.0){
              vec3 eye=normalize(cameraPosition-vTileWorld);
              vec3 ray=reflect(-eye,vec3(0.,1.,0.));
              vec2 hit=vTileWorld.xz/uCeiling+ray.xz/max(ray.y,0.03);
              vec2 uv=mat2(.96,.28,-.28,.96)*hit;
              vec2 frame=abs(fract(uv*vec2(2.2,1.25))-.5);
              float pane=1.-smoothstep(.42,.5,max(frame.x,frame.y));
              float falloff=1.-smoothstep(.48,1.25,length((uv-vec2(-.45,-.88))*vec2(.8,1.)));
              outgoingLight *= 1.-.15*uPale*uReflection;
              float fresnel=.13+.20*uPale+.12*pow(1.-max(eye.y,0.),5.);
              outgoingLight=mix(outgoingLight,vec3(1.),uReflection*fresnel*(.12+pane*falloff));
            }
            #include <opaque_fragment>
          `,
      )
  }
  return material
}
