import {expect,it} from 'vitest'
import {vec3} from '../../src/contracts'
import {createFieldWorld} from '../../src/world'
import {listen,noise} from '../../src/field/acoustics'

it('风和火按实际位置与距离进入左右声道，转身后对调，静止的水无流声',async()=>{
  const w=await createFieldWorld({obstacles:[],props:[],outdoors:{radius:10,beds:[
    {kind:'wheat',x0:3,x1:4,z0:0,z1:1},
  ]}})
  try{
    const eye=vec3(0,0,.5),origin=vec3(0,1.5,.5),p=vec3(3.5,.48,.5)
    const start=listen(w.frame,eye,0)
    expect(start.fire.gain+start.wind.gain+start.water.gain).toBe(0)
    const h=w.openCast({id:1,origin,aim:p,ground:true,caster:()=>origin})
    h.call('heat_land',[p,16384n])
    h.call('gust_at',[vec3(-3.5,.1,.5),vec3(-1,0,0),48n])
    for(let i=0;i<4;i++)w.step()
    const f=w.frame
    const seen=listen(f,eye,0),back=listen(f,eye,Math.PI)
    expect(seen.fire.gain).toBeGreaterThan(0)
    expect(seen.wind.gain).toBeGreaterThan(0)
    expect(seen.fire.pan).toBeGreaterThan(.5)
    expect(seen.wind.pan).toBeLessThan(-.5)
    expect(back.fire.pan).toBeCloseTo(-seen.fire.pan,8)
    expect(back.wind.pan).toBeCloseTo(-seen.wind.pan,8)
    expect(back.fire.gain).toBe(seen.fire.gain)
    expect(listen(f,vec3(-8,0,0),0).fire.gain).toBeLessThan(seen.fire.gain)
    const water={x:3.5,z:.5,ground:0,soilKg:0,depthM:.008,temperatureC:20,vx:0,vz:0}
    const stream={...f,outdoors:{...f.outdoors!,runoff:[water]}}
    expect(listen(stream,eye,0).water.gain).toBe(seen.water.gain)
    water.vx=1
    expect(listen(stream,eye,0).water.gain).toBeGreaterThan(seen.water.gain)
  }finally{w.dispose()}
})

it.each(['fire','wind','water','impact'] as const)('声源 %s 的采样幅度有界，首尾不跳变',kind=>{
  for(const rate of [44100,48000]){
    const buffer=new Float32Array(rate/2)
    noise(kind,rate,buffer)
    expect(Math.abs(buffer[0])).toBeLessThan(.03)
    expect(Math.abs(buffer[buffer.length-1])).toBeLessThan(.002)
    expect(buffer.every(x=>Math.abs(x)<=1)).toBe(true)
    const energy=buffer.reduce((s,x)=>s+x*x,0)/buffer.length
    expect(energy).toBeGreaterThan(.0001)
    expect(energy).toBeLessThan(.18)
  }
})
