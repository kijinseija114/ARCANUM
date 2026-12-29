import {it,expect} from 'vitest'
import {vec3} from '../../src/contracts'
import {OutdoorGrid} from '../../src/world/outdoor-grid'
import {OutdoorAir} from '../../src/world/outdoor-air'
import {Overland} from '../../src/world/overland'
import {Wildfire} from '../../src/world/wildfire'
import {Earthworks} from '../../src/world/earth'
import {liquidHeat} from '../../src/world/water-heat'
import {emptyMatter} from '../../src/world/thermal'

function wash(kind:'bare'|'standing'|'burnt'){
  const g=new OutdoorGrid(8),m=emptyMatter(),air=new OutdoorAir(g),w=new Overland(g)
  const soil=new Earthworks({elevation:new Float32Array(181**2),obstacles:[],props:[],
    outdoors:{radius:8,soil:'loam'}},g,w)
  const f=new Wildfire(g,{radius:8,beds:kind==='bare'?[]:[
    {x0:-1,z0:-1,x1:1,z1:3,kind:'wheat'}]},air,w)
  const i=g.at(-.5,.5),calm=vec3(0,0,0)
  if(kind==='burnt'){
    for(const q of f.cover)q.heat=236000
    for(let t=0;t<180;t++){
      f.advance(1/15,calm,0,m)
      air.advance(1/15,calm,m)
    }
  }
  // Compare the same hydraulic impulse on the resulting bed, holding
  // ongoing heat exchange out of this part of the experiment.
  const limit=soil.resistance(i)
  let scour=0
  for(let z=-4;z<0;z++)for(let x=-1;x<=0;x++)w.receive(x+.5,z+.5,610,liquidHeat(610,20))
  for(let t=0;t<30;t++){
    w.advance(1/15,m)
    if(soil.settle(1/15))f.regrade(soil.frame)
    scour=Math.max(scour,-soil.frame.heights[i])
  }
  const r=w.snapshot()
  expect(r.waterKg+r.soilKg+r.waterOutKg).toBeCloseTo(4880,7)
  expect(r.sedimentKg+r.sedimentOutKg+soil.frame.heights.reduce((a,v)=>a+v*1450,0)).toBeCloseTo(0,7)
  return {kg:f.dryBurnedKg,limit,scour}
}

it('相同洪峰冲过裸土、麦地和火烧地。火后秸秆不再阻水，残根仍有固土作用',()=>{
  const bare=wash('bare'),live=wash('standing'),ash=wash('burnt')
  expect(ash.kg).toBeCloseTo(3.52,6)
  expect(live.limit).toBeGreaterThan(ash.limit)
  expect(ash.limit).toBeGreaterThan(bare.limit)
  expect(live.scour).toBeLessThan(ash.scour)
  expect(ash.scour).toBeLessThan(bare.scour)
})
