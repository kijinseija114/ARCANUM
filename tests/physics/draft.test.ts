import {expect,it} from 'vitest'
import {vec3,type Vec3} from '../../src/contracts'
import {createFieldWorld} from '../../src/world'
import {bathhouse} from '../../src/field/objectives/airplay'
import {Rooms} from '../../src/world/rooms'
import {emptyMatter} from '../../src/world/thermal'

const still=vec3(0,0,0),origin=vec3(-.75,1.4,2),door=vec3(-.75,1,.14)
const stage=(open=true)=>bathhouse.map(p=>({...p,open:(p.part==='window'||p.part==='door') && open}))

it('借开口排烟并补氧，关窗和密闭对照不向室外交换示踪物',()=>{
  function trial(open:boolean,j:number) {
    const r=new Rooms(stage(open)),p=r.panelAt(door)!,s=emptyMatter()
    for(const c of r.cells) {c.smokeKg=c.volume*.001;c.oxygenKg*=.61}
    const initial=r.cells.reduce((n,c)=>n+c.smokeKg,0)
    let recoil=0
    for(let i=0;i<45;i++) {
      if(j) {
        const kick=r.drive(p,vec3(0,0,j),225,()=>0,s,true)
        recoil+=kick.impulse.z
      }
      r.step(still,s,()=>{throw Error('墙体意外破裂')})
    }
    const smoke=r.cells.reduce((n,c)=>n+c.smokeKg,0)
    expect(smoke+(s.escapedSmokeKg??0)).toBeCloseTo(initial,10)
    return {smoke,recoil,oxygen:r.cells.reduce((n,c)=>n+c.oxygenKg,0)}
  }
  const calm=trial(true,0),vent=trial(true,7),closed=trial(false,7)
  expect(vent.smoke).toBeLessThan(calm.smoke)
  expect(vent.oxygen).toBeGreaterThan(calm.oxygen)
  expect(vent.recoil).toBeGreaterThan(10)
  expect(closed.recoil).toBe(0)
  expect(closed.smoke).toBeGreaterThan(calm.smoke)
})

it('引风预算限制实际压差和反冲，反向施法使射流反向，关门后停止做功',async()=>{
  for(const sign of [-1,1]) {
    const w=await createFieldWorld({obstacles:stage(),props:[]})
    try {
      const kicks:Vec3[]=[]
      w.attachCharacter({feet:()=>origin,velocity:()=>still,massKg:60,hurt:()=>0,impulse:j=>kicks.push(j)})
      const h=w.openCast({id:1,origin,aim:door,caster:()=>origin,ground:false})
      const args=[door,vec3(0,0,sign*90),1n]
      expect(h.quoteMatter!('push_air',args)).toBe(1)
      expect(kicks).toHaveLength(0)
      const got=h.call('push_air',args) as Vec3
      expect(got.z*sign).toBeGreaterThan(0)
      expect(kicks[0].z).toBe(-got.z)
      const physics=h.magic!.physics!
      expect(physics.workJ+physics.recoilJ).toBeLessThanOrEqual(16)
      const f=w.step()
      expect(f.matter!.draftJ).toBeCloseTo(physics.workJ,8)
      expect(f.jets!.some(j=>j.center.x<0 && j.speed*j.normal.z*sign>1)).toBe(true)
      expect(Math.abs(f.energy!.errorJ)).toBeLessThan(.001)
      h.call('set_open',[door,false])
      expect(h.call('push_air',args)).toEqual(still)
      expect(w.step().matter!.draftJ).toBe(f.matter!.draftJ)
      expect(kicks).toHaveLength(1)
    } finally {w.dispose()}
  }
})
