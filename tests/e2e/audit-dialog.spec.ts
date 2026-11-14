/*
 * Copyright 2026 QRun.IO, Inc.
 * Licensed under the Apache License, Version 2.0 (the "License");
 * you may not use this file except in compliance with the License.
 * You may obtain a copy of the License at https://www.apache.org/licenses/LICENSE-2.0
 */

// The record audit dialog with a 64 character record identifier: every control stays inside the
// dialog's card at phone to desktop widths in both themes, an empty history is one block, and
// opening and re-sorting ask the server once.
import AxeBuilder from '@axe-core/playwright'
import { expect, test, type Page } from '@playwright/test'
import { METADATA, setupApiMocks } from './api-mocks'

const LONG_ID = 'a3f9c2e17b5d4086a3f9c2e17b5d4086a3f9c2e17b5d4086a3f9c2e17b5d4086'
const DIALOG = '[data-qqq-id="audit-history-dialog"]'
const CONTROLS = ['button-audit-copy-record', 'button-audit-sort-ascending', 'button-audit-sort-descending', 'button-close-audit-history']

const audit = (id: number, day: number, detail: number) => ({
  tableName: 'audit',
  values: {
    id, recordId: 1, message: 'Record was Edited', timestamp: `2026-01-${String(day).padStart(2, '0')}T10:00:00Z`, auditUserId: 3,
    'auditDetail.id': detail, 'auditDetail.fieldName': 'email', 'auditDetail.message': `Changed Email from "a${detail}@example.com" to "b${detail}@example.com"`,
  },
  displayValues: { auditUserId: 'Alice (sample)', auditTableId: 'People' },
})

/**
 * Serves the record with a long label and the audit process with the given rows.
 *
 * @param page - The page.
 * @param audits - Rows the process answers with (newest first).
 * @returns The audit requests made so far.
 */
async function mockAudits(page: Page, audits: unknown[]) {
  await setupApiMocks(page)
  const auditProcess = { ...METADATA.processes.importData, name: 'GetAuditsForRecord', label: 'Audits', isHidden: true, frontendSteps: [] }
  await page.route((url) => url.pathname === '/qqq/v1/metaData', (route) =>
    route.fulfill({ json: { ...METADATA, processes: { ...METADATA.processes, GetAuditsForRecord: auditProcess } } })
  )
  await page.route(/\/qqq\/v1\/table\/person\/1(\?|$)/, async (route) => {
    if (route.request().method() !== 'GET') return route.fallback()
    const response = await route.fetch().catch(() => null)
    const body = response ? await response.json().catch(() => null) : null
    const record = body?.record ?? { tableName: 'person', values: { id: 1 } }
    return route.fulfill({ json: { record: { ...record, recordLabel: LONG_ID } } })
  })
  const requests: Record<string, unknown>[] = []
  await page.route('**/qqq/v1/processes/GetAuditsForRecord/init**', (route) => {
    const values = /name="values"\r?\n\r?\n([^\r\n]+)/.exec(route.request().postData() ?? '')?.[1]
    const stepTimeoutMillis = /name="stepTimeoutMillis"\r?\n\r?\n([^\r\n]+)/.exec(route.request().postData() ?? '')?.[1]
    const sent = { ...(values ? JSON.parse(values) : {}), stepTimeoutMillis }
    requests.push(sent)
    return route.fulfill({ json: { type: 'COMPLETE', values: { audits: sent.isSortAscending ? [...audits].reverse() : audits } } })
  })
  return requests
}

/**
 * Whether every box lies inside the outer one.
 *
 * @param page - The page.
 * @returns Names of the controls that leave the dialog's card.
 */
async function controlsOutside(page: Page): Promise<string[]> {
  const card = (await page.locator(DIALOG).boundingBox())!
  const outside: string[] = []
  for (const id of [...CONTROLS, 'audit-history-title', 'audit-history-status']) {
    const box = (await page.locator(`${DIALOG} [data-qqq-id="${id}"]`).boundingBox())!
    const inside = box.x >= card.x - 0.5 && box.y >= card.y - 0.5 && box.x + box.width <= card.x + card.width + 0.5 && box.y + box.height <= card.y + card.height + 0.5
    if (!inside) outside.push(id)
  }
  return outside
}

for (const width of [320, 390, 768, 1440])
  test(`audit dialog keeps a 64 character identifier and its controls inside the card at ${width}px, light and dark`, async ({ page }) => {
    await page.setViewportSize({ width, height: 800 })
    await mockAudits(page, [])
    await page.goto('/app/person/1')
    await page.locator('[data-qqq-id="button-audit"]').click()
    const dialog = page.locator(DIALOG)
    await expect(dialog).toBeVisible()
    await expect(dialog.getByRole('heading', { level: 2 })).toHaveAttribute('title', `Audit for People: ${LONG_ID}`)
    const status = dialog.locator('[data-qqq-id="audit-history-status"]')
    await expect(status).toHaveText('No audits were found for this record.')

    for (const dark of [false, true]) {
      await page.evaluate((value) => document.documentElement.classList.toggle('dark', value), dark)
      expect(await controlsOutside(page)).toEqual([])
      expect(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth)).toBe(true)
      // the dialog does not scroll sideways, and its heading is not wider than the card
      expect(await dialog.evaluate((element) => element.scrollWidth <= element.clientWidth)).toBe(true)

      // The empty state is one block: the icon sits inside the status, above its sentence, and
      // nothing follows it in the card
      const icon = (await status.locator('svg').boundingBox())!
      const block = (await status.boundingBox())!
      expect(icon.y).toBeGreaterThanOrEqual(block.y)
      expect(icon.y + icon.height).toBeLessThanOrEqual(block.y + block.height)
      expect(icon.height).toBeLessThanOrEqual(28)
      expect(await dialog.evaluate((element) => element.lastElementChild?.getAttribute('data-qqq-id'))).toBe('audit-history-status')
      expect(await dialog.locator('svg').count()).toBe(CONTROLS.length + 1)

      expect((await new AxeBuilder({ page }).include(DIALOG).withTags(['wcag2a', 'wcag2aa', 'wcag21aa']).analyze()).violations).toEqual([])
    }
  })

test('audit dialog asks the server once to open and not again to re-sort a complete history', async ({ page }) => {
  const rows = [audit(3, 5, 31), audit(3, 5, 32), audit(2, 4, 21), audit(1, 3, 11)]
  const requests = await mockAudits(page, rows)
  await page.goto('/app/person/1')
  await page.locator('[data-qqq-id="button-audit"]').click()
  const dialog = page.locator(DIALOG)
  await expect(dialog.locator('[data-qqq-id="audit-history-status"]')).toHaveText('Showing all 3 audits for this record')
  const order = () => dialog.locator('[data-qqq-id^="audit-entry-"][data-qqq-id$="1"], [data-qqq-id^="audit-entry-"][data-qqq-id$="2"], [data-qqq-id^="audit-entry-"][data-qqq-id$="3"]')
    .evaluateAll((entries) => entries.map((entry) => entry.getAttribute('data-qqq-id')).filter((id) => /^audit-entry-\d+$/.test(id ?? '')))
  expect(await order()).toEqual(['audit-entry-3', 'audit-entry-2', 'audit-entry-1'])
  expect(requests).toHaveLength(1)
  expect(requests[0]).toMatchObject({ tableName: 'person', recordId: '1', isSortAscending: false, limit: 1000 })
  expect(Number(requests[0].stepTimeoutMillis)).toBeGreaterThan(3000)

  await dialog.getByRole('button', { name: 'Sort by time ascending (oldest to newest)' }).click()
  await expect.poll(order).toEqual(['audit-entry-1', 'audit-entry-2', 'audit-entry-3'])
  await dialog.getByRole('button', { name: 'Sort by time descending (newest to oldest)' }).click()
  await expect.poll(order).toEqual(['audit-entry-3', 'audit-entry-2', 'audit-entry-1'])
  await page.waitForTimeout(300)
  expect(requests).toHaveLength(1)
  expect(await controlsOutside(page)).toEqual([])
})
