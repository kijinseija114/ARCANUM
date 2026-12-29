import {describe,expect,it} from 'vitest'
import {OutdoorGrid} from '../../src/world/outdoor-grid'
import {Overland} from '../../src/world/overland'
import {emptyMatter} from '../../src/world/thermal'
import {liquidHeat} from '../../src/world/water-heat'
import {emptyTransport} from '../../src/world/frontier'

// Only a single shared face is open. Interior losses cannot mask the
// work of a pressure impulse or the lifting of water across that face.
function pool(side:1|3,depth:number,y:number,sediment:number){
  const g=new OutdoorGrid(3),w=new Overland(g),m=emptyMatter()
  g.bed.fill(y)
  g.sillX.fill(10)
  g.sillZ.fill(10)
  g.rimSill.fill(10)
  const x=side===1?2.5:-2.5,i=g.at(x,.5)
  g.rimSill[g.rim(i,side)]=-Infinity
  if(side===1)g.sillX[i]=-Infinity
  w.initialize({radius:3,paving:Array.from({length:g.count},(_,j)=>j)})
  if(depth)w.receive(x,.5,depth*1000,liquidHeat(depth*1000,side===1?12:55))
  w.sediment[i]=sediment
  return {w,m,i,side,f:g.frontier}
}

function run(d:number,h:number,bed:number,load:number,reverse=false){
  const a=pool(1,d,0,load),b=pool(3,h,bed,0)
  const regions=reverse?[b,a]:[a,b]
  for(const r of regions){
    const peer=r===a?b:a
    r.f.link(r.side,peer.side,0,()=>peer.f)
    r.f.publish()
  }
  const inventory=()=>a.w.mechanical()+b.w.mechanical()
  const heat=()=>a.w.heat[a.i]+b.w.heat[b.i]
  const start=inventory(),enthalpy=heat()
  let losses=0,transit=0,error=0
  for(let k=0;k<70;k++){
    const old=inventory()
    for(const {w,m} of regions){
      const before=w.mechanical()
      w.advance(1/15,m)
      losses+=Math.max(0,before-w.mechanical()-w.carriedJ)
    }
    const book={sent:emptyTransport(),delivered:emptyTransport(),pending:emptyTransport()}
    for(const r of regions){
      r.f.publish()
      r.f.tally(book)
    }
    const p=book.pending
    transit=Math.max(transit,p.waterKg)
    expect(a.w.kg[a.i]+b.w.kg[b.i]+p.waterKg).toBeCloseTo((d+h)*1000,8)
    expect(a.w.sediment[a.i]+b.w.sediment[b.i]+p.sedimentKg).toBeCloseTo(load,9)
    expect(heat()+p.heatJ).toBeCloseTo(enthalpy,4)
    expect(book.sent.waterJ-book.delivered.waterJ).toBeCloseTo(p.waterJ,7)
    error=Math.max(error,Math.abs(inventory()+p.waterJ+losses-start))
    for(const r of regions)r.f.take(parcel=>{
      if(parcel.type!=='water')throw Error('试验中只有液流')
      losses+=r.w.arrive(parcel.index,parcel.side,parcel.parcel)
    })
    error=Math.max(error,Math.abs(inventory()+losses-start))
    expect(inventory()).toBeLessThanOrEqual(old+1e-7)
  }
  expect(error).toBeLessThan(1e-6)
  return {left:a.w.kg[a.i],right:b.w.kg[b.i],transit}
}

describe('交界两侧的有限水头',()=>{
  it.each([[1,0,0,0],[2,.2,0,50],[1.4,0,-3,230],[1.4,1.39,1,0],[.069,0,.068,0]])(
    '两池水深 %f 和 %f，接收地坪 %f，悬沙 %f kg，势能与压力做功在交接前后闭合',(a,b,h,s)=>{
      const p=run(a,b,h,s)
      expect(p.transit).toBeGreaterThan(.001)
      expect(run(a,b,h,s,true)).toEqual(p)
    })
  it('静水无通量，反转一厘米的水头差只会反转流向',()=>{
    expect(run(1,.7,.3,0).transit).toBe(0)
    const p=run(.99,1,0,0),q=run(1,.99,0,0)
    expect(p.transit).toBeGreaterThan(.01)
    expect(p.left).toBeCloseTo(q.right,8)
    expect(p.right).toBeCloseTo(q.left,8)
  })
})
