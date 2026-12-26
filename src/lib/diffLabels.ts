import { useI18n } from './i18n'
const labels = {
  missing: [
    'Ledger 尚未安装公私账查询接口。实际余额来自账户资金。',
    'Ledger comparison is not installed. Actual balances come from account funds.',
    'Сверка Ledger не установлена. Фактический остаток взят из счетов.',
    'Ledger solishtirish xizmati oʻrnatilmagan. Haqiqiy qoldiq hisobdan olindi.',
  ],
  unavailable: [
    '公私账数据未取得，实际余额来自账户资金。',
    'Comparison unavailable. Actual balances come from account funds.',
    'Сверка недоступна. Остатки взяты из счетов.',
    'Taqqoslash mavjud emas. Qoldiq hisobdan olindi.',
  ],
  title: ['公私账差异', 'Book differences', 'Расхождения', 'Hisob tafovutlari'],
  group: ['客户组 / 客户', 'Group / customer', 'Группа / клиент', 'Guruh / mijoz'],
  sales: ['系统销售额', 'System sales', 'Продажи', 'Sotuv'],
  invoice: ['发票额', 'Invoiced', 'По счетам', 'Hisob-faktura'],
  gap: ['开票差额', 'Invoice − sales', 'Счета − продажи', 'Faktura − sotuv'],
  system: ['系统收款', 'System receipts', 'Поступления', 'Tizim tushumi'],
  bank: ['银行收款', 'Bank receipts', 'Банк', 'Bank tushumi'],
  cash: ['收款差额', 'Bank − system', 'Банк − система', 'Bank − tizim'],
  official: ['公账余额', 'Public balance', 'По документам', 'Rasmiy balans'],
  actual: ['实际余额', 'Actual balance', 'Факт', 'Amaldagi balans'],
  delta: ['余额差额', 'Actual − public', 'Факт − документы', 'Amaldagi − rasmiy'],
  check: ['待核', 'Pending', 'Не сверено', 'Tekshirilmoqda'],
  note: [
    '未取得的金额标为 —，银行未核验时收款及余额差额待核。',
    'Missing amounts show —. Bank verification is required for receipt and balance differences.',
    'Нет данных — прочерк. Разницы поступлений и баланса требуют проверки банка.',
    'Ma’lumot yo‘q bo‘lsa —. Tushum va balans farqi bank tekshiruvidan so‘ng ko‘rinadi.',
  ],
  pending: ['待签', 'Unsigned', 'На подписи', 'Imzo kutilmoqda'],
  rejected: ['拒签待重开', 'Rejected', 'Отклонено', 'Rad etilgan'],
  only: ['仅有差异', 'Differences only', 'С расхождениями', 'Faqat farqlar'],
  offset: ['多开少开互抵', 'Offsetting invoices', 'Взаимозачёт', 'O‘zaro qoplash'],
}
export function useDiffLabels() {
  const { locale } = useI18n()
  return (k: keyof typeof labels) => labels[k][{ zh: 0, en: 1, ru: 2, uz: 3 }[locale.value]]!
}
