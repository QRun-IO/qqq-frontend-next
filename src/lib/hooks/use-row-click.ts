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

/** @file Pointer behavior shared by record grids and linked table widgets. */
'use client'

import { useCallback, useEffect, useRef } from 'react'

/** How far (px) the pointer may move between press and release for a row click to count. */
const CLICK_SLOP = 5

/** Delay before a row click opens the record, so a double-click (selecting text) cancels it. */
const ROW_CLICK_DELAY_MS = 100

/**
 * Share record activation between grids and table widgets while allowing text selection.
 * @param openRecord - Open the destination belonging to the selected row.
 * @returns Pointer handlers for a navigable row.
 */
export function useRowClick<T>(openRecord: (record: T) => void) {
  const pressRef = useRef<{ x: number; y: number } | null>(null)
  const clickTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null)
  useEffect(() => () => { if (clickTimerRef.current) clearTimeout(clickTimerRef.current) }, [])

  /** Remembers where a press started and cancels a pending row click (click, then drag). */
  const handleRowMouseDown = useCallback((e: React.MouseEvent) => {
    pressRef.current = { x: e.clientX, y: e.clientY }
    if (clickTimerRef.current) clearTimeout(clickTimerRef.current)
  }, [])

  /**
   * Opens the record after a short delay, unless the pointer moved (a drag) or a double-click
   * follows (both select text instead).
   *
   * @param record - The row's record.
   * @param e - The click event.
   */
  const handleRowClick = useCallback(
    (record: T, e: React.MouseEvent) => {
      const press = pressRef.current
      if (press && Math.max(Math.abs(e.clientX - press.x), Math.abs(e.clientY - press.y)) >= CLICK_SLOP) return
      if (clickTimerRef.current) clearTimeout(clickTimerRef.current)
      clickTimerRef.current = setTimeout(() => openRecord(record), ROW_CLICK_DELAY_MS)
    },
    [openRecord]
  )

  /** A double-click selects text; it never opens the record. */
  const handleRowDoubleClick = useCallback(() => {
    if (clickTimerRef.current) clearTimeout(clickTimerRef.current)
  }, [])

  return { handleRowClick, handleRowMouseDown, handleRowDoubleClick }
}
