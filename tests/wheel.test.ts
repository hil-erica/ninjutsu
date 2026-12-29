import test from 'node:test'
import assert from 'node:assert/strict'
import type {Page} from '../src/protocol/v2/catalog'
import {canSend,choices,decodeLayout,defaults,direction,keyFor,loadLayout,type Active} from '../src/ui/wheelModel'

test('wheel positions start at 12 o’clock and proceed clockwise',()=>{
  for(let n=0;n<8;n++)for(const offset of [-.38,0,.38]){
    const angle=n*Math.PI/4+offset
    assert.equal(direction(Math.sin(angle),-Math.cos(angle)),n)
  }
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
  assert.equal(slots.length,32)
  slots[24]={kind:'action',label:'handsup',alias:'挙手'}
  cache.set(key,JSON.stringify(slots.map(s=>s&&{...s,entryId:'old',controlId:'old'})))
  assert.deepEqual(loadLayout(key).slots,slots)
  for(const other of [keyFor('N2H','hall'),keyFor('MH','reception')]){
    assert.equal(loadLayout(other).slots[24],null)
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
