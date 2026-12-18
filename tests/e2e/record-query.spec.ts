// E2E: Record Query — list view, filtering, pagination

import { test, expect } from '@playwright/test'
import { METADATA, setupApiMocks } from './api-mocks'
import { checkA11y } from './a11y-helpers'

test('variant picker keeps the highlighted choice and actions on screen during keyboard navigation', async ({ page }) => {
  await setupApiMocks(page)
  const person = { ...METADATA.tables.person, usesVariants: true, variantTableLabel: 'Location' }
  const variants = Array.from({ length: 30 }, (_, id) => ({ id, type: 'site', name: `Location ${id}` }))
  await page.route(/\/qqq\/v1\/metaData(?:\?.*)?$/, (route) => route.fulfill({ json: { ...METADATA, tables: { person } } }))
  await page.route('**/metaData/table/person**', (route) => route.fulfill({ json: person }))
  await page.route('**/table/person/variants**', (route) => route.fulfill({ json: { variants } }))
  await page.setViewportSize({ width: 360, height: 400 })
  await page.goto('/app/person')
  const dialog = page.getByRole('dialog', { name: 'Location' })
  const filter = dialog.getByRole('searchbox')
  await expect(dialog.getByRole('option')).toHaveCount(30)
  await expect(filter).toBeFocused()
  for (let i = 0; i < 15; i++) await filter.press('ArrowDown')
  await expect(dialog.getByRole('option', { selected: true })).toBeInViewport({ ratio: 1 })
  await expect(dialog.getByRole('button', { name: 'Select' })).toBeInViewport({ ratio: 1 })
  await expect(filter).toBeInViewport({ ratio: 1 })
  await filter.press('Escape')
  await expect(dialog).toBeHidden()
})

async function waitForAppReady(page: import('@playwright/test').Page) {
  await page
    .waitForSelector('[role="status"][aria-label="Loading"]', {
      state: 'hidden',
      timeout: 30000,
    })
    .catch(() => null)
  await expect(page.locator('[data-qqq-id="main-content"]')).toBeVisible({ timeout: 30000 })
  await page
    .waitForSelector('[aria-label="Loading content"]', { state: 'hidden', timeout: 15000 })
    .catch(() => null)
}

test.describe('Record Query (list view)', () => {
  test.beforeEach(async ({ page }) => {
    await setupApiMocks(page)
    await page.goto('/app/person')
    await waitForAppReady(page)
    // Wait for the grid to appear — either loading or populated state
    await expect(
      page.locator('[data-qqq-id^="grid-person"], [data-qqq-id="grid-loading"], [data-qqq-id="grid-empty"]')
    ).toBeVisible({ timeout: 20000 })
  })

  test('renders the data grid container', async ({ page }) => {
    const grid = page.locator('[data-qqq-id^="grid-"]').first()
    await expect(grid).toBeVisible()
  })

  test('shows column headers once data is loaded', async ({ page }) => {
    await page
      .waitForSelector('[data-qqq-id="grid-loading"]', { state: 'hidden', timeout: 15000 })
      .catch(() => null)
    const headers = page.locator('[data-qqq-id^="grid-header-"]')
    const count = await headers.count()
    expect(count).toBeGreaterThan(0)
  })

  test('shows data rows once loaded', async ({ page }) => {
    await page
      .waitForSelector('[data-qqq-id="grid-loading"]', { state: 'hidden', timeout: 15000 })
      .catch(() => null)
    const rows = page.locator('[data-qqq-id^="grid-row-"]')
    const count = await rows.count()
    expect(count).toBeGreaterThan(0)
    await checkA11y(page)
  })

  test('toolbar contains action buttons', async ({ page }) => {
    const buttons = page.getByRole('button')
    const count = await buttons.count()
    expect(count).toBeGreaterThan(0)
  })

  test('page loads without JavaScript errors', async ({ page }) => {
    const errors: string[] = []
    page.on('pageerror', (err) => errors.push(err.message))
    await setupApiMocks(page)
    await page.goto('/app/person')
    await waitForAppReady(page)
    await page.waitForLoadState('networkidle')
    const criticalErrors = errors.filter(
      (e) => !e.includes('Warning:') && !e.includes('React')
    )
    expect(criticalErrors).toHaveLength(0)
  })
})
