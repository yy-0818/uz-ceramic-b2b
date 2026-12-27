import * as T from 'three'

// Sample the live water surface with a padded border so curved edges can
// collect light from outside the panel as well as directly underneath it.
export function createGlassOptics() {
  const renderer = new T.WebGLRenderer({ alpha: true })
  const source = document.createElement('canvas')
  source.width = source.height = 0
  const ctx = source.getContext('2d')!
  const water = new T.CanvasTexture(source)
  water.generateMipmaps = false
  water.minFilter = T.LinearFilter
  const size = new T.Vector2()
  const origin = new T.Vector2()
  const region = new T.Vector2()
  const material = new T.ShaderMaterial({
    uniforms: {
      region: { value: region },
      water: { value: water },
      size: { value: size },
      origin: { value: origin },
      radius: { value: 0 },
    },
    vertexShader: `
      varying vec2 coord;
      void main(){
        coord=uv;
        gl_Position=vec4(position.xy,0.,1.);
      }`,
    fragmentShader: `
      uniform sampler2D water;
      uniform vec2 size,origin,region;
      uniform float radius;
      varying vec2 coord;
      vec3 sampleWater(vec2 p){
        vec2 uv=(p+size*.5+40.)/(size+80.);
        return texture2D(water,uv*region+vec2(0.,1.-region.y)).rgb;
      }
      void main(){
        vec2 p=(coord-.5)*size;
        vec2 q=abs(p)-size*.5+radius;
        vec2 corner=max(q,0.);
        float depth=radius-length(corner)-min(max(q.x,q.y),0.);
        if(depth<0.) discard;
        vec2 n=sign(p)*corner/max(length(corner),.001);
        float rim=1.-smoothstep(0.,radius,depth);
        float slope=.94*rim;
        vec3 ray=refract(vec3(0.,0.,-1.),vec3(n*slope,sqrt(1.-slope*slope)),1./1.48);
        vec2 at=p*.95+ray.xy*(radius*1.65);
        vec2 spread=vec2(1.3+rim*2.2,0.);
        vec3 light=sampleWater(at)*.36;
        light+=.16*(sampleWater(at+spread)+sampleWater(at-spread)
                    +sampleWater(at+spread.yx)+sampleWater(at-spread.yx));
        vec2 dir=normalize(origin-p+vec2(.001));
        float glint=pow(max(0.,dot(n,dir)),4.);
        float fresnel=pow(rim,3.);
        light+=vec3(.64,1.,.90)*fresnel*(.055+.24*glint);
        light+=vec3(.80,1.,.96)*pow(rim,20.)*.12;
        gl_FragColor=vec4(light,1.);
      }`,
  })
  const plane = new T.PlaneGeometry(2, 2)
  const mesh = new T.Mesh(plane, material)
  const camera = new T.Camera()
  mesh.frustumCulled = false
  return {
    draw(target: CanvasRenderingContext2D, rect: DOMRect, radius: number, pointer: { x: number; y: number }) {
      const { width, height, left, top } = rect
      const ratio = Math.min(1.5, target.getTransform().a)
      const w = Math.ceil((width + 80) * ratio),
        h = Math.ceil((height + 80) * ratio)
      if (source.width < w || source.height < h) {
        water.dispose()
        source.width = Math.max(w, source.width)
        source.height = Math.max(h, source.height)
        renderer.setSize(source.width, source.height, false)
      }
      region.set(w / source.width, h / source.height)
      const rw = Math.ceil(width * ratio),
        rh = Math.ceil(height * ratio)
      renderer.setViewport(0, source.height - rh, rw, rh)
      ctx.setTransform(w / (width + 80), 0, 0, h / (height + 80), 0, 0)
      ctx.fillStyle = '#043327'
      ctx.fillRect(0, 0, width + 80, height + 80)
      ctx.drawImage(target.canvas, 40 - left, 40 - top, target.canvas.clientWidth, target.canvas.clientHeight)
      water.needsUpdate = true
      size.set(width, height)
      origin.set(pointer.x - left - width / 2, top + height / 2 - pointer.y)
      material.uniforms.radius.value = radius
      renderer.render(mesh, camera)
      target.drawImage(renderer.domElement, 0, 0, rw, rh, left, top, width, height)
    },
    dispose() {
      water.dispose()
      plane.dispose()
      material.dispose()
      renderer.dispose()
    },
  }
}
