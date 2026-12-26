import { preview } from 'vite'
import type { FullConfig } from '@playwright/test'

export default async function start({ projects }: FullConfig) {
  const url = new URL(projects[0]!.use.baseURL!)
  const server = await preview({
    base: url.pathname,
    preview: { host: url.hostname, port: Number(url.port), strictPort: true },
  })
  return () => server.close()
}
