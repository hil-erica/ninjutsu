import { readFileSync } from 'node:fs'

const url = new URL('../../docs/compatibility/v1-samples.json', import.meta.url)
export const samples = JSON.parse(readFileSync(url, 'utf8'))

export function scenario({ id, as, action, input }) {
  return { id, as, action, input: structuredClone(input) }
}
