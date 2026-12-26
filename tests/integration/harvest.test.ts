import { expect, it } from 'vitest'
import { vec3 } from '../../src/contracts'
import { contactAt } from '../../src/field/contact'
import { chapters, fieldOptions, freeIndex } from '../../src/field/journey'
import { loadRegion } from '../../src/field/regions'
import { shove, skimStrength } from '../../src/field/touchSpells'
import { createFieldWorld } from '../../src/world'

it.each(['leave', 'separate', 'cool'] as const)('金穗原同一捆麦秆着火后，隔开和引热产生不同后果 · %s',async action=>{
  const {area}=await loadRegion('farm')
  const world=await createFieldWorld(fieldOptions(chapters[freeIndex],area))
  try {
    const origin=vec3(1.5,1.65,.35)
    for(let i=0;i<60;i++) world.step()
    const bundles=world.frame.bodies.filter(b=>b.packing==='straw')
    const bank=bundles.filter(b=>b.position.x<3).sort((a,b)=>b.massKg!-a.massKg!)
    expect(bank).toHaveLength(2)
    const [large,small]=bank
    const ref={kind:'body',id:large.handle.id,generation:large.handle.generation} as const
    const host=world.openCast({origin,caster:()=>origin,id:7,ground:false,aim:large.position})
    host.call('heat',[large.handle,27700n])
    for(let i=0;i<25;i++) world.step()
    const target=()=>contactAt(world.frame,ref)!.prop!
    expect(target().burning).toBe(true)
    if(action==='cool') {
      const cells=world.frame.basins![0].cells.filter(c=>c.kg>0)
      const distance=(c:typeof cells[number])=>Math.hypot(c.x-3.56,c.z+1.8)
      const near=cells.sort((a,b)=>distance(a)-distance(b))[0]
      const removed=host.call('conduct_water',[large.handle,vec3(near.x,near.level,near.z),3800n])
      expect(Number(removed)).toBeGreaterThan(400000)
    } else if(action==='separate') {
      const hit=contactAt(world.frame,ref)!
      const to=vec3(3.12,.09,large.position.z)
      host.call('apply_impulse',[large.handle,shove(hit,origin,skimStrength(hit,to,1),vec3(1,0,0))])
    }
    let caught=false,afloat=0
    for(let i=25;i<420;i++) {
      const f=world.step()
      const b=f.bodies.find(b=>b.handle.id===large.handle.id)!
      if(i>=300 && b.burning && b.airFraction!>0 && b.airFraction!<1 && b.displacedM3!>0) afloat++
      if(f.bodies.find(b=>b.handle.id===small.handle.id)?.burning) caught=true
    }
    expect(caught).toBe(action==='leave')
    expect(!!target().burning).toBe(action!=='cool')
    if(action==='cool') expect(target().temperatureC).toBeLessThan(50)
    if(action==='separate') {
      // It bobs, so the exact frame of the last crest is immaterial.
      expect(afloat).toBeGreaterThan(30)
      expect(target().position.x).toBeGreaterThan(3)
    }
  } finally {world.dispose()}
},12000)
