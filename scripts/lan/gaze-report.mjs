// Compare the eye's Unity +Z direction with the target in the same world frame.
function error(frame, eye, id, part) {
  const p=frame.people[id]?.[part]
  const [o,q]=frame.state[eye] || []
  if (!p || !o || !q) return
  const {x,y,z,w}=q
  const a=[p.x-o.x,p.y-o.y,p.z-o.z]
  const b=[2*(x*z+w*y),2*(y*z-w*x),1-2*(x*x+y*y)]
  const dot=a.reduce((s,v,i)=>s+v*b[i],0)/(Math.hypot(...a)*Math.hypot(...b))
  return Math.acos(Math.max(-1,Math.min(1,dot)))*180/Math.PI
}

function summary(samples,eye,id,part) {
  const a=samples.map(x=>error(x,eye,id,part)).filter(Number.isFinite).sort((a,b)=>a-b)
  const n=a.length
  const round=x=>Math.round(100*x)/100
  return {n,median:n?round((a[Math.floor((n-1)/2)]+a[Math.floor(n/2)])/2):null,
    max:n?round(a.at(-1)):null}
}

export function report(ros, samples, rtc, differentHost) {
  const expected=['HumanHead','HumanLeftHand','HumanRightHand']
  const events=ros.trim().split(/\r?\n/).filter(x=>/ (motion|result) /.test(x))
  const id=rtc.id
  const transport=rtc.servers===0 && rtc.local==='host' && rtc.remote==='host' &&
    rtc.channels>0 && rtc.frames>0
  const metrics=expected.map((part,i)=>{
    const [start,sent,stop,released]=events.slice(i*4,i*4+4)
    if (!start?.endsWith(' motion gaze_track '+part+' '+id+' body controller') ||
        !stop?.includes(' motion gaze_stop ') || !sent?.endsWith(' result SENT 4') ||
        !released?.endsWith(' result SENT 4')) return {part,ok:false}
    const from=parseInt(start), to=parseInt(stop)
    const pair=(a,b)=>['LeftEye','RightEye'].map(eye=>
      summary(samples.filter(x=>x.t>a && x.t<b),eye,id,part))
    const follow=pair(from+1300,to)
    const after=pair(to+550,to+2610)
    // A sanity check for this limited local replay, not an accuracy guarantee.
    const ok=follow.every(v=>v.n>=50 && v.median<=1) && after.every((v,j)=>v.n>=15 && v.median>follow[j].median+0.25)
    return {part,ok,from,to,follow,after}
  })
  const ok=transport && events.length===12 && metrics.every(r=>r.ok)
  const title=differentHost?'別アドレスからの接続':'同一PCでの予行演習'
  const labels=['顔','左手','右手']
  const message=[title+'　'+(ok?'追従・解除を確認':'ログを確認してください'),
    '人物 ID '+id+'　角度差の中央値（左目 / 右目）',
    ...metrics.map((m,i)=>labels[i]+'　'+(m.follow?
      m.follow.map(x=>x.median===null?'欠測':x.median.toFixed(2)+'°').join(' / '):'指令を確認してください'))
  ].join('\n')
  return {ok,differentHost,rtc,metrics,message}
}
