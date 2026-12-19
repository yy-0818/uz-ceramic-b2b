import { fixedNumber, useI18n } from './i18n'

const { t, locale } = useI18n()

const quantity = new Intl.NumberFormat('en-US', { maximumFractionDigits: 20 })
export function fmtQuantity(value: number | null | undefined) {
  if (value == null) return '—'
  return locale.value === 'zh' ? String(value) : quantity.format(value)
}

/** 数字格式化：m² */
export function fmtM2(n: number) {
  return `${fixedNumber(n)} ${t('common.m2')}`
}

/** 数字格式化：箱 */
export function fmtBoxes(n: number) {
  return `${fmtQuantity(n)} ${t('customer.catalog.box')}`
}

export function formatFileSize(bytes: number): string {
  if (bytes < 1024) return `${bytes} B`
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`
  if (bytes < 1024 * 1024 * 1024) return `${(bytes / 1024 / 1024).toFixed(1)} MB`
  return `${(bytes / 1024 / 1024 / 1024).toFixed(1)} GB`
}
