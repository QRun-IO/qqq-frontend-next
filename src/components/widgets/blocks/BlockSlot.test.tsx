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


import React from 'react'
import { act, fireEvent, render, screen } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { describe, expect, it } from 'vitest'

import type { QqqBlockData } from '../widget-types'
import { BlockSlot } from './BlockSlot'

// Radix tooltips measure with ResizeObserver, which jsdom lacks
globalThis.ResizeObserver ??= class { observe() {} unobserve() {} disconnect() {} } as unknown as typeof ResizeObserver

describe('BlockSlot tooltip on keyboard focus (QRun-IO/qqq#685)', () => {
  const block = { tooltip: { title: 'Why this matters' } } as unknown as QqqBlockData

  it('stays open when focusing the trigger scrolls it into view, and closes on Escape', async () => {
    const user = userEvent.setup()
    render(<BlockSlot block={block} slot=""><span>Hover or focus me</span></BlockSlot>)
    await user.tab()
    expect(await screen.findByRole('tooltip')).toHaveTextContent('Why this matters')
    // the scroll that focusing an off-screen trigger causes closes an uncontrolled Radix tooltip
    act(() => { fireEvent.scroll(document.body) })
    expect(screen.getByRole('tooltip')).toBeInTheDocument()
    await user.keyboard('{Escape}')
    expect(screen.queryByRole('tooltip')).not.toBeInTheDocument()
  })
})
