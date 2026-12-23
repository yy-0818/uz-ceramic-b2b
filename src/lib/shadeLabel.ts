// The ERP sentinel is part of the stock key. Localize only when displaying it.
export function shadeLabel(code: string | null | undefined, t: (key: string) => string) {
  return !code?.trim() || code.trim() === '无色号' ? t('orderingUi.noColor') : code
}

export function gradeLabel(grade: string | null | undefined) {
  return grade?.replace(/^(\d+)级$/, 'L$1') || '—'
}
