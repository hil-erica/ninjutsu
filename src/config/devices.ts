import type { Camera } from './preferences'

export function restoreCameras(available: Camera[], saved: Camera[] | null) {
  const remaining = available.map((camera, previewIndex) => ({ ...camera, previewIndex }))
  const selected: Camera[] = []
  for (const camera of saved ?? []) {
    let index = remaining.findIndex(c => c.videoid && c.videoid === camera.videoid)
    if (index < 0) index = remaining.findIndex(c => c.label && c.label === camera.label)
    if (index >= 0) selected.push(...remaining.splice(index, 1))
  }
  return [
    ...selected.map(camera => ({ ...camera, checked: true })),
    ...remaining.map(camera => ({ ...camera, checked: saved === null })),
  ]
}
