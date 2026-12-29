import {describe,it,expect} from 'vitest'
import {vec3,type MemberSpec,type Vec3} from '../../src/contracts'
import {createFieldWorld} from '../../src/world'
import {OutdoorAir} from '../../src/world/outdoor-air'
import {OutdoorGrid} from '../../src/world/outdoor-grid'

const members:MemberSpec[]=[
  {key:'mast',kind:'post',center:vec3(0,.95,0),half:vec3(.19,.95,.17),yaw:0},
  {key:'cloth',kind:'awning',center:vec3(0,2,0),half:vec3(1.25,.1,.95),yaw:.35}
]

describe('上下气流和支座',()=>{
  it('棚布迎风面积产生升力或下压力，传到下面的支柱',async()=>{
    const w=await createFieldWorld({props:[],obstacles:[],outdoors:{radius:6,members}})
    try{
      const [support,roof]=w.step().outdoors!.members
      for(const sign of [1,-1]){
        w.setWind?.(vec3(0,sign*2,0))
        const [a,b]=w.step().outdoors!.members
        expect(b.forceY).toBeCloseTo(sign*.6*4*1.25*.95*4,6)
        expect(a.loadN).toBeCloseTo(support.loadN-a.forceY!-b.forceY!,6)
        expect(b.loadN).toBeCloseTo(roof.loadN-b.forceY!,6)
        expect(b.detached).toBe(false)
      }
    }finally{w.dispose()}
  })
  it('两次全场输运之间，局部阵风立刻改变棚面受力，静止气流不重复加压',async()=>{
    const w=await createFieldWorld({props:[],obstacles:[],outdoors:{radius:6,members}})
    const p=vec3(.34,1.31,.72),origin=vec3(.52,1.12,3.45)
    const h=w.openCast({id:1,origin,aim:p,caster:()=>origin,ground:true})
    try{
      w.setWind?.(vec3(.5,0,0))
      const before=w.step().outdoors!.members[1]
      h.call('draft_at',[p,vec3(0,1,0),2n])
      const after=w.step().outdoors!.members[1]
      expect(after.detached).toBe(false)
      expect(after.forceY!).toBeGreaterThan(before.forceY!+.01)
      expect(w.step().outdoors!.members[1].forceY).toBe(after.forceY)
    }finally{h.clearCast();w.dispose()}
  })
  it('在棚下向上引风，合力超过连接强度后松脱的棚面继续受风',async()=>{
    const w=await createFieldWorld({props:[],obstacles:[],outdoors:{radius:6,members}})
    const p=vec3(.34,1.31,.72),origin=vec3(.52,1.12,3.45)
    const h=w.openCast({id:1,origin,aim:p,caster:()=>origin,ground:true})
    try{
      const up=vec3(0,1,0)
      for(const dose of [64n,32n]){
        const j=h.call('draft_at',[p,up,dose]) as Vec3
        expect(j.y).toBeGreaterThan(0)
      }
      const first=w.step().outdoors!.members
      expect(first[0].detached).toBe(false)
      expect(first[1].detached).toBe(true)
      for(let t=0;t<9;t++)w.step()
      const sheet=w.frame.outdoors!.members[1]
      expect(sheet.center.y).toBeGreaterThan(2.025)
      expect(sheet.velocity.y).toBeGreaterThan(0)
      expect(Math.abs(w.frame.energy!.mechanicalErrorJ)).toBeLessThan(.01)
    }finally{h.clearCast();w.dispose()}
  })
  it('御风推动一个独立木箱，同时扣除所在气层的动量和动能',async()=>{
    const p=vec3(.5,1.25,.5),origin=vec3(.5,1.63,3.4)
    const w=await createFieldWorld({props:[{role:'test',shape:'Cube',packing:'straw',size:.155,
      massKg:1.6,position:p}],obstacles:[],outdoors:{radius:6}})
    const h=w.openCast({id:1,origin,aim:p,caster:()=>origin,ground:true})
    try{
      const air=w.street!.outside.air,still=vec3(0,0,0)
      h.call('gust_at',[p,vec3(1,0,0),64n])
      const speed=air.sample(p,still).x,kinetic=air.kineticJ
      const f=w.step(),box=f.bodies.find(b=>b.role==='test')!
      expect(box.velocity.x).toBeGreaterThan(0)
      expect(box.massKg!*box.velocity.x).toBeCloseTo((speed-air.sample(p,still).x)*2.4,5)
      expect(air.kineticJ).toBeLessThan(kinetic)
      expect(f.energy!.airWorkJ).toBeCloseTo(0,6)
      expect(Math.abs(f.energy!.mechanicalErrorJ)).toBeLessThan(.01)
    }finally{h.clearCast();w.dispose()}
  })
  it('局部风与下落物交换相反的竖直冲量，静风没有外界做功',()=>{
    const g=new OutdoorGrid(6),a=new OutdoorAir(g),p=vec3(.5,1,.5)
    const calm=vec3(0,0,0),v=vec3(0,-4,0),mass=3.1
    const j=a.drag(g.at(p.x,p.z),calm,v,mass,2,.05,p.y)!
    expect(j.y).toBeGreaterThan(0)
    expect(j.work).toBe(0)
    expect(a.sample(p,calm).y*2.4).toBeCloseTo(-j.y,8)
    expect(j.change).toBeCloseTo(a.kineticJ,8)
    expect(.5*mass*((v.y+j.y/mass)**2-v.y**2)+j.change).toBeLessThan(0)
  })
})
