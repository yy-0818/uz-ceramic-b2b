// @vitest-environment node
import { readFile } from 'node:fs/promises'
import { afterEach, expect, it, vi } from 'vitest'
import { seasonalIcon, seasonAt, seasonToneAt, type Season } from '@/lib/season'
import manifest from '../middleware'

afterEach(() => vi.useRealTimers())

it.each([
  ['2026-11-30T18:59:59Z', 'default'],
  ['2026-11-30T19:00:00Z', 'winter'],
  ['2026-12-19T18:59:59Z', 'winter'],
  ['2026-12-19T19:00:00Z', 'new-year'],
  ['2027-01-07T18:59:59Z', 'new-year'],
  ['2027-01-07T19:00:00Z', 'winter'],
  ['2027-02-05T18:59:59Z', 'winter'],
  ['2027-02-05T19:00:00Z', 'spring-festival'],
  ['2027-02-12T18:59:59Z', 'spring-festival'],
  ['2027-02-12T19:00:00Z', 'winter'],
  ['2028-02-01T03:00:00Z', 'spring-festival'],
  ['2028-02-29T18:59:59Z', 'winter'],
  ['2028-02-29T19:00:00Z', 'default'],
  ['2027-03-18T19:00:00Z', 'navruz'],
  ['2027-03-23T19:00:00Z', 'default'],
  ['2027-06-15T08:00:00Z', 'default'],
] as const)('selects %s by Tashkent day', (date, expected) => {
  expect(seasonAt(new Date(date))).toBe(expected)
})

it.each([
  ['2027-02-28T19:00:00Z', 'spring'],
  ['2027-03-18T19:00:00Z', 'navruz'],
  ['2027-03-23T19:00:00Z', 'spring'],
  ['2027-05-31T19:00:00Z', 'summer'],
  ['2027-08-31T19:00:00Z', 'autumn'],
  ['2027-11-30T19:00:00Z', 'winter'],
] as const)('changes the visual palette at Tashkent midnight on %s', (date, expected) => {
  expect(seasonToneAt(new Date(date))).toBe(expected)
})

it.each(['2026-12-09', '2026-12-25', '2027-02-06', '2027-03-21', '2027-07-01'])(
  'keeps the installed app identity and serves matching PNGs for %s',
  async (day) => {
    vi.useFakeTimers()
    vi.setSystemTime(new Date(day))
    const theme: Season = seasonAt(new Date())
    const response = manifest()
    expect(response.headers.get('content-type')).toContain('application/manifest+json')
    expect(response.headers.get('cache-control')).toBe('no-cache')
    const data = await response.json()
    expect(data).toMatchObject({ name: 'TilePort', start_url: '/', scope: '/' })
    expect(data.icons.map((i: { src: string }) => i.src)).toEqual([seasonalIcon(theme), seasonalIcon(theme, 512)])
    for (const size of [180, 192, 512] as const) {
      const file = await readFile('public' + seasonalIcon(theme, size))
      expect([file.readUInt32BE(16), file.readUInt32BE(20)]).toEqual([size, size])
    }
  },
)
