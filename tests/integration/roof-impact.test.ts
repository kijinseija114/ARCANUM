import {expect,it} from 'vitest'
import {vec3} from '../../src/contracts'
import {createFieldWorld} from '../../src/world'
import {loadRegion} from '../../src/field/regions'
import {chapters,fieldOptions,freeIndex} from '../../src/field/journey'

it('偏心落下的屋顶砸穿轻棚，更换支撑状态时不能把同一碰撞冲量再送给棚顶',async()=>{
  const {area}=await loadRegion('village')
  const scene=fieldOptions(chapters[freeIndex],area)
  // Isolate a real roof and the stall it grazes. With its walls absent
  // the heavy roof falls under its own weight. The small shifts change
  // which side of the contact prediction interval contains the impact.
  const pieces=scene.outdoors!.members!.filter(p=>p.key==='shop1-roof'||p.key.startsWith('stall1'))
  expect(pieces).toHaveLength(5)
  for(const dy of [-.6,-.08,0,.16,.4,.6]){
    const members=pieces.map(p=>p.key==='shop1-roof'?
      {...p,center:vec3(p.center.x,p.center.y+dy,p.center.z)}:p)
    const world=await createFieldWorld({props:[],obstacles:[],outdoors:{radius:13,members}})
    try{
      let worst=0,impact=0
      const read=()=>world.frame.outdoors!.members.find(m=>m.key==='stall1-roof')!
      expect(read().detached).toBe(false)
      for(let j=0;j<133;j++){
        const f=world.step()
        worst=Math.max(worst,Math.abs(f.energy!.mechanicalErrorJ))
        if(!impact&&read().detached)impact=f.tick
      }
      expect(impact).toBeGreaterThan(25)
      expect(impact).toBeLessThan(60)
      expect(worst).toBeLessThan(2)
      expect(Math.abs(world.frame.energy!.thermalErrorJ)).toBeLessThan(.001)
    }finally{world.dispose()}
  }
},45000)
