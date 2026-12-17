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

/** @file Scalar field or server-resolved inline choices for a QQQ form or toolbar. */
import { INPUT_CLASS, SELECT_CLASS } from '@/components/ui/controls'
import { cn } from '@/lib/utils/cn'

interface MetadataInputProps {
  id?: string
  field: {
    type: string
    fieldType?: string
    required?: boolean
    options?: { value: string; label: string }[]
    label: string
  }
  value: string
  disabled?: boolean
  search?: boolean
  className?: string
  onValueChange: (value: string) => void
}

/** Render only the choices already authorized by the process, including an explicit unset value.
 * @param props - Field metadata and controlled string value.
 * @returns The standard QQQ input for the field.
 */
export function MetadataInput({
  id,
  field,
  value,
  disabled,
  search,
  className,
  onValueChange,
}: MetadataInputProps) {
  const choice = field.type === 'choice'
  const props = {
    id,
    'data-qqq-id': id,
    'aria-label': field.label,
    className: cn(choice ? SELECT_CLASS : INPUT_CLASS, className),
    disabled,
    required: field.required,
    value,
    onChange: (event: { target: { value: string } }) => onValueChange(event.target.value),
  }
  if (choice)
    return (
      <select {...props}>
        {!field.options?.some((o) => o.value === value) && (
          <option value={value} disabled>
            {value ? 'Selection unavailable' : 'Select…'}
          </option>
        )}
        {field.options?.map((o) => (
          <option key={o.value} value={o.value}>
            {o.label}
          </option>
        ))}
      </select>
    )
  if (field.type === 'multiline' || field.fieldType === 'TEXT') return <textarea {...props} />
  const integer = ['INTEGER', 'LONG'].includes(field.fieldType ?? '')
  const numeric =
    integer ||
    field.type === 'number' ||
    ['DECIMAL', 'BIG_DECIMAL', 'DOUBLE'].includes(field.fieldType ?? '')
  const type = field.fieldType === 'DATE' ? 'date' : numeric ? 'number' : search ? 'search' : 'text'
  return (
    <input
      {...props}
      type={type}
      step={numeric ? (integer ? 1 : 'any') : undefined}
      placeholder={search ? field.label : undefined}
    />
  )
}
