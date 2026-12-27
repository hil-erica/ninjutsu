import { test, expect } from '@playwright/test'
import { build } from 'vite'

test('v2 media | fresh frames before connect, fixed port, no WebM before ready', async ({page}) => {
  const bundle = await build({configFile:false, logLevel:'silent', publicDir:false, build:{
    write:false, lib:{entry:'src/adapters/bridge/media-socket.ts',formats:['iife'],name:'bridge'},
  }})
  await page.goto('kagebunshin.html')
  const output = Array.isArray(bundle) ? bundle[0] : bundle
  await page.addScriptTag({content:output.output[0].code})
  const result = await page.evaluate(async () => {
    const errors = [], sent = []
    const canvas = document.createElement('canvas')
    const ctx = canvas.getContext('2d')
    const timer = setInterval(() => ctx.fillRect(0,0,10,10), 30)
    const video = canvas.captureStream(20)
    let socket, url
    const outputs = new bridge.MediaSockets({live:true,streaming:true,streamVp9:false,
      mediaProtocol:'v2',robotId:'MH1',cameraIds:['front','left'],
      mediaUrl:'wss://127.0.0.1',localPort:8100,remotePort:8200},
      e => { if (e) errors.push(e) }, (address,protocol) => {
        url = address
        socket = {readyState:1,bufferedAmount:0, protocol,send:part=>sent.push(part),close(){}}
        queueMicrotask(() => socket.onopen?.())
        return socket
      })
    const source = {file:'test.webm',tracks:video.getTracks(),remote:false,key:'cam',
      video:true,trackId:1,publicationId:'pub_1'}
    outputs.start(source)
    const early = !!socket
    const wait = ms => new Promise(resolve=>setTimeout(resolve,ms))
    for (let i=0;i<80 && !sent.length && !errors.length;i++) await wait(50)
    if (!sent.length) throw new Error(JSON.stringify(errors))
    const p = JSON.parse(sent[0])
    await wait(160)
    const before = sent.length
    socket.onmessage({data:JSON.stringify({v:2,type:'media.ready',id:crypto.randomUUID(),
      from:'MH1',to:'bridge',sessionId:p.sessionId,replyTo:p.id,seq:1,timestamp:Date.now(),
      ttlMs:3000,payload:{streamId:p.sessionId,maxChunkBytes:4194304}})})
    for (let i=0;i<50 && sent.length < 3;i++) await wait(40)
    const binary = sent[1] instanceof Blob
    outputs.sync([{...source,publicationId:'replaced'}])
    const stopped = !outputs.status('cam')
    outputs.dispose()
    clearInterval(timer)
    video.getTracks().forEach(t=>t.stop())
    return {early,url,protocol:socket.protocol,before,binary,stopped,p}
  })
  expect(result).toMatchObject({early:false,url:'wss://127.0.0.1:8101/v2/media',
    protocol:'teleexistence.media.v2',before:1,binary:true,stopped:true,
    p:{type:'media.open',payload:{cameraId:'left',publicationId:'pub_1',trackId:1,codec:'vp8'}}})
})
