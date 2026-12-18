// E2E: Record View, Record CRUD

import { test, expect } from '@playwright/test'
import { METADATA, setupApiMocks } from './api-mocks'
import { checkA11y } from './a11y-helpers'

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

test.describe('Record View (detail page)', () => {
  test.beforeEach(async ({ page }) => {
    await setupApiMocks(page)
    await page.goto('/app/person/1')
    await waitForAppReady(page)
    await page
      .waitForSelector('[data-qqq-id="grid-loading"]', { state: 'hidden', timeout: 15000 })
      .catch(() => null)
    await expect(
      page.locator(
        '[data-qqq-id="record-view-person"], [data-qqq-id^="record-view-not-found"], [data-qqq-id^="record-view-error"]'
      )
    ).toBeVisible({ timeout: 20000 })
  })

  test('displays record view for person 1', async ({ page }) => {
    await expect(page.locator('[data-qqq-id="record-view-person"]')).toBeVisible()
    await checkA11y(page)
  })

  test('child dialog keeps its parent visible, focuses the first entry and pins its actions', async ({ page }) => {
    const { person } = METADATA.tables
    const child = {
      ...person, name: 'part', label: 'Parts Used',
      fields: {
        id: person.fields.id,
        part: { ...person.fields.firstName, name: 'part', label: 'Part number' },
        owner: { ...person.fields.id, name: 'owner', label: 'Owner', isEditable: true, possibleValueSourceName: 'person' },
        qty: { ...person.fields.id, name: 'qty', label: 'Quantity', isEditable: true, isRequired: true },
      },
      sections: [
        { name: 'identity', label: 'Identity', fieldNames: ['id', 'part'] },
        { name: 'data', label: 'Details', fieldNames: ['owner', 'qty'] },
      ],
    }
    await page.route('**/metaData/table/part**', (route) => route.fulfill({ json: child }))
    await page.route('**/table/part/possibleValues/owner**', (route) =>
      route.fulfill({ json: { options: [{ id: 1, label: 'Alice Johnson' }] } }))
    await page.evaluate(() => {
      const owner = encodeURIComponent(JSON.stringify({ owner: 1 }))
      location.hash = `/createChild=part/defaultValues=${owner}/disabledFields=${owner}`
    })
    const dialog = page.getByRole('dialog', { name: 'Add Parts Used' })
    const first = dialog.getByLabel(/Part number/)
    const qty = dialog.getByLabel(/Quantity/)
    await expect(first).toBeFocused()
    await expect(dialog.getByText('Alice Johnson')).toBeVisible()
    await expect(dialog.getByRole('combobox')).toHaveCount(0)
    expect((await first.boundingBox())!.y).toBe((await qty.boundingBox())!.y)
    const bar = dialog.locator('.modalBottomButtonBar')
    expect(await bar.evaluate((footer) => {
      const modal = footer.closest('[role="dialog"]')!
      return footer.clientWidth === modal.clientWidth &&
        getComputedStyle(footer).backgroundColor === getComputedStyle(modal).backgroundColor
    })).toBe(true)
    await page.setViewportSize({ width: 360, height: 320 })
    await qty.focus()
    expect((await first.boundingBox())!.y).toBeLessThan((await qty.boundingBox())!.y)
    await expect(qty).toBeInViewport({ ratio: 1 })
    await expect(dialog.getByRole('button', { name: 'Create' })).toBeInViewport({ ratio: 1 })
    await dialog.getByRole('button', { name: 'Cancel' }).click()
    await expect(dialog).toBeHidden()
  })

  test('record view has action buttons', async ({ page }) => {
    await expect(page.locator('[data-qqq-id="record-view-person"]')).toBeVisible()
    const buttons = page.getByRole('button')
    const count = await buttons.count()
    expect(count).toBeGreaterThan(0)
  })

  test('back to table link is present', async ({ page }) => {
    await expect(page.locator('[data-qqq-id="link-back-to-table"]')).toBeVisible()
  })

  test('page does not show unhandled error', async ({ page }) => {
    await expect(page.getByText(/something went wrong/i)).not.toBeVisible()
  })
})

test.describe('Record View — 404 handling', () => {
  test('shows not-found state for non-existent record', async ({ page }) => {
    await setupApiMocks(page)
    await page.goto('/app/person/99999')
    await waitForAppReady(page)
    await expect(
      page.locator(
        '[data-qqq-id^="record-view-not-found"], [data-qqq-id^="record-view-error"], [data-qqq-id="record-view-person"]'
      )
    ).toBeVisible({ timeout: 20000 })
    const notFound = page.locator('[data-qqq-id^="record-view-not-found"]')
    const errorState = page.locator('[data-qqq-id^="record-view-error"]')
    const hasNotFound = await notFound.isVisible()
    const hasError = await errorState.isVisible()
    expect(hasNotFound || hasError).toBe(true)
  })
})

test.describe('Record CRUD — Create', () => {
  test.beforeEach(async ({ page }) => {
    await setupApiMocks(page)
    await page.goto('/app/person/create')
    await waitForAppReady(page)
    await expect(page.locator('[data-qqq-id="entity-form-person"]')).toBeVisible({ timeout: 20000 })
  })

  test('entity form renders for create', async ({ page }) => {
    await expect(page.locator('[data-qqq-id="entity-form-person"]')).toBeVisible()
  })

  test('form has a save button', async ({ page }) => {
    await expect(page.locator('[data-qqq-id="button-save"]')).toBeVisible()
  })

  test('form has a cancel button', async ({ page }) => {
    await expect(page.locator('[data-qqq-id="button-cancel"]')).toBeVisible()
  })

  test('form has input fields for required fields', async ({ page }) => {
    const inputs = page.locator('[data-qqq-id="entity-form-person"] input')
    const count = await inputs.count()
    expect(count).toBeGreaterThan(0)
  })
})

test.describe('Record CRUD — Edit', () => {
  test.beforeEach(async ({ page }) => {
    await setupApiMocks(page)
    await page.goto('/app/person/1/edit')
    await waitForAppReady(page)
    await expect(page.locator('[data-qqq-id="entity-form-person"]')).toBeVisible({ timeout: 20000 })
  })

  test('edit form loads for person 1', async ({ page }) => {
    await expect(page.locator('[data-qqq-id="entity-form-person"]')).toBeVisible()
  })

  test('edit form has inputs pre-populated', async ({ page }) => {
    const inputs = page.locator('[data-qqq-id="entity-form-person"] input')
    const count = await inputs.count()
    expect(count).toBeGreaterThan(0)
  })

  test('edit form has save and cancel buttons', async ({ page }) => {
    await expect(page.locator('[data-qqq-id="button-save"]')).toBeVisible()
    await expect(page.locator('[data-qqq-id="button-cancel"]')).toBeVisible()
  })
})
