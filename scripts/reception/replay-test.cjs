const assert=require('node:assert/strict')
module.exports=async function({op,log,file,view,delay}){
  const screen=name=>op.screenshot({path:file('verification-unity/'+name+'.png')})
  const dialog=op.locator('.scene-viewer')
  const buttons=name=>dialog.getByRole('button',{name,exact:true})
  const viewer=op.getByRole('button',{name:'2D・3DViewer',exact:true})
  const toggle=op.locator('#control-toggle')
  const canvas=dialog.locator('canvas.scene-planar')
  const status=dialog.locator('output')
  const choice=dialog.locator('select')
  const overlay=op.locator('canvas.scene-overlay').first()
  const open=async()=>{await toggle.click();await viewer.click({timeout:5000})}
  const close=async()=>{await buttons('閉じる').click();await op.locator('#control-panel .tool-close').click()}
  const select=async label=>{
    await choice.selectOption({label},{timeout:2500})
    await delay(1100)
    log('selected',label,await status.innerText())
  }
  const click=async(layer,label)=>{
    const p=await layer.evaluate((c,id)=>{
      const r=c.getBoundingClientRect()
      const t=c.targets?.[id]
      if(!t||Date.now()-t.t>460)return null
      return {x:r.left+t.x,y:r.top+t.y}
    },label)
    assert.ok(p,'label missing '+label)
    await op.mouse.click(p.x,p.y);await delay(700)
    log('clicked',label,Math.round(p.x),Math.round(p.y))
  }
  await op.bringToFront()
  await overlay.waitFor({state:'visible',timeout:14000})
  await delay(600)
  await screen('replay-initial')
  const measured=await op.locator('#main article.received video').first().evaluate(async(v,view)=>{
    const {videoWidth:w,videoHeight:h}=v
    const c=document.createElement('canvas');c.width=w;c.height=h
    const g=c.getContext('2d');g.drawImage(v,0,0)
    const b=g.getImageData(0,0,w,h).data
    const marks=[[2,-.5,1.3],[4.4,-2.4,1.4],[4,-.25,2.2]].map(point=>{
      const m=view.matrix
      const row=i=>point.reduce((q,v,j)=>q+v*m[i+j],m[i+3])
      const x=w*row(0)/row(12),y=h*row(4)/row(12)
      let a=0,d=0,n=0
      for(let i=Math.floor(x)-15;i<=x+15;i++)for(let j=Math.floor(y)-15;j<=y+15;j++){
        const idx=(j*w+i)*4
        if(b[idx]>175&&b[idx+2]>175&&b[idx+1]<115){a+=i+.5;d+=j+.5;n++}
      }
      return {pixels:n,error:n?+Math.hypot(a/n-x,d/n-y).toFixed(2):null}
    })
    const latency=[]
    for(let i=0;i<15;i++)await new Promise(resolve=>v.requestVideoFrameCallback((_,m)=>{
      if(m.captureTime!==undefined)latency.push(Math.round(m.expectedDisplayTime-m.captureTime))
      resolve()
    }))
    return {w,h,marks,latency}
  },view())
  log('reference',JSON.stringify(measured))
  await open()
  await op.waitForFunction(()=>document.querySelectorAll('.scene-viewer option').length>3,null,{timeout:9000})
  log('3D',await status.innerText(),await choice.locator('option').allTextContents())
  await screen('replay-3d')
  await buttons('2D 投影').click()
  await op.waitForFunction(()=>document.querySelector('.scene-viewer output')?.textContent.includes('°'),null,{timeout:8000})
  const ids=(await choice.locator('option').allTextContents()).filter(x=>x.startsWith('ID ')).sort((a,b)=>Number(a.slice(3))-Number(b.slice(3)))
  const id=ids[0]
  await screen('replay-2d')
  await click(canvas,id)
  log('2D click',await status.innerText())
  await screen('replay-selected')
  await buttons('3DViewer').click()
  await buttons('reception_anchor').click();await delay(690)
  log('3D click',await status.innerText())
  await buttons(id).click();await delay(690)
  log('3D human',await status.innerText())
  await close()
  await screen('replay-overlay')
  await click(overlay,'reception_anchor')
  await delay(700)
  await click(overlay,id)
  await screen('replay-video-click')
  await open()
  log('video result',await status.innerText())
  await close()
  await delay(32000)
  await open()
  await select('reception_anchor')
  assert.match(await status.innerText(),/sent \/ OK/)
  await buttons('選択解除').click()
  await delay(450)
  log('after clear',await status.innerText())
  await close()
  const video=op.locator('#main article.received video').first()
  await video.evaluate(v=>v.pause())
  await overlay.waitFor({state:'hidden',timeout:2000})
  await video.evaluate(v=>v.play())
  await overlay.waitFor({state:'visible',timeout:5000})
  log('overlay hidden and restored after playback pause')
  await screen('replay-end')
  log('replay test completed')
}
