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

/** @file Production Studio contract against the disposable QBit Studio browser test host. */
import { defineConfig, devices } from '@playwright/test'

const port = Number(process.env.QQQ_E2E_PORT ?? 57952)
if (!Number.isInteger(port) || port <= 1024 || port > 65535) throw new Error('Invalid Studio browser port')
const baseURL = `http://127.0.0.1:${port}`

export default defineConfig({
  testDir: './tests/studio-live',
  retries: 0,
  workers: 1,
  forbidOnly: true,
  timeout: 75_000,
  expect: { timeout: 12_000 },
  reporter: 'list',
  use: {
    ...devices['Desktop Chrome'],
    baseURL,
    viewport: { width: 1420, height: 908 },
    screenshot: 'only-on-failure',
  },
  webServer: {
    command: 'node scripts/e2e-server.mjs',
    url: baseURL,
    env: { QQQ_E2E_PORT: String(port) },
    reuseExistingServer: false,
    timeout: 60_000,
  },
})
