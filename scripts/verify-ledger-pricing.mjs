// Read account price tables and verify category-based lookup; never write links.
// Credentials remain in process memory and are never printed or written to disk.
import { execFileSync } from 'node:child_process'
import { readFileSync } from 'node:fs'
import { runInNewContext } from 'node:vm'
import { resolveLedgerPrice, pricingDate } from '../supabase/functions/_shared/ledger-pricing.ts'

const project = 'olnawzjgfrbduzfithjj'
if (readFileSync(new URL('../supabase/.temp/project-ref', import.meta.url), 'utf8').trim() !== project)
  throw new Error('Unexpected linked project')
if (process.argv.slice(2).some((flag) => flag !== '--verify')) throw new Error('Only --verify is supported')
const verify = process.argv.includes('--verify')
const raw = execFileSync('supabase', ['projects', 'api-keys', '--project-ref', project, '--output', 'json'], {
  encoding: 'utf8',
  timeout: 90_000,
  stdio: ['ignore', 'pipe', 'pipe'],
})
const result = JSON.parse(raw)
const keys = Array.isArray(result) ? result : (result.api_keys ?? result.keys)
const credential = keys?.find((entry) => entry.name === 'service_role')?.api_key
if (!credential) throw new Error('Service credential unavailable')
const origin = `https://${project}.supabase.co`
async function request(path, body) {
  const response = await fetch(origin + path, {
    method: 'POST',
    headers: { apikey: credential, Authorization: `Bearer ${credential}`, 'Content-Type': 'application/json' },
    body: JSON.stringify(body),
    signal: AbortSignal.timeout(90_000),
  })
  const data = await response.json()
  if (!response.ok) throw new Error(`${path}: ${response.status} ${data.error ?? data.message ?? 'request failed'}`)
  return data
}
const config = await request('/functions/v1/uzi-erp-customers', { action: 'price-config' })
if (!Array.isArray(config.customers) || !Array.isArray(config.codes) || !Array.isArray(config.prices))
  throw new Error('Incomplete price configuration')
console.log(
  JSON.stringify({
    project,
    live_price_config: true,
    customer_accounts: config.customers.length,
    accounts_with_source_customer: config.customers.filter((c) => c.ledger_customer_id !== null).length,
    accounts_with_price_history: config.customers.filter((c) => c.assignments.length > 0).length,
    product_categories: config.codes.length,
    category_examples: config.codes.filter((c) => ['12J', '12JH', '12R', '60P'].includes(c.code)),
    price_tables: config.tables.length,
    price_rows: config.prices.length,
    product_bindings_required: false,
  }),
)
if (verify) {
  const source = { ...config, customers: config.ledger_customers }
  if (!source?.prices?.length || !source?.assignments?.length || !source?.tables?.length)
    throw new Error('No price tables or assignments were readable')
  let reference
  let referenceOrigin
  try {
    const check = readFileSync(new URL('../../ledger/-/web/src/330_核价.js', import.meta.url), 'utf8')
    const table = readFileSync(new URL('../../ledger/-/web/src/350_价格表.js', import.meta.url), 'utf8')
    reference =
      check.slice(check.indexOf('function checkCat('), check.indexOf('// 现金部分的单')) +
      '\n' +
      table.slice(table.indexOf('function ptAt('), table.indexOf('// 客户某天用的表：'))
    referenceOrigin = 'current_ledger_source'
  } catch {
    reference = readFileSync(new URL('../tests/fixtures/ledger-pricing-reference.js', import.meta.url), 'utf8')
    referenceOrigin = 'frozen_ledger_reference'
  }
  const checkLine = runInNewContext(reference + '\ncheckLine', {
    ptPrice: (table, product, kind = '标准') => table?.p.get(`${kind}|${product}`) ?? null,
    ptKindName: (kind) => kind,
    pfmt: String,
    CHECK_GRADE3: 1,
  })
  const now = new Date()
  const tables = source.tables.map((table) => ({
    ...table,
    p: new Map(
      source.prices.filter((p) => p.table_id === table.id).map((p) => [`${p.kind}|${p.product}`, Number(p.value)]),
    ),
  }))
  const byCust = new Map()
  for (const assignment of source.assignments) {
    const list = byCust.get(assignment.customer_id) ?? []
    list.push(assignment)
    byCust.set(assignment.customer_id, list)
  }
  const D = { products: source.codes, byCust, byId: new Map(tables.map((t) => [t.id, t])) }
  const custByName = new Map(source.customers.map((c) => [c.name, c]))
  const mappedCustomers = new Set(config.customers.map((c) => c.ledger_customer_id).filter(Boolean))
  const kinds = new Set()
  const grades = new Set()
  let compared = 0
  let missing = 0
  for (const customer of source.customers.filter((c) => mappedCustomers.has(c.id) && c.check_mode === '核价')) {
    const destinations = [...new Set((byCust.get(customer.id) ?? []).map((a) => `${a.grade}|${a.country}`))]
    for (const key of destinations) {
      const [grade, country] = key.split('|')
      const level = grade === '2级' ? 2 : 1
      for (const code of source.codes) {
        for (const kind of ['标准', '处理', '特价', '降级']) {
          const quote = resolveLedgerPrice(
            source,
            customer.id,
            kind === '标准' ? code.code : `${code.code};${kind}`,
            level,
            country,
            now,
          )
          const priceKind = kind
          const checked = checkLine(D, custByName, {
            cust: customer.name,
            spec: '',
            cat: priceKind === '标准' ? code.code : `${code.code};${priceKind}`,
            grade,
            date: pricingDate(now),
            price: quote.unit_price,
            country,
            acct: customer.account,
          })
          if (quote.unit_price !== checked.want) throw new Error('Live quote differs from Ledger checkLine')
          if (quote.unit_price === null) missing++
          else {
            compared++
            kinds.add(priceKind)
            grades.add(grade)
          }
        }
      }
    }
  }
  if (!compared) throw new Error('No mapped prices could be verified')
  console.log(
    JSON.stringify({
      reference: referenceOrigin,
      price_tables: source.tables.length,
      price_rows: source.prices.length,
      customer_assignments: source.assignments.length,
      live_quotes_compared: compared,
      empty_quotes_compared: missing,
      price_kinds: [...kinds],
      grades: [...grades],
      all_match: true,
    }),
  )
}
