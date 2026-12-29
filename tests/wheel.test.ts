import test from 'node:test'
import assert from 'node:assert/strict'
import type {Page} from '../src/protocol/v2/catalog'
import {canSend,choices,compactLayout,decodeLayout,defaults,direction,hitSlot,keyFor,loadLayout,resetPage,slotIndex,type Active} from '../src/ui/wheelModel'

test('wheel positions start at 12 o’clock and proceed clockwise',()=>{
  for(let n=0;n<8;n++)for(const offset of [-.38,0,.38]){
    const angle=n*Math.PI/4+offset
    assert.equal(direction(Math.sin(angle),-Math.cos(angle)),n)
  }
})

test('hit tests both rings in every direction and cancels in the centre, gap and beyond the rim',()=>{
  for(let i=0;i<8;i++){
    const a=i*Math.PI/4
    for(const r of [110,200])assert.equal(hitSlot(r*Math.sin(a+Math.PI/8),-r*Math.cos(a+Math.PI/8)),-1)
    for(const [r,slot] of [[0,-1],[65,-1],[110,i],[158,-1],[200,i+8],[241,-1]] as const){
      assert.equal(hitSlot(r*Math.sin(a),-r*Math.cos(a)),slot)
    }
  }
})

test('legacy pages retain their eight original bindings and reset clears only the chosen page on both rings',()=>{
  const legacy=Array.from({length:32},(_,i)=>({kind:'action' as const,label:'action'+i}))
  const slots=decodeLayout(JSON.stringify(legacy))
  assert.deepEqual(compactLayout(slots),legacy)
  for(let page=0;page<4;page++)for(let dir=0;dir<8;dir++){
    const inner=slotIndex(page,dir),outer=slotIndex(page,8+dir)
    assert.equal(slots[inner]?.label,'action'+(page*8+dir))
    assert.equal(slots[outer],null)
    slots[outer]={kind:'action',label:'outer'+(page*8+dir)}
  }
  assert.equal(compactLayout(slots).length,64)
  const before=slots.slice(),initial=defaults()
  resetPage(slots,2)
  for(let i=0;i<64;i++)assert.deepEqual(slots[i],Math.floor(i/8)%4===2?initial[i]:before[i])
  assert.deepEqual(decodeLayout(JSON.stringify(slots)),slots)
})

test('independent layouts per robot and environment, never persist a catalogue or control ID',t=>{
  const cache=new Map<string,string>()
  const original=Object.getOwnPropertyDescriptor(globalThis,'localStorage')
  Object.defineProperty(globalThis,'localStorage',{configurable:true,value:{
    getItem:(key:string)=>cache.get(key)??null
  }})
  t.after(()=>{
    if(original)Object.defineProperty(globalThis,'localStorage',original)
    else Reflect.deleteProperty(globalThis,'localStorage')
  })
  const key=keyFor('N2H','reception')
  const slots=defaults()
  assert.equal(slots.length,64)
  slots[63]={kind:'motion',label:'nod',alias:'外周'}
  slots[24]={kind:'action',label:'handsup',alias:'挙手'}
  cache.set(key,JSON.stringify(slots.map(s=>s&&{...s,entryId:'old',controlId:'old'})))
  assert.deepEqual(loadLayout(key).slots,slots)
  for(const other of [keyFor('N2H','hall'),keyFor('MH','reception')]){
    assert.equal(loadLayout(other).slots[24],null)
    assert.equal(loadLayout(other).slots[63],null)
  }
  cache.set(key,'[invalid')
  assert.ok(loadLayout(key).warning)
  assert.ok(loadLayout(key).slots.every(s=>!s))
  assert.throws(()=>decodeLayout('[]'))
  assert.throws(()=>decodeLayout(JSON.stringify(Array(32).fill({kind:'__proto__',label:'name'}))))
})

test('resolve only the current catalogue, reject unavailable entries and stale or expired sessions',()=>{
  const page:Page={catalogId:'new',environment:'reception',offset:0,total:2,motions:'unity',actions:'unity',entries:[
    {entryId:'fresh',kind:'action',label:'handsup',availability:'ready'},
    {entryId:'blocked',kind:'motion',label:'handsup',availability:'blocked'},
  ]}
  const link={peer:{generation:1},robot:'N2H',control:'active',ready:true,commands:['catalog.play'],
    catalog:{current:page},until:Date.now()+10000,expires:Date.now()+10000,dryRun:false}
  const played:string[]=[]
  const hub={links:new Map([[1,link]]),play:(_:unknown,e:{entryId:string})=>!!played.push(e.entryId)}
  const a={hub,link} as unknown as Active
  const items=choices(a,page)
  assert.ok(canSend(a,page))
  assert.equal(items.get('motion:handsup')?.run,undefined)
  assert.equal(items.get('face:fullsmile')?.run,undefined)
  assert.ok(items.get('action:handsup')?.run?.())
  assert.deepEqual(played,['fresh'])
  assert.ok(!canSend(a,{...page}))
  link.dryRun=true
  assert.ok(!canSend(a,page))
  link.dryRun=false
  link.until=0
  assert.ok(!canSend(a,page))
  link.until=Date.now()+10000
  hub.links.clear()
  assert.ok(!canSend(a,page))
})
