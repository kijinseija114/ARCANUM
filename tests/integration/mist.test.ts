import {it,expect,describe} from 'vitest'
import {vec3} from '../../src/contracts'
import {contactAt} from '../../src/field/contact'
import {terrain} from '../../src/field/motion'
import {actionFor,deliverTouch} from '../../src/field/touchSpells'
import {createFieldWorld} from '../../src/world'
import {ambient,latent} from '../../src/world/air-mixture'
import {AMBER} from '../../src/world/fuel'

const origin=vec3(.5,1.68,3.8),feet=vec3(.5,0,3.8),p=vec3(.5,1,.5)
const ref={kind:'draft' as const,id:0,point:p}
async function field(steamKg=0,fuelVaporKg=0){
  const w=await createFieldWorld({props:[],obstacles:[],outdoors:{radius:8,soil:'loam'}})
  w.step()
  const {outside:o,matter:m}=w.street!
  const h=w.openCast({id:1,origin,aim:p,caster:()=>feet,ground:true})
  const a={steamKg,fuelVaporKg,gasFuelJ:fuelVaporKg*AMBER.fuel}
  // Weigh the initial atmosphere independently of the optical tracer.
  ambient(m,a,1)
  m.heatingJ+=latent(a)
  m.fuelImportedJ+=a.gasFuelJ
  o.air.retain(o.air.layer(p),a,m)
  o.emit(p,.002,.002)
  w.step()
  const stroke=(art:'heat'|'cold')=>{
    const hit=contactAt(w.frame,ref)!
    const g={ref,art,strength:1,path:[]}
    const action=actionFor(hit,g)!
    expect(action).toBe(art==='heat'?'Plume':'Dew')
    const req=deliverTouch(w.frame,{...g,action,limit:1024,amount:1024},feet,origin,18,terrain([],()=>0))!
    req.check!(h)
    return req.aim
  }
  return {w,h,stroke}
}

describe('引火和凝霜 · 气团',()=>{
  it.each([0,.028])('相同的白雾与冷却功，真实水汽为 %s kg',async kg=>{
    const {w,h,stroke}=await field(kg)
    try{
      expect(stroke('cold')).toEqual(p)
      expect(h.call('air_temp_at',[p])).toBeCloseTo(20)
      expect(h.call('steam_at',[p])).toBeCloseTo(kg)
      const q=h.call('chill_air',[p,1024n]) as number
      expect(q).toBeGreaterThan(40000)
      expect(q).toBeLessThanOrEqual(4*1024*16)
      expect(h.call('air_temp_at',[p])).toBeCloseTo(1,6)
      for(let i=0;i<34;i++){
        const f=w.step(),a=f.outdoors!,m=f.matter!
        expect(a.steamKg!+a.waterKg+a.soilKg+a.waterOutKg+m.escapedSteamKg).toBeCloseTo(kg,9)
        expect(Math.abs(f.energy!.thermalErrorJ)).toBeLessThan(.001)
        expect(Math.abs(f.energy!.mechanicalErrorJ)).toBeLessThan(.002)
      }
      const a=w.frame.outdoors!
      expect((w.frame.matter!.dewKg??0)>0).toBe(kg>0)
      expect(a.soilKg>0).toBe(kg>0)
      expect(a.waterKg+a.soilKg).toBeLessThanOrEqual(kg)
      expect(()=>h.call('chill_air',[vec3(0,12,0),64n])).toThrow()
    }finally{h.clearCast();w.dispose()}
  })
  it.each([0,.017])('同一份烟尘，实际油蒸气 %s kg，只有遇热的混合物能燃烧',async kg=>{
    const {w,h,stroke}=await field(0,kg)
    try{
      expect(h.call('fuel_vapor_at',[p])).toBeCloseTo(kg/2,9)
      expect(h.call('gas_fuel_at',[p])).toBeCloseTo(kg*AMBER.fuel/2,6)
      expect(stroke('heat')).toEqual(p)
      expect(h.call('air_temp_at',[p])).toBeCloseTo(20)
      const before=h.call('oxygen_at',[p]) as number
      h.call('heat_air',[p,1024n])
      let flash=false
      for(let i=0;i<12;i++){
        const f=w.step(),a=f.outdoors!,m=f.matter!
        flash||=a.air.some(c=>c.layers!.some(l=>l.gasBurnW))
        expect(a.fuelVaporKg!+(m.escapedFuelKg??0)+(m.fuelBurnedKg??0)).toBeCloseTo(kg,9)
        expect(a.gasFuelJ!+(m.escapedFuelJ??0)+m.chemicalJ).toBeCloseTo(kg*AMBER.fuel,5)
        expect(Math.abs(f.energy!.thermalErrorJ)).toBeLessThan(.001)
      }
      expect(flash).toBe(kg>0)
      expect((h.call('oxygen_at',[p]) as number)<before).toBe(kg>0)
      expect((w.frame.matter!.gasBurnJ??0)>0).toBe(kg>0)
    }finally{h.clearCast();w.dispose()}
  })
})
