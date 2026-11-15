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

import { describe, expect, it } from 'vitest'

import { EXPLORE_VIEWS } from './data-analysis-explore'
import { listSearch, TABLE_SUB_VIEWS, tableSubView } from './table-sub-views'

describe('table sub-views', () => {
  it('registers every explore view, and the saved analysis viewer', () => {
    expect(Object.keys(TABLE_SUB_VIEWS).sort()).toEqual([...EXPLORE_VIEWS, 'saved'].sort())
  })

  it.each(Object.values(TABLE_SUB_VIEWS))('$name has a label, a back control and its own parameters', (view) => {
    expect(TABLE_SUB_VIEWS[view.name]).toBe(view)
    expect(view.label.trim()).not.toBe('')
    expect(view.backId).toMatch(/-back$/)
    expect(view.params.length).toBeGreaterThan(0)
    expect(tableSubView(`?view=${view.name}`)).toBe(view)
  })

  it('opens no sub-view for the list, an unknown view or an inherited property name', () => {
    expect(tableSubView('')).toBeUndefined()
    expect(tableSubView(null)).toBeUndefined()
    expect(tableSubView('?view=tabs')).toBeUndefined()
    expect(tableSubView('?view=constructor')).toBeUndefined()
    expect(tableSubView(new URLSearchParams({ filter: 'abc' }))).toBeUndefined()
  })

  it.each(Object.values(TABLE_SUB_VIEWS))('the list behind $name keeps filter, sort, page and search', (view) => {
    const params = new URLSearchParams({ page: '3', pageSize: '50', filter: 'abc', q: 'smith', from: '/app/home', view: view.name })
    for (const name of view.params) params.set(name, 'layout')
    expect(listSearch(params)).toBe('?page=3&pageSize=50&filter=abc&q=smith&from=%2Fapp%2Fhome')
    expect(listSearch(`?${params}`)).toBe('?page=3&pageSize=50&filter=abc&q=smith&from=%2Fapp%2Fhome')
  })

  it('leaves nothing of one view behind when another view was in the address', () => {
    expect(listSearch('?view=pivot&pivot=a&correlation=b&saved=7')).toBe('')
  })
})
