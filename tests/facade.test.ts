import { describe, it, expect } from 'vitest'
import { bays } from '../src/lib/facade'
import { defaults, readPlan } from '../src/lib/roomPlan'
describe('facade showroom', () => {
  it('restores both catalog selections', () => {
    const plan = { space: 'facade', floor: 'main', wall: 'accent', measure: defaults, split: { columns: 0, rows: 0 } }
    expect(readPlan(JSON.stringify(plan))).toMatchObject(plan)
  })

  for (const side of [0, 1, 2, 3])
    it('separates windows and limits glass on elevation ' + side, () => {
      for (let floor = 0; floor < 8; floor++) {
        const rows = bays(side, floor)
        expect(new Set(rows.map((p) => p.accent)).size).toBe(2)
        expect(rows.reduce((n, b) => n + b.width, 0)).toBeLessThan(side % 2 ? 18 * 0.2 : 39.6 * 0.5)
        rows
          .slice(1)
          .forEach(({ x, width }, i) => expect(x - width / 2).toBeGreaterThan(rows[i]!.x + rows[i]!.width / 2))
      }
    })
})
