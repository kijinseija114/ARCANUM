import {it,expect} from 'vitest'
import {assemble,importCircle} from '../../src/app/program'
import {compile} from '../../src/compiler'
import {vec3,type Vec3} from '../../src/contracts'
import {contactAt} from '../../src/field/contact'
import {actionFor,deliverTouch} from '../../src/field/touchSpells'
import {terrain} from '../../src/field/motion'
import {createFieldWorld} from '../../src/world'

const p=vec3(.5,.7,.5),east=vec3(1,0,0)
const origin=vec3(.5,1.63,3.5),feet=vec3(.5,0,3.5)
const ground=()=>createFieldWorld({props:[],obstacles:[],outdoors:{radius:8,soil:'loam',pools:[
  {x0:-2,x1:3,z0:-2,z1:3,levelM:.7,temperatureC:12}
]}})

it('新驱动和传感器可编译、汇编并脱离源文件从法阵恢复',()=>{
  const source=`spell Watershed(){
    mana_limit(256);
    let p=cast_aim();
    let d=soil_change_at(p);
    let c=sediment_at(p);
    let s=bed_shear_at(p);
    let v=water_velocity_at(p);
    if steam_at(p)>0.0 { let q=chill_air(p,48); }
    if d < 0.0 && c + s > 0.0 {
      let n=drive_flow(p,v,64);
    } else {
      let a=draft_at(p,vec3(0.0,1.0,0.0),48);
    }
  }`
  const result=assemble(compile(source),source)
  expect(result.program,result.diagnostics.map(e=>e.message).join(' ')).toBeDefined()
  const code=importCircle(result.program!.svg).code
  expect(code.functions[code.entry].name).toBe('Watershed')
})

it('水深、静水压与流速来自同一水面。预检不扰动，施放有等量反冲',async()=>{
  const w=await ground()
  let kick=vec3(0,0,0)
  try{
    w.attachCharacter({feet:()=>feet,hurt:()=>0,impulse:j=>{kick=j},massKg:70})
    const h=w.openCast({id:1,origin,aim:p,caster:()=>feet,ground:false})
    const ref={kind:'runoff' as const,id:0,x:.5,z:.5}
    const hit=contactAt(w.frame,ref)!
    const gesture={ref,art:'push' as const,strength:1,path:[],direction:east}
    expect(actionFor(hit,gesture)).toBe('Stream')
    const request=deliverTouch(w.frame,{...gesture,action:'Stream',limit:256,amount:144},feet,origin,18,terrain([],()=>0))!
    request.check!(h)
    expect(h.call('level_at',[p])).toBeCloseTo(.7)
    expect(h.call('pressure_at',[vec3(.5,.2,.5)])).toBeCloseTo(101325+4905,4)
    expect(h.call('water_velocity_at',[p])).toEqual(vec3(0,0,0))
    expect(kick.x).toBe(0)
    const j=h.call('drive_flow',[p,east,144n]) as Vec3
    expect(j.x).toBeGreaterThan(0)
    expect(kick.x).toBeCloseTo(-j.x,8)
    expect((h.call('water_velocity_at',[p]) as Vec3).x).toBeGreaterThan(0)
    const f=w.step()
    const kinetic=f.energy!.driveWorkJ
    expect(.5*j.x*j.x/70+kinetic).toBeLessThanOrEqual(144*16+.001)
    expect(Math.abs(f.energy!.mechanicalErrorJ)).toBeLessThan(.1)
    expect(f.outdoors!.waterKg).toBeCloseTo(17500,5)
    expect(()=>h.call('drive_flow',[vec3(5,0,1),east,64n])).toThrow()
    h.clearCast()
  }finally{w.dispose()}
})

it('上挑和下压保留竖直分量。水流和空气都拒绝越距和无方向驱动',async()=>{
  const w=await ground()
  try{
    const aim=vec3(.5,3,.5)
    const h=w.openCast({id:1,origin,aim,ground:true,caster:()=>feet})
    const ref={kind:'draft' as const,id:1,point:aim}
    const hit=contactAt(w.frame,ref)!
    const gesture={ref,art:'push' as const,strength:1,path:[],direction:vec3(0,-2,0)}
    expect(actionFor(hit,gesture)).toBe('Draft')
    const request=deliverTouch(w.frame,{...gesture,action:'Draft',amount:48,limit:64},feet,origin,18,terrain([],()=>0))!
    expect(request.impulse!.y).toBe(-1)
    request.check!(h)
    expect((h.call('air_velocity_at',[aim]) as Vec3).y).toBe(0)
    expect(()=>h.call('draft_at',[aim,vec3(0,0,0),64n])).toThrow()
    expect(()=>h.call('draft_at',[vec3(40,0,1),east,64n])).toThrow()
    expect(()=>h.call('drive_flow',[p,vec3(0,-1,0),64n])).toThrow()
    const j=h.call('draft_at',[aim,request.impulse!,48n]) as Vec3
    expect(j.y).toBeLessThan(0)
    expect((h.call('air_velocity_at',[aim]) as Vec3).y).toBeLessThan(0)
    expect((h.call('draft_at',[aim,vec3(0,1,0),64n]) as Vec3).y).toBeGreaterThan(0)
    h.clearCast()
  }finally{w.dispose()}
})
