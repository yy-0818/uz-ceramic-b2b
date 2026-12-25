import { test, expect } from './fixtures'
import { uiSupabaseModule } from './support/ui-supabase.mock'
for (const [i, lang] of ['zh', 'en', 'ru', 'uz'].entries())
  for (const role of ['admin', 'parent', 'child']) {
    test(role + ' ' + lang, async ({ page, baseURL }, info) => {
      test.skip(!['localhost', '127.0.0.1'].includes(new URL(baseURL!).hostname))
      const mobile = info.project.name === 'mobile-safari'
      const dark = role === 'child' || i === 2
      await page.setViewportSize(mobile ? { width: i === 2 ? 320 : 390, height: 844 } : { width: 1366, height: 850 })
      await page.addInitScript(
        ({ lang, dark }) => {
          localStorage.setItem('app:locale', lang)
          localStorage.setItem('app:theme', dark ? 'dark' : 'light')
        },
        { lang, dark },
      )
      const mock = uiSupabaseModule
        .replace("role: 'admin'", role === 'admin' ? "role: 'admin'" : "role: 'customer'")
        .replace('account_id: parent.id', role === 'child' ? 'account_id: sub.id' : 'account_id: parent.id')
        .replace('const admin =', 'Object.assign(sub,{can_view_prices:true,can_view_balance:true});const admin =')
        .replace(
          'window.__directoryCalls =',
          `
 const account={id:71,category:'Atlas',level:1,name:'Atlas · Yunusobod',currency:'UZS',balance:2500000,active:true,as_of:'2026-12-24'}
 const book={currency:'UZS',opening:4000000,received:6000000,sales:7500000,adjustment:0,closing:2500000,asOf:'2026-12-24',from:'2026-12-01',version:'v3',id:'ACT-024',balanced:true}
 if(body.action==='balances')return {data:{rows:[account]},error:null}
 if(body.action==='statement'&&body.review)return {data:{history:body.review.op==='confirm'?[{id:'event',kind:'confirm',snapshot:book,created_at:now}]:body.review.op==='question'?[{id:'question',kind:'question',message:body.review.message,created_at:now}]:[],dual:${role === 'admin'},parent:${role === 'parent'},data:{formal:book,proofs:[{day:book.asOf,receipt:'#218',ref:'RC-218',amount:6000000}],...(${role === 'admin'}?{publicBook:{...book,id:'PUB-01',sales:7000000,closing:3000000},privateBook:{...book,id:'INT-01'}}:{})}},error:null}
 if(body.action==='statement')return {data:{more:false,summary:{...book,balance:2500000,cutoff:'2026-11-30'},rows:['receipt','sale'].map((kind,i)=>({kind,customer:71,currency:'UZS',amount:i?-7500000:6000000,day:book.asOf,doc:i?'XSCK-0821':'#218'}))},error:null}
 window.__directoryCalls =`,
        )
      await page.route(/\/src\/lib\/supabase\.ts(?:\?.*)?$/, (r) =>
        r.fulfill({ contentType: 'application/javascript', body: mock }),
      )
      await page.goto(role === 'admin' ? '/finance' : '/finance/balances')
      await page.getByText(['自主对账', 'Reconcile', 'Сверка', 'Solishtirish'][i]!, { exact: true }).first().click()
      const view = page.locator('.review')
      await expect(view.getByText(/XSCK/)).toBeVisible()
      const tabs = view.locator('nav button')
      await expect(tabs).toHaveCount(role === 'admin' ? 5 : 4)
      if (role === 'admin') await tabs.nth(3).click()
      if (role === 'parent') await tabs.nth(1).click()
      await expect(view.locator('input[type=checkbox]')).toHaveCount(role === 'parent' ? 1 : 0)
      expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true)
      await view.evaluate(async (el) => {
        await Promise.all(
          el
            .getAnimations({ subtree: true })
            .filter((a) => a.effect?.getTiming().iterations === 1)
            .map((a) => a.finished.catch(() => {})),
        )
      })
      if (process.env.FIN_DIR && lang === 'zh')
        await page.screenshot({
          path: process.env.FIN_DIR + '/' + role + (mobile ? '-mobile' : '') + '.png',
          scale: 'css',
        })
      await tabs.first().click()
      await view.locator('input[type=date]').first().fill('2026-12-01')
      await view.locator('input[type=date]').last().fill('2026-12-24')
      await view.locator('form button').click()
      await expect(view.locator('article').last().locator('b').first()).toHaveText(/7.500.000/)
      await tabs.nth(2).click()
      await expect(view.getByText(/RC-218/)).toBeVisible()
      await tabs.nth(1).click()
      await expect(view.locator('input[type=checkbox]')).toHaveCount(role === 'parent' ? 1 : 0)
      if (role === 'parent') {
        await view.locator('input[type=checkbox]').check()
        await view.locator('article .main').click()
        await expect(view.locator('input[type=checkbox]')).toHaveCount(0)
        await expect(view.getByText(/ACT-024/)).toBeVisible()
      }
      await tabs.last().click()
      await view.locator('textarea').fill('XSCK-0821 · 2026-12-24')
      await view.locator('form button[type=submit]').click()
      await expect(view.getByText(/XSCK-0821/)).toBeVisible()
    })
  }
