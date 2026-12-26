import { defineConfig } from '@playwright/test'
import { existsSync } from 'node:fs'

const baseURL = 'http://127.0.0.1:4193/check/ninjutsu/'
const channel = process.env.PW_CHANNEL ??
  (existsSync('C:/Program Files/Google/Chrome/Application/chrome.exe') ? 'chrome' : undefined)

export default defineConfig({
  testDir: './tests/browser',
  testMatch: '**/*.spec.{ts,mjs}',
  workers: 1,
  timeout: 15000,
  use: { baseURL, channel, serviceWorkers: 'block' },
  globalSetup: './tests/browser/preview.ts',
})
