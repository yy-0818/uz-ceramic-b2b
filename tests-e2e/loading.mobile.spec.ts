import { toolbarAction } from './support/toolbar'
import { test, expect } from './fixtures'
import { uiSupabaseModule } from './support/ui-supabase.mock'

const id = 'a309ad102cad2af46d03796d3998454cb4a90c84479aacf9dfa9f008ac3335bb'
const mock = uiSupabaseModule
  .replace(
    'function from(table)',
    `
records.v_products_with_colors = Array.from({length:8},(_,i)=>({
  product_id: 'p'+i, model:'PHOTO-'+i, category:'12F', conversion_rate:1.44,
  image_url:'https://images.example/assets/v1/${id}/detail.webp',
  total_boxes_level1:20, total_boxes_level2:0, colors:[{color_code:'D1',stock_level:1,boxes:20}]
}))
function from(table)`,
  )
  .replace(
    'if (operation !==',
    `
if (table==='v_products_with_colors') await new Promise(resolve=>window.releaseList=resolve)
if (operation !==`,
  )

for (const reduced of [false, true]) {
  test('photo wall swaps placeholders without moving frames, reduced motion ' + reduced, async ({ page, baseURL }) => {
    test.skip(!['localhost', '127.0.0.1'].includes(new URL(baseURL!).hostname))
    await page.emulateMedia({ reducedMotion: reduced ? 'reduce' : 'no-preference' })
    await page.addInitScript(() => localStorage.setItem('app:locale', 'zh'))
    await page.route(/\/src\/lib\/supabase\.ts(?:\?.*)?$/, (route) =>
      route.fulfill({ contentType: 'application/javascript', body: mock }),
    )
    let release!: () => void
    const gate = new Promise<void>((resolve) => {
      release = resolve
    })
    await page.route('https://images.example/**', async (route) => {
      await gate
      await route.fulfill({ contentType: 'image/webp', path: 'src/assets/auth/A12F097.webp' })
    })
    await page.goto('/admin/products')
    await (await toolbarAction(page, '图册', '.catalog-tools')).click()
    const loading = page.locator('.tile-grid .loading-placeholder').first()
    await expect(loading).toBeVisible()
    await expect(loading).toHaveCSS('animation-name', reduced ? 'none' : 'skeleton-breathe')
    if (!reduced) {
      // Opacity alone can change significantly while the rendered colours barely change.
      for (const dark of [true, false]) {
        const [start, early, solid, faded] = await loading.evaluate((el, darkMode) => {
          document.documentElement.classList.toggle('dark', darkMode)
          const [animation] = el.getAnimations()
          animation.pause()
          const { duration, delay } = animation.effect!.getTiming()
          const ctx = document.createElement('canvas').getContext('2d')!
          const surface = getComputedStyle(el.closest('.surface-card')!).backgroundColor
          // Leave the placeholder at its dimmest point to verify the handoff.
          return [0, 300, Number(duration) + delay, Number(duration) * 1.5 + delay].map((time) => {
            animation.currentTime = time
            const style = getComputedStyle(el)
            ctx.globalAlpha = 1
            ctx.fillStyle = surface
            ctx.fillRect(0, 0, 1, 1)
            ctx.globalAlpha = Number(style.opacity)
            ctx.fillStyle = style.backgroundColor
            ctx.fillRect(0, 0, 1, 1)
            const [r, g, b] = ctx.getImageData(0, 0, 1, 1).data
            return (r + g + b) / 3
          })
        }, dark)
        expect(Math.abs(early - start)).toBeGreaterThan(12)
        expect(Math.abs(solid - faded)).toBeGreaterThan(25)
      }
    }
    expect(await loading.evaluate((el) => getComputedStyle(el, '::after').animationName)).toBe('none')
    expect(await loading.evaluate((el) => getComputedStyle(el, '::after').backgroundImage)).toBe('none')
    const cardLayout = () =>
      page.locator('.tile-grid > *').evaluateAll((cards) =>
        cards.map((el) => {
          const { x, y, width, height } = el.getBoundingClientRect()
          return { x, y, width, height }
        }),
      )
    const before = await loading.boundingBox()
    const initialLayout = await cardLayout()
    await page.waitForFunction(() => !!Reflect.get(window, 'releaseList'))
    const transition = await page.evaluate(async () => {
      const rect = document.querySelector('.tile-grid .loading-placeholder')!.getBoundingClientRect()
      Reflect.get(window, 'releaseList')()
      await new Promise(requestAnimationFrame)
      const delays = Array.from(document.querySelectorAll('.tile-card > *')).flatMap((node) =>
        node
          .getAnimations()
          .filter((a) => a.effect?.getTiming().duration === 320)
          .map((a) => a.effect!.getTiming().delay),
      )
      const shapes = Array.from(document.querySelectorAll('.loading-fade i'))
      const photo = shapes.find((shape) => {
        const { left, top } = shape.getBoundingClientRect()
        return Math.abs(left - rect.left) < 1 && Math.abs(top - rect.top) < 1
      })
      const layer = photo?.closest('.loading-fade')
      return {
        delays,
        fade: shapes.length > 0,
        opacity: photo && getComputedStyle(photo).opacity,
        local: layer?.parentElement?.matches('.tile-card') && getComputedStyle(layer).position === 'absolute',
      }
    })
    expect(transition.fade).toBe(!reduced)
    if (!reduced) {
      expect(transition.delays).toEqual(expect.arrayContaining([0, 60]))
      expect(transition.opacity).toBe('0.25')
      expect(transition.local).toBe(true)
    } else expect(transition.delays).toHaveLength(0)
    const frame = page.locator('.tile-grid .sample-face').first()
    const mist = frame.locator('.photo-mist')
    await expect(mist).toHaveCSS('background-color', 'rgb(223, 212, 201)')
    expect(await mist.evaluate((el) => getComputedStyle(el, '::before').filter)).toBe('blur(20px)')
    await expect(page.locator('.loading-fade')).toHaveCount(0)
    await expect(page.locator('[data-loading-anchor]')).toHaveCount(0)
    await page.locator('.tile-grid').evaluate(async (grid) => {
      const reveals = grid.getAnimations({ subtree: true }).filter((a) => a.effect?.getTiming().duration === 320)
      await Promise.all(reveals.map((a) => a.finished))
    })
    expect(await cardLayout()).toEqual(initialLayout)
    const bounds = await frame.boundingBox()
    expect(Math.abs(bounds!.height - before!.height)).toBeLessThan(2)
    expect(Math.abs(bounds!.y - before!.y)).toBeLessThan(2)
    release()
    const img = frame.locator('img')
    await expect(img).toHaveClass(/photo-ready/)
    if (reduced) await expect(img).toHaveCSS('animation-name', 'none')
    else await expect(img).toHaveCSS('animation-duration', '0.5s')
    await expect(mist).toHaveCount(0)
    await expect(img).toHaveCSS('filter', 'none')
    expect(await frame.boundingBox()).toEqual(bounds)
    expect(await cardLayout()).toEqual(initialLayout)
  })
}

test('workspace keeps mobile panels in place while modules and data arrive separately', async ({ page, baseURL }) => {
  test.skip(!['localhost', '127.0.0.1'].includes(new URL(baseURL!).hostname))
  await page.setViewportSize({ width: 378, height: 824 })
  await page.emulateMedia({ reducedMotion: 'no-preference' })
  await page.addInitScript(() => localStorage.setItem('app:locale', 'zh'))
  const body = uiSupabaseModule
    .replace(
      'function from(table) {',
      `records.orders=[{id:'sample',order_no:'ORD-01',status:'shipped',account_id:parent.id,account:parent,created_at:now,items:[]}]
       function from(table) {`,
    )
    .replace("if(name==='workspace_queue'){", '$& await new Promise(resolve => window.releaseQueue=resolve)')
    .replace(
      'if (operation !==',
      "if (table==='orders') await new Promise(resolve => window.releaseOrders=resolve); $&",
    )
  await page.route(/\/src\/lib\/supabase\.ts.*/, (r) => r.fulfill({ contentType: 'application/javascript', body }))
  let release!: () => void
  const modules = new Promise<void>((resolve) => {
    release = resolve
  })
  await page.route(/\/(MessageLinks|OrderExceptions)\.vue(?:\?t=\d+)?$/, async (r) => {
    await modules
    await r.continue()
  })
  await page.goto('/workspace')
  const desk = page.locator('.desk')
  const layout = () =>
    desk.locator('section:is(.tasks,.pins,.recent,.messages,.tools)').evaluateAll((sections) =>
      sections.map((section) => {
        const { top, height } = section.getBoundingClientRect()
        return [top, height]
      }),
    )
  await expect(desk.locator('.messages .loading-placeholder').first()).toBeVisible()
  await page.waitForFunction(() => Reflect.get(window, 'releaseOrders') && Reflect.get(window, 'releaseQueue'))
  const initial = await layout()
  expect(initial).toHaveLength(5)
  release()
  await expect(desk.locator('.message-list')).toBeVisible()
  await expect(desk.locator('.exceptions strong')).toHaveText('0')
  await expect(desk.locator('.recent .loading-placeholder').first()).toBeVisible()
  expect(await layout()).toEqual(initial)
  await page.evaluate(() => {
    Reflect.get(window, 'releaseQueue')()
    Reflect.get(window, 'releaseOrders')()
  })
  await expect(desk.locator('.queue strong')).toHaveText('0')
  await expect(desk.locator('.recent')).toContainText('ORD-01')
  expect(await layout()).toEqual(initial)
  await expect(desk.locator('.loading-placeholder')).toHaveCount(0)
  await expect(page.locator('.loading-fade')).toHaveCount(0)
})

test('a shorter empty queue does not leave a fading block in the old row', async ({ page, baseURL }) => {
  test.skip(!['localhost', '127.0.0.1'].includes(new URL(baseURL!).hostname))
  await page.setViewportSize({ width: 320, height: 568 })
  await page.emulateMedia({ reducedMotion: 'no-preference' })
  const body = uiSupabaseModule.replace(
    "if(name==='workspace_queue'){",
    '$& await new Promise(resolve => window.releaseQueue=resolve)',
  )
  await page.route(/\/src\/lib\/supabase\.ts.*/, (r) => r.fulfill({ contentType: 'application/javascript', body }))
  await page.goto('/workspace?view=tasks')
  await expect(page.locator('.queue .loading-placeholder')).toBeVisible()
  await page.waitForFunction(() => !!Reflect.get(window, 'releaseQueue'))
  const state = await page.evaluate(async () => {
    Reflect.get(window, 'releaseQueue')()
    await new Promise(requestAnimationFrame)
    return {
      count: document.querySelector('.queue strong')?.textContent?.trim(),
      leftover: document.querySelectorAll('.loading-fade, .queue .loading-placeholder').length,
    }
  })
  expect(state).toEqual({ count: '0', leftover: 0 })
})
