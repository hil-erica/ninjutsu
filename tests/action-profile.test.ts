import test from 'node:test'
import assert from 'node:assert/strict'
import {fromSnapshot,parseProfile,replaceProfile,savedScopes,snapshot,type Profile} from '../src/ui/actionProfile'
import {defaults,keyFor} from '../src/ui/wheelModel'
import {Favorites} from '../src/protocol/v2/catalog'
import {setsKey} from '../src/ui/actionSets'

const scope={robot:'N2H',environment:'N2H.reception'}
function fixture():Profile{
  const wheel=defaults()
  wheel[24]={kind:'motion',label:'nod'}
  wheel[56]={kind:'set',label:'受付',alias:'ご案内'}
  return {format:'ninjutsu.actions',version:2,...scope,wheel,
    favorites:[{kind:'motion',label:'nod'},{kind:'action',label:'handsup'}],
    sets:[{name:'受付',steps:[
      {kind:'motion',label:'nod',speed:1.1,intensity:.75,delayMs:30},
      {kind:'action',label:'handsup',speed:.1,intensity:0,delayMs:10000},
    ]}]}
}
function memory(){
  const m=new Map<string,string>()
  return {data:m,get length(){return m.size},key:(i:number)=>[...m.keys()][i]??null,
    getItem:(k:string)=>m.get(k)??null,setItem:(k:string,v:string)=>m.set(k,v),removeItem:(k:string)=>m.delete(k)}
}

test('portable profiles preserve order, aliases and timings, isolate other robots and environments',()=>{
  const storage=memory(),profile=fixture()
  const extra=[keyFor('N2H','N2H.hall'),setsKey('MH','N2H.reception'),Favorites.keyFor('MH','N2H.reception'),
    'ninjutsu.world.v1.["N2H","N2H.reception","front"]','unrelated','ninjutsu.wheel.v1.invalid']
  for(const key of extra)storage.setItem(key,'untouched')
  const before=snapshot(storage,scope)
  assert.deepEqual(fromSnapshot(scope,before).wheel,defaults().slice(0,32))
  const p=parseProfile('\uFEFF'+JSON.stringify(profile),scope)
  replaceProfile(storage,p,before)
  assert.deepEqual(fromSnapshot(scope,snapshot(storage,scope)),profile)
  assert.deepEqual(savedScopes(storage),[{robot:'MH',environment:scope.environment},{robot:'N2H',environment:'N2H.hall'},scope])
  for(const key of extra)assert.equal(storage.getItem(key),'untouched')
  assert.throws(()=>parseProfile(JSON.stringify(profile),{...scope,robot:'MH'}))
  assert.throws(()=>parseProfile(JSON.stringify(profile),{...scope,environment:'N2H.hall'}))
})

test('v1 profiles round-trip unchanged and wheel lengths must agree with the version',()=>{
  const profile=fixture(),storage=memory()
  const v1={...profile,version:1 as const,wheel:profile.wheel.slice(0,32)}
  replaceProfile(storage,parseProfile(JSON.stringify(v1)),snapshot(storage,scope))
  assert.deepEqual(fromSnapshot(scope,snapshot(storage,scope)),v1)
  assert.throws(()=>parseProfile(JSON.stringify({...v1,version:2})),/枠数/)
  assert.throws(()=>parseProfile(JSON.stringify({...profile,version:1})),/枠数/)
})

test('invalid files and executable or private fields are rejected instead of reaching storage',()=>{
  const p=fixture(),set=p.sets[0]!,step=set.steps[0]!
  for(const bad of [
    {version:3},{format:'other'},{room:'x'},{robot:''},{environment:'../file'},
    {wheel:[null]},{wheel:Array(64).fill({kind:'command',label:'nod'})},
    {wheel:Array(64).fill({...p.wheel[0],entryId:'stale'})},
    {wheel:Array(64).fill({...p.wheel[0],alias:'a'.repeat(19)})},
    {favorites:[{kind:'action',label:'x',controlId:'old'}]},{favorites:[...p.favorites,...p.favorites]},
    {favorites:Array(4097).fill(p.favorites[0])},{sets:[set,set]},{sets:Array(33).fill(set)},
    {sets:[{...set,steps:[]}]},{sets:[{...set,steps:Array(9).fill(step)}]},
    ...[{kind:'face'},{speed:4},{speed:'1'},{intensity:-1},{delayMs:1.5},{delayMs:10001},
      {label:'test;cmd'},{entryId:'old'}].map(change=>({sets:[{...set,steps:[{...step,...change}]}]}))
  ])assert.throws(()=>parseProfile(JSON.stringify({...p,...bad})))
  assert.throws(()=>parseProfile('null'))
  assert.throws(()=>parseProfile('{'))
  assert.throws(()=>parseProfile(' '.repeat(3*1024*1024+1)),/MiB/)
  assert.throws(()=>fromSnapshot(scope,[null,JSON.stringify([{kind:'action',label:'ok',apiKey:'secret'}]),null]))
})

test('replace checks stale previews, clears empty sections and rolls back failed writes',()=>{
  const storage=memory(),p=fixture()
  const initial=snapshot(storage,p)
  storage.setItem(setsKey(p.robot,p.environment),'[]')
  assert.throws(()=>replaceProfile(storage,p,initial),/変更/)
  const expected=snapshot(storage,p)
  for(const failAt of [1,2,3]){
    let n=0
    const flaky={...storage,setItem:(key:string,v:string)=>{
      if(++n===failAt)throw Error('quota')
      storage.setItem(key,v)
    }}
    assert.throws(()=>replaceProfile(flaky,p,expected),/保存/)
    assert.deepEqual(snapshot(storage,p),expected)
  }
  replaceProfile(storage,p,expected)
  const clean={...p,favorites:[],sets:[],wheel:Array(64).fill(null)}
  replaceProfile(storage,clean,snapshot(storage,p))
  assert.deepEqual(fromSnapshot(scope,snapshot(storage,p)),{...clean,version:1,wheel:Array(32).fill(null)})
})
