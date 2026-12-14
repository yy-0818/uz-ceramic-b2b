import { useI18n } from './i18n'

const { t } = useI18n()

/** 数字格式化：m² */
export function fmtM2(n: number) {
  return `${n.toFixed(2)} ${t('common.m2')}`
}

/** 数字格式化：箱 */
export function fmtBoxes(n: number) {
  return `${n} ${t('customer.catalog.box')}`
}

export function formatFileSize(bytes: number): string {
  if (bytes < 1024) return `${bytes} B`
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`
  if (bytes < 1024 * 1024 * 1024) return `${(bytes / 1024 / 1024).toFixed(1)} MB`
  return `${(bytes / 1024 / 1024 / 1024).toFixed(1)} GB`
}
