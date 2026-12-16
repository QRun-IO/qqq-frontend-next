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

/** @file Personal dashboards outside the application slug namespace. */
'use client'
import dynamic from 'next/dynamic'
import { useMetaData } from '@/lib/hooks/use-metadata'
import { useRouter, useSearchParams } from 'next/navigation'
import { useEffect } from 'react'
const Workspace = dynamic(
  () => import('@/components/dashboards/MyDashboards').then((m) => m.MyDashboards),
  { ssr: false }
)
/** Loads the native workspace.
 * @returns The My Dashboards page.
 */
export default function DashboardRoute() {
  const { data } = useMetaData()
  const router = useRouter()
  const id = useSearchParams()?.get('id')
  const libraryHref = data?.tables?.myDashboard ? '/app/myDashboard/' : undefined
  useEffect(() => {
    if (libraryHref && !id) router.replace(libraryHref)
  }, [id, libraryHref, router])
  if (!id && libraryHref) return null
  return <Workspace libraryHref={libraryHref} />
}
