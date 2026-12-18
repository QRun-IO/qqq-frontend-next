/*
 * Copyright 2026 QRun.IO, Inc.
 *
 * Licensed under the Apache License, Version 2.0 (the "License");
 * you may not use this file except in compliance with the License.
 * You may obtain a copy of the License at
 *
 *     http://www.apache.org/licenses/LICENSE-2.0
 *
 * Unless required by applicable law or agreed to in writing, software
 * distributed under the License is distributed on an "AS IS" BASIS,
 * WITHOUT WARRANTIES OR CONDITIONS OF ANY KIND, either express or implied.
 * See the License for the specific language governing permissions and
 * limitations under the License.
 */

/** @file Live Studio through the production Next bundle, QQQ middleware and PostgreSQL. */
import { randomUUID } from 'node:crypto'
import { test, expect, type Page } from '@playwright/test'

const create = (page: Page) => page.locator('[data-qqq-id="button-create-new"]')
const designRow = (page: Page, label: string) =>
  page.locator('[data-qqq-id^="grid-row-"]').filter({ has: page.getByText(label, { exact: true }) })

test.beforeEach(async ({ context, baseURL }) => {
  await context.addCookies([{ name: 'sessionId', value: 'alice', url: baseURL! }])
})

function standardForms(page: Page) {
  const click = (name: string) => page.getByRole('button', { name, exact: true }).click()
  const select = async (name: string | RegExp, choice: string | RegExp) => {
    await page.getByRole('combobox', { name }).click()
    await page.getByRole('option', { name: choice, exact: typeof choice === 'string' }).click()
  }
  const retain = async (changes: string) => {
    await click('Next')
    await expect(page.locator('[data-qqq-id="process-view-value-overview"]')).toContainText(changes)
    await click('Next')
    await expect(page.getByRole('checkbox', { name: /Publish this revision/ })).not.toBeChecked()
    await click('Submit')
    await expect(page.getByText(/Draft retained/)).toBeVisible()
  }
  return { click, select, retain }
}

async function apply(page: Page, expected: string, publish = false) {
  const { click } = standardForms(page)
  await click('Next')
  await expect(page.locator('[data-qqq-id="process-view-value-overview"]')).toContainText(expected)
  await click('Next')
  const approval = page.getByRole('checkbox', { name: /Publish this revision/ })
  await expect(approval).not.toBeChecked()
  if (publish) await approval.check()
  await click('Submit')
  await expect(page.getByText(publish ? /Revision [0-9]+ published\./ : /Draft retained/)).toBeVisible()
}

type Column = { name: string; type?: RegExp; required?: boolean; searchable?: boolean; index?: RegExp }

async function draft(page: Page, label: string, columns: Column[]) {
  await page.goto('/app/studio')
  await page.getByRole('button', { name: 'Actions', exact: true }).click()
  await page.getByRole('menuitem', { name: 'Draft a private table' }).click()
  await fillTable(page, label, columns)
  await page.screenshot({ path: test.info().outputPath('01-create-table.png') })
  await apply(page, label, true)
}

async function fillTable(page: Page, label: string, columns: Column[]) {
  await page.getByRole('textbox', { name: 'Table name', exact: false }).fill(label)
  const { click } = standardForms(page)
  for (const [position, column] of columns.entries()) {
    if (position > 0) await click('Add new')
    const row = page.locator(`[data-qqq-id="row-builder-row-studioNewColumns-${position}"]`)
    await row.getByRole('textbox', { name: /Column name/ }).fill(column.name)
    if (column.type) {
      await row.getByRole('combobox', { name: /Data type/ }).click()
      await page.getByRole('option', { name: column.type }).click()
    }
    if (column.required) await row.getByRole('checkbox', { name: /Required/ }).check()
    if (column.searchable) await row.getByRole('checkbox', { name: /Searchable/ }).check()
    if (column.index) {
      await row.getByRole('combobox', { name: /Index/ }).click()
      await page.getByRole('option', { name: column.index }).click()
    }
  }
}

async function addColumn(page: Page, app: string, label: string, type: RegExp) {
  await page.goto('/app/studioAddColumn')
  await standardForms(page).select(/^Table\b/, app)
  await page.getByRole('textbox', { name: /Column name/ }).fill(label)
  await standardForms(page).select('Data type', type)
  await apply(page, label)
}

test('query, filter and open designs and linked records with the stock QQQ screens', async ({ page, browser, baseURL }) => {
  test.setTimeout(150_000)
  const errors: string[] = []
  page.on('pageerror', error => errors.push(error.message))
  await page.goto('/app/studio')
  await expect(page.getByText('No records found')).toBeVisible()
  for (const name of ['Toggle advanced filter panel', 'Actions', 'Saved views', 'Export records', 'Table view', 'Card view', 'Select display density', 'Refresh data']) {
    await expect(page.getByRole('button', { name, exact: true })).toBeVisible()
  }
  const records = page.getByRole('button', { name: /Design records/i })
  await expect(records).toHaveAttribute('aria-expanded', 'false')
  await expect(page.getByRole('button', { name: /Tables and columns/i })).toHaveAttribute('aria-expanded', 'false')
  await page.screenshot({ path: test.info().outputPath('00-studio-query.png') })
  await draft(page, 'Deliveries', [
    { name: 'Reference', required: true, searchable: true, index: /^Unique across the table$/ },
    { name: 'Carrier' },
    { name: 'Arrival', type: /^Date and time$/ },
  ])
  await page.goto('/app/studio')
  const search = page.getByPlaceholder('Search Studio...')
  const row = designRow(page, 'Deliveries')
  await expect(row).toContainText('Live')
  await page.screenshot({ path: test.info().outputPath('02-studio-records.png') })
  await search.fill('not a delivery')
  await expect(page.getByText('No records found')).toBeVisible()
  await search.fill('Deliver')
  await expect(row).toBeVisible()
  await search.clear()
  const key = (await row.innerText()).match(/app[a-f0-9]{16}/)?.[0]
  expect(key).toBeTruthy()
  await row.getByText('Deliveries', { exact: true }).click()
  await expect(page).toHaveURL(/\/app\/studio\/\d+/)
  await expect(page.getByRole('main')).toContainText('Deliveries')
  await page.screenshot({ path: test.info().outputPath('03-studio-record.png') })
  await page.goto('/app/studioAddChild')
  await standardForms(page).select(/^Parent table\b/, /^Deliveries$/)
  await page.getByRole('textbox', { name: /Child table name/ }).fill('Pallets')
  await page.getByRole('textbox', { name: /First column name/ }).fill('Code')
  await page.getByRole('checkbox', { name: /Required/ }).check()
  await apply(page, 'one-to-many', true)
  await page.goto('/app/studioColumn')
  await expect(page.getByRole('main')).toContainText('Code')
  await page.screenshot({ path: test.info().outputPath('04-columns.png') })
  const deliveryUrl = '/app/studio_' + key + '_records'
  const { click } = standardForms(page)
  await page.goto(deliveryUrl)
  await create(page).click()
  await page.getByRole('textbox', { name: 'Reference' }).fill('DEL-0028')
  await click('Save')
  await expect(page.getByText('DEL-0028', { exact: true }).first()).toBeVisible()
  await page.goto('/app/studio_' + key + '_child1')
  await create(page).click()
  await page.getByRole('textbox', { name: 'Code' }).fill('PL-08')
  await page.getByRole('combobox', { name: /Deliveries/ }).click()
  await page.getByRole('textbox', { name: /Search Deliveries options/ }).fill('DEL')
  await page.getByRole('option', { name: /DEL-0028/ }).click()
  await click('Save')
  await expect(page.getByText('PL-08', { exact: true }).first()).toBeVisible()
  await page.reload()
  await expect(page.getByText('DEL-0028', { exact: true }).first()).toBeVisible()
  await page.goto('/app/studioChangeAccess')
  await standardForms(page).select('App and access', /Read Deliveries/)
  await page.getByRole('textbox', { name: /User, group or role ID/ }).fill('bob')
  await apply(page, 'USER bob', true)
  const recipient = await browser.newContext({ baseURL })
  try {
    await recipient.addCookies([{ name: 'sessionId', value: 'bob', url: baseURL! }])
    const reader = await recipient.newPage()
    await reader.goto(deliveryUrl)
    await expect(reader.getByText('DEL-0028', { exact: true }).first()).toBeVisible()
    await expect(create(reader)).toHaveCount(0)
    await reader.goto('/app/studio')
    await expect(reader.getByRole('navigation', { name: 'App navigation' })).toBeVisible()
    await expect(reader.getByRole('link', { name: 'Studio', exact: true })).toHaveCount(0)
    await expect(create(reader)).toHaveCount(0)
    await expect(reader.getByPlaceholder('Search Studio...')).toHaveCount(0)
    await reader.goto('/app/studioColumn')
    await expect(reader.getByRole('main')).not.toContainText('Carrier')
  } finally {
    await recipient.close()
  }
  await page.setViewportSize({ width: 390, height: 844 })
  await page.goto('/app/studioReview')
  await standardForms(page).select(/^App\b/, /^Deliveries · revision/)
  await standardForms(page).click('Next')
  await expect(page.locator('[data-qqq-id="process-view-value-overview"]')).toContainText('one-to-many')
  const main = page.getByRole('main')
  expect(await main.evaluate(el => el.scrollWidth <= el.clientWidth)).toBe(true)
  await page.screenshot({ path: test.info().outputPath('06-mobile-relationships.png') })
  expect(errors).toEqual([])
})

test('the Assistant requires separate draft and publish approvals', async ({ page }) => {
  await page.goto('/app/studio')
  await page.getByRole('button', { name: /Ask the assistant/ }).click()
  const composer = page.locator('[data-qqq-id="assistant-composer"]')
  await composer.fill('Use Studio to draft the warehouse, pallets and checks app with both actions.')
  await composer.press('Enter')
  const consent = page.locator('[data-qqq-id="assistant-pending-action-confirm"]').last()
  await expect(consent).toHaveText('Save draft')
  const card = page.locator('[data-qqq-id="assistant-pending-action"]').last()
  await expect(consent).toBeEnabled()
  await expect(card).not.toContainText('Multiply Units')
  await expect(card.getByLabel('Proposed changes')).toHaveCount(0)
  await card.getByRole('button', { name: 'Review details' }).click()
  const inline = card.getByRole('region', { name: 'Proposal details' })
  await expect(inline).toContainText('Copy Cases into Units. Multiply Units by 12.')
  await expect(inline).not.toContainText('value=null')
  expect((await inline.innerText()).match(/Multiply Units by 12/g)).toHaveLength(1)
  await expect(inline).toContainText('Receiving checks')
  await expect(inline).toHaveCSS('white-space', 'pre-wrap')
  await expect(card.getByLabel('Proposed changes')).toHaveCount(0)
  await expect(consent).toBeInViewport()
  await page.screenshot({ path: test.info().outputPath('05-assistant-review.png') })
  await card.getByRole('button', { name: 'Hide details' }).click()
  await expect(inline).toHaveCount(0)
  await expect(card).not.toContainText('Multiply Units')
  await expect(card.getByLabel('Proposed changes')).toHaveCount(0)

  // Summary-only clients use this standard process to inspect the exact pending action.
  const reference = (await card.innerText()).match(/Review [a-f0-9]{8}/)?.[0]
  expect(reference).toBeTruthy()
  // Use fresh browser contexts for the same owner, first after losing Studio
  // access, then with permission restored. Neither context submits a decision.
  for (const session of ['alice-revoked', 'alice']) {
    const browser = page.context().browser()!
    const url = new URL(page.url()).origin
    const context = await browser.newContext({ baseURL: url, viewport: { width: 1420, height: 908 } })
    try {
      await context.addCookies([{ name: 'sessionId', value: session, url }])
      const viewer = await context.newPage()
      const decisions: string[] = []
      viewer.on('request', request => {
        if (request.method() === 'POST' && /\/assistant\/actions\/\d+\/(confirm|reject)$/.test(request.url())) {
          decisions.push(request.method())
        }
      })
      await viewer.goto('/app/studio')
      await viewer.getByRole('button', { name: /Ask the assistant/ }).click()
      await viewer.getByRole('button', { name: 'Conversation history', exact: true }).click()
      await viewer.locator('[data-qqq-id="assistant-conversation"]').first().click()
      const summary = viewer.locator('[data-qqq-id="assistant-pending-action"]').filter({ hasText: reference! })
      await expect(summary).toBeVisible()
      const approve = summary.getByRole('button', { name: 'Save draft' })
      if (session === 'alice-revoked') await expect(approve).toBeDisabled()
      else await expect(approve).toBeEnabled()
      await expect(summary.getByRole('button', { name: 'Cancel' })).toBeEnabled()
      await expect(summary).not.toContainText('Multiply Units')
      await expect(summary.getByLabel('Proposed changes')).toHaveCount(0)
      const opening = viewer.waitForResponse(response => response.request().method() === 'GET'
        && /\/qqq\/v1\/assistant\/actions\/\d+$/.test(new URL(response.url()).pathname))
      await summary.getByRole('button', { name: 'Review details' }).click()
      const response = await opening
      expect(response.status()).toBe(200)
      expect(response.headers()['cache-control']).toContain('no-store')
      const detail = await response.json()
      expect(detail.status).toBe('PENDING')
      expect(detail.summary).toContain(reference!)
      if (session === 'alice-revoked') {
        expect(detail.changes).toBeUndefined()
        await expect(approve).toBeDisabled()
        await expect(summary).toContainText('Details unavailable')
        await expect(summary).not.toContainText('Multiply Units')
      } else {
        expect(detail.changes[0].value).toContain('Multiply Units by 12')
        await expect(approve).toBeEnabled()
        await expect(summary.getByRole('region', { name: 'Proposal details' })).toContainText('Multiply Units by 12')
      }
      await summary.screenshot({ path: test.info().outputPath(`reopened-${session}.png`) })
      await summary.getByRole('button', { name: 'Hide details' }).click()
      await expect(summary).not.toContainText('Multiply Units')
      expect(decisions).toEqual([])
    } finally {
      await context.close()
    }
  }

  const review = await page.context().newPage()
  await review.goto('/app/studioReviewProposal')
  await review.getByRole('combobox', { name: 'Pending proposal' }).click()
  const choice = review.getByRole('option', { name: new RegExp(reference!) })
  await expect(choice).toContainText('Receiving checks')
  await expect(choice).toBeInViewport({ ratio: 0.99 })
  await review.screenshot({ path: test.info().outputPath('07-review-picker.png') })
  await choice.click()
  await review.getByRole('button', { name: 'Submit' }).click()
  const details = review.locator('[data-qqq-id="process-view-value-overview"]')
  await expect(details).toContainText(reference!)
  await expect(details).toContainText('one-to-many')
  await expect(details).toContainText('Multiply Units by 12')
  await expect(details.locator('span').first()).toHaveCSS('white-space', 'pre-wrap')
  await expect(review.getByRole('main').getByRole('button', { name: /publish/i })).toHaveCount(0)
  await review.screenshot({ path: test.info().outputPath('08-review-summary.png'), fullPage: true })
  await review.close()
  await expect(consent).toBeEnabled()
  await consent.click()
  const status = page.locator('[data-qqq-id="assistant-pending-action-status"]').last()
  await expect(status).toHaveText(/^Draft saved · Saved draft revision 1/)
  await composer.fill('Propose publishing warehouse revision 1.')
  await composer.press('Enter')
  await expect(consent).toHaveText('Publish')
  await consent.click()
  await expect(status).toHaveText(/^Published · /)
  await page.goto('/app/studio')
  const row = designRow(page, 'Receiving checks')
  await expect(row).toContainText('Live')
  await expect(row.getByText('3', { exact: true })).toBeVisible()
  await expect(row.getByText('2', { exact: true }).first()).toBeVisible()
})

test('a builder hands one shared revision to a separate publisher', async ({ context, page, browser, baseURL }) => {
  test.setTimeout(150_000)
  await context.addCookies([{ name: 'sessionId', value: 'second-builder', url: baseURL! }])
  const { click, select } = standardForms(page)
  await draft(page, 'Inspections', [{ name: 'Location', searchable: true }])
  await page.goto('/app/studioChangeAccess')
  await select('App and access', /Read Inspections/)
  await page.getByRole('textbox', { name: /User, group or role ID/ }).fill('bob')
  await page.getByRole('checkbox', { name: /Also allow editing/ }).check()
  const reviewWithoutPublishing = async (change: string) => {
    await click('Next')
    const summary = page.locator('[data-qqq-id="process-view-value-overview"]')
    await expect(summary).toContainText('Shared publishing permission required')
    await expect(summary).toContainText(change)
    await expect(page.getByRole('button', { name: 'Next', exact: true })).toHaveCount(0)
    await expect(page.getByRole('checkbox', { name: /Publish this revision/ })).toHaveCount(0)
    await click('Return')
  }
  await reviewWithoutPublishing('USER bob')
  await page.goto('/app/studioRequestPublication')
  await page.getByRole('combobox', { name: 'Saved revision' }).click()
  await page.getByRole('option', { name: /Inspections.*revision 2/ }).click()
  await page.getByRole('textbox', { name: /Publisher.s user ID/ }).fill('publisher')
  await click('Next')
  const overview = page.locator('[data-qqq-id="process-view-value-overview"]')
  await expect(overview).toContainText('Send this revision to publisher')
  await expect(overview).toContainText('USER bob')
  await page.screenshot({ path: test.info().outputPath('09-request-publication.png') })
  await click('Next')
  await page.getByRole('checkbox', { name: /Confirm this change/ }).check()
  await click('Submit')
  await expect(page.getByText(/Request sent. The live app is unchanged/)).toBeVisible()

  const other = await browser.newContext({ baseURL })
  try {
    await other.addCookies([{ name: 'sessionId', value: 'publisher', url: baseURL! }])
    const reviewer = await other.newPage()
    await reviewer.goto('/app/studio')
    await expect(reviewer.getByText('No records found')).toBeVisible()
    await expect(create(reviewer)).toHaveCount(0)
    await reviewer.getByRole('button', { name: 'Actions', exact: true }).click()
    await reviewer.getByRole('menuitem', { name: 'Review publication' }).click()
    await reviewer.getByRole('combobox', { name: 'Publication request' }).click()
    await reviewer.getByRole('option', { name: /Inspections.*second-builder/ }).click()
    await reviewer.getByRole('button', { name: 'Next', exact: true }).click()
    const details = reviewer.locator('[data-qqq-id="process-view-value-overview"]')
    await expect(details).toContainText('Requested by second-builder')
    await expect(details).toContainText('USER bob')
    await reviewer.getByRole('button', { name: 'Next', exact: true }).click()
    await reviewer.getByRole('combobox', { name: 'Decision' }).click()
    await expect(reviewer.getByRole('option', { name: 'Leave pending' })).toBeVisible()
    await reviewer.screenshot({ path: test.info().outputPath('10-publisher-decision.png') })
    await reviewer.getByRole('option', { name: 'Publish this revision' }).click()
    await reviewer.getByRole('button', { name: 'Submit', exact: true }).click()
    await expect(reviewer.getByText('Published revision 2.')).toBeVisible()
    await reviewer.goto('/app/studio')
    await expect(reviewer.getByText('No records found')).toBeVisible()
    await expect(create(reviewer)).toHaveCount(0)
    await expect(reviewer.getByRole('link', { name: 'Inspections', exact: true })).toHaveCount(0)
  } finally {
    await other.close()
  }
  await page.goto('/app/studio')
  await expect(designRow(page, 'Inspections')).toContainText('Live')
  await expect(designRow(page, 'Inspections').getByText('2', { exact: true }).first()).toBeVisible()

  await page.goto('/app/studioRemoveAccess')
  await select('Permission to remove', /Stop editing records.*USER bob.*Inspections.*revision 2/)
  await reviewWithoutPublishing('Revoke USER bob')
  await page.goto('/app/studio')
  await expect(designRow(page, 'Inspections')).toContainText('Live with draft changes')
})

test('build a process with the stock step forms and inspect its records', async ({ page }) => {
  test.setTimeout(150_000)
  const { select, retain } = standardForms(page)
  await draft(page, 'Stock counts', [{ name: 'Reference', searchable: true }])
  for (const field of ['Cases', 'Units', 'Pack size']) await addColumn(page, 'Stock counts', field, /^Whole number$/)
  await page.goto('/app/studioNewProcess')
  await select('Record to create or update', /^Update Units on selected record · Stock counts$/)
  await page.getByRole('textbox', { name: 'Process name' }).fill('Calculate units')
  await retain('Ask for Units')

  await page.goto('/app/studioEditStep')
  await select('Process and step', /Calculate units.*Ask for Units/)
  await select('Change', /Replace this step/)
  await select('Operation', /Copy from a column/)
  await select('Destination column', /^Units · Stock counts$/)
  await select('Source column for copy', /^Cases · Stock counts$/)
  await page.screenshot({ path: test.info().outputPath('11-edit-step.png') })
  await retain('Copy Cases into Units')

  await page.goto('/app/studioEditStep')
  await select('Process and step', /Calculate units.*End of process/)
  await select('Operation', /Multiply by a number or column/)
  await select('Destination column', /^Units · Stock counts$/)
  await select('Source column for copy', /^Pack size · Stock counts$/)
  await apply(page, 'Multiply Units by column Pack size', true)
  await page.goto('/app/studioStep')
  await expect(page.getByRole('main')).toContainText('MULTIPLY', { timeout: 45_000 })
  await page.screenshot({ path: test.info().outputPath('12-process-steps.png') })
})

test('link an existing appointment and make a check code unique per appointment', async ({ page }) => {
  test.setTimeout(150_000)
  const { select, retain } = standardForms(page)
  await draft(page, 'Dock checks', [{ name: 'Code' }])
  await page.goto('/app/studioAddLink')
  await select('Table receiving the new column', /^Dock checks · Dock checks$/)
  await select('Link to records in', /^Appointments · Existing table/)
  await page.getByRole('textbox', { name: 'Link column name' }).fill('Appointment')
  const requiredLink = page.getByRole('checkbox', { name: /Require a linked record/ })
  await requiredLink.check()
  await page.getByRole('textbox', { name: /Create action on the linked table/ }).fill('Record check')
  await expect(requiredLink).toBeChecked()
  await expect(page.getByRole('checkbox', { name: /Allow only one row/ })).not.toBeChecked()
  await page.screenshot({ path: test.info().outputPath('14-link-records.png'), animations: 'disabled' })
  await retain('appointment — one-to-many — ')

  await page.goto('/app/studioEditColumn')
  await select(/^Column\b/, /^Code · Dock checks/)
  await page.getByRole('textbox', { name: /New column label/ }).fill('Check code')
  await select('Searchable', /^Yes$/)
  await select('Add an index', /Unique across the table/)
  await select('Second column for this index', /^Appointment · Dock checks/)
  await page.screenshot({ path: test.info().outputPath('15-edit-column.png'), animations: 'disabled' })
  await retain('Unique index · column1, link1')

  await page.goto('/app/studioIndexField')
  await expect(page.getByRole('main')).toContainText('link1', { timeout: 45_000 })
})

test('add a second table to the same app and link existing records', async ({ page }) => {
  test.setTimeout(120_000)
  await draft(page, 'Routes', [{ name: 'Route code', required: true, searchable: true }])
  await page.goto('/app/studio')
  const routes = designRow(page, 'Routes')
  const key = (await routes.innerText()).match(/app[a-f0-9]{16}/)?.[0]
  expect(key).toBeTruthy()
  const { click, select } = standardForms(page)
  await click('Actions')
  await page.getByRole('menuitem', { name: 'Add a table to an app' }).click()
  await select(/^App\b/, /^Routes · revision 1$/)
  await fillTable(page, 'Depots', [
    { name: 'Depot code', required: true, searchable: true, index: /^Unique across the table$/ },
    { name: 'Opening date', type: /^Date$/ },
  ])
  await page.screenshot({ path: test.info().outputPath('17-add-table.png'), animations: 'disabled' })
  await apply(page, 'Unique index · column1', true)
  await page.goto('/app/studio')
  await expect(routes).toContainText('Live')
  await expect(designRow(page, 'Depots')).toHaveCount(0)
  await page.goto('/app/studio_' + key + '_table1')
  await create(page).click()
  await page.getByRole('textbox', { name: 'Depot code' }).fill('DP-14')
  await click('Save')
  await expect(page.getByText('DP-14', { exact: true }).first()).toBeVisible()
  await page.goto('/app/studioAddLink')
  await select('Table receiving the new column', /^Routes · Routes$/)
  await select('Link to records in', /^Depots · Routes$/)
  await page.getByRole('textbox', { name: 'Link column name' }).fill('Home depot')
  await apply(page, 'one-to-many', true)
  await page.goto('/app/studio_' + key + '_records')
  await create(page).click()
  await page.getByRole('textbox', { name: 'Route code' }).fill('R-417')
  await select(/Home depot/, /DP-14/)
  await click('Save')
  await expect(page.getByText('R-417', { exact: true }).first()).toBeVisible()
  await page.reload()
  await expect(page.getByText('DP-14', { exact: true }).first()).toBeVisible()
  await expect(page.getByRole('main')).not.toContainText('Other Fields')
  await expect(page.getByRole('main')).toContainText('R-417')
  await page.screenshot({ path: test.info().outputPath('18-route-record.png'), animations: 'disabled' })
})

test('order index columns, review uniqueness and remove the index with QQQ forms', async ({ page }) => {
  test.setTimeout(120_000)
  await draft(page, 'Storage locations', [
    { name: 'Lot', required: true },
    { name: 'Depot', required: true },
    { name: 'Bin', required: true },
  ])
  const { click, select } = standardForms(page)
  await page.goto('/app/studio')
  await click('Actions')
  await page.getByRole('menuitem', { name: 'Add an index', exact: true }).click()
  await select(/^Table\b/, /^Storage locations$/)
  await select(/^Column\b/, /^Depot · Storage locations$/)
  await select(/^Table\b/, /^Routes$/)
  await expect(page.getByText(/Column was cleared because it doesn't match the selected Table/)).toBeVisible()
  await expect(page.getByText('Depot · Storage locations', { exact: true })).toHaveCount(0)
  await select(/^Table\b/, /^Storage locations$/)
  await page.getByRole('checkbox', { name: /Require a unique combination/ }).check()
  for (const [position, column] of ['Depot', 'Bin', 'Lot'].entries()) {
    if (position > 0) await click('Add new')
    const row = page.locator('[data-qqq-id="row-builder-row-studioIndexColumns-' + position + '"]')
    await row.getByRole('combobox', { name: /Column/ }).click()
    const choice = page.getByRole('option', { name: column + ' · Storage locations', exact: true })
    await expect(choice).toBeVisible()
    await expect(page.getByRole('option')).toHaveCount(3)
    await choice.click()
  }
  await expect(page.getByText('Column is required', { exact: true })).toHaveCount(0)
  await expect(page.locator('[data-qqq-id="widget-rowBuilder-studioIndexColumns"] [aria-invalid="true"]')).toHaveCount(0)
  await page.screenshot({ path: test.info().outputPath('20-index-columns.png'), animations: 'disabled' })
  await apply(page, 'Add unique index on Storage locations (Depot, Bin, Lot)', true)

  await page.goto('/app/studioChangeIndex')
  await select(/^Index\b/, /^Depot, Bin, Lot · unique · Storage locations$/)
  await select(/^Change\b/, 'Allow duplicate values')
  await page.screenshot({ path: test.info().outputPath('21-change-index.png'), animations: 'disabled' })
  await apply(page, 'Remove uniqueness on Storage locations (Depot, Bin, Lot)', true)

  await page.goto('/app/studioChangeIndex')
  await select(/^Index\b/, /^Depot, Bin, Lot · non-unique · Storage locations$/)
  await select(/^Change\b/, 'Remove this index')
  await apply(page, 'Remove index on Storage locations (Depot, Bin, Lot)')
})

test('publish and withdraw one read API field using the standard column editor', async ({ page }) => {
  test.setTimeout(120_000)
  const { select } = standardForms(page)
  await draft(page, 'Arrivals', [{ name: 'Tracking number' }, { name: 'Driver notes' }])
  await page.goto('/app/studioEditColumn')
  await select(/^Column\b/, /^Tracking number · Arrivals/)
  await select('Include in read API (shipping v1)', /^Yes$/)
  await page.screenshot({ path: test.info().outputPath('22-read-api.png'), animations: 'disabled' })
  await apply(page, 'Read API · column1', true)

  await page.goto('/app/studioEditColumn')
  await select(/^Column\b/, /^Tracking number · Arrivals .*read API$/)
  await select('Include in read API (shipping v1)', /^No$/)
  await apply(page, 'Disable read API for Arrivals', true)
})

test('rename a table through the stock form without changing the record URL', async ({ page }) => {
  test.setTimeout(150_000)
  const { click, select } = standardForms(page)
  await draft(page, 'Bay routing', [{ name: 'Route code', required: true }])
  await page.goto('/app/studio')
  const key = (await designRow(page, 'Bay routing').innerText()).match(/app[a-f0-9]{16}/)?.[0]
  expect(key).toBeTruthy()
  const table = '/app/studio_' + key + '_records'
  await page.goto(table)
  await create(page).click()
  await page.getByRole('textbox', { name: 'Route code' }).fill('DOCK-77')
  await click('Save')
  await expect(page.getByText('DOCK-77', { exact: true }).first()).toBeVisible()
  await page.goto(table + '/1')
  await expect(page.getByText('DOCK-77', { exact: true }).first()).toBeVisible()
  await page.goto('/app/studio')
  await click('Actions')
  await page.getByRole('menuitem', { name: 'Change a display name' }).click()
  await select('App, table or process', /^Bay routing · Table/)
  await page.getByRole('textbox', { name: 'New display name' }).fill('Inbound routes')
  await page.screenshot({ path: test.info().outputPath('22-change-label.png'), animations: 'disabled' })
  await click('Next')
  await expect(page.locator('[data-qqq-id="process-view-value-overview"]')).toContainText('Rename Bay routing to Inbound routes')
  await page.screenshot({ path: test.info().outputPath('23-label-review.png'), animations: 'disabled' })
  await click('Next')
  const approval = page.getByRole('checkbox', { name: /Publish this revision/ })
  await expect(approval).not.toBeChecked()
  await approval.check()
  await click('Submit')
  await expect(page.getByText('Revision 2 published.')).toBeVisible()
  await page.goto(table)
  await expect(page.getByText('Inbound routes', { exact: true }).first()).toBeVisible()
  await expect(page.getByText('DOCK-77', { exact: true }).first()).toBeVisible()
  await page.screenshot({ path: test.info().outputPath('24-renamed-table.png'), animations: 'disabled' })
  await page.goto(table + '/1')
  await expect(page.getByText('DOCK-77', { exact: true }).first()).toBeVisible()
})

test('open the record created by an inspection process without submitting twice', async ({ page }) => {
  const definition = {
    name: 'dockcheck',
    label: 'Inspection lab',
    tables: [{
      name: 'inspection',
      label: 'Incoming checks',
      fields: [
        { name: 'reference', label: 'Reference', type: 'STRING', required: true },
        { name: 'passed', label: 'Passed', type: 'BOOLEAN', defaultValue: 'false' },
        { name: 'reason', label: 'Reason', type: 'STRING', requiredWhen: { field: 'passed', equalsValue: 'false' } },
      ],
    }],
    processes: [{
      name: 'inspect',
      label: 'Check a seal',
      table: 'inspection',
      mode: 'INSERT',
      steps: [{ op: 'INPUT', field: 'reference' }, { op: 'INPUT', field: 'reason' }],
    }],
  }
  const workspace = async (data: object) => {
    const response = await page.request.post('/qqq/v1/qbit/studio/workspace', { data })
    expect(response.status()).toBe(200)
    return response.json()
  }
  const preview = await workspace({ action: 'preview', definition, revision: 0 })
  expect(preview.plan.shared).toBe(false)
  const saved = await workspace({ action: 'save', definition, revision: 0 })
  expect(saved.draft.revision).toBe(1)
  const plan = await workspace({ action: 'plan', app: definition.name, revision: saved.draft.revision })
  expect(plan.plan.changes).toEqual(preview.plan.changes)
  expect(plan.plan.shared).toBe(false)
  const result = await workspace({ action: 'publish', app: definition.name, digest: plan.plan.digest, request: randomUUID() })
  expect(result.release.revision).toBe(1)

  const submitted: string[] = []
  page.on('request', request => {
    const { pathname } = new URL(request.url())
    if (request.method() === 'POST' && pathname.includes('/processes/studio_dockcheck_inspect/')) {
      submitted.push(pathname.slice(pathname.lastIndexOf('/') + 1))
    }
  })
  await page.goto('/app/studio_dockcheck_inspect')
  await page.getByRole('textbox', { name: /Reference/ }).fill('IN-402')
  await page.getByRole('textbox', { name: /Reason/ }).fill('Seal split on arrival')
  await page.getByRole('button', { name: /^(Next|Submit)$/ }).click()
  await expect(page.getByText('Saved one record.', { exact: true })).toBeVisible()
  const link = page.getByRole('link', { name: 'Open record #1 in Incoming checks' })
  await expect(link).toHaveAttribute('href', '/app/studio_dockcheck_inspection/1')
  await link.click()
  await expect(page).toHaveURL(/\/app\/studio_dockcheck_inspection\/1$/)
  await expect(page.getByRole('main')).toContainText('IN-402')
  await expect(page.getByRole('main')).toContainText('Seal split on arrival')
  expect(submitted).toEqual(['init', 'details'])
})
