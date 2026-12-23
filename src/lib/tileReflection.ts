import * as T from 'three'
import { Reflector } from 'three/addons/objects/Reflector.js'
import { finishes, type Finish } from './tileFinish'

// Each plane captures the actual room. Only the viewing camera sees the
// reflection layer, so a wall never recursively renders another reflector.
export function tileReflection(width: number, height: number, flat: boolean, resolution: number, floatTarget: boolean) {
  const mirror = new Reflector(new T.PlaneGeometry(width, height), {
    textureWidth: resolution,
    textureHeight: resolution,
    multisample: 0,
    clipBias: 0.001,
  })
  mirror.layers.set(1)
  const target = mirror.getRenderTarget()
  if (!floatTarget) target.texture.type = T.UnsignedByteType
  target.texture.generateMipmaps = true
  target.texture.minFilter = T.LinearMipmapLinearFilter
  const mat = mirror.material as T.ShaderMaterial
  mat.transparent = true
  mat.depthWrite = false
  mat.polygonOffset = true
  mat.polygonOffsetFactor = -1
  mat.polygonOffsetUnits = -1
  mirror.renderOrder = -1
  const strength = { value: 0 },
    blur = { value: 0 },
    gap = { value: 0 },
    shift = { value: 0 },
    pitch = { value: new T.Vector2() }
  Object.assign(mat.uniforms, { strength, blur, gap, shift, pitch })
  mat.vertexShader = `
 uniform mat4 textureMatrix;
 varying vec4 projected;
 varying vec2 metres;
 varying vec3 eye;
 void main(){
   projected=textureMatrix*vec4(position,1.);
   metres=vec2(position.x,${flat ? '(1.-uv.y)' : 'uv.y'}*${height.toFixed(6)});
   vec3 world=(modelMatrix*vec4(position,1.)).xyz;
   eye=(cameraPosition-world)*mat3(modelMatrix);
   gl_Position=projectionMatrix*modelViewMatrix*vec4(position,1.);
 }`
  mat.fragmentShader = `
 uniform sampler2D tDiffuse;
 uniform float strength,blur,gap,shift;
 uniform vec2 pitch;
 varying vec4 projected;
 varying vec2 metres;
 varying vec3 eye;
 void main(){
   vec2 cell=metres/pitch;
   vec2 pixel=max(fwidth(cell),vec2(1e-5));
   cell.x-=shift*mod(floor(cell.y),2.);
   vec2 edge=.5-abs(fract(cell)-.5);
   vec2 joint=clamp((.5*(pixel+gap/pitch)-edge)/pixel,vec2(0.),min(vec2(1.),gap/(pitch*pixel)));
   float glaze=1.-max(joint.x,joint.y);
   float grazing=1.-clamp(normalize(eye).z,0.,1.);
   float fresnel=.105+.48*pow(grazing,3.);
   vec2 uv=projected.xy/projected.w;
   vec3 reflected=textureLod(tDiffuse,uv,blur*(1.-.45*grazing)).rgb;
   gl_FragColor=vec4(reflected,glaze*min(.55,strength*fresnel));
   #include <tonemapping_fragment>
   #include <colorspace_fragment>
 }`
  return {
    mirror,
    update(
      camera: T.Camera,
      finish: Finish,
      enhanced: boolean,
      w: number,
      h: number,
      joint: number,
      offset: boolean,
      moving: boolean,
    ) {
      mirror.getReflectionCamera(camera).layers.set(0)
      const profile = finishes[finish]
      strength.value = profile.reflection * (enhanced ? 2.25 : 1.28)
      const size = moving ? resolution / 2 : resolution
      if (target.width !== size) target.setSize(size, size)
      blur.value = Math.max(0, Math.log2(size / 512) + (profile.roughness - 0.19) * 9)
      pitch.value.set(w + joint, h + joint)
      gap.value = joint
      shift.value = offset ? 0.5 : 0
    },
  }
}
