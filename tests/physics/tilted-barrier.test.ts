import {describe,it,expect} from 'vitest'
import {vec3} from '../../src/contracts'
import {createFieldWorld} from '../../src/world'
import {OutdoorGrid} from '../../src/world/outdoor-grid'
import {AirProjection} from '../../src/world/air-projection'
import {Overland} from '../../src/world/overland'
import {emptyMatter} from '../../src/world/thermal'
import {Parcel} from '../../src/world/water'
import {TiltedBox,footprint} from '../../src/world/member-shape'

function beam(span:number,tilt=0){
  const q={x:0,y:0,z:Math.sin(tilt/2),w:Math.cos(tilt/2)}
  const center=vec3(0,tilt?.94:2.5,.5),half=tilt?vec3(1.18,.06,span):vec3(.03,2.5,span)
  return {...footprint(center,half,q),tilted:new TiltedBox(center,half,q)}
}

describe('倒木和斜梁留下的通道',()=>{
  it('未倒的树干不会把树脚整格锁成干岛',async()=>{
    const w=await createFieldWorld({obstacles:[],props:[],outdoors:{radius:6,
      members:[{key:'oak',kind:'trunk',center:vec3(.5,1.6,.5),half:vec3(.32,1.6,.32),yaw:0}],
      pools:[{x0:-2,x1:0,z0:-1,z1:2,levelM:.41,temperatureC:12}],
    }})
    try{
      for(let i=0;i<24;i++)w.step()
      const flow=w.frame.outdoors!
      const foot=flow.runoff.find(c=>c.x===.5&&c.z===.5)
      expect(foot?.depthM).toBeGreaterThan(.025)
      expect(foot?.blocked).toBe(0)
      expect(flow.members[0].detached).toBe(false)
      expect(flow.waterKg+flow.waterOutKg+flow.soilKg).toBeCloseTo(2460,6)
    }finally{w.dispose()}
  })

  it('倒木堵上固定细柱两旁的空隙，挪开后恢复原来的通道',()=>{
    const g=new OutdoorGrid(5),i=g.at(-.5,.5)
    const post=beam(.26)
    g.barriers([post])
    expect(g.airX[i]).toBe(.5)
    g.barriers([post,beam(.67)],1,false)
    expect(g.airX[i]).toBe(0)
    expect(g.sillX[i]).toBe(5)
    g.barriers([post],1,false)
    expect(g.airX[i]).toBe(.5)
    expect(g.sillX[i]).toBe(-Infinity)
  })
  it('水平扫过梁下的水团可以通过，落上去的水团沿斜面向下滑',()=>{
    const g=new OutdoorGrid(5)
    const b=beam(.32,Math.PI/4)
    g.barriers([b],0)
    expect(b.base).toBeLessThan(.09)
    expect(b.tilted.slice(.12,.5,.24,0)!.lo).toBeGreaterThan(.96)
    expect(g.geometry.blocked(vec3(.28,.36,-.1),vec3(.28,.36,1.1),true)).toBe(false)
    expect(g.geometry.blocked(vec3(.28,1.22,-.1),vec3(.28,1.22,1.1),true)).toBe(true)
    const stream=new Parcel(.28,.36,.05)
    stream.resize(.0001)
    g.geometry.move(stream,0,0,.76)
    expect(stream.z).toBeCloseTo(.81,6)
    const drop=new Parcel(.24,1.7,.5)
    drop.vy=-3
    drop.resize(.0001)
    g.geometry.move(drop,0,-.74,0)
    expect(drop.x).toBeLessThan(.16)
    expect(drop.vx).toBeCloseTo(-1.5,5)
    expect(drop.vy).toBeCloseTo(-1.5,5)
    expect(drop.y).toBeGreaterThan(.94+drop.x)
  })

  it.each([.024,.49])('水深 %s 米时半米宽的障碍只挡住一半水和两层烟',levelM=>{
    const trial=(half:number)=>{
      const g=new OutdoorGrid(5),m=emptyMatter()
      const i=g.at(-.5,.5)
      if(half)g.barriers([beam(half)],0)
      const w=new Overland(g),air=new AirProjection(g)
      w.initialize({radius:5,paving:Array.from({length:g.count},(_,k)=>k),
        pools:[{x0:-1,x1:0,z0:0,z1:1,levelM,temperatureC:12}]})
      const energy=w.snapshot().thermalJ
      w.advance(1/60,m)
      const water=w.snapshot()
      expect(water.waterKg).toBeCloseTo(1000*levelM,7)
      expect(water.thermalJ).toBeCloseTo(energy,4)
      air.calm()
      const result=[w.kg[i+1],air.cx[i],air.cx[i+g.count]]
      g.barriers([],0,false)
      air.calm()
      expect(air.cx[i]).toBe(2)
      expect(g.cuts.size).toBe(0)
      return result
    }
    const open=trial(0),partial=trial(.25),closed=trial(.6)
    for(let k=0;k<3;k++){
      expect(open[k]).toBeGreaterThan(0)
      expect(closed[k]).toBe(0)
      expect(partial[k]).toBeCloseTo(.5*open[k],8)
    }
  })
})
