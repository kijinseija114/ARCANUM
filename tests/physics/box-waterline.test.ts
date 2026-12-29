import {describe,expect,it} from 'vitest'
import {vec3} from '../../src/contracts'
import {submerged,type HullShape} from '../../src/world/buoyancy'

function box(angle:number,pitch=0,half=vec3(1,1,1)):HullShape{
  const c=Math.cos(angle),s=Math.sin(angle),p=Math.cos(pitch),q=Math.sin(pitch)
  return {axes:[vec3(c,s,0),vec3(-p*s,p*c,q),vec3(s*q,-c*q,p)],half,
    volume:8*half.x*half.y*half.z,radius:Math.hypot(half.x,half.y,half.z),sphere:false}
}

describe('水面切割翻滚的箱体',()=>{
  it('穿过棱和顶点的水线给出三棱柱和四面体的精确体积与浮心',()=>{
    const side=box(Math.PI/4)
    for(const [level,volume,height] of [[0,.5,-Math.SQRT2/3],[-Math.SQRT1_2,.125,-2*Math.SQRT2/3]]){
      const {fraction,arm}=submerged(side,level)
      expect(fraction).toBeCloseTo(volume,13)
      expect(arm.y).toBeCloseTo(height,13)
      expect(arm.x).toBeCloseTo(0,13)
    }
    const corner=box(Math.asin(1/Math.sqrt(3)),Math.PI/4)
    const wet=submerged(corner,-1/Math.sqrt(3))
    expect(wet.fraction).toBeCloseTo(1/6,13)
    expect(wet.arm.y).toBeCloseTo(-Math.sqrt(3)/2,13)
    expect(Math.hypot(wet.arm.x,wet.arm.z)).toBeLessThan(1e-13)
  })

  it('势能对水位和滚转角的导数分别对应排水量和浮力矩，近水平时也连续',()=>{
    const half=vec3(.15,.26,.15),eps=1e-6
    const head=(angle:number,pitch:number,y:number)=>{
      const {fraction,arm}=submerged(box(angle,pitch,half),y)
      return (y-arm.y)*fraction
    }
    let lift=0,torque=0
    for(const angle of [0,1e-11,Math.PI/4,Math.PI/2-1e-8,2.42,-.68])
      for(const pitch of [0,1e-10,.42,Math.PI/4,1.27])
        for(const y of [-.262,-.103,0,.092,.232]){
          const h=box(angle,pitch,half),{fraction,arm}=submerged(h,y)
          const other=submerged(h,-y)
          expect(fraction+other.fraction).toBeCloseTo(1,12)
          expect(arm.y*fraction).toBeCloseTo(other.arm.y*other.fraction,12)
          if(fraction)expect(arm.y).toBeLessThanOrEqual(y+1e-12)
          const force=(head(angle,pitch,y+eps)-head(angle,pitch,y-eps))/(2*eps)
          const moment=(head(angle+eps,pitch,y)-head(angle-eps,pitch,y))/(2*eps)
          lift=Math.max(lift,Math.abs(force-fraction))
          torque=Math.max(torque,Math.abs(moment+arm.x*fraction))
        }
    expect(lift).toBeLessThan(1e-8)
    expect(torque).toBeLessThan(1e-8)
  })
})
