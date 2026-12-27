import test from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { Catalog, Favorites, type Page } from '../src/protocol/v2/catalog'
import type { Packet } from '../src/protocol/v2/wire'

const trace:Packet[] = JSON.parse(readFileSync('docs/protocol/v2/examples.json','utf8')).catalogTrace
const [first,last] = trace.filter(t=>t.type === 'catalog.page') as [Packet,Packet]

test('catalog publishes only a complete generation and ignores replaced requests',()=>{
  const catalog = new Catalog()
  const sent:unknown[] = []
  const request = (p:unknown) => {
    sent.push(p)
    return sent.length === 1 ? first.replyTo : last.replyTo
  }
  catalog.load(request)
  catalog.receive(last,request)
  assert.equal(sent.length,1)
  catalog.receive(first,request)
  assert.equal(sent.length,2)
  assert.equal(catalog.current,undefined)
  assert.deepEqual(sent[1],{catalogId:first.payload.catalogId,offset:1})
  catalog.receive(last,request)
  const current = (catalog as Catalog).current!
  assert.deepEqual(current.entries.map(e=>e.label),['nod','handsup'])
  catalog.load(request)
  assert.equal(catalog.current,undefined)
})

test('catalog rejects mixed generations, duplicate IDs and gaps',()=>{
  for (const changes of [{environment:'N2H.teleope'}, {total:4}, {offset:0},
      {catalogId:crypto.randomUUID()}, {entries:first.payload.entries}, {entries:[]}]) {
    const c = new Catalog()
    c.load(()=>first.replyTo)
    c.receive(first,()=>last.replyTo)
    c.receive({...last,payload:{...last.payload,...changes}},()=>undefined)
    assert.ok(c.error)
    assert.equal(c.current,undefined)
    assert.equal(c.pending,undefined)
  }
})

test('favorites persist only names and kinds per robot and Unity environment', t=>{
  const cache = new Map<string,string>()
  const original = Object.getOwnPropertyDescriptor(globalThis,'localStorage')
  Object.defineProperty(globalThis,'localStorage',{configurable:true,value:{
    getItem:(key:string)=>cache.get(key), setItem:(key:string,value:string)=>cache.set(key,value)
  }})
  t.after(()=>{
    if (original) Object.defineProperty(globalThis,'localStorage',original)
    else Reflect.deleteProperty(globalThis,'localStorage')
  })
  const list = new Favorites('r1','N2H.reception')
  const item = (last.payload as Page).entries[0]!
  list.toggle(item)
  assert.deepEqual(JSON.parse(cache.get(list.key)!),[{kind:'action',label:'handsup'}])
  assert.equal(new Favorites('r2','N2H.reception').items.length,0)
  assert.equal(new Favorites('r1','N2H.teleope').items.length,0)
  const restored = new Favorites('r1','N2H.reception')
  restored.toggle({kind:'motion',label:item.label})
  assert.equal(restored.items.length,2)
  restored.toggle(item)
  assert.deepEqual(new Favorites('r1','N2H.reception').items,[{kind:'motion',label:item.label}])
  cache.set(list.key,'{broken')
  assert.ok(new Favorites('r1','N2H.reception').warning)
})
