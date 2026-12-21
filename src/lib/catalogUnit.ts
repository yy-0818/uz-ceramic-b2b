const russian = new Intl.PluralRules('ru')
export function catalogUnit(locale: string, n: number, kind: 'model' | 'shade') {
  const form = locale === 'ru' ? russian.select(n) : n === 1 ? 'one' : 'other'
  if (form === 'one') return 'trade.' + kind + 'One'
  if (form === 'few') return 'trade.' + kind + 'Few'
  return 'customer.catalog.' + (kind === 'model' ? 'modelsUnit' : 'colorsUnit')
}
