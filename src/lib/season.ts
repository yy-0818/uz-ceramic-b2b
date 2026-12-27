// TilePort uses the same business day for visitors, staff and the install manifest.
export type Season = 'default' | 'winter' | 'new-year' | 'spring-festival' | 'navruz'

const zone = 'Asia/Tashkent'
const dateFormat = new Intl.DateTimeFormat('en', { timeZone: zone, year: 'numeric', month: 'numeric', day: 'numeric' })

// ICU versions disagree on some new moons (notably 2027-02-06).
// https://www.timeanddate.com/holidays/china/spring-festival
const lunarNewYear: Record<number, [number, number]> = {
  2026: [2, 17],
  2027: [2, 6],
  2028: [1, 26],
  2029: [2, 13],
  2030: [2, 3],
  2031: [1, 23],
}

function springFestival(year: number, month: number, day: number) {
  const start = lunarNewYear[year]
  if (start) {
    const elapsed = Date.UTC(year, month - 1, day) - Date.UTC(year, start[0] - 1, start[1])
    return elapsed >= 0 && elapsed < 7 * 86400000
  }
  const lunar = new Intl.DateTimeFormat('en-u-ca-chinese', { timeZone: zone, month: 'numeric', day: 'numeric' })
  if (lunar.resolvedOptions().calendar !== 'chinese') return false
  const parts = lunar.formatToParts(Date.UTC(year, month - 1, day, 7))
  return (
    parts.some((p) => p.type === 'month' && p.value === '1') && parts.some((p) => p.type === 'day' && +p.value <= 7)
  )
}

export function seasonAt(now: Date): Season {
  const parts = dateFormat.formatToParts(now)
  const value = (type: string) => Number(parts.find((p) => p.type === type)?.value)
  const month = value('month')
  const day = value('day')
  if (month === 3 && day >= 19 && day <= 23) return 'navruz'
  if (month > 2 && month < 12) return 'default'
  if ((month === 12 && day >= 20) || (month === 1 && day <= 7)) return 'new-year'
  if (month <= 2 && springFestival(value('year'), month, day)) return 'spring-festival'
  return 'winter'
}

export function seasonalIcon(season: Season, size: 180 | 192 | 512 = 192) {
  return season === 'default' ? `/icon-${size === 180 ? 192 : size}.png` : `/icon-${season}-${size}.png`
}
