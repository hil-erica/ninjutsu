// Loaded exclusively by the temporary LAN acceptance page. Operates the shipped UI.
(() => {
  const invite = location.hash.slice(1)
  history.replaceState(null, '', location.pathname + location.search)
  const delay = ms => new Promise(resolve => setTimeout(resolve, ms))
  const q = (selector, root = document) => root?.querySelector(selector)
  const text = (root, selector, label) => [...(root?.querySelectorAll(selector) || [])]
    .find(el => el.textContent.trim() === label)
  const button = (root, label) => text(root, 'button', label)
  const peers = []
  const Native = window.RTCPeerConnection
  window.RTCPeerConnection = new Proxy(Native, {
    construct(ctor, args) {
      const peer = Reflect.construct(ctor, args)
      peers.push(peer)
      return peer
    }
  })
  async function stats() {
    const peer = peers.find(p => p.connectionState === 'connected')
    if (!peer) throw Error('WebRTC')
    const data = await peer.getStats()
    const all = [...data.values()]
    const t = all.find(x => x.type === 'transport' && x.selectedCandidatePairId)
    const pair = data.get(t?.selectedCandidatePairId)
    const local = data.get(pair?.localCandidateId)
    const remote = data.get(pair?.remoteCandidateId)
    return {
      servers: peer.getConfiguration().iceServers.length,
      local: local?.candidateType, remote: remote?.candidateType, protocol: local?.protocol,
      channels: all.filter(x => x.type === 'data-channel' && x.state === 'open').length,
      frames: all.filter(x => x.type === 'inbound-rtp' && x.kind === 'video')
        .reduce((n,x) => n + (x.framesDecoded || 0), 0)
    }
  }
  let step = '接続準備'
  function stage(label) {
    step = label
    document.title = 'N2H 検証　' + label
    console.info('LAN check', label)
  }
  async function wait(read, ms = 18000) {
    const deadline = Date.now() + ms
    while (Date.now() < deadline) {
      const el = read()
      if (el && !el.disabled) return el
      await delay(120)
    }
    throw Error(step)
  }
  async function post(action, data = {}) {
    const reply = await fetch('/check/' + action, {
      method:'POST', headers:{'X-Test-Invite':invite,'Content-Type':'application/json'},
      body:JSON.stringify(data), signal:AbortSignal.timeout(20000)
    })
    if (!reply.ok) throw Error('検証サーバー ' + reply.status)
    return reply.json()
  }
  function select(el, value) {
    el.value = value
    if (el.value !== value) throw Error('選択項目なし')
    el.dispatchEvent(new Event('change', {bubbles:true}))
  }
  function notify(message) {
    const note = document.createElement('dialog')
    note.style.cssText = 'max-width:34em;padding:24px;border-radius:12px;border:1px solid gray;font:16px/1.7 system-ui;white-space:pre-line'
    note.textContent = message + '\n\n'
    const close = document.createElement('button')
    close.textContent = '閉じる'
    close.onclick = () => note.close()
    note.append(close)
    document.body.append(note)
    note.showModal()
    note.id = 'gaze-result'
  }
  let viewer,hasTarget=false
  async function check() {
    if (!/^[a-f0-9]{48}$/.test(invite)) throw Error('起動用ファイルを確認してください')
    const {room,serverTime} = await post('join')
    if (Math.abs(Date.now()-serverTime) > 1000) throw Error('両PCの時刻を同期してください')
    await wait(()=>q('#connection-mode')?.value === 'lan' && q('#step_button'))
    for (const [id,v] of [['myuserid','viewer'],['remoteuserid','robot'],['myroomid',room]]) {
      q('#'+id).value = v
      q('#'+id).dispatchEvent(new Event('input',{bubbles:true}))
    }
    if (q('#use-devices')?.checked) throw Error('カメラ・マイクの使用設定をオフにしてください')
    stage('LAN入室')
    q('#step_button').click()
    await wait(()=>q('#status')?.textContent.includes('ready'))
    stage('通話開始')
    q('nav [data-panel=contact]').click()
    const call = await wait(()=>button(q('iframe[src$="usercontact.html"]')?.contentDocument,'Call'))
    call.click()
    q('#contact-panel .tool-close').click()
    stage('Unity映像')
    await wait(()=>q('#main article.received video')?.videoWidth > 0)
    stage('操作設定')
    q('#control-toggle').click()
    const panel = await wait(()=>q('#control-panel .v2-controls'))
    if (!q('#teleop').checked) q('#teleop').click()
    const connect = await wait(()=>button(panel,'接続'))
    connect.click()
    stage('操作可能')
    await wait(()=>panel.textContent.includes('操作可能'))
    await delay(1250)
    const show = await wait(()=>button(panel,'2D・3DViewer'))
    show.click()
    stage('3DViewer')
    viewer = await wait(()=>q('.scene-viewer[open]'))
    stage('3D表示と人物の受信')
    await wait(()=>q(':scope > output',viewer)?.textContent.includes('自由視点') &&
      viewer.querySelectorAll('.scene-tags button').length>2,30000)
    stage('人物データの照合')
    const pick = q('select[aria-label="視線対象を選択"]',viewer)
    const field = label => [...viewer.querySelectorAll('.world-tools label')]
      .find(el=>el.firstChild.textContent.trim()===label)?.querySelector('select')
    const {ids} = await post('start')
    const option = id=>[...pick.options].find(o=>o.text==='ID '+id)
    const id = await wait(()=>[...new Set(['2','4','5','3','7',...ids])].find(i=>ids.includes(i)&&option(i)))
    const first = await stats()
    for(const [idx,name,part] of [['-1','顔','HumanHead'],['8','左手','HumanLeftHand'],['15','右手','HumanRightHand']]) {
      stage('人物 '+id+'　'+name)
      button(viewer,'空間設定・操作').click()
      const summary = text(viewer,'summary','視線・動作対象')
      if (!summary.parentElement.open) summary.click()
      select(field('指令方式'),'controller')
      select(field('動かす部位'),'body')
      const joint=field('人物の注視点')
      select(joint,idx)
      joint.scrollIntoView({block:'center'})
      await delay(680)
      button(q('.world-tools',viewer),'完了').click()
      await delay(250)
      pick.selectedIndex=0
      select(pick,(await wait(()=>option(id),2000)).value)
      hasTarget=true
      await delay(1300)
      const check = await post('phase')
      if (check.id!==id || check.part!==part) throw Error('対象を確認できません。再生中の人物IDと送信結果を確認してください。')
      await delay(5200)
      button(viewer,'選択解除').click()
      hasTarget=false
      await delay(2750)
    }
    stage('追従結果の照合')
    const last = await stats()
    const result = await post('finish',{...last,frames:last.frames-first.frames,id})
    stage(result.ok?'完了':'要確認')
    notify(result.message)
    if (result.launcherTest) setTimeout(()=>window.close(),2200)
  }
  window.addEventListener('load',()=>check().catch(async e=>{
    if(hasTarget) button(viewer,'選択解除')?.click()
    const note = await post('abort',{step,viewer:viewer?.querySelector(':scope > output')?.textContent?.slice(0,75),
      tags:viewer?.querySelectorAll('.scene-tags button').length||0}).catch(()=>null)
    notify('検証を中断しました　'+ step + '\n'+String(e.message).slice(0,120))
    if (note?.launcherTest) setTimeout(()=>window.close(),2200)
  }), {once:true})
})()
