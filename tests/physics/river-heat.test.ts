import RAPIER from '@dimforge/rapier3d-compat'
import {beforeAll,describe,expect,it} from 'vitest'
import {vec3} from '../../src/contracts/values'
import {Atmosphere} from '../../src/world/atmosphere'
import {Basin} from '../../src/world/basin'
import {basinGeometry} from '../../src/world/basin-spec'
import {OutdoorGrid} from '../../src/world/outdoor-grid'
import {Overland} from '../../src/world/overland'
import {Rooms} from '../../src/world/rooms'
import {emptyMatter} from '../../src/world/thermal'
import {liquidHeat} from '../../src/world/water-heat'

beforeAll(async()=>{await RAPIER.init()})

describe('山火旁水面的微小热流',()=>{
  it('即使每格的换热小于环境累计热量的一位，整池热流也能计入',()=>{
    const physics=new RAPIER.World(vec3(0,-9.81,0))
    try{
      const {basins,walls}=basinGeometry([{center:vec3(0,0,0),nx:16,nz:16,dx:.1,
        depthM:.09,rimM:.11,temperatureC:20.00008}])
      const rooms=new Rooms(walls,basins),gas=new Atmosphere([],rooms)
      const b=new Basin(basins[0],physics,rooms),m=emptyMatter()
      const start=3e9,heat=b.cells[0].heatJ
      m.ambientJ=start
      b.prepare(gas,m)
      const loss=b.cells.reduce((s,c)=>s+(heat-c.heatJ),0)
      expect(loss).toBeGreaterThan(2e-5)
      expect(Math.abs((m.ambientJ-start)-loss)).toBeLessThan(3e-7)
    }finally{physics.free()}
  })

  it('蓄水每次只渗走一小份，渗入地下的水仍带走原处的比焓',()=>{
    const grid=new OutdoorGrid(4),water=new Overland(grid),m=emptyMatter()
    grid.rimSill.fill(2.5)
    const unitJ=liquidHeat(1,20)
    for(let i=0;i<grid.count;i++)water.receive(grid.x[i],grid.z[i],1400,unitJ*1400)
    const start=water.snapshot()
    for(let i=0;i<640;i++)water.advance(1/15,m)
    const end=water.snapshot()
    expect(water.outKg).toBeGreaterThan(5)
    expect(water.outKg).toBe(water.percolatedKg)
    expect(end.soilKg+end.waterKg+water.outKg).toBeCloseTo(start.waterKg,6)
    expect(Math.abs(m.ambientJ/water.outKg-unitJ)).toBeLessThan(.001)
    expect(Math.abs((end.thermalJ-start.thermalJ)+m.ambientJ)).toBeLessThan(2e-5)
  })
})
