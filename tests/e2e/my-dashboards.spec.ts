/*
 * Copyright 2026 QRun.IO, Inc.
 * Licensed under the Apache License, Version 2.0 (the "License");
 * you may not use this file except in compliance with the License.
 * You may obtain a copy of the License at https://www.apache.org/licenses/LICENSE-2.0
 */

import { readFileSync } from 'node:fs'
import { expect, test, type Page } from '@playwright/test'
import { checkA11y } from './a11y-helpers'
import { METADATA, setupApiMocks } from './api-mocks'

const workspace = '[data-qqq-id="my-dashboards"]'
const endpoint = '**/qqq/v1/qbit/dashboards/workspace'
const trace = process.env.QQQ_DASHBOARDS_TRACE

type Exchange = {
  actor: string
  request: { action: string; state: string; values: Record<string, string> }
  response: unknown
  status: number
}

test('an exception row opens its order and returns to the same dashboard or matching records', async ({ page }) => {
  const id = process.env.QQQ_DASHBOARD_EXCEPTIONS_ID
  test.skip(!id, 'Requires the local Order exceptions API mapped to orders with test order 10001.')
  await page.goto('/my-dashboards/?id=' + encodeURIComponent(id!))
  const order = page.getByRole('link', { name: '10001', exact: true }).first()
  await expect(order).toHaveAttribute('href', /\/app\/orders\/10001\/?\?from=/)
  await page.getByRole('row').filter({ has: order }).getByText('Payment review').click()
  await expect(page).toHaveURL(/\/app\/orders\/10001\/?\?from=/)
  await page.getByRole('link', { name: 'Back to Weekly dispatch' }).click()
  await expect(order).toBeVisible()
  await page.getByText('View rows', { exact: true }).first().click()
  await expect(page.getByRole('heading', { name: 'Matching records' })).toBeVisible()
  await order.press('Enter')
  await page.getByRole('link', { name: 'Back to Matching records' }).click()
  await expect(page.getByRole('heading', { name: 'Matching records' })).toBeVisible()
  await expect(order).toBeVisible()
})

test('the local QBit example uses the native library and returns from records to the applied selection', async ({
  page,
}) => {
  const id = process.env.QQQ_DASHBOARD_DEMO_ID
  test.skip(!id, 'Set QQQ_DASHBOARD_DEMO_ID for the disposable Regional dispatch host.')
  await page.goto('/my-dashboards/')
  await expect(page).toHaveURL(/\/app\/myDashboard\/?(?:\?|$)/)
  await expect(page.getByText('Regional dispatch', { exact: true }).first()).toBeVisible()
  await page.locator(`a[href*="my-dashboards?id=${id}"]`).first().click()
  await expect(page).toHaveURL(new RegExp('my-dashboards/?\\?id=' + id))
  const region = page.getByRole('combobox', { name: 'Region' })
  await expect(region.locator('option')).toHaveText(['All', 'East', 'West'])
  await region.selectOption('West')
  await page.getByRole('button', { name: 'Apply filters' }).click()
  await expect(page.getByText('Region filter does not apply')).toHaveCount(2)
  await page
    .getByRole('link', { name: /2,?002/ })
    .first()
    .click()
  const rows = page.locator('[data-qqq-id^="grid-row-"]')
  await expect(rows).toHaveCount(24)
  await rows.first().getByText('West', { exact: true }).click()
  await page.getByRole('link', { name: 'Back to Shipments' }).click()
  await page.getByRole('link', { name: 'Back to Regional dispatch' }).click()
  await expect(region).toHaveValue('West')
  const service = page.getByRole('combobox', { name: 'Service' })
  await service.selectOption('Express')
  await page.getByRole('button', { name: 'Apply filters' }).click()
  await expect(page).toHaveURL(/scope=West&scope2=Express/)
  await page.reload()
  await page.getByRole('link', { name: /863/ }).first().click()
  await expect(rows).toHaveCount(12)
  await rows.first().getByText('West', { exact: true }).click()
  await page.getByRole('link', { name: 'Back to Shipments' }).click()
  await page.getByRole('link', { name: 'Back to Regional dispatch' }).click()
  await expect(region).toHaveValue('West')
  await expect(service).toHaveValue('Express')
  await page.getByRole('button', { name: 'Clear all', exact: true }).click()
  await expect(service).toHaveValue('')
  await expect(region).toHaveValue('')
  await expect(page.getByRole('link', { name: /4,?340/ }).first()).toBeVisible()
})

test('large shipment history retains all controls through native paging and record links', async ({
  page,
}) => {
  const id = process.env.QQQ_DASHBOARD_LARGE_ID
  test.skip(!id, 'Set QQQ_DASHBOARD_LARGE_ID for the 1,205-week Shipment history example.')
  await page.goto('/my-dashboards/?id=' + id + '&scope=West&scope2=Express')
  const region = page.getByRole('combobox', { name: 'Region' })
  const service = page.getByRole('combobox', { name: 'Service' })
  const week = page.getByLabel('Week', { exact: true })
  await expect(region).toHaveValue('West')
  await expect(service).toHaveValue('Express')
  await page
    .getByRole('link', { name: /1,?205/ })
    .first()
    .click()
  await page.getByRole('button', { name: 'Last page' }).click()
  const rows = page.locator('[data-qqq-id^="grid-row-"]')
  await expect(rows).toHaveCount(5)
  await rows.last().getByText('W1205', { exact: true }).click()
  await page.getByRole('link', { name: 'Back to Shipments' }).click()
  await expect(rows).toHaveCount(5)
  await page.getByRole('link', { name: 'Back to Shipment history' }).click()
  await expect(region).toHaveValue('West')
  await expect(service).toHaveValue('Express')
  await week.fill('W01')
  await page.getByRole('button', { name: 'Apply filters' }).click()
  await expect(page).toHaveURL(/scope=West&scope2=Express&scope3=W01/)
  await page.reload()
  await expect(week).toHaveValue('W01')
  await page.getByRole('link', { name: /^1$/ }).first().click()
  await expect(rows).toHaveCount(1)
})

test('no personal dashboard navigation or API call without the extension', async ({ page }) => {
  await setupApiMocks(page)
  const calls: string[] = []
  await page.route(endpoint, (route) => {
    calls.push(route.request().method())
    return route.abort()
  })
  await page.goto('/my-dashboards/')
  await expect(page.locator(workspace).getByRole('alert')).toContainText('unavailable')
  await expect(page.locator('[data-qqq-id="sidebar-item-dashboards"]')).toHaveCount(0)
  expect(calls).toEqual([])
})

async function enableDashboards(page: Page) {
  await setupApiMocks(page)
  await page.route('**/qqq/v1/version', (route) =>
    route.fulfill({
      json: {
        apiVersion: '1.4.0',
        features: [],
        extensions: [{ name: 'dashboards', version: '1.0.0', pathPrefix: '/qbit/dashboards' }],
      },
    })
  )
}

for (const dark of [false, true]) {
  test(`two-category bar chart has readable values and themed hover in ${dark ? 'dark' : 'light'} mode`, async ({
    page,
  }) => {
    await enableDashboards(page)
    await page.addInitScript((value) => localStorage.setItem('qqq-dark-mode', value), String(dark))
    await page.setViewportSize({ width: dark ? 1600 : 390, height: 850 })
    await page.route(endpoint, (route) =>
      route.fulfill({
        json: {
          view: 'board',
          dashboardId: 'board',
          title: 'Dispatch',
          subtitle: 'Published 2 · Dispatch',
          state: 'published',
          actions: [{ id: 'refresh', label: 'Refresh' }],
          cards: [
            {
              title: 'Orders',
              subtitle: 'Orders',
              kind: 'bar',
              width: 6,
              columns: ['site', 'COUNT'],
              rows: [
                ['A', '1'],
                ['B', '2'],
              ],
              drill: { tableName: 'orders', rowField: 'site', filter: { criteria: [] } },
              actions: [{ id: 'detail:orders', label: 'View rows' }],
            },
          ],
        },
      })
    )
    await page.goto('/my-dashboards/?id=board')
    const panel = page.locator(workspace)
    await expect(panel.locator('header').first()).toContainText('Published 2')
    await expect(panel).not.toContainText('Published 2 · Dispatch')
    await expect(panel.getByText('By Site')).toBeVisible()
    await expect(panel.getByText(/^As of /)).toHaveCount(0)
    const bars = panel.locator('.recharts-bar-rectangle path')
    await expect(bars).toHaveCount(2)
    await expect(panel.locator('.recharts-label-list text')).toHaveText(['1', '2'])
    await expect(panel.locator('.recharts-yAxis .recharts-cartesian-axis-tick-value')).toHaveText([
      '0',
      '1',
      '2',
    ])
    await bars.first().hover()
    const tip = panel.locator('[data-qqq-id="chart-tooltip"]')
    await expect(tip).toBeVisible()
    await expect(tip).toContainText('Count: 1')
    await expect(panel.locator('.recharts-tooltip-cursor')).toHaveCount(0)
    await expect(tip).toHaveCSS(
      'background-color',
      await panel
        .locator('[data-widget-type="barChart"]')
        .evaluate((el) => getComputedStyle(el).backgroundColor)
    )
    await expect(tip).toHaveCSS(
      'color',
      await panel.getByRole('heading', { level: 1 }).evaluate((el) => getComputedStyle(el).color)
    )
    const href = await panel.getByRole('link', { name: 'B, Count 2' }).getAttribute('href')
    const url = new URL(href!, page.url())
    expect(url.searchParams.get('from')).toBe('/my-dashboards?id=board')
    const filter = JSON.parse(Buffer.from(url.searchParams.get('filter')!, 'base64').toString())
    expect(filter.criteria).toContainEqual({ fieldName: 'site', operator: 'EQUALS', values: ['B'] })
    await checkA11y(page)
  })
}

for (const mode of ['grid', 'card', 'linked cell']) {
  test(`record Back preserves the return link to the scoped dashboard from a ${mode}`, async ({
    page,
  }) => {
    await enableDashboards(page)
    if (mode === 'linked cell') {
      const table = METADATA.tables.person
      const id = {
        ...table.fields.id,
        adornments: [{ type: 'LINK', values: { toRecordFromTable: 'person' } }],
      }
      await page.route('**/qqq/v1/metaData/table/person**', (route) =>
        route.fulfill({ json: { ...table, fields: { ...table.fields, id } } })
      )
    }
    const from = '/my-dashboards?id=board&scope=East'
    const query = new URLSearchParams({ from, fromLabel: 'Regional dispatch', q: 'Alice' })
    await page.goto(`/app/person?${query}`)
    const dashboard = page.getByRole('link', { name: 'Back to Regional dispatch' })
    await expect(dashboard).toHaveAttribute('href', from)
    if (mode === 'card') {
      await page.locator('[data-qqq-id="view-mode-card"]').click()
      await page.locator('[data-qqq-id="record-card-1"]').press('Enter')
    } else if (mode === 'linked cell') {
      await page.locator('[data-qqq-id="grid-cell-link-id"]').filter({ hasText: /^1$/ }).click()
    } else {
      await page.locator('[data-qqq-id^="grid-row-"]').getByText('Alice', { exact: true }).click()
    }
    await page.getByRole('link', { name: 'Back to People' }).click()
    await expect(dashboard).toHaveAttribute('href', from)
    expect(new URL(page.url()).searchParams.get('q')).toBe('Alice')
    await dashboard.click()
    await expect(page).toHaveURL(from)
  })
}

test('a viewer can read a long dashboard name on a phone and loses all card data on revocation', async ({
  page,
}) => {
  await enableDashboards(page)
  await page.setViewportSize({ width: 390, height: 820 })
  await page.addInitScript(() => window.localStorage.setItem('qqq-dark-mode', 'true'))
  const title = 'Shipment_'.repeat(13) + '001'
  await page.route(endpoint, (route) => {
    const { action } = route.request().postDataJSON()
    if (action === 'list')
      return route.fulfill({
        json: {
          title: 'My Dashboards',
          state: 'library',
          actions: [],
          cards: [{ title, kind: 'text', actions: [{ id: 'open:1', label: 'Open' }] }],
        },
      })
    if (action === 'open:1')
      return route.fulfill({
        json: {
          title,
          state: 'publication',
          subtitle: 'Published 1',
          actions: [
            { id: 'refresh', label: 'Refresh' },
            { id: 'copy', label: 'Make a private copy' },
          ],
          cards: [
            { title: 'Restricted result', kind: 'kpi', columns: ['Shipments'], rows: [['2364']] },
          ],
        },
      })
    return route.fulfill({
      status: 404,
      json: { code: 'NOT_FOUND', message: 'Dashboard unavailable.' },
    })
  })
  await page.goto('/my-dashboards/')
  const panel = page.locator(workspace)
  await panel.getByRole('button', { name: 'Open' }).click()
  await expect(panel.getByRole('heading', { level: 1, name: title })).toBeVisible()
  await expect(panel.getByRole('heading', { name: 'Restricted result' })).toBeVisible()
  await panel.getByRole('button', { name: 'Dashboard actions' }).click()
  await expect(page.getByRole('menuitem', { name: 'Make a private copy' })).toBeVisible()
  await expect(page.getByRole('menuitem', { name: /Edit|Publish|Share|Delete/ })).toHaveCount(0)
  await page.keyboard.press('Escape')
  await expect(panel.getByRole('button', { name: /Edit|Publish|Share/ })).toHaveCount(0)
  expect(await panel.evaluate((node) => node.scrollWidth - node.clientWidth)).toBeLessThanOrEqual(1)
  await checkA11y(page)
  await panel.getByRole('button', { name: 'Refresh', exact: true }).click()
  await expect(panel.getByRole('alert')).toContainText('Dashboard unavailable')
  await expect(panel.locator('[data-qqq-id="widget-grid"]')).toHaveCount(0)
  await expect(panel).not.toContainText(title)
  await expect(panel.getByRole('button', { name: 'Make a private copy' })).toHaveCount(0)
})

// Replay the synthetic owner requests generated by the QBit's ClientRoundTripTest.
async function setupDashboards(page: Page, file: string) {
  const exchanges: Exchange[] = JSON.parse(readFileSync(file, 'utf8'))
  const owner = exchanges.filter((entry) => entry.actor === 'owner')
  await enableDashboards(page)
  const calls: Exchange['request'][] = []
  await page.route(endpoint, (route) => {
    const exchange = owner[calls.length]
    calls.push(route.request().postDataJSON())
    return route.fulfill({ status: exchange.status, json: exchange.response })
  })
  return {
    calls,
    expected: owner.slice(0, owner.findIndex((row) => row.request.action === 'publish') + 1),
  }
}

for (const width of [390, 1440]) {
  test(`create, configure, share and publish through My Dashboards at ${width}px`, async ({
    page,
  }) => {
    test.skip(!trace, 'Set QQQ_DASHBOARDS_TRACE to the QBit requests.json file.')
    const { calls, expected } = await setupDashboards(page, trace!)
    await page.setViewportSize({ width, height: 900 })
    await page.goto('/')
    if (width < 1024) await page.locator('[data-qqq-id="button-mobile-menu"]').click()
    await page.getByRole('link', { name: 'My Dashboards' }).click()
    const panel = page.locator(workspace)
    const click = (name: string) => panel.getByRole('button', { name, exact: true }).click()
    const fits = async () => {
      expect(
        await panel.evaluate((node) => node.scrollWidth - node.clientWidth)
      ).toBeLessThanOrEqual(1)
      expect(
        await panel.evaluate((node) => node.getBoundingClientRect().right)
      ).toBeLessThanOrEqual(width + 1)
    }
    await click('New dashboard')
    await panel.getByLabel('Name', { exact: true }).fill('Dispatch')
    await click('Create draft')
    await click('Add widget')
    await expect(panel.getByRole('button', { name: 'Use Bar', exact: true })).toBeVisible()
    await expect(panel.getByRole('button', { name: 'Use Pivot', exact: true })).toHaveCount(0)
    await fits()
    await click('Configure')
    await panel.getByLabel('Title', { exact: true }).fill('Orders by site')
    await panel.getByRole('combobox', { name: 'Display', exact: true }).selectOption('bar')
    await panel
      .getByRole('combobox', { name: 'Category, X axis or graph source', exact: true })
      .selectOption('site')
    await panel
      .getByRole('combobox', { name: 'Connect dashboard filter to', exact: true })
      .selectOption('site')
    await fits()
    await checkA11y(page)
    await click('Preview')
    await expect(panel.getByRole('heading', { name: 'Orders by site' })).toBeVisible()
    await click('Save draft')
    await click('Share')
    await click('Share with role')
    await expect(panel.getByRole('button', { name: 'Save access' })).toBeDisabled()
    await panel.getByRole('combobox', { name: 'Recipient' }).selectOption('ops')
    await click('Save access')
    await page.getByRole('alertdialog').getByRole('button', { name: 'Save access' }).click()
    await click('Share with user')
    await panel.getByRole('combobox', { name: 'Recipient' }).selectOption('edit')
    await panel.getByRole('combobox', { name: 'Access', exact: true }).selectOption('READ_WRITE')
    await click('Save access')
    await page.getByRole('alertdialog').getByRole('button', { name: 'Save access' }).click()
    await expect(panel.getByRole('heading', { name: 'Operations' })).toBeVisible()
    await expect(panel.getByRole('heading', { name: 'Editor' })).toBeVisible()
    await click('Done')
    await click('Review and publish')
    await click('Publish')
    await page.getByRole('alertdialog').getByRole('button', { name: 'Cancel' }).click()
    expect(calls.some((call) => call.action === 'publish')).toBe(false)
    await click('Publish')
    await page.getByRole('alertdialog').getByRole('button', { name: 'Publish' }).click()
    await expect(panel.getByText('Published 2', { exact: true })).toBeVisible()
    expect(calls).toEqual(expected.map((entry) => entry.request))
    await panel.getByText('Chart data', { exact: true }).click()
    const result = panel
      .getByRole('table', { name: 'Orders by site', exact: true })
      .getByRole('link', { name: '2', exact: true })
    await expect(result).toBeVisible()
    const destination = new URL((await result.getAttribute('href'))!, page.url())
    expect(destination.pathname.replace(/\/$/, '')).toBe('/app/orders')
    const filter = JSON.parse(
      Buffer.from(destination.searchParams.get('filter')!, 'base64').toString()
    )
    expect(filter.criteria).toContainEqual({ fieldName: 'site', operator: 'EQUALS', values: ['B'] })
    await fits()
    await checkA11y(page)
  })
}
