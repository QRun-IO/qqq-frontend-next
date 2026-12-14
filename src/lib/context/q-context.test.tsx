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

/** q-context.test — unit tests for the QContextProvider and useQContext hook */
// Tests for QContext provider

import React from 'react'
import { afterEach, beforeEach, describe, it, expect, vi } from 'vitest'
import { render, screen } from '@testing-library/react'
import { userEvent } from '@testing-library/user-event'

import { QContextProvider, useQContext, type QEmbedMode } from './q-context'

/**
 * Internal test helper that renders a subset of QContext values into the DOM
 * so that assertions can read them via `getByTestId`.
 *
 * Also exposes buttons to trigger state mutations (setPageHeader,
 * pushModalOnStack, popModalOffStack, clearModalStack, setLaunchContext).
 */
function TestConsumer() {
  const ctx = useQContext()
  return (
    <div>
      <span data-testid="page-header">{String(ctx.pageHeader)}</span>
      <span data-testid="accent-color">{ctx.accentColor}</span>
      <span data-testid="modal-stack">{ctx.modalStack.join(',')}</span>
      <span data-testid="embed-mode">{ctx.embedMode}</span>
      <span data-testid="is-embedded">{String(ctx.isEmbedded)}</span>
      <span data-testid="launch-context">{JSON.stringify(ctx.launchContext)}</span>
      <button onClick={() => ctx.setPageHeader('New Header')}>Set Header</button>
      <button onClick={() => ctx.pushModalOnStack('modal-1')}>Push Modal</button>
      <button onClick={() => ctx.popModalOffStack('modal-1')}>Pop Modal</button>
      <button onClick={() => ctx.clearModalStack()}>Clear Modals</button>
      <button onClick={() => ctx.setLaunchContext({ tenantSlug: 'acme', patientId: 'p-42' })}>
        Set Launch Context
      </button>
    </div>
  )
}

describe('QContext', () => {
  beforeEach(() => {
    window.sessionStorage.clear()
    window.history.replaceState({}, '', '/')
  })

  afterEach(() => {
    window.sessionStorage.clear()
    window.history.replaceState({}, '', '/')
  })

  it('should provide default values', () => {
    render(
      <QContextProvider>
        <TestConsumer />
      </QContextProvider>
    )

    expect(screen.getByTestId('page-header')).toHaveTextContent('')
    expect(screen.getByTestId('accent-color')).toHaveTextContent('#0062ff')
    expect(screen.getByTestId('modal-stack')).toHaveTextContent('')
    expect(screen.getByTestId('embed-mode')).toHaveTextContent('none')
    expect(screen.getByTestId('is-embedded')).toHaveTextContent('false')
    expect(screen.getByTestId('launch-context')).toHaveTextContent('{}')
  })

  it.each<QEmbedMode>(['chromeless', 'epic-toolbar', 'epic-chart', 'softphone-popout'])(
    'should parse valid ?embed=%s and mark isEmbedded true',
    (mode) => {
      window.history.replaceState({}, '', `/app/care-program?embed=${mode}`)

      render(
        <QContextProvider>
          <TestConsumer />
        </QContextProvider>
      )

      expect(screen.getByTestId('embed-mode')).toHaveTextContent(mode)
      expect(screen.getByTestId('is-embedded')).toHaveTextContent('true')
      expect(window.sessionStorage.getItem('qqq_embed_mode')).toBe(mode)
    }
  )

  it('should reject invalid ?embed= values and default to none', () => {
    window.history.replaceState({}, '', '/app/care-program?embed=evil')

    render(
      <QContextProvider>
        <TestConsumer />
      </QContextProvider>
    )

    expect(screen.getByTestId('embed-mode')).toHaveTextContent('none')
    expect(screen.getByTestId('is-embedded')).toHaveTextContent('false')
    expect(window.sessionStorage.getItem('qqq_embed_mode')).toBeNull()
  })

  it('should persist embedMode in sessionStorage across remounts and clear it with ?embed=none', () => {
    window.history.replaceState({}, '', '/app/care-program?embed=epic-toolbar')
    const first = render(
      <QContextProvider>
        <TestConsumer />
      </QContextProvider>
    )
    expect(screen.getByTestId('embed-mode')).toHaveTextContent('epic-toolbar')
    first.unmount()

    // Navigate to an internal route without ?embed=
    window.history.replaceState({}, '', '/app/care-patient')
    const second = render(
      <QContextProvider>
        <TestConsumer />
      </QContextProvider>
    )
    expect(screen.getByTestId('embed-mode')).toHaveTextContent('epic-toolbar')
    expect(screen.getByTestId('is-embedded')).toHaveTextContent('true')
    second.unmount()

    // Explicit ?embed=none clears persisted mode
    window.history.replaceState({}, '', '/app/home?embed=none')
    render(
      <QContextProvider>
        <TestConsumer />
      </QContextProvider>
    )
    expect(screen.getByTestId('embed-mode')).toHaveTextContent('none')
    expect(screen.getByTestId('is-embedded')).toHaveTextContent('false')
    expect(window.sessionStorage.getItem('qqq_embed_mode')).toBeNull()
  })

  it('should parse allowlisted launchContext params, ignore unknown params, and persist across remounts', () => {
    window.history.replaceState(
      {},
      '',
      '/app/care-patient?embed=epic-chart&tenantSlug=mercy&programId=prog-1&patientId=pat-9&encounterId=enc-7&launchRole=NURSE&patientName=SensitivePHI&extra=ignored'
    )

    const first = render(
      <QContextProvider>
        <TestConsumer />
      </QContextProvider>
    )

    const expected = {
      tenantSlug: 'mercy',
      programId: 'prog-1',
      patientId: 'pat-9',
      encounterId: 'enc-7',
      launchRole: 'NURSE',
    }
    expect(JSON.parse(screen.getByTestId('launch-context').textContent ?? '{}')).toEqual(expected)
    expect(JSON.parse(window.sessionStorage.getItem('qqq_launch_context') ?? '{}')).toEqual(expected)
    first.unmount()

    // Remount without query params preserves stored launchContext
    window.history.replaceState({}, '', '/app/care-escalations')
    render(
      <QContextProvider>
        <TestConsumer />
      </QContextProvider>
    )
    expect(JSON.parse(screen.getByTestId('launch-context').textContent ?? '{}')).toEqual(expected)
  })

  it('should allow updating launchContext via setLaunchContext and sync sessionStorage', async () => {
    const user = userEvent.setup()
    render(
      <QContextProvider>
        <TestConsumer />
      </QContextProvider>
    )

    await user.click(screen.getByText('Set Launch Context'))
    const expected = { tenantSlug: 'acme', patientId: 'p-42' }
    expect(JSON.parse(screen.getByTestId('launch-context').textContent ?? '{}')).toEqual(expected)
    expect(JSON.parse(window.sessionStorage.getItem('qqq_launch_context') ?? '{}')).toEqual(expected)
  })

  it('should update pageHeader', async () => {
    const user = userEvent.setup()
    render(
      <QContextProvider>
        <TestConsumer />
      </QContextProvider>
    )

    await user.click(screen.getByText('Set Header'))
    expect(screen.getByTestId('page-header')).toHaveTextContent('New Header')
  })

  it('should push modal to stack', async () => {
    const user = userEvent.setup()
    render(
      <QContextProvider>
        <TestConsumer />
      </QContextProvider>
    )

    await user.click(screen.getByText('Push Modal'))
    expect(screen.getByTestId('modal-stack')).toHaveTextContent('modal-1')
  })

  it('should pop modal from stack', async () => {
    const user = userEvent.setup()
    render(
      <QContextProvider>
        <TestConsumer />
      </QContextProvider>
    )

    await user.click(screen.getByText('Push Modal'))
    await user.click(screen.getByText('Pop Modal'))
    expect(screen.getByTestId('modal-stack')).toHaveTextContent('')
  })

  it('should clear all modals', async () => {
    const user = userEvent.setup()
    render(
      <QContextProvider>
        <TestConsumer />
      </QContextProvider>
    )

    await user.click(screen.getByText('Push Modal'))
    await user.click(screen.getByText('Push Modal'))
    await user.click(screen.getByText('Clear Modals'))
    expect(screen.getByTestId('modal-stack')).toHaveTextContent('')
  })

  it('should throw when useQContext is used outside provider', () => {
    const consoleSpy = vi.spyOn(console, 'error').mockImplementation(() => {})

    expect(() => {
      render(<TestConsumer />)
    }).toThrow('useQContext must be used within QContextProvider')

    consoleSpy.mockRestore()
  })
})
