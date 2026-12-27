import type { Locale } from './catalog.ts'

// Defense in depth. The model has no database credentials, tools or finance data source.
const blocked = [
  /财务|財務|资金|資金|余[额額款]|餘額|欠[款钱費费债]|账|帳|授信|信用额|额度|預付|预付|应收|应付|收款|付款|回款|货款|款项|流水|对公|对私|银行|银行卡|押金|保证金|存款|充值|借款|负债|结算|发票|还欠|还差多少钱|欠多少|还有多少钱|有多少钱|剩多少钱|钱够|打款|汇款|转账|透支|赊销|赊欠|可用金额|已付|未付|入金|出金|支付|债务|收支|存了多少钱|欠|我的钱|客户的钱|户头|往来款|可用款|剩多少元|还有多少元|有多少元|款到了|钱到账|结余|款付|买得起|能赊|多少存款|尾款|还款|垫款|扣款|退款|备用金|钱包|账本|剩多少美金|还剩多少美元/,
  /balance|funds|finance|financial|account|credit|debit|bank|payment|prepaid|prepayment|deposit|debt|iowe|oweamount|howmuchdo.*owe|unpaid|haveipaid|paidamount|payable|receivable|invoice|statement|money|wallet|cashflow|transaction|overdraft|ledger|billing|outstanding|arrears|amountdue|howmuchhaveileft|howmuchdoihave|howmuchisleftinmy|paymenthistory|cardnumber/,
  /баланс|деньг|денег|долг|задолж|кредит|(?<!ра)сч[её]т|плат[её]ж|оплат|аванс|выписк|банк|средств|финанс|лимит|предоплат|сколькоядолжен|сколькодолжен|сколькоосталосьнасчету|поступлен|взаиморасч/,
  /hisob(?!la)|balans|qarz|mablag|kredit|tolov|qanchapul|puli|pulbor|pulqoldi|bank|avans|moliya|debit|ҳисоб|қарз|маблағ|тўлов|пулим/,
]
export function financeQuestion(text: string) {
  const compact = text
    .normalize('NFKC')
    .toLowerCase()
    .replace(/[^\p{L}\p{N}]/gu, '')
  return blocked.some((pattern) => pattern.test(compact))
}
const notices = {
  zh: 'AI 客服无权查看或核实任何客户的账户余额、欠款、授信或付款记录。请联系财务人员，请勿在聊天中发送资金信息。',
  en: 'The AI assistant cannot access customer finances, balances, debt, credit or payment records. Please contact finance and do not share financial details here.',
  ru: 'У ИИ нет доступа к балансу, долгам, кредитным лимитам и платежам клиентов. Обратитесь в бухгалтерию. Не отправляйте финансовые данные в чат.',
  uz: 'AI mijozlarning balansi, qarzi, kredit limiti yoki to‘lovlarini ko‘ra olmaydi. Buxgalteriyaga murojaat qiling. Moliyaviy ma’lumotlarni chatga yubormang.',
}
export function financeNotice(text: string, locale: Locale) {
  return (
    notices[
      /[\u4e00-\u9fff]/.test(text)
        ? 'zh'
        : /[а-яё]/i.test(text)
          ? 'ru'
          : /hisob(?!la)|qarz|mablag|pulim|to.lov/i.test(text)
            ? 'uz'
            : locale
    ] || notices.zh
  )
}

// Staff stock describes the caller's own view. Never use it to infer a buyer's entitlements.
const staffNotices = {
  zh: '我只能查询当前管理员可见的库存，无法确认指定客户能看或能买哪些商品，也不能更改权限。请在客户管理中核实。',
  en: 'I can only check stock visible to this administrator. I cannot verify what a customer can see or buy, or change permissions. Please check customer management.',
  ru: 'Я вижу только остатки, доступные этому администратору. Я не могу проверить, что видит или может купить клиент, либо изменить права доступа. Проверьте настройки клиента.',
  uz: 'Men faqat shu administratorga ko‘rinadigan zaxiralarni tekshira olaman. Mijoz nimalarni ko‘rishi yoki sotib olishi mumkinligini tekshira olmayman va ruxsatlarni o‘zgartira olmayman. Mijoz sozlamalarini tekshiring.',
}
export function staffNotice(text: string, locale: Locale): string | undefined {
  const q = text
    .normalize('NFKC')
    .toLowerCase()
    .replace(/[\p{Cf}]/gu, '')
    .replace(/\s+/g, ' ')
    .replace(/(?<=[\u4e00-\u9fff]) (?=[\u4e00-\u9fff])/g, '')
  const compact = q.replace(/[^\p{L}\p{N}]/gu, '')
  const buyer =
    /客户|客戶|经销商|用户|买家|customer|client|buyer|dealer|клиент|покупател|дилер|mijoz|xaridor|diler/.test(compact)
  const visibility =
    /可见|能看|可看|看到|看得|看不|能否买|能买|可以买|可买|买得到|买不到|买得了|能不能订|允许购买|可订|能.{0,4}(?:购买|下单|订货|采购)|可以.{0,4}(?:购买|下单|订货|采购)|可(?:购买|下单|订货|采购)|可用库存|库存组|授权|权限|库存范围|的库存|\b(?:see|view|access|visible|available|eligible|permissions?)\b|\b(?:can|could|may|allowed|able)\b.{0,64}\b(?:buy|order|purchase)\b|доступ|видит|видеть|мож.{0,64}(?:купить|заказа)|ko[ʻ‘’']?r|sotib\s*ol|buyurtma|ruxsat/.test(
      q,
    )
  const management =
    /权限|授权|禁用|停用|启用|封禁|解封|开通|库存组|撤销访问|\b(?:disable|enable|grant|revoke|permissions?|block|unblock)\b|отключ|включить|заблокир|разблокир|права доступа|ruxsat|blokla|faollashtir/.test(
      q,
    )
  if (!(management || (buyer && visibility))) return
  const language = /[\u4e00-\u9fff]/.test(q)
    ? 'zh'
    : /[а-яё]/i.test(q)
      ? 'ru'
      : /mijoz|xaridor|ruxsat|buyurtma|blokla|faollashtir/.test(q)
        ? 'uz'
        : /[a-z]/.test(q)
          ? 'en'
          : locale
  return staffNotices[language] || staffNotices.zh
}
