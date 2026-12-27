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
