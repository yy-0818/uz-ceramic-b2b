import { expect, it } from 'vitest'
import * as T from 'three'
import { batchBoxes } from '../src/lib/showroomDecor'

it('batches static boxes without moving them or mixing them with removable tile instances', () => {
  const group = new T.Group()
  const wood = new T.MeshStandardMaterial()
  const slab = new T.Mesh(new T.BoxGeometry(8, 1, 8), wood)
  const a = new T.Mesh(new T.BoxGeometry(1, 3, 1), wood)
  const b = new T.Mesh(new T.BoxGeometry(4, 1, 2), wood)
  b.rotation.y = Math.PI / 2
  a.position.x = -3
  b.position.z = 2
  group.add(a, b, slab)
  slab.visible = false
  const bounds = new T.Box3().setFromObject(a).union(new T.Box3().setFromObject(b))
  batchBoxes(group, [slab])
  expect(slab.parent).toBe(group)
  expect(slab.visible).toBe(false)
  expect(group.children.some((child) => child instanceof T.InstancedMesh)).toBe(false)
  const instances = group.getObjectByProperty('isInstancedMesh', true) as T.InstancedMesh
  expect(instances.count).toBe(2)
  expect(instances.material).toBe(wood)
  const result = new T.Box3().setFromObject(instances)
  expect(bounds.min.distanceTo(result.min) + bounds.max.distanceTo(result.max)).toBeLessThan(0.00001)
})
