export function element<T extends HTMLElement = HTMLElement>(id: string, doc: Document = document): T {
  const node = doc.getElementById(id)
  if (!node) throw new Error('Missing element #' + id)
  return node as T
}

export const input = (id: string) => element<HTMLInputElement>(id)
export const select = (id: string) => element<HTMLSelectElement>(id)

// Dismiss an open dialog without passing the click to a video underneath.
export function closeOnBackdrop(dialog: HTMLDialogElement) {
  dialog.onclick = event => {
    if (event.target !== dialog) return
    const box = dialog.getBoundingClientRect()
    if (event.clientX < box.left || event.clientX > box.right || event.clientY < box.top || event.clientY > box.bottom) dialog.close()
  }
}

// Keep the video element and its playback state when reordering existing tiles.
export function placeItem(parent: HTMLElement, item: HTMLElement, before: Element | null) {
  if (item.isConnected && 'moveBefore' in parent && typeof parent.moveBefore === 'function') {
    parent.moveBefore(item, before)
  } else parent.insertBefore(item, before)
}
