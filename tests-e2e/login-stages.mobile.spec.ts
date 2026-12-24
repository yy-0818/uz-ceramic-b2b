import { test, expect } from './fixtures'
import { uiSupabaseModule } from './support/ui-supabase.mock'

test('customer login reports one visible catalog paint with consistent timings', async ({ page, baseURL }) => {
  test.skip(!['localhost', '127.0.0.1'].includes(new URL(baseURL!).hostname), 'local mock only')
  const mock = uiSupabaseModule
    .replace("role: 'admin'", "role: 'customer'")
    .replace(
      'function from(table) {',
      `
 let logged=false
 records.v_products_with_colors=[{product_id:'one',model:'A12F004',category:'12F',conversion_rate:1.44,total_boxes_level1:20,total_boxes_level2:0,colors:[{stock_level:1,color_code:'D1',boxes:20}]}]
 function from(table) {`,
    )
    .replace(
      'getSession: async () =>',
      'signInWithPassword:async()=>{logged=true;return {error:null}}, getSession: async () => !logged ? {data:{session:null},error:null}:',
    )
    .replace(
      'rpc: async (name, args) => {',
      `rpc: async (name, args) => {
 if(name==='record_catalog_sample') console.info('sample='+JSON.stringify(args.p))`,
    )
  const samples: Record<string, number>[] = []
  page.on('console', (msg) => {
    if (msg.text().startsWith('sample=')) samples.push(JSON.parse(msg.text().slice(7)))
  })
  await page.route(/\/src\/lib\/supabase\.ts.*/, (r) =>
    r.fulfill({ contentType: 'application/javascript', body: mock }),
  )
  await page.goto('/login')
  await page.locator('input[type=email]').fill('example@example.com')
  await page.locator('input[type=password]').fill('local-only')
  await page.locator('button[type=submit]').click()
  await expect(page).toHaveURL(/\/catalog/)
  await expect.poll(() => samples.length).toBe(1)
  const s = samples[0]!
  expect(s).toMatchObject({
    outcome: 'paint',
    source: 'automation',
    route_ms: expect.any(Number),
    chunk_load_ms: expect.any(Number),
    network_retry_count: 0,
    visibility_changes: 0,
  })
  expect(s.hidden_ms! + s.foreground_ms!).toBe(s.total)
  expect(s.catalog_ready_ms! + s.render_ms!).toBe(s.total)
})
