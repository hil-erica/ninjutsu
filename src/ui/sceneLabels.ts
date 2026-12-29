export type LabelBox={x:number;y:number;w:number}

// For each row try the anchor and the edges of the occupied intervals. Prefer
// short leaders above a head. Keep the old labels and robot marker unobscured.
export function placeLabel(tipX:number,tipY:number,w:number,width:number,height:number,boxes:LabelBox[]){
  let best:LabelBox|undefined,cost=Infinity
  const center=Math.max(w,Math.min(width-w,tipX))
  for(let i=0;i<=boxes.length+1;i++){
    const step=Math.ceil(i/2)
    const offset=(i%2?-step:step)*28
    const y=Math.max(15,Math.min(height-15,tipY-14+offset))
    const penalty=(y-(tipY-14))**2+(y>tipY?2800:0)
    if(penalty>=cost)continue
    const row=boxes.filter(b=>Math.abs(b.y-y)<27)
    const candidates=[center]
    for(const b of row)candidates.push(b.x-b.w-w-4,b.x+b.w+w+4)
    for(const x of candidates){
      const d=(x-tipX)**2+penalty
      if(d>=cost||x<w||x>width-w||row.some(b=>Math.abs(x-b.x)<w+b.w+3))continue
      cost=d;best={x,y,w}
    }
    if(cost===0)break
  }
  return best
}
