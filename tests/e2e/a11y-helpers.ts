import AxeBuilder from '@axe-core/playwright'
import type { Page } from '@playwright/test'
import { expect } from '@playwright/test'

/**
 * Runs axe accessibility scan on the current page state and asserts no violations.
 * Call this after the page has fully loaded and settled.
 *
 * Every WCAG 2.0/2.1 A and AA rule axe knows runs, on every page that calls this helper; no
 * rule is disabled globally (QRun-IO/qqq#1029). A page that must be exempt from one rule for one
 * element passes `exclude` with that element's selector and a comment linking an open issue.
 *
 * `color-contrast` is disabled in the jsdom unit tests only (tests/setup.ts): jsdom cannot
 * compute layout or colors, so the check cannot run there. This browser suite is where it runs.
 *
 * @param page - The page to scan.
 * @param options - Optional scoped exclusions.
 * @param options.exclude - CSS selectors of elements to leave out of the scan, each justified at the call site by an open issue.
 */
export async function checkA11y(page: Page, { exclude = [] }: { exclude?: string[] } = {}): Promise<void> {
  let builder = new AxeBuilder({ page })
    .withTags(['wcag2a', 'wcag2aa', 'wcag21aa'])
    .exclude('[aria-hidden="true"]')
  for (const selector of exclude) builder = builder.exclude(selector)
  const results = await builder.analyze()
  expect(results.violations).toEqual([])
}
