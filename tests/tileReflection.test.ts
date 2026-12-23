import { describe, expect, it } from 'vitest'
import { PerspectiveCamera, ShaderMaterial } from 'three'
import { tileReflection } from '../src/lib/tileReflection'
describe('showroom reflection passes', () => {
  it.each([true, false])('isolates the reflected camera and preserves highlights during orbit (floor=%s)', (flat) => {
    const camera = new PerspectiveCamera()
    camera.layers.enable(1)
    const plane = tileReflection(5, 4, flat, 512, false)
    const { mirror } = plane
    const uniforms = (mirror.material as ShaderMaterial).uniforms
    plane.update(camera, 'glossy', false, 0.6, 1.2, 0.004, true, false)
    expect(camera.layers.test(mirror.layers)).toBe(true)
    expect(mirror.getReflectionCamera(camera).layers.test(mirror.layers)).toBe(false)
    const gloss = uniforms.strength!.value
    const blur = uniforms.blur!.value
    expect(uniforms.pitch!.value.x).toBeCloseTo(0.604)
    plane.update(camera, 'glossy', true, 0.6, 1.2, 0.004, true, true)
    expect(mirror.visible).toBe(true)
    expect(mirror.getRenderTarget().width).toBe(256)
    expect(uniforms.strength!.value).toBeGreaterThan(gloss)
    plane.update(camera, 'matte', false, 0.6, 1.2, 0, false, false)
    expect(mirror.getRenderTarget().width).toBe(512)
    expect(uniforms.strength!.value).toBeLessThan(gloss)
    expect(uniforms.blur!.value).toBeGreaterThan(blur)
    mirror.geometry.dispose()
    mirror.dispose()
  })
})
