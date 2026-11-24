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

/** @file Form help stays adjacent to labels without activating the field. */
import React from 'react'

import { fireEvent, render, screen } from '@testing-library/react'
import { useForm } from 'react-hook-form'
import { axe } from 'jest-axe'
import { describe, expect, it, vi } from 'vitest'

import type { QFieldMetaData } from '@/types'

import { DynamicFormField } from './DynamicFormField'
import { FieldLabel } from '@/components/records/FieldLabel'

vi.mock('@/lib/context/q-context', () => ({ useHelpHelpActive: () => false }))

/** Hosts a field that is not editable, with the props a form gives it. */
function ReadOnlyHarness({ type = 'STRING', error, ...props }: { type?: QFieldMetaData['type']; error?: string } & Partial<React.ComponentProps<typeof DynamicFormField>>) {
  const { register, control } = useForm<Record<string, unknown>>()
  const field = { name: 'status', label: 'Status', type, isEditable: false } as QFieldMetaData
  const errors = error ? { status: { type: 'server', message: error } } : {}
  return <DynamicFormField field={field} register={register} control={control} errors={errors} {...props} />
}

describe('a field that is not editable', () => {
  it.each([false, true])('is never an input, whether or not the form is disabled (disabled=%s)', (disabled) => {
    const { container } = render(<ReadOnlyHarness disabled={disabled} readOnlyValue="OPEN" />)
    expect(container.querySelector('input, select, textarea, button')).toBeNull()
    expect(container.querySelector('dt')).toHaveTextContent('Status')
    const value = container.querySelector('dd')!
    expect(value).toHaveTextContent('OPEN')
    expect(value).toHaveAttribute('data-qqq-id', 'status')
    expect(container.querySelector('[tabindex], [disabled], [aria-disabled]')).toBeNull()
  })

  it.each([false, true])('is left out when it has nothing to show, and a disabled form does not reveal it (disabled=%s)', (disabled) => {
    const { container } = render(<ReadOnlyHarness disabled={disabled} />)
    expect(container).toBeEmptyDOMElement()
  })

  it('shows the stored value on an edit screen, and not a preset', () => {
    const record = { tableName: 't', values: { status: 'SHIPPED' }, displayValues: { status: 'Shipped' } }
    const { container } = render(<ReadOnlyHarness showReadOnly record={record} readOnlyValue="OPEN" />)
    expect(container.querySelector('dd')).toHaveTextContent('Shipped')
  })

  it('shows a preset as text by its type, with a label the form knows for it', () => {
    expect(render(<ReadOnlyHarness type="BOOLEAN" readOnlyValue={true} />).container.querySelector('dd')).toHaveTextContent('Yes')
    expect(render(<ReadOnlyHarness type="BOOLEAN" readOnlyValue={false} />).container.querySelector('dd')).toHaveTextContent('No')
    expect(render(<ReadOnlyHarness type="INTEGER" readOnlyValue={17} displayValueOverrides={{ status: 'Acme' }} />).container.querySelector('dd')).toHaveTextContent('Acme')
    expect(render(<ReadOnlyHarness type="INTEGER" readOnlyValue={0} />).container.querySelector('dd')).toHaveTextContent('0')
  })

  it('shows a message about it under the value, tied to the value, which can then take focus from a script but not from Tab', async () => {
    const { container } = render(<ReadOnlyHarness readOnlyValue="OPEN" error="Status cannot be changed." />)
    const value = container.querySelector('dd')!
    expect(container.querySelector('#field-status-error')).toHaveTextContent('Status cannot be changed.')
    expect(value).toHaveAttribute('aria-describedby', 'field-status-error')
    expect(value).toHaveAttribute('tabindex', '-1')
    expect(await axe(container)).toHaveNoViolations()
  })
})

/** Hosts a real field with React Hook Form registration and state. */
function Harness({ metadata }: { metadata: Partial<QFieldMetaData> }) {
  const { register, control, formState: { errors } } = useForm<Record<string, unknown>>()
  const field = {
    name: 'topic', label: 'Topic Name', type: 'STRING', isEditable: true,
    helpContents: [{ content: 'Topic instructions', roles: ['ALL_SCREENS'] }],
    ...metadata,
  } as QFieldMetaData
  return <DynamicFormField field={field} register={register} control={control} errors={errors} showReadOnly />
}

const cases: [string, Partial<QFieldMetaData>][] = [
  ...(['STRING', 'TEXT', 'HTML', 'INTEGER', 'LONG', 'DECIMAL', 'BOOLEAN', 'DATE', 'DATE_TIME', 'TIME', 'PASSWORD', 'BLOB'] as const)
    .map((type): [string, Partial<QFieldMetaData>] => [type, { type }]),
  ['possible values', { inlinePossibleValueSource: { enumValues: [{ id: 'one', label: 'One' }] } }],
  ['file adornment', { adornments: [{ type: 'FILE_UPLOAD' }] }],
  ['code editor', { adornments: [{ type: 'CODE_EDITOR', values: { languageMode: 'text' } }] }],
  ['read only', { isEditable: false }],
]

it.each(cases)('places %s help immediately beside its one label', (_, metadata) => {
  const { container } = render(<Harness metadata={metadata} />)
  const button = screen.getByRole('button', { name: 'Help for Topic Name' })
  const labelText = screen.getByText('Topic Name')
  const label = labelText.closest('label') ?? labelText
  const row = label.parentElement!
  expect(row).toHaveClass('items-center')
  expect(row).toContainElement(button)
  expect(button.closest('label')).toBeNull()
  expect(label.nextElementSibling).toContainElement(button)
  expect(container.querySelectorAll('[data-qqq-id="field-help-topic"]')).toHaveLength(1)
  expect(container.querySelector('[aria-describedby="field-help-content-topic"]')).toBeInTheDocument()
  expect(document.getElementById('field-help-content-topic')).toHaveTextContent('Topic instructions')
  const toggle = screen.queryByRole('checkbox')
  const checked = toggle?.getAttribute('aria-checked')
  fireEvent.click(button)
  expect(button).toHaveFocus()
  if (toggle) expect(toggle).toHaveAttribute('aria-checked', checked)
})

it('keeps view help beside the label inside caller layout classes', () => {
  render(<FieldLabel className="flex justify-between" field={{ name: 'topic', label: 'Topic Name', type: 'STRING', helpContents: [{ content: 'Help', roles: ['ALL_SCREENS'] }] } as QFieldMetaData} />)
  const label = screen.getByText('Topic Name')
  expect(label.parentElement).toHaveClass('inline-flex', 'items-center')
  expect(label.nextElementSibling).toContainElement(screen.getByRole('button', { name: 'Help for Topic Name' }))
})

it('renders authoritative required and max-length hints from field.validation', () => {
  render(<Harness metadata={{ isRequired: false, maxLength: 1, validation: { required: true, maxLength: 5, tooLongBehavior: 'ERROR' } }} />)
  expect(screen.getByRole('textbox')).toHaveAttribute('aria-required', 'true')
  expect(screen.getByRole('textbox')).toHaveAttribute('maxlength', '5')
})
it('does not cap a pass-through field using legacy length metadata', () => {
  render(<Harness metadata={{ isRequired: true, maxLength: 1, validation: { required: false, maxLength: 5, tooLongBehavior: 'PASS_THROUGH' } }} />)
  expect(screen.getByRole('textbox')).not.toHaveAttribute('maxlength')
  expect(screen.getByRole('textbox')).not.toHaveAttribute('aria-required', 'true')
})
