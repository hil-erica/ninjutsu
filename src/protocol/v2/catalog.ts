import type { Packet } from './wire'

export type Kind = 'motion' | 'action'
export type Favorite = { kind: Kind; label: string }
export type Entry = Favorite & {
  entryId: string
  availability: 'ready' | 'blocked' | 'ambiguous' | 'unverified' | 'requiresTarget'
}
export type Page = {
  catalogId: string; environment: string; motions: 'unity' | 'unavailable'
  actions: 'unity' | 'unavailable'; offset: number; total: number; entries: Entry[]
}

type RequestPage = (payload: Packet['payload']) => string | undefined

// Only publish a complete, contiguous generation to the UI.
export class Catalog {
  current?: Page
  pending?: { id:string; until:number }
  error = ''
  private partial?: Page
  private ids = new Set<string>()
  private names = new Set<string>()

  clear(error = '') {
    this.pending = this.partial = this.current = undefined
    this.ids.clear()
    this.names.clear()
    this.error = error
  }

  load(request: RequestPage) {
    this.clear()
    this.fetch(request, {})
  }

  private fetch(request: RequestPage, payload: Packet['payload']) {
    const id = request(payload)
    if (id) this.pending = {id, until:Date.now()+3000}
    else this.clear('送信失敗')
  }

  receive(packet: Packet, request: RequestPage) {
    if (!this.pending || packet.replyTo !== this.pending.id) return
    if (Date.now() >= this.pending.until) return this.clear('応答なし')
    if (packet.type === 'error') return this.clear(String(packet.payload.code))
    const page = packet.payload as Page
    const first = this.partial
    if (page.offset !== (first?.entries.length ?? 0) ||
        (first && (first.catalogId !== page.catalogId || first.total !== page.total ||
          first.environment !== page.environment || first.actions !== page.actions ||
          first.motions !== page.motions)) ||
        page.offset + page.entries.length > page.total || (!page.entries.length && page.total) ||
        (page.actions === 'unavailable' && page.motions === 'unavailable')) return this.clear('一覧の不整合')
    for (const item of page.entries) {
      const key = item.kind + ':' + item.label
      if (this.ids.has(item.entryId) || this.names.has(key) ||
          (item.kind === 'motion' ? page.motions : page.actions) !== 'unity') return this.clear('項目の不整合')
      this.ids.add(item.entryId)
      this.names.add(key)
    }
    const all = first ?? {...page,entries:[]}
    all.entries.push(...page.entries)
    if (all.entries.length !== all.total) {
      this.partial = all
      return this.fetch(request, {catalogId:all.catalogId,offset:all.entries.length})
    }
    this.clear()
    this.current = all
  }
}

export function sameItem(a: Favorite, b: Favorite) {
  return a.kind === b.kind && a.label === b.label
}

// Persist names only. Session IDs, privileges and executable payloads never enter storage.
export class Favorites {
  readonly key: string
  items: Favorite[] = []
  warning = ''

  static readonly prefix = 'ninjutsu.v2.favorites.'
  static keyFor(robot: string, environment: string) {
    return Favorites.prefix + JSON.stringify([robot,environment])
  }

  constructor(robot: string, environment: string) {
    this.key = Favorites.keyFor(robot,environment)
    try {
      const data: unknown = JSON.parse(localStorage.getItem(this.key) ?? '[]')
      if (!Array.isArray(data) || data.length > 4096) throw new Error()
      const seen = new Set<string>()
      for (const item of data) {
        if (!item || !['motion','action'].includes(item.kind) ||
            typeof item.label !== 'string' || !item.label || [...item.label].length > 96) continue
        const k = item.kind + ':' + item.label
        if (!seen.has(k)) this.items.push({kind:item.kind,label:item.label})
        seen.add(k)
      }
    } catch { this.warning = '登録を読み込めませんでした' }
  }

  toggle(item: Favorite) {
    const index = this.items.findIndex(x => sameItem(x,item))
    if (index >= 0) this.items.splice(index,1)
    else if (this.items.length < 4096) this.items.push({kind:item.kind,label:item.label})
    else { this.warning = '登録上限に達しました'; return }
    try {
      localStorage.setItem(this.key, JSON.stringify(this.items))
      this.warning = ''
    } catch { this.warning = '保存できないため、今回の接続でのみ有効です' }
  }
}
