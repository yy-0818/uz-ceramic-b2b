import { expect, type Page } from '@playwright/test'

export async function toolbarAction(page: Page, name: string | RegExp, toolbar: string) {
  const mobile = (page.viewportSize()?.width ?? 1280) < 768
  const root = page.locator(toolbar)
  if (mobile) await root.getByRole('button', { name: '更多', exact: true }).click()
  const container = mobile ? page.getByRole('dialog', { name: '更多', exact: true }) : root
  const action = container.getByRole('button', { name, exact: true })
  await expect(action).toBeVisible()
  return action
}
