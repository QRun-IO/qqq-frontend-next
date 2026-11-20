/*
 * Copyright 2026 QRun.IO, Inc.
 * Licensed under the Apache License, Version 2.0 (the "License");
 * you may not use this file except in compliance with the License.
 * You may obtain a copy of the License at https://www.apache.org/licenses/LICENSE-2.0
 */

// The header with a long unbroken breadcrumb segment (a record whose key is a 64 character hash):
// the breadcrumb and the search box never overlap, the search box stays where a short breadcrumb
// leaves it, the long segment is cut with an ellipsis and keeps its whole text, and nothing makes
// the page wider than the window. Checked at phone to wide desktop widths, and with the page
// column much narrower than the window, as a docked panel or a widened sidebar leaves it.
import AxeBuilder from '@axe-core/playwright'
import { expect, test, type Page } from '@playwright/test'
import { setupApiMocks } from './api-mocks'

const LONG_ID = 'a3f9c2e17b5d4086a3f9c2e17b5d4086a3f9c2e17b5d4086a3f9c2e17b5d4086'
const NAV = '[data-qqq-id="breadcrumbs"]'
const CURRENT = `${NAV} [aria-current="page"]`
/** Rounding of a laid-out box, in px. */
const SLACK = 0.5

// [window width, width of the page column when something beside it takes the rest, or 0]
const LAYOUTS: Array<[number, number]> = [[320, 0], [390, 0], [768, 0], [1024, 0], [1280, 0], [1440, 0], [1920, 0], [1024, 400], [1440, 400]]

interface Box { left: number; right: number; top: number; bottom: number; width: number }

/** The boxes of the header, its two sides and what they hold, and how far the page scrolls sideways. */
interface HeaderLayout {
  header: Box
  nav: Box
  crumbs: Box[]
  controls: Box
  controlItems: Box[]
  search: Box
  headerScrolls: boolean
  pageScrolls: boolean
}

/**
 * Serves the mocked application and a record whose key is the long identifier.
 *
 * @param page - The page.
 */
async function mockLongRecord(page: Page) {
  await setupApiMocks(page)
  await page.route((url) => url.pathname === `/qqq/v1/table/person/${LONG_ID}`, (route) => {
    if (route.request().method() !== 'GET') return route.fallback()
    return route.fulfill({ json: { record: { tableName: 'person', recordLabel: LONG_ID, values: { id: LONG_ID, firstName: 'Avery', lastName: 'Sample', email: 'avery@example.com', status: 'active' } } } })
  })
}

/**
 * Opens a page at a layout and waits for its breadcrumb.
 *
 * @param page - The page.
 * @param path - The address.
 * @param column - Width to hold the page column to, or 0 to leave it alone.
 */
async function open(page: Page, path: string, column: number) {
  await page.goto(path)
  await expect(page.locator(CURRENT)).toBeVisible()
  // A docked panel or a widened sidebar takes its room from the page column; the same room is taken here directly.
  if (column) await page.locator('[data-qqq-id="header"]').evaluate((header, px) => { (header.parentElement as HTMLElement).style.maxWidth = `${px}px` }, column)
}

/**
 * Measures the header.
 *
 * @param page - The page.
 * @returns The layout.
 */
async function measure(page: Page): Promise<HeaderLayout> {
  return page.evaluate(({ nav }) => {
    const box = (element: Element): Box => {
      const { left, right, top, bottom, width } = element.getBoundingClientRect()
      return { left, right, top, bottom, width }
    }
    const header = document.querySelector('[data-qqq-id="header"]')!
    const trail = document.querySelector(nav)!
    const controls = document.querySelector('[data-qqq-id="header-controls"]')!
    const shown = (element: Element) => element.getClientRects().length > 0
    const main = document.querySelector('main')!
    return {
      header: box(header),
      nav: box(trail),
      crumbs: [...trail.children].filter(shown).map(box),
      controls: box(controls),
      controlItems: [...controls.children].filter(shown).map(box),
      search: box(document.querySelector('[data-qqq-id="button-search"]')!),
      headerScrolls: header.scrollWidth > header.clientWidth,
      pageScrolls: document.documentElement.scrollWidth > window.innerWidth || main.scrollWidth > main.clientWidth,
    }
  }, { nav: NAV })
}

/**
 * Whether a box lies inside another.
 *
 * @param inner - The box.
 * @param outer - The box that should hold it.
 * @returns True when no edge of the inner box is outside.
 */
function inside(inner: Box, outer: Box): boolean {
  return inner.left >= outer.left - SLACK && inner.right <= outer.right + SLACK && inner.top >= outer.top - SLACK && inner.bottom <= outer.bottom + SLACK
}

/**
 * What must hold of the header whatever its breadcrumb says.
 *
 * @param layout - The measured header.
 */
function expectSidesApart(layout: HeaderLayout) {
  // each side keeps what it holds inside its own box, and the boxes do not meet
  expect(layout.crumbs.filter((crumb) => !inside(crumb, layout.nav))).toEqual([])
  expect(layout.controlItems.filter((item) => !inside(item, layout.controls))).toEqual([])
  expect(inside(layout.search, layout.controls)).toBe(true)
  expect(layout.nav.right).toBeLessThanOrEqual(layout.controls.left + SLACK)
  expect(layout.nav.right).toBeLessThanOrEqual(layout.search.left + SLACK)
  // both sides are inside the header, which does not scroll sideways, and neither does the page
  expect(inside(layout.nav, layout.header)).toBe(true)
  expect(inside(layout.controls, layout.header)).toBe(true)
  expect(layout.headerScrolls).toBe(false)
  expect(layout.pageScrolls).toBe(false)
}

for (const [width, column] of LAYOUTS) {
  const where = `${width}px${column ? ` with a ${column}px page column` : ''}`

  test(`a 64 character record key in the breadcrumb never reaches the search box at ${where}`, async ({ page }) => {
    await page.setViewportSize({ width, height: 800 })
    await mockLongRecord(page)

    // where a short breadcrumb leaves the search box
    await open(page, '/app/person/1', column)
    const short = await measure(page)
    expectSidesApart(short)

    await open(page, `/app/person/${LONG_ID}`, column)
    const current = page.locator(CURRENT)
    await expect(current).toHaveText(LONG_ID)
    const long = await measure(page)
    expectSidesApart(long)
    // the long segment does not move or resize the search box
    expect(Math.abs(long.search.left - short.search.left)).toBeLessThanOrEqual(SLACK)
    expect(Math.abs(long.search.width - short.search.width)).toBeLessThanOrEqual(SLACK)

    // It is cut with an ellipsis, on one line (only the widest window has room for all of it). Its
    // whole text stays in the document for assistive technology (the ellipsis is drawn, not
    // written) and is its tooltip.
    await expect(current).toHaveAttribute('title', LONG_ID)
    expect(await current.evaluate((element) => element.textContent)).toBe(LONG_ID)
    const cut = await current.evaluate((element) => {
      const style = getComputedStyle(element)
      return { cut: element.scrollWidth > element.clientWidth, ellipsis: style.textOverflow, wrap: style.whiteSpace, lines: Math.round(element.getBoundingClientRect().height / parseFloat(style.lineHeight)) }
    })
    expect(cut).toEqual({ cut: width < 1920 || column > 0, ellipsis: 'ellipsis', wrap: 'nowrap', lines: 1 })
    // It stays readable: 12rem of it, or a whole line of the trail where the trail is narrower.
    const currentBox = (await current.boundingBox())!
    expect(currentBox.width).toBeGreaterThanOrEqual(Math.min(192, long.nav.width) - 1)
    // every crumb before it is still a link, in order, and none is hidden behind a menu
    await expect(page.locator(`${NAV} a`).filter({ hasNotText: /^$/ })).toHaveText(['CRM', 'People'])
    await expect(page.locator(NAV).getByRole('button')).toHaveCount(0)
  })

  test(`a long segment before the current page gives way first at ${where}`, async ({ page }) => {
    await page.setViewportSize({ width, height: 800 })
    await mockLongRecord(page)
    await open(page, `/app/person/${LONG_ID}/edit`, column)
    await expect(page.locator(CURRENT)).toHaveText('Edit')
    expectSidesApart(await measure(page))

    // the record's crumb is cut at 10rem at most and keeps its text, its tooltip and its link
    const crumb = page.locator(`${NAV} a[title="${LONG_ID}"]`)
    await expect(crumb).toHaveText(LONG_ID)
    await expect(crumb).toHaveAttribute('href', `/app/person/${LONG_ID}`)
    const cut = await crumb.evaluate((element) => ({ cut: element.scrollWidth > element.clientWidth, ellipsis: getComputedStyle(element).textOverflow, width: element.getBoundingClientRect().width }))
    expect(cut.cut).toBe(true)
    expect(cut.ellipsis).toBe('ellipsis')
    expect(cut.width).toBeLessThanOrEqual(160 + SLACK)
    // while the current page is whole
    expect(await page.locator(CURRENT).evaluate((element) => element.scrollWidth <= element.clientWidth)).toBe(true)
  })

  test(`an explore view's breadcrumb and the search box stay apart at ${where}`, async ({ page }) => {
    await page.setViewportSize({ width, height: 800 })
    await mockLongRecord(page)
    await open(page, '/app/person?view=correlation', column)
    await expect(page.locator(CURRENT)).toHaveText('Correlation')
    expectSidesApart(await measure(page))
    await expect(page.locator(NAV).getByRole('link', { name: 'People', exact: true })).toHaveAttribute('href', '/app/person')
  })
}

for (const width of [390, 1280])
  test(`the header with a cut breadcrumb has no accessibility violations at ${width}px, light and dark`, async ({ page }) => {
    await page.setViewportSize({ width, height: 800 })
    await mockLongRecord(page)
    await open(page, `/app/person/${LONG_ID}`, 0)
    for (const dark of [false, true]) {
      await page.evaluate((value) => document.documentElement.classList.toggle('dark', value), dark)
      expect((await new AxeBuilder({ page }).include('[data-qqq-id="header"]').withTags(['wcag2a', 'wcag2aa', 'wcag21aa']).analyze()).violations).toEqual([])
    }
  })
