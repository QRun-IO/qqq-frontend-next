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

// The header's Ask button: its busy dot and unread badge stay on the sparkles icon in every state.
// jsdom has no layout, so these tests assert what decides the layout: which element is each
// indicator's containing block, what gives that element its size, and the indicator's offsets.

import React from 'react'
import { render, screen } from '@testing-library/react'
import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { describe, expect, it, vi } from 'vitest'

import { HEADER_BADGE_CLASS, HEADER_BUTTON_CLASS, HEADER_ICON_ANCHOR_CLASS, HEADER_STATUS_DOT_CLASS } from '@/components/layout/HeaderMenu'
import { assistantKeys, type AssistantController } from './assistant-context'
import { AssistantHeaderButton } from './AssistantHeaderButton'
import { AssistantProvider } from './AssistantProvider'

const ANCHOR = '[data-qqq-id="header-icon-anchor"]'
const BUSY = '[data-qqq-id="assistant-busy"]'
const UNREAD = '[data-qqq-id="assistant-unread-badge"]'

/**
 * The class tokens of an element (an SVG element's `className` is not a string).
 *
 * @param element - The element.
 * @returns Its classes.
 */
function classes(element: Element): string[] {
  return (element.getAttribute('class') ?? '').split(/\s+/).filter(Boolean)
}

/**
 * The containing block of an absolutely positioned element: its nearest positioned ancestor.
 *
 * @param element - The absolutely positioned element.
 * @returns The ancestor its offsets are measured from, or null (the viewport).
 */
function containingBlock(element: Element): Element | null {
  for (let parent = element.parentElement; parent; parent = parent.parentElement) {
    if (classes(parent).some((name) => ['relative', 'absolute', 'fixed', 'sticky'].includes(name))) return parent
  }
  return null
}

/**
 * The children that give an element its size: every child that is not absolutely positioned.
 *
 * @param element - The element.
 * @returns Its in-flow children.
 */
function inFlowChildren(element: Element): Element[] {
  return Array.from(element.children).filter((child) => !classes(child).includes('absolute'))
}

/**
 * Renders the button in a given state.
 *
 * @param state - The state.
 * @param state.busy - Whether a reply is being written.
 * @param state.unreadCount - Unread replies.
 * @param state.open - Whether the panel is open.
 * @param state.enabled - Whether the assistant is available.
 * @returns The button, or null when it renders nothing.
 */
function renderButton({ busy = false, unreadCount = 0, open = false, enabled = true }: { busy?: boolean; unreadCount?: number; open?: boolean; enabled?: boolean }): HTMLElement | null {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } })
  client.setQueryData(assistantKeys.busy(), busy)
  const controller: AssistantController = {
    config: null,
    enabled,
    open,
    setOpen: vi.fn(),
    toggle: vi.fn(),
    activeConversationId: null,
    setActiveConversationId: vi.fn(),
    unreadCount,
    openWith: vi.fn(),
    pendingRequest: null,
    consumeRequest: vi.fn(),
    triggerRef: React.createRef<HTMLButtonElement>(),
  }
  render(
    <QueryClientProvider client={client}>
      <AssistantProvider value={controller}>
        <header><AssistantHeaderButton /></header>
      </AssistantProvider>
    </QueryClientProvider>
  )
  return screen.queryByRole('button', { name: /^Ask the assistant/ })
}

describe('AssistantHeaderButton', () => {
  it('renders nothing when the assistant is unavailable', () => {
    expect(renderButton({ enabled: false, busy: true, unreadCount: 2 })).toBeNull()
  })

  it('idle: the icon anchor holds only the icon, and the label sits beside it', () => {
    const button = renderButton({})!
    const anchor = button.querySelector(ANCHOR)!
    expect(anchor.parentElement).toBe(button)
    expect(Array.from(anchor.children).map((child) => child.tagName.toLowerCase())).toEqual(['svg'])
    expect(button.querySelector(BUSY)).toBeNull()
    expect(button.querySelector(UNREAD)).toBeNull()
    const label = screen.getByText('Ask')
    expect(label.parentElement).toBe(button)
    expect(anchor.contains(label)).toBe(false)
    expect(button).toHaveAttribute('aria-pressed', 'false')
  })

  const states = [
    { name: 'a reply being written', busy: true, unreadCount: 0 },
    { name: 'unread replies', busy: false, unreadCount: 3 },
    { name: 'a reply being written and unread replies', busy: true, unreadCount: 12 },
  ]
  const cases = states.flatMap((state) => [{ ...state, open: false, panel: 'closed' }, { ...state, open: true, panel: 'open' }])

  it.each(cases)('$name, panel $panel: every indicator is positioned against the icon, never the button', ({ busy, unreadCount, open }) => {
    const button = renderButton({ busy, unreadCount, open })!
    expect(button).toHaveAttribute('aria-pressed', String(open))
    const anchor = button.querySelector(ANCHOR)!
    const indicators = Array.from(button.querySelectorAll(`${BUSY}, ${UNREAD}`))
    expect(indicators).toHaveLength((busy ? 1 : 0) + (unreadCount > 0 ? 1 : 0))
    for (const indicator of indicators) {
      expect(classes(indicator)).toContain('absolute')
      // the button is positioned too (its focus ring and the Jobs ring need that), so only an
      // indicator inside the anchor is measured from the icon
      expect(containingBlock(indicator)).toBe(anchor)
      expect(containingBlock(indicator)).not.toBe(button)
    }
    // the anchor is exactly the icon: nothing else in flow, so the label and the button's
    // padding cannot move an indicator
    expect(classes(anchor)).toContain('relative')
    expect(inFlowChildren(anchor).map((child) => child.tagName.toLowerCase())).toEqual(['svg'])
    expect(anchor.contains(screen.getByText('Ask'))).toBe(false)
  })

  it('places the dot on the icon\'s bottom-right corner and the badge over its top-right corner', () => {
    const button = renderButton({ busy: true, unreadCount: 3 })!
    const dot = screen.getByRole('status', { name: 'Assistant is answering' })
    expect(dot).toBe(button.querySelector(BUSY))
    expect(classes(dot)).toEqual(expect.arrayContaining(['-bottom-0.5', '-right-0.5', 'h-2', 'w-2', 'rounded-full']))
    const badge = button.querySelector(UNREAD)!
    expect(badge).toHaveTextContent('3')
    expect(classes(badge)).toEqual(expect.arrayContaining(['-right-2', '-top-2', 'h-4', 'min-w-4']))
    // the offsets of the button's own corner (the defect: past the label, under its baseline)
    for (const indicator of [dot, badge]) {
      for (const offset of ['bottom-0', 'right-0', 'right-0.5', 'top-0.5']) expect(classes(indicator)).not.toContain(offset)
    }
  })

  it('caps the badge at 9+ and names the unread count', () => {
    const button = renderButton({ unreadCount: 12 })!
    expect(button.querySelector(UNREAD)).toHaveTextContent('9+')
    expect(button).toHaveAccessibleName('Ask the assistant, 12 unread (Ctrl+J or ⌘J)')
  })

  it('shares one anchor and one badge geometry with the bell and Jobs', () => {
    expect(HEADER_ICON_ANCHOR_CLASS.split(' ')).toEqual(expect.arrayContaining(['relative', 'shrink-0']))
    expect(HEADER_BADGE_CLASS.split(' ')).toEqual(expect.arrayContaining(['absolute', '-right-2', '-top-2']))
    expect(HEADER_STATUS_DOT_CLASS.split(' ')).toEqual(expect.arrayContaining(['absolute', '-bottom-0.5', '-right-0.5']))
    // an 8 px offset from a 20 px icon stays inside the 10 px padding of the 40 px button
    expect(HEADER_BUTTON_CLASS.split(' ')).toEqual(expect.arrayContaining(['h-10', 'min-w-10', 'px-2.5']))
  })
})
