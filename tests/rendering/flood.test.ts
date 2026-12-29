import * as T from 'three'
import {describe,expect,it} from 'vitest'
import type {RunoffFrame} from '../../src/contracts'
import {createFloodSurface,smokeStain} from '../../src/rendering/floodSurface'

const wet=(x:number):RunoffFrame=>({x,z:.5,depthM:.3,ground:0,vx:0,vz:0,soilKg:0,temperatureC:8})

describe('冲刷后的自由液面',()=>{
  it('共享边的流速、混浊、剪切和水深连续，隔墙两侧互不平均',()=>{
    const scene=new T.Scene(),surface=createFloodSurface(scene)
    const mesh=scene.children[0] as T.Mesh<T.BufferGeometry>
    const a=wet(.5),b={...wet(1.5),depthM:.4,vz:2,sedimentKg:42,shearPa:62}
    const edge=()=>{
      const {current,water,position:p}=mesh.geometry.attributes
      const ids=mesh.geometry.index!.array
      const values=new Set<string>()
      for(let k=0;k<mesh.geometry.drawRange.count;k++){
        const i=ids[k]
        if(p.getX(i)===1&&p.getZ(i)===0&&p.getY(i)>0)
          values.add([p.getY(i),current.getY(i),current.getZ(i),current.getW(i),water.getX(i)].join(' '))
      }
      return [...values].map(s=>s.split(' ').map(Number))
    }
    surface.update([a,b],1)
    expect(mesh.visible).toBe(true)
    const shared=edge()
    expect(shared.length).toBe(1)
    const [level,vz,dirt,drag,depth]=shared[0]
    expect(level).toBeCloseTo(.356,5)
    expect(vz).toBeCloseTo(.8/.7,5)
    expect(dirt).toBeGreaterThan(.21)
    expect(drag).toBeGreaterThan(.21)
    expect(depth).toBeCloseTo(.35,5)
    for(const pair of [[a,{...b,blocked:8}],[{...a,blocked:2},b]]){
      surface.update(pair,2)
      expect(edge().some(row=>row[1]===2)).toBe(true)
      expect(edge().some(row=>row[1]===0)).toBe(true)
    }
    expect(a.vz).toBe(0)
    surface.update([{...a,depthM:.008}],3)
    expect(mesh.visible).toBe(false)
    surface.dispose()
    expect(scene.children).toHaveLength(0)
  })
  it('跨越厚薄水阈值的边仍共享液面，墙外和独立水膜保持分开',()=>{
    const scene=new T.Scene(),surface=createFloodSurface(scene)
    const pool={...wet(.5),depthM:.084}
    const margin={...wet(1.5),depthM:.008,sedimentKg:1}
    const puddle={...margin,x:2.5}
    surface.update([margin,puddle,pool],1)
    expect([...surface.fringe]).toEqual([margin])
    surface.update([{...pool,blocked:2},puddle,margin],2)
    expect(surface.fringe.size).toBe(0)
    surface.dispose()
  })
  it('烟尘随水流跨格着色，浸没箱体不稀释烟尘，墙面阻止颜色串入',()=>{
    const scene=new T.Scene(),surface=createFloodSurface(scene)
    const mesh=scene.children[0] as T.Mesh<T.BufferGeometry>
    const a=wet(.5),b={...wet(1.5),sootKg:.00032}
    expect(smokeStain(a)).toBe(0)
    expect(smokeStain(b)).toBeGreaterThan(.25)
    expect(smokeStain({...b,depthM:.34,displacedM3:.04})).toBeCloseTo(smokeStain(b),8)
    const at=(i:number)=>mesh.geometry.getAttribute('water').getW(i)
    surface.update([a,b],1)
    expect(at(0)).toBe(0)
    expect(at(3)).toBeCloseTo(smokeStain(b)*.5,6)
    surface.update([{...a,blocked:2},b],2)
    expect(at(3)).toBe(0)
    surface.dispose()
  })
  it('扩容只替换缓冲，不保留上次洪峰的几何',()=>{
    const scene=new T.Scene(),s=createFloodSurface(scene)
    const mesh=scene.children[0] as T.Mesh<T.BufferGeometry>
    let disposals=0
    mesh.geometry.addEventListener('dispose',()=>disposals++)
    s.update(Array.from({length:432},(_,i)=>({...wet(i%24+.5),z:.5+Math.floor(i/24)})),1)
    expect(disposals).toBe(1)
    expect(mesh.geometry.drawRange.count).toBe(432*12+2*(24+18)*6)
    s.reset()
    expect(mesh.visible).toBe(false)
    s.update([wet(.5)],0)
    expect(mesh.geometry.drawRange.count).toBe(36)
    s.dispose()
  })
})
