import { test, expect } from './fixtures'
import { uiSupabaseModule } from './support/ui-supabase.mock'

const demo = uiSupabaseModule.replace(
  "if(name==='save_workspace')",
  `if(name==='workspace_exceptions'){
    const staff=[{id:admin.id,name:'Admin'},{id:'staff',name:'Aziz'}]
    const row=window.exception??={ id:'order-1',order_no:'TP-001',reason:'rejected',issue:'rejected/3',hours:4,
      customer:'Tashkent Ceramics',owner_id:null,owner_name:null,version:0,history:[] }
    const mine=Number(row.owner_id===admin.id),open=Number(!row.owner_id)
    const visible=(!args.p_reason||args.p_reason===row.reason) && (args.p_scope==='all'||args.p_scope==='mine'&&mine||args.p_scope==='open'&&open)
    return {data:{count:1,mine,open,manager:false,staff,rows:visible&&!args.p_summary?[row]:[],total:Number(visible)}}
  }
  if(name==='assign_order_exception'){
    const row=window.exception
    if(args.p_issue!==row.issue||args.p_version!==row.version||args.p_order!==row.id||window.conflict)return {error:{message:'EXCEPTION_CHANGED'}}
    row.owner_id=args.p_assignee
    row.owner_name=row.owner_id===admin.id?'Admin':'Aziz'
    row.history.push({id:++row.version,actor:'Admin',assignee:row.owner_name,assigned_at:now})
    return {error:null}
  }
  if(name==='save_workspace')`,
)

test('assigned exceptions, version conflicts and staff access', async ({ page, baseURL, isMobile }) => {
  test.skip(!['localhost', '127.0.0.1'].includes(new URL(baseURL!).hostname))
  await page.setViewportSize({ width: isMobile ? 360 : 1366, height: isMobile ? 780 : 940 })
  await page.addInitScript(() => localStorage.setItem('app:locale', 'zh'))
  await page.route(/\/src\/lib\/supabase\.ts.*/, (route) =>
    route.fulfill({ contentType: 'application/javascript', body: demo }),
  )
  await page.goto('/workspace')
  const queue = page.locator('.exceptions')
  await queue.getByRole('button', { name: /异常待办.*1/ }).click()
  await expect(queue.getByRole('link', { name: /TP-001/ })).toHaveAttribute('href', '/orders/order-1')
  await queue.getByRole('combobox').click()
  await page.getByRole('option', { name: '待补价', exact: true }).click()
  await expect(queue.getByRole('link')).toHaveCount(0)
  await queue.getByRole('combobox').click()
  await page.getByRole('option', { name: '发票拒签', exact: true }).click()
  await page.evaluate(() => Reflect.set(window, 'conflict', true))
  await queue.getByRole('button', { name: '领取', exact: true }).click()
  await expect(queue.getByRole('alert')).toContainText('已变更')
  await page.evaluate(() => Reflect.set(window, 'conflict', false))
  await queue.getByRole('button', { name: '领取', exact: true }).click()
  await expect(queue).toContainText('负责人 · Admin')
  await queue.getByRole('button', { name: '转交' }).click()
  const dialog = page.getByRole('dialog')
  await dialog.getByRole('combobox').click()
  await page.getByRole('option', { name: 'Aziz', exact: true }).click()
  await dialog.getByRole('button', { name: '转交' }).click()
  await expect(queue).toContainText('负责人 · Aziz')
  await expect(queue.getByRole('button', { name: '转交' })).toHaveCount(0)
  await queue.locator('summary').click()
  await expect(queue).toContainText('Admin → Aziz')
  expect(await queue.evaluate((element) => element.scrollWidth <= element.clientWidth + 1)).toBe(true)
  await page.evaluate(() =>
    Reflect.get(window, '__accessChange')({ is_super_admin: false, staff_permissions: ['catalog'] }),
  )
  await expect(queue).toHaveCount(0)
})
