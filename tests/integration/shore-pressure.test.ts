import {expect,it} from 'vitest'
import {createFieldWorld} from '../../src/world'
import {loadRegion} from '../../src/field/regions'
import {chapters,fieldOptions,freeIndex} from '../../src/field/journey'

// Keep the production banks, ground mesh and loose loads. Isolate the
// local waterline from weather and from arrivals at the regional edge.
it.each(['meadow','desert'] as const)('斜岸入水的物体最终平稳浮起，滚转不能反复给水槽供能 · %s',async key=>{
  const {area}=await loadRegion(key)
  const spec=fieldOptions(chapters[freeIndex],area)
  const pool=spec.basins![0]
  const props=spec.props.filter(b=>b.role==='test'&&
    Math.abs(b.position.x-pool.center.x)<pool.nx*pool.dx/2&&
    Math.abs(b.position.z-pool.center.z)<pool.nz*pool.dx/2)
  expect(props.length).toBe(key==='meadow'?2:1)
  const w=await createFieldWorld({...spec,props,outdoors:undefined})
  try{
    const mass=()=>w.frame.basins![0].cells.reduce((s,c)=>s+c.kg,0)
    const initial=mass()
    let peak=0,speed=0,rock=0
    for(let t=0;t<480;t++){
      const f=w.step()
      peak=Math.max(peak,Math.abs(f.energy!.mechanicalErrorJ))
      if(t>=420){
        const box=f.bodies.find(b=>b.shape==='Cube')!
        speed=Math.max(speed,Math.abs(box.velocity.y))
        rock=Math.max(rock,Math.hypot(box.rotation.x,box.rotation.z))
      }
    }
    expect(mass()).toBeCloseTo(initial,7)
    expect(peak).toBeLessThan(key==='meadow'?.1:.01)
    expect(speed).toBeLessThan(.005)
    expect(rock).toBeLessThan(.005)
    for(const b of w.frame.bodies)expect(b.displacedM3!*1000).toBeCloseTo(b.massKg!,0)
  }finally{w.dispose()}
})
