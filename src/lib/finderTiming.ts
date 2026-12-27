// Opt-in, tab-local timestamps relative to navigation. Never log request URLs,
// user identifiers, search text, inventory or credentials.
export const finderTiming =
  typeof location !== 'undefined' &&
  location.pathname === '/catalog' &&
  new URLSearchParams(location.search).get('hub') === 'find' &&
  new URLSearchParams(location.search).get('timing') === '1'

export function finderMark(stage: string) {
  if (finderTiming) console.info('[finder-ms]', stage, Math.round(performance.now()))
}
