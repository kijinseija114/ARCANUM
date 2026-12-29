import {expect,it} from 'vitest'
import {vec3} from '../../src/contracts'
import {createFieldWorld} from '../../src/world'
import {emptyTransport} from '../../src/world/frontier'

it.each([false,true])('转弯处燃烧的木箱只有一个归属，接收侧有薄墙 = %s',async blocked=>{
  const p=vec3(4.84,1.4,.5)
  const a=await createFieldWorld({props:[{role:'test',shape:'Cube',packing:'slats',massKg:1.42,
    size:.135,heatJ:1015000,position:p}],obstacles:[],outdoors:{radius:5}})
  const b=await createFieldWorld({obstacles:blocked?[{x:-.5,z:-4.92,halfX:1,halfZ:.03,height:2}]:[],
    props:[],outdoors:{radius:5}})
  try{
    a.frontier!.link(1,0,0,()=>b.frontier)
    b.frontier!.link(0,1,0,()=>a.frontier)
    const step=()=>{
      a.step()
      b.step()
      a.frontier!.publish()
      b.frontier!.publish()
      const book={sent:emptyTransport(),delivered:emptyTransport(),pending:emptyTransport()}
      for(const w of [a,b]){
        w.frontier!.tally(book)
        expect(Math.abs(w.frame.energy!.thermalErrorJ)).toBeLessThan(.001)
        expect(Math.abs(w.frame.energy!.mechanicalErrorJ)).toBeLessThan(.01)
      }
      expect(book.pending.solids+a.frame.bodies.length+b.frame.bodies.length).toBe(1)
      for(const k of ['solids','solidKg','solidMechanicalJ','solidFuelJ','heatJ'] as const)
        expect(book.sent[k]).toBeCloseTo(book.pending[k]+book.delivered[k],8)
      return book
    }
    step()
    const origin=vec3(3,1,.5)
    const wand=a.openCast({id:33,origin,aim:p,ground:true,caster:()=>origin})
    const box=a.frame.bodies[0]
    expect(box.burning).toBe(true)
    wand.call('apply_impulse',[box.handle,vec3(5.2,.3,0)])
    let peak=0
    for(let t=0;t<9;t++)peak=Math.max(peak,step().pending.solidKg)
    const {delivered}=step()
    if(blocked){
      expect(peak).toBe(0)
      expect(delivered.solids).toBe(0)
      expect(a.frame.bodies[0].position.x).toBeLessThan(5)
      expect(b.frame.bodies).toHaveLength(0)
    }else{
      expect(peak).toBe(1.42)
      expect(delivered.solids).toBe(1)
      expect(delivered.solidFuelJ).toBeGreaterThan(1e7)
      expect(delivered.solidMechanicalJ).toBeGreaterThan(25)
      expect(a.frame.bodies).toHaveLength(0)
      const moved=b.frame.bodies[0]
      expect(moved).toMatchObject({massKg:1.42,burning:true,packing:'slats'})
      expect(moved.velocity.z).toBeGreaterThan(3)
      expect(moved.position.x).toBeCloseTo(-.5,4)
      expect(moved.rotation.y).toBeCloseTo(-Math.SQRT1_2,4)
      expect(moved.handle.generation).not.toBe(box.handle.generation)
      expect(()=>wand.call('apply_impulse',[box.handle,vec3(1,0,0)])).toThrow('实体句柄已失效')
      expect(b.frame.matter!.chemicalJ).toBeGreaterThan(0)
    }
  }finally{a.dispose();b.dispose()}
})
