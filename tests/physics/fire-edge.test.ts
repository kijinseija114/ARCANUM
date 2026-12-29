import {describe,it,expect} from 'vitest'
import {vec3} from '../../src/contracts'
import {OutdoorGrid} from '../../src/world/outdoor-grid'
import {OutdoorAir} from '../../src/world/outdoor-air'
import {Wildfire} from '../../src/world/wildfire'
import {Overland} from '../../src/world/overland'
import {emptyMatter} from '../../src/world/thermal'

const calm=vec3(0,0,0)
function strip(x:number,z:number,width=1){
  const g=new OutdoorGrid(6),a=new OutdoorAir(g),w=new Overland(g),m=emptyMatter()
  const f=new Wildfire(g,{radius:6,beds:[{x0:x,x1:x+width,z0:z,z1:z+1,kind:'wheat'}]},a,w)
  return {g,f,a,m}
}
describe('交界处传热',()=>{
  it.each(['joined','wall','empty','cliff'])('相邻的麦秆获得相同的辐射预算，间隔不传火 · %s',variant=>{
    const whole=strip(0,0,2)
    const left=strip(5,0),right=strip(-1,variant==='empty'?-5:-6)
    const from=left.g.frontier,to=right.g.frontier
    from.link(1,0,0,()=>to)
    to.link(0,1,0,()=>from)
    if(variant==='wall')left.g.barriers([{x:5.83,z:.5,halfX:.04,halfZ:2,base:0,height:2}])
    if(variant==='cliff')right.f.cover[0].till(3,.001)
    from.publish()
    to.publish()
    left.f.cover[0].heat=whole.f.cover[0].heat=260000
    for(const s of [left,whole])s.f.advance(1/15,calm,0,s.m)
    const sent=from.snapshot()?.outgoing.surfaceJ??0
    expect(right.f.cover[0].heat).toBe(0)
    expect(to.waiting).toBe(false)
    to.publish()
    to.take(d=>{
      if(d.type!=='radiant')throw Error('首个静风步内不应有飞火')
      right.f.radiation(d.index,d.parcel.heatJ,right.m)
    })
    expect(to.snapshot()?.incoming.surfaceJ??0).toBe(sent)
    expect(left.m.ambientJ+sent).toBeCloseTo(whole.m.ambientJ+whole.f.cover[1].heat,6)
    if(variant==='joined'){
      expect(sent).toBeGreaterThan(100)
      expect(right.f.cover[0].heat).toBeCloseTo(whole.f.cover[1].heat,7)
    }else{
      expect(sent).toBe(0)
      expect(right.f.cover[0].heat).toBe(0)
    }
  })
})
