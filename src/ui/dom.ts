export function element<T extends HTMLElement = HTMLElement>(id: string, doc: Document = document): T {
  const node = doc.getElementById(id)
  if (!node) throw new Error('Missing element #' + id)
  return node as T
}

export const input = (id: string) => element<HTMLInputElement>(id)
export const select = (id: string) => element<HTMLSelectElement>(id)
