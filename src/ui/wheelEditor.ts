import {button,dial} from './wheelDial'
import {choices,compactLayout,favoriteKeys,groups,keyFor,loadLayout,refKey,resetPage,shortcut,slotIndex,slotName,type Active} from './wheelModel'

let editing:{dialog:HTMLDialogElement;valid:()=>boolean}|undefined
export function checkEditor(){
  if(editing&&!editing.valid())editing.dialog.close()
}
export function editWheel(active:Active,initialPage=0){
  const {hub,link}=active,page=link.catalog.current
  if(!page||editing)return
  const valid=()=>hub.links.get(link.peer.generation)===link&&link.catalog.current===page&&link.ready
  const key=keyFor(link.robot,page.environment)
  const {slots,warning}=loadLayout(key)
  const items=choices(active,page)
  const favorites=favoriteKeys(link.robot,page.environment)
  let tab=initialPage,index=0,dirty=false
  const dialog=document.createElement('dialog')
  dialog.className='wheel-editor'
  dialog.setAttribute('aria-label','動作ホイールの編集')
  const title=document.createElement('h2')
  title.textContent='動作ホイールの編集'
  const env=document.createElement('p')
  env.textContent=link.robot+'　/　'+page.environment+'　·　このブラウザに保存'
  const body=document.createElement('section')
  const left=document.createElement('section'),right=document.createElement('section')
  const heading=document.createElement('strong'),info=document.createElement('div')
  info.className='wheel-description'
  const status=document.createElement('span')
  status.setAttribute('role','status')
  const notice=(s:string)=>{status.textContent=s}
  const filter=document.createElement('select'),query=document.createElement('input')
  filter.setAttribute('aria-label','候補の種類')
  filter.add(new Option('すべて',''))
  filter.add(new Option('登録済み','saved'))
  for(const [kind,label] of Object.entries(groups))filter.add(new Option(label,kind))
  query.type='search';query.placeholder='名前で検索'
  query.setAttribute('aria-label','ホイール候補の検索')
  const row=document.createElement('div')
  row.append(filter,query)
  const list=document.createElement('select')
  list.size=8;list.setAttribute('aria-label','割り当て候補')
  const alias=document.createElement('input')
  alias.placeholder='表示名（省略可）';alias.maxLength=18
  alias.setAttribute('aria-label','ホイールの表示名')
  const assign=button('この方向に割り当て',()=>{
    const item=items.get(list.value)
    if(!item?.run)return
    const name=alias.value.trim()
    slots[slotIndex(tab,index)]={kind:item.kind,label:item.label,...(name?{alias:name}:{})}
    change()
  })
  assign.className='wheel-primary'
  const clear=button('割り当て解除',()=>{slots[slotIndex(tab,index)]=null;change()})
  const actions=document.createElement('div')
  actions.append(clear,assign)
  const preview=dial(items,slots,i=>{index=i;selectSlot()},i=>{tab=i;selectSlot()},true)
  function change(){
    dirty=true
    selectSlot()
    notice('変更を保存してください')
  }
  function candidates(value?:string){
    const q=query.value.trim().toLowerCase()
    const options:HTMLOptionElement[]=[]
    for(const [k,item] of items){
      if(filter.value==='saved'?!favorites.has(k):filter.value&&filter.value!==item.kind)continue
      if(!(item.title+' '+item.label).toLowerCase().includes(q))continue
      const o=new Option(groups[item.kind]+' · '+item.title+(item.run?'':'（使用不可）'),k)
      o.disabled=!item.run
      options.push(o)
    }
    list.replaceChildren(...options)
    list.selectedIndex=options.findIndex(o=>!o.disabled&&(!value||o.value===value))
    assign.disabled=!items.get(list.value)?.run
  }
  function selectSlot(){
    const slot=slots[slotIndex(tab,index)]
    preview.draw(tab,index,'編集中','枠を選択')
    heading.textContent=slotName(index)+'　'+shortcut(index).replace('⇧','Shift + ')
    info.textContent=slot?groups[slot.kind]+' · '+slot.label:'未割当'
    clear.disabled=!slot
    filter.value=query.value=''
    alias.value=slot?.alias??''
    candidates(slot?refKey(slot):undefined)
  }
  filter.onchange=query.oninput=()=>{alias.value='';candidates()}
  list.onchange=()=>{alias.value='';assign.disabled=!items.get(list.value)?.run}
  const footer=document.createElement('footer')
  const reset=button('このページを初期化',()=>{
    resetPage(slots,tab)
    change()
  })
  const save=button('保存',()=>{
    if(!valid())return dialog.close()
    try{localStorage.setItem(key,JSON.stringify(compactLayout(slots)))}
    catch{notice('保存できません。ブラウザの保存設定を確認してください。');return}
    dirty=false
    dialog.close()
  })
  save.className='wheel-primary'
  const cancel=button('キャンセル',()=>dialog.close())
  footer.append(reset,status,cancel,save)
  left.append(preview.bar,preview.ring)
  right.append(heading,info,row,list,alias,actions)
  body.append(left,right)
  dialog.append(title,env,body,footer)
  selectSlot()
  notice(warning||'内周と外周に各8枠。編集では実行されません')
  dialog.onclose=()=>{editing=undefined;dialog.remove()}
  dialog.oncancel=e=>{
    if(dirty){e.preventDefault();notice('変更を破棄するには「キャンセル」を押します')}
  }
  editing={dialog,valid}
  document.body.append(dialog)
  dialog.showModal()
}
