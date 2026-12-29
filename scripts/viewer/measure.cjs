'use strict'
// Optional Playwright checks for a private two-peer replay session. Only totals are collected.
const assert=require('node:assert/strict')
const fs=require('node:fs')

exports.install=async page=>{
  await page.addInitScript(()=>{
    const peers=new Set()
    const old=window.RTCPeerConnection
    window.RTCPeerConnection=new Proxy(old,{construct(target,args){
      const pc=Reflect.construct(target,args)
      peers.add(pc)
      return pc
    }})
    const measure={draws:0,upload:0,frames:[],long:0,calls:0,pixels:0,active:false}
    const context=WebGL2RenderingContext.prototype
    for(const name of ['drawElementsInstanced','drawArraysInstanced','texSubImage2D','texImage2D']){
      const draw=context[name]
      context[name]=function(...args){
        if(this.canvas.closest?.('.scene-stage')){
          if(name.startsWith('tex')){
            if(args.some(a=>a instanceof HTMLVideoElement))measure.upload++
          }else{
            measure.draws++
            measure.pixels=this.drawingBufferWidth*this.drawingBufferHeight
          }
        }
        return draw.apply(this,args)
      }
    }
    const raf=window.requestAnimationFrame.bind(window)
    window.requestAnimationFrame=fn=>raf(t=>{
      const before=measure.draws,start=performance.now()
      fn(t)
      if(measure.active && measure.draws>before)measure.frames.push(performance.now()-start)
    })
    new PerformanceObserver(list=>{if(measure.active)measure.long+=list.getEntries().length})
      .observe({type:'longtask'})
    window.viewerSample=async reset=>{
      const stats={videos:0,dc:0,bytes:0,messages:0,decoded:0,dropped:0,media:0,freezes:0}
      for(const pc of peers){
        if(pc.connectionState==='closed')continue
        for(const r of (await pc.getStats()).values()){
          if(r.type==='inbound-rtp' && r.kind==='video'){
            stats.videos++;stats.decoded+=r.framesDecoded||0;stats.dropped+=r.framesDropped||0
            stats.freezes+=r.freezeCount||0;stats.media+=r.bytesReceived||0
          }
          if(r.type==='data-channel'){
            stats.dc++;stats.bytes+=r.bytesReceived||0;stats.messages+=r.messagesReceived||0
          }
        }
      }
      if(reset){measure.active=true;measure.long=measure.draws=measure.upload=0;measure.frames=[]}
      else measure.active=false
      return {...stats,...measure,time:performance.now()}
    }
  })
}

exports.run=async({op,delay,dir,log,view})=>{
  const save=async key=>op.screenshot({path:dir+'/viewer-'+key+'.png'})
  const panel=op.locator('.scene-viewer')
  const btn=name=>panel.getByRole('button',{name,exact:true})
  const active=panel.locator('output')
  const canvas=panel.locator('.scene-stage canvas')
  const movie=op.locator('#main article.received video').first()
  const cdp=await op.context().newCDPSession(op)
  await cdp.send('Performance.enable')
  const perf=async()=>Object.fromEntries((await cdp.send('Performance.getMetrics')).metrics.map(m=>[m.name,m.value]))
  const results=[]
  async function record(mode){
    await delay(1250)
    const start=await perf(),a=await op.evaluate(()=>window.viewerSample(true))
    await delay(12000)
    const b=await op.evaluate(()=>window.viewerSample(false)),end=await perf()
    const secs=(b.time-a.time)/1000,per=k=>(b[k]-a[k])/secs
    const sorted=b.frames.sort((a,b)=>a-b),p=f=>sorted[Math.floor(f*sorted.length)]??null
    const data=JSON.parse(JSON.stringify({mode,secs,webglFPS:b.frames.length/secs,drawMs50:p(.5),drawMs95:p(.95),
      uploads:b.upload,taskPct:100*(end.TaskDuration-start.TaskDuration)/secs,heapMiB:end.JSHeapUsedSize/1048576,
      longTasks:b.long,decodedFPS:per('decoded'),dropped:b.dropped-a.dropped,
      freezes:b.freezes-a.freezes,dataKbps:per('bytes')*.008,mediaKbps:per('media')*.008,
      channels:b.dc,videoTracks:b.videos,canvasPixels:b.pixels},(_,v)=>typeof v==='number'?+v.toFixed(3):v))
    results.push(data)
    fs.writeFileSync(dir+'/world-metrics.json',JSON.stringify(results,null,2))
    log('viewer-bench',JSON.stringify(data))
  }
  const open=async()=>{
    await op.locator('#control-toggle').click()
    await op.getByRole('button',{name:'2D・3DViewer',exact:true}).click({timeout:4000})
  }
  const close=async()=>{
    await btn('閉じる').click()
    await op.locator('#control-panel .tool-close').click()
  }
  const expectID=async id=>{
    await op.waitForFunction(id=>{
      const t=document.querySelector('.scene-viewer output')?.textContent||''
      return t.includes('選択 '+id+'　') && t.includes('sent / OK')
    },id,{timeout:3300})
    log('viewer-select',await active.innerText())
  }
  await op.bringToFront()
  await op.locator('.scene-overlay').first().waitFor({state:'visible',timeout:14000})
  await delay(600)
  await save('live')
  await open()
  await canvas.waitFor({state:'visible',timeout:9000})
  await op.waitForFunction(()=>document.querySelectorAll('.scene-tags button').length>3,null,{timeout:6500})
  await delay(800)
  const drawer=panel.locator('aside.world-tools')
  const test=async()=>{
    await op.waitForFunction(()=>document.querySelector('.scene-viewer output')?.textContent.includes('ロボット 1台'),null,{timeout:12500})
    await btn('空間設定・操作').click()
    await btn('設定を初期化').click()
    await btn('完了').click()
    await btn('guide_light').waitFor({timeout:5000})
    await save('world')
    log('world-sources',await active.innerText())
    await btn('guide_light').click()
    await expectID('guide_light')
    await btn('空間設定・操作').click()
    await drawer.getByLabel('センサー画角').selectOption('diagonal')
    await drawer.getByLabel('指定画角').fill('85')
    await drawer.getByLabel('指定画角').press('Tab')
    await delay(350)
    await save('optics')
    await btn('完了').click()
    await btn('センサー視点').click()
    await delay(360)
    log('world-optics',await active.innerText())
    await save('sensor')
    await btn('2D 投影').click()
    await delay(270)
    assert.ok((await active.innerText()).includes('手動'))
    await panel.locator('.scene-planar').click({position:{x:24,y:35}})
    await expectID('指定位置')
    await btn('3DViewer').click()
    await btn('視点を戻す').click()
    await btn('空間設定・操作').click()
    await btn('設定を初期化').click()
    log('world-camera reset')
    await drawer.getByText('視線・動作対象',{exact:true}).click()
    await drawer.getByLabel('動かす部位').selectOption('action')
    await drawer.getByLabel('指令方式').selectOption('action')
    await drawer.getByLabel('視線速度').fill('1.2')
    await drawer.getByLabel('視線速度').press('Tab')
    await btn('完了').click()
    await btn('guide_light').click()
    await expectID('guide_light')
    await btn('空間設定・操作').click()
    await drawer.getByText('表情・感情・再生設定',{exact:true}).click()
    await drawer.getByLabel('表情',{exact:true}).selectOption('fullsmile')
    await drawer.getByLabel('強度').fill('0.7')
    await drawer.getByLabel('再生速度').fill('1.2')
    await drawer.getByLabel('快・不快').fill('0.2')
    await drawer.getByLabel('遷移時間 (秒)').scrollIntoViewIfNeeded()
    await save('manual')
    for(const command of ['表情を再生','感情を適用','関心度を適用']){
      await btn(command).click()
      await delay(720)
      log('world-command',command,await active.innerText())
      assert.match(await active.innerText(),/(sent|applied) \/ OK/)
    }
    await drawer.getByText('モーション・アクション',{exact:true}).click()
    await drawer.getByPlaceholder('名前で絞り込み').fill('nod')
    const list=drawer.getByLabel('空間で実行する動作')
    const entry=await list.locator('option').filter({hasText:/ · nod$/}).first().getAttribute('value',{timeout:3000})
    await list.selectOption(entry)
    await btn('動作を実行').click()
    await delay(800);log('world-command','nod',await active.innerText())
    assert.match(await active.innerText(),/sent \/ OK/)
    const preset=drawer.getByLabel('手動操作プリセット')
    const n=(await preset.locator('option').count())-1
    log('world-presets',n)
    await btn('セットに追加').click()
    await drawer.getByLabel('開始遅延 (ms)').fill('400')
    await drawer.getByPlaceholder('名前で絞り込み').fill('face_fullsmile')
    await btn('セットに追加').click()
    assert.equal(await drawer.locator('.action-sets li').count(),2)
    const testName='test-'+Date.now()
    await drawer.getByPlaceholder('セット名').fill(testName)
    await btn('セットを保存').click()
    const sets=drawer.getByLabel('保存した動作セット')
    await sets.selectOption({index:0})
    await sets.selectOption({label:testName})
    await btn('セットを実行').click()
    await delay(950)
    log('world-command','nod + face_fullsmile',await active.innerText())
    assert.match(await active.innerText(),/sent \/ OK/)
    await save('combo')
    await btn('保存を解除').click()
    await preset.selectOption({label:'両手を下ろす'})
    await btn('セットを実行').click()
    await delay(850)
    log('world-command','preset',await active.innerText())
    assert.match(await active.innerText(),/sent \/ OK/)
    await btn('動作を停止').click()
    await delay(700);log('world-command','stop',await active.innerText())
    assert.match(await active.innerText(),/sent \/ OK/)
    await drawer.getByLabel('快・不快').fill('0')
    await btn('感情を適用').click()
    await delay(670)
    await drawer.getByLabel('表情',{exact:true}).selectOption('MoodBasedFACS')
    await btn('表情を再生').click()
    await delay(700)
    await btn('設定を初期化').click()
    await btn('完了').click()
    await btn('選択解除').click()
    log('world-tests OK')
    await delay(450)
  }
  await test()
  if((await btn('映像投影').getAttribute('aria-pressed'))!=='true')await btn('映像投影').click()
  await delay(480)
  await save('orbit')
  const label=panel.locator('.scene-tags button').filter({hasText:/^ID /})
  const overlay=op.locator('.scene-overlay').first()
  // Prefer someone near the image centre. Replay subjects may walk out of
  // view during the checks that precede the second click.
  const videoIDs=await overlay.evaluate(c=>{
    const distance=({x,y})=>Math.hypot(x-c.clientWidth/2,y-c.clientHeight/2)
    return Object.entries(c.targets||{}).filter(([,p])=>Date.now()-p.t<300)
      .sort(([,a],[,b])=>distance(a)-distance(b)).map(([k])=>k)
  })
  const visible=await label.allTextContents()
  const testIds=videoIDs.filter(k=>visible.includes(k))
  assert.ok(testIds.length)
  let selected
  for(const name of testIds){
    const pos=await panel.locator('.scene-tags button').evaluateAll((tags,key)=>{
      const r=tags.find(t=>t.textContent===key)?.getBoundingClientRect()
      return r?[r.left+r.width/2,r.top+r.height/2+40]:null
    },name)
    if(!pos)continue
    const isCanvas=await op.evaluate(([x,y])=>document.elementFromPoint(x,y)?.matches('.scene-stage canvas'),pos)
    if(!isCanvas)continue
    await op.mouse.click(...pos)
    await delay(720)
    const text=await active.innerText()
    const id=text.match(/選択 (\d+)　.*sent \/ OK/)?.[1]
    if(id && videoIDs.includes('ID '+id)){selected=id;log('viewer-body-hit',id,pos);break}
  }
  assert.ok(selected,'no capsule intersection')
  await expectID(selected)
  await save('target')
  const slider=panel.getByLabel('投影距離（メートル）')
  await slider.fill('5.5');await delay(360);await save('depth')
  await slider.fill('8')
  await btn('映像視点').click()
  await delay(600)
  await save('aligned')
  // Independent pixel check of the cyan calibration point in the locked
  // camera. Capture/readback finishes before the performance samples start.
  const matrix=view().matrix
  const png=await canvas.screenshot()
  const reference = await op.evaluate(async({data,m})=>{
    const image=await createImageBitmap(new Blob([Uint8Array.from(atob(data),c=>c.charCodeAt(0))],{type:'image/png'}))
    const w=image.width,h=image.height,board=new OffscreenCanvas(w,h),ctx=board.getContext('2d')
    ctx.drawImage(image,0,0)
    const row=i=>2*m[i]-.5*m[i+1]+1.3*m[i+2]+m[i+3]
    const x=w*row(0)/row(12),y=h*row(4)/row(12)
    const u=Math.round(x)-23,v=Math.round(y)-23
    const pixels=ctx.getImageData(u,v,46,46).data
    let n=0,sx=0,sy=0
    for(let i=0;i<pixels.length;i+=4){
      const [r,g,b]=pixels.slice(i,i+3)
      if(r<135&&b>r+60&&g>r+35&&b>g+14){
        sx+=u+((i/4)%46)+.5;sy+=v+Math.floor(i/184)+.5;n++
      }
    }
    return {w,h,n,error:n?+Math.hypot(sx/n-x,sy/n-y).toFixed(2):null}
  },{data:png.toString('base64'),m:matrix})
  log('viewer-reference',JSON.stringify(reference))
  assert.ok(reference.n>0 && reference.error<3,'projection calibration point outside 3 px tolerance')
  fs.writeFileSync(dir+'/world-reference.json',JSON.stringify(reference,null,2))
  await btn('選択解除').click();await delay(530)
  await btn('ID '+selected).click();await expectID(selected)
  await btn('映像視点').click()
  await btn('reception_anchor').click();await expectID('reception_anchor')
  await btn('2D 投影').click()
  await op.waitForFunction(()=>document.querySelector('.scene-viewer output')?.textContent.includes('°'))
  await delay(350)
  await save('2d')
  await btn('3DViewer').click()
  await delay(350)
  await close()
  await delay(340)
  const xy=await (await op.waitForFunction(key=>{
    const c=document.querySelector('.scene-overlay')
    if(!c || c.hidden)return false
    const pt=c.targets?.[key],r=c.getBoundingClientRect()
    if(!pt||Date.now()-pt.t>180||pt.y>=r.height)return false
    return [r.left+pt.x,r.top+pt.y]
  },'ID '+selected,{timeout:5000})).jsonValue()
  await op.mouse.click(...xy)
  await delay(760);await save('video-hit')
  await open()
  await expectID(selected)
  await canvas.waitFor({state:'visible'})
  await btn('選択解除').click()
  await delay(500)
  await movie.evaluate(v=>v.pause())
  await op.waitForFunction(()=>document.querySelector('.scene-viewer output')?.textContent.includes('同期情報待ち'),null,{timeout:3000})
  await save('paused')
  await movie.evaluate(v=>v.play())
  await op.waitForFunction(()=>document.querySelector('.scene-viewer output')?.textContent.includes('自由視点'),null,{timeout:6000})
  log('viewer-resumed')
  await close()
  await record('video-only')
  await open()
  await canvas.waitFor({state:'visible'})
  await btn('映像投影').click()
  await record('capsules')
  await btn('映像投影').click()
  await record('capsules-video')
  await btn('映像視点').click()
  await record('camera-aligned')
  await save('aligned-final')
  assert.ok(results[1].webglFPS>3 && results[2].uploads>0 && results[3].decodedFPS>1)
  await btn('視点を戻す').click()
  await btn('reception_anchor').click()
  await expectID('reception_anchor')
  const rect=await canvas.boundingBox()
  await op.mouse.move(rect.x+rect.width*.26,rect.y+rect.height*.68)
  await op.mouse.down();await op.mouse.move(rect.x+rect.width*.36,rect.y+rect.height*.63,{steps:7});await op.mouse.up()
  await op.mouse.wheel(0,-100)
  await delay(450);await save('rotated')
  await expectID('reception_anchor')
  await btn('視点を戻す').click()
  await btn('選択解除').click()
  await delay(650)
  await btn('空間設定・操作').click()
  await btn('設定を初期化').click()
  await btn('完了').click()
  await close()
  await cdp.detach()
  log('viewer verification completed')
}
