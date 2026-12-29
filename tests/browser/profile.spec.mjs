import {test,expect} from '@playwright/test'
import {readFileSync} from 'node:fs'
import {randomUUID} from 'node:crypto'
import {certificate} from '../lan/certificate.mjs'
import {startServer} from '../../server/signaling/server.mjs'

const scope=['N2H','N2H.reception']
const keys=['ninjutsu.wheel.v1.','ninjutsu.v2.favorites.','ninjutsu.combinations.v1.'].map(s=>s+JSON.stringify(scope))
const wheel=Array(32).fill(null)
wheel[24]={kind:'set',label:'受付の挨拶',alias:'挨拶'}
wheel[28]={kind:'action',label:'bothhand_base',alias:'基本姿勢'}
const favorites=[{kind:'motion',label:'nod'},{kind:'action',label:'handsup'}]
const sets=[{name:'受付の挨拶',steps:[
  {kind:'motion',label:'nod',speed:1,intensity:.9,delayMs:0},
  {kind:'action',label:'handsup',speed:1.2,intensity:.8,delayMs:400}
]}]
const profile={format:'ninjutsu.actions',version:1,robot:scope[0],environment:scope[1],wheel,favorites,sets}
const button=(d,name)=>d.getByRole('button',{name,exact:true})
async function open(p){
  if(!await p.locator('#action-profiles').isVisible())await p.locator('#settingModal summary').click()
  await p.locator('#action-profiles').click()
  return p.getByRole('dialog',{name:'動作設定のJSON'})
}
async function download(p,dialog,expected=profile){
  const [file]=await Promise.all([p.waitForEvent('download'),button(dialog,'エクスポート').click()])
  expect(file.suggestedFilename()).toBe('ninjutsu-actions-N2H-N2H.reception.json')
  const buffer=readFileSync(await file.path())
  expect(JSON.parse(buffer.toString())).toEqual(expected)
  return {name:file.suggestedFilename(),mimeType:'application/json',buffer}
}

test('SkyWay and HTTPS LAN exchange offline profiles across isolated browsers without sending data',async({page,playwright,channel})=>{
  test.setTimeout(40000)
  const tls=certificate(),origin='https://127.0.0.1:18447'
  const live=startServer({...tls,port:18447,origins:[origin],robotOrigins:['http://127.0.0.1:18448'],
    rooms:[{id:'reception',robots:[{user:'robot',robotId:'N2H',token:randomUUID()}]}]})
  const b=await playwright.chromium.launch({channel,args:['--ignore-certificate-errors-spki-list='+tls.pin]})
  try{
    const lan=await b.newPage({locale:'ja-JP',viewport:{width:390,height:840}})
    const errors=[],sockets=[]
    for(const p of [page,lan]){
      p.on('pageerror',e=>errors.push(e.message))
      p.on('websocket',ws=>sockets.push(ws.url()))
    }
    await page.goto('kagebunshin.html')
    await expect(page.locator('#connection-mode')).toHaveValue('skyway')
    await page.evaluate(({keys,profile})=>{
      localStorage.setItem('unrelated','private')
      for(const [i,data] of [profile.wheel,profile.favorites,profile.sets].entries())
        localStorage.setItem(keys[i],JSON.stringify(data))
    },{keys,profile})
    const source=await open(page)
    const file=await download(page,source)
    await lan.goto(origin)
    await expect(lan.locator('#connection-mode')).toHaveValue('lan')
    const target=await open(lan)
    await expect(button(target,'エクスポート')).toBeDisabled()
    const upload=target.locator('input[type=file]')
    await upload.setInputFiles({...file,buffer:Buffer.from('{"version":9}')})
    await expect(target.getByRole('status')).toContainText('バージョン')
    await upload.setInputFiles(file)
    await expect(target.locator('strong')).toHaveText('N2H ／ N2H.reception')
    await target.locator('summary').click()
    await expect(target.locator('pre')).toContainText('受付の挨拶')
    await expect(target.locator('pre')).toContainText('400 ms')
    expect(await target.evaluate(d=>d.scrollWidth<=d.clientWidth)).toBe(true)
    await button(target,'キャンセル').click()
    expect(await lan.evaluate(keys=>keys.map(k=>localStorage.getItem(k)),keys)).toEqual([null,null,null])
    await upload.setInputFiles(file)
    await button(target,'この環境に取り込む').click()
    await expect(target.getByRole('status')).toContainText('取り込みました')
    await lan.reload()
    const restored=await open(lan)
    await download(lan,restored)
    await restored.locator('input[type=file]').setInputFiles(file)
    await expect(button(restored,'この環境を上書き')).toBeEnabled()
    await button(restored,'キャンセル').click()
    const expanded={...profile,version:2,wheel:[...wheel,...Array(32).fill(null)]}
    expanded.wheel[56]={kind:'motion',label:'nod',alias:'うなずく'}
    await page.evaluate(({key,wheel})=>localStorage.setItem(key,JSON.stringify(wheel)),
      {key:keys[0],wheel:expanded.wheel})
    await button(source,'閉じる').click()
    const updated=await download(page,await open(page),expanded)
    await restored.locator('input[type=file]').setInputFiles(updated)
    await restored.locator('summary').click()
    await expect(restored.locator('pre')).toContainText('内周 上　挨拶')
    await expect(restored.locator('pre')).toContainText('外周 上　うなずく')
    await button(restored,'この環境を上書き').click()
    await lan.reload()
    await download(lan,await open(lan),expanded)
    expect(errors).toEqual([])
    expect(sockets).toEqual([])
  }finally{
    await b.close()
    live.hub.stop();live.server.close();tls.dispose()
  }
})
