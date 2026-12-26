import { readdirSync } from 'node:fs'
import { resolve } from 'node:path'
import { defineConfig } from 'vite'

export default defineConfig({
  base: './',
  appType: 'mpa',
  build: {
    rolldownOptions: {
      input: readdirSync('.').filter(file => file.endsWith('.html')).map(file => resolve(file)),
    },
  },
})
