import { isRecord } from './envelope'
import type { Button } from './operations'

export function readButtons(files: unknown[]): Button[] {
  const result: Button[] = []
  const ids = new Set<string>()
  for (const file of files) {
    if (!isRecord(file) || !Array.isArray(file.buttons)) throw new Error('Missing buttons array')
    for (const button of file.buttons) {
      if (!isRecord(button) || typeof button.id !== 'string' || !button.id.trim() ||
          typeof button.label !== 'string' || !button.label.trim() || ids.has(button.id)) {
        throw new Error('Invalid or duplicate button')
      }
      ids.add(button.id)
      result.push(button as Button)
    }
  }
  return result
}
