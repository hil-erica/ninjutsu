import {actionProfileDialog} from './actionProfileDialog'
import type {Scope} from './actionProfile'
import {refreshActionSets} from './actionSets'
import {element} from './dom'
import {editWheel,checkEditor} from './wheelEditor'
import {performanceControls} from './sceneTools'
import type { Link, V2Client } from '../protocol/v2/client'
import { Favorites, sameItem, type Favorite, type Entry } from '../protocol/v2/catalog'

const states = {ready:'', blocked:'許可対象外', ambiguous:'同名の登録あり',
  requiresTarget:'対象指定が必要', unverified:'未確認'}
const title = (item: Favorite) => item.kind === 'motion' ? 'モーション' : 'アクション'

function button(label: string, handler: () => void) {
  const b = document.createElement('button')
  b.type = 'button'
  b.textContent = label
  b.onclick = handler
  return b
}

function canPlay(link: Link, item?: Entry) {
  return item?.availability === 'ready' && link.commands.includes('catalog.play') &&
    !!link.control && Date.now() < Math.min(link.until,link.expires) && !link.dryRun && !link.playback
}

function status(l: Link) {
  const c = l.catalog
  if (c.pending) return '一覧を取得中…'
  if (c.error) return '一覧を取得できません · '+c.error
  const p = c.current
  if (!p) return '一覧なし'
  const n = p.entries.filter(e => e.kind === 'motion').length
  return 'モーション '+(p.motions === 'unity' ? n+'件' : '取得不可')+' ／ アクション '+
    (p.actions === 'unity' ? p.total-n+'件' : '取得不可')
}

export function catalogUI(redraw: () => void) {
  const dialog = document.createElement('dialog')
  dialog.className = 'movement-picker'
  dialog.setAttribute('aria-label','動作の管理')
  document.body.append(dialog)
  let stores = new WeakMap<Link,Favorites>()
  const header = document.createElement('h2')
  const counts = document.createElement('div')
  const filters = document.createElement('div')
  const kind = document.createElement('select')
  kind.setAttribute('aria-label','動作の種類')
  for (const [key,text] of [['all','すべて'],['motion','モーション'],['action','アクション'],['saved','登録済み']] as const)
    kind.add(new Option(text,key))
  const search = document.createElement('input')
  search.type = 'search'
  search.placeholder = '動作名を検索'
  search.setAttribute('aria-label',search.placeholder)
  const list = document.createElement('select')
  list.size = 9
  list.setAttribute('aria-label','動作一覧')
  const info = document.createElement('div')
  info.setAttribute('role','status')
  const footer = document.createElement('div')
  let active: {hub:V2Client; link:Link; saved:Favorites} | undefined
  let displayed: Favorite[] = []
  let generation = ''
  const reload = button('再取得',()=>{ if (active) active.hub.loadCatalog(active.link) })
  const save = button('登録',()=>{
    const item = displayed[list.selectedIndex]
    if (!active || !item) return
    active.saved.toggle(item)
    fill()
    redraw()
  })
  const play = button('実行',()=>{
    const entry = selected()
    if (active && entry && canPlay(active.link,entry)) active.hub.play(active.link,entry,manual.scale())
  })
  const close = button('閉じる',()=>dialog.close())
  play.className = 'movement-play'
  filters.append(kind,search,reload)
  let transfer:ReturnType<typeof actionProfileDialog>|undefined
  function imported({robot,environment}:Scope){
    refreshActionSets(robot,environment)
    stores=new WeakMap()
    if(active&&active.link.robot===robot&&active.link.catalog.current?.environment===environment){
      active.saved=new Favorites(robot,environment)
      stores.set(active.link,active.saved)
      fill(false)
    }
    redraw()
  }
  element('action-profiles').onclick=()=>actionProfileDialog(imported)
  const heading=document.createElement('div')
  heading.className='action-heading'
  const json=button('動作設定のJSON',()=>{
    if(active?.link.catalog.current)transfer=actionProfileDialog(imported,active)
  })
  json.className='action-transfer'
  heading.append(header,json)
  dialog.append(heading,counts,filters,list)
  const manual=performanceControls(dialog,()=>active)
  footer.append(save,play,manual.stop,button('ホイールを編集',()=>{if(active)editWheel(active)}),close)
  dialog.append(info,footer)
  dialog.onclose = ()=>{ active = undefined }

  function selected() {
    const item = displayed[list.selectedIndex]
    return item && active?.link.catalog.current?.entries.find(e=>sameItem(e,item))
  }

  function controls() {
    if (!active) return
    const {link,saved} = active
    manual.update(link)
    const item = displayed[list.selectedIndex]
    const entry = selected()
    save.disabled = !item
    save.textContent = item && saved.items.some(i=>sameItem(i,item)) ? '登録解除' : '登録'
    play.disabled = !canPlay(link,entry)
    reload.disabled = !!link.catalog.pending
    json.disabled = !link.catalog.current
    const reason = item && !entry ? '現在の一覧にありません' : entry ? states[entry.availability] : ''
    info.textContent = [saved.warning,reason,link.dryRun?'DRY RUN':!link.control?'閲覧のみ':'',link.command]
      .filter(Boolean).join(' · ')
    counts.textContent = status(link)+' ／ 登録 '+saved.items.length+'件'
  }

  function fill(keep = true) {
    if (!active) return
    const {link,saved} = active
    const current = link.catalog.current
    const before = keep && displayed[list.selectedIndex]
    generation = current?.catalogId ?? ''
    const query = search.value.trim().toLowerCase()
    const source = kind.value === 'saved' ? saved.items : current?.entries ?? []
    displayed = source.filter(item => (kind.value === 'all' || kind.value === 'saved' || item.kind === kind.value)
      && item.label.toLowerCase().includes(query))
    const marked = new Set(saved.items.map(i=>i.kind+':'+i.label))
    list.replaceChildren(...displayed.map(item => new Option(
      (marked.has(item.kind+':'+item.label)?'登録済み · ':'')+title(item)+' · '+item.label)))
    if (!displayed.length) {
      const empty = new Option(link.catalog.pending?'取得中…':'該当する動作がありません')
      empty.disabled = true
      list.add(empty)
    }
    list.selectedIndex = before ? displayed.findIndex(item=>sameItem(item,before)) : -1
    controls()
  }
  kind.onchange = search.oninput = ()=>fill(false)
  list.onchange = controls

  return {
    sync(hub?: V2Client) {
      checkEditor()
      if(transfer&&(!transfer.valid()||!dialog.open||hub!==active?.hub)){
        transfer.dialog.close()
        transfer=undefined
      }
      if (!active || !dialog.open) return
      const {link} = active
      if (hub !== active.hub || hub.links.get(link.peer.generation) !== link ||
          !link.commands.includes('catalog.get') ||
          (link.catalog.current && header.dataset.environment !== link.catalog.current.environment)) {
        dialog.close()
        return
      }
      if (generation !== (link.catalog.current?.catalogId ?? '')) fill(false)
      else controls()
    },
    row(row: HTMLElement, hub: V2Client, link: Link) {
      if (!link.commands.includes('catalog.get')) return
      const page = link.catalog.current
      if (!page) {
        const retry = button(status(link)+(link.catalog.error?' · 再取得':''),()=>hub.loadCatalog(link))
        retry.disabled = !!link.catalog.pending
        row.append(retry)
        return
      }
      const prev = stores.get(link)
      const saved = prev && prev.key === Favorites.keyFor(link.robot,page.environment)
        ? prev : new Favorites(link.robot,page.environment)
      stores.set(link,saved)
      const manage = button('動作を管理 · '+saved.items.length,()=>{
        active = {hub,link,saved}
        header.textContent = link.robot+' ／ '+page.environment
        header.dataset.environment = page.environment
        kind.value = 'all'
        search.value = ''
        fill(false)
        dialog.showModal()
        search.focus()
      })
      manage.title = page.environment+' · '+status(link)
      row.append(manage)
    }
  }
}
