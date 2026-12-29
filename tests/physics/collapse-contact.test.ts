import {describe,it,expect} from 'vitest'
import {vec3} from '../../src/contracts'
import {createFieldWorld} from '../../src/world'

// The heavy slab lands off-centre. Its first contact can release the
// canopy constraint while the contact patch slides along the lighter roof.
describe('坠物压塌轻棚时的连续接触',()=>{
  it.each([3.34,4.41,5.22])('大屋顶从 %s m 落下，棚架失去支承后不凭空弹起',async height=>{
    const world=await createFieldWorld({
      obstacles:[],props:[{shape:'Stone',role:'moving',position:vec3(-5,1.3,-3)}],
      outdoors:{radius:9,members:[
        {kind:'awning',key:'canopy',center:vec3(0,.32,0),half:vec3(1.75,.32,.98),yaw:0},
        {kind:'roof',key:'roof',center:vec3(4.2,.64+height+1.045,.5),half:vec3(2.88,1.045,2.44),yaw:0},
      ]}
    })
    try{
      let peak=0,first=0,up=0
      for(let i=1;i<=135;i++){
        const f=world.step()
        const canopy=f.outdoors!.members[0]
        if(canopy.detached&&!first)first=i
        const err=f.energy!
        peak=Math.max(peak,Math.abs(err.mechanicalErrorJ))
        expect(Math.abs(err.thermalErrorJ)).toBeLessThan(.001)
        up=Math.max(up,world.street!.outside.structures.pieces[0].body.rigid.linvel().y)
        expect(f.bodies[0].position.x).toBeCloseTo(-5+2*Math.sin(i*.9/60),4)
        expect(f.bodies[0].velocity.x).toBeCloseTo(120*(Math.sin(i*.9/60)-Math.sin((i-1)*.9/60)),3)
      }
      expect(first).toBeGreaterThan(40)
      expect(first).toBeLessThan(75)
      expect(up).toBeLessThan(2)
      expect(peak).toBeLessThan(2)
    }finally{world.dispose()}
  })
})
