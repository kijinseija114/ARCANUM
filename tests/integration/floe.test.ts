import { expect, it } from 'vitest'
import { vec3, type SceneBody, type WorldFrame } from '../../src/contracts'
import { createFieldWorld } from '../../src/world'

// Ice in a column and water in terrain parcels are already represented by
// their hosts. The outlet buffer is the only mass between the two ledgers.
function balance(f: WorldFrame) {
  const b = f.basins![0], s = f.matter!
  const kg = b.cells.reduce((n,c)=>n+c.kg,0) + b.pendingKg +
    f.bodies.reduce((n,p)=>n+(p.material==='Ice'?p.massKg!:0),0)
  const heat = b.cells.reduce((n,c)=>n+c.heatJ,0) + b.pendingJ +
    f.bodies.reduce((n,p)=>n+p.thermalJ!,0) + s.ambientJ + s.gasJ + s.gasWorkJ -
    s.impactJ - s.heatingJ
  return { kg,heat }
}

it('冲击断裂、破墙漂出、槽外刚体受热融成地形水团，全程质量与焓闭合', async()=>{
  const spec = { nx:6,nz:6,dx:.12,rimM:.235,depthM:.19,center:vec3(0,0,0),temperatureC:0,
    iceM:Array.from({length:36},(_,i)=>i===22?.0016:0) }
  const world = await createFieldWorld({basins:[spec],obstacles:[],props:[
    {role:'test',shape:'Stone',position:vec3(.18,.45,.06),massKg:10,size:.038,verticalGuide:true},
  ]})
  try {
    const origin = vec3(0,1.2,0), probe = vec3(.18,.19,.06)
    const host = world.openCast({id:1,ground:true,origin,aim:probe,caster:()=>origin})
    const ref = balance(world.frame)
    const advance = () => {
      const f = world.step(), ledger = balance(f)
      expect(ledger.kg).toBeCloseTo(ref.kg,8)
      expect(ledger.heat).toBeCloseTo(ref.heat,4)
      return f
    }
    expect(host.call('floe_spin_at',[probe])).toBe(0)
    for (let i=0;i<22;i++) advance()
    const basin = world.frame.basins![0]
    expect(basin.iceBreaks).toBe(1)
    expect(basin.floes).toHaveLength(1)
    const initial = basin.floes![0]
    host.call('breach',[vec3(.37,.15,0),500n])
    let maxSpin = 0, outside:SceneBody|undefined
    for (let i=0;i<90 && !outside;i++) {
      const f = advance(), p = f.basins![0].floes![0]
      if (p) {
        expect(p.id).toBe(initial.id)
        expect(host.call('floe_spin_at',[p.position])).toBe(p.spin)
        maxSpin = Math.max(maxSpin,Math.abs(p.spin!))
      }
      outside = f.bodies.find(b=>b.role==='debris' && b.material==='Ice' && b.meltFraction===0)
    }
    expect(maxSpin).toBeGreaterThan(.001)
    expect(world.frame.basins![0].floes).toHaveLength(0)
    expect(host.call('floe_spin_at',[probe])).toBe(0)
    expect(outside).toBeDefined()
    const solid = outside!, kg = solid.massKg!
    expect(solid.position.x).toBeGreaterThan(.36+.025+solid.size)
    expect(solid.velocity.x).toBeGreaterThan(.1)
    expect(Math.abs(solid.rotation.y)).toBeGreaterThan(1e-5)
    expect(kg).toBeGreaterThan(.9*initial.kg)
    expect(kg).toBeLessThan(initial.kg)
    expect(solid.thermalJ).toBeCloseTo(21000*kg,6)
    expect(8*solid.size**2*solid.halfHeight!*917).toBeCloseTo(kg,9)
    expect(world.frame.water!.some(p=>p.source.id===solid.handle.id)).toBe(false)
    host.call('heat',[solid.handle,BigInt(Math.ceil(kg*345000/16))])
    for (let i=0;i<6;i++) {
      const f = advance(), melt = f.water!.filter(p=>p.source.id===solid.handle.id)
      const source = f.bodies.find(b=>b.handle.id===solid.handle.id)!
      expect(source.flowing).toBe(true)
      expect(melt.reduce((n,p)=>n+p.kg,0)).toBeCloseTo(kg,9)
      expect(melt.reduce((n,p)=>n+p.heatJ!,0)).toBeCloseTo(source.thermalJ!,5)
    }
    world.reset()
    expect(world.frame.basins![0].floes).toHaveLength(0)
    expect(world.frame.basins![0].spilledKg).toBe(0)
  } finally {
    world.dispose()
  }
},15000)
