import type { Vec3 } from '../contracts/values'
import type { WorldFrame } from '../contracts/world'

type Voice='fire'|'water'|'wind'|'impact'
type Level={gain:number;pan:number}
const blank=():Level=>({gain:0,pan:0})

/** Direction is relative to the camera, falloff is relative to the
 * traveller. Use one intensity centroid per sound, not one node per cell. */
export function listen(frame:WorldFrame,ear:Vec3,yaw:number){
  const fire=blank(),water=blank(),wind=blank()
  const land=frame.outdoors,c=Math.cos(yaw),s=Math.sin(yaw)
  const add=(to:Level,x:number,y:number,z:number,power:number)=>{
    const dx=x-ear.x,dy=y-ear.y-1.52,dz=z-ear.z,d2=dx*dx+dy*dy+dz*dz
    if(d2>34**2||power<=0)return
    const energy=power/(1+d2/10)
    to.gain+=energy
    to.pan+=energy*(dx*c-dz*s)/Math.sqrt(1+d2)
  }
  if(land){
    for(const row of [land.cover,land.members])for(const f of row)if(f.watts)
      add(fire,f.center.x,f.center.y,f.center.z,f.watts/650000)
    for(const p of frame.groundOil??[])if(p.oilPowerW)
      add(fire,p.position.x,p.position.y,p.position.z,p.oilPowerW/650000)
    for(const b of frame.basins??[])for(const p of b.cells)if(p.oilPowerW)
      add(fire,p.x,p.level,p.z,p.oilPowerW/650000)
    for(const p of land.runoff)if(p.depthM>0)
      add(water,p.x,p.ground,p.z,110*p.depthM*(p.vx*p.vx+p.vz*p.vz))
    for(const p of land.air){
      const x=p.gustX,z=p.gustZ
      add(wind,p.x,p.ground+1,p.z,.009*(x*x+z*z))
      if(p.mist>0)add(water,p.x,p.ground+.5,p.z,12*p.mist)
    }
  }
  const level=(v:Level)=>{
    if(v.gain>0)v.pan/=v.gain
    v.gain=Math.sqrt(v.gain/(1+v.gain))
    return v
  }
  return {fire:level(fire),water:level(water),wind:level(wind)}
}

// Procedural, non-tonal sounds. Scale the filter poles by sample rate
// so a 48 kHz device and a 44.1 kHz device hear the same textures.
export function noise(kind:Voice,rate:number,buffer:Float32Array){
  let state=0x871bae1
  const random=()=>((state=(Math.imul(state,1664525)+1013904223)>>>0)/4294967296)
  const pole=(hz:number)=>-Math.expm1(-2*Math.PI*hz/rate)
  const a=pole(kind==='impact'?105:kind==='wind'?360:kind==='fire'?620:1500)
  const b=pole(kind==='impact'?24:kind==='wind'?86:kind==='fire'?100:350)
  const decay=Math.exp(-1/(.009*rate))
  let fast=0,slow=0,crackle=0
  for(let i=0;i<buffer.length;i++){
    const x=2*random()-1,t=i/rate
    fast+=a*(x-fast)
    slow+=b*(x-slow)
    let body=fast-slow
    if(kind==='fire'){
      crackle=random()<22/rate?.15+random()**3:crackle*decay
      body=body*1.4+crackle*(x-fast)
    }else if(kind==='impact'){
      body=9*body*Math.exp(-9*t)+.62*x*Math.exp(-58*t)
    }else if(kind==='wind')body*=3.5
    else body+=.105*(x-fast)
    const fade=Math.min(1,(i+1)/(rate*(kind==='impact'?.001:.025)),(buffer.length-i)/(.025*rate))
    buffer[i]=Math.tanh(body)*fade
  }
}

interface Layer {source:AudioBufferSourceNode;gain:GainNode;stereo?:StereoPannerNode;level:number;pan:number}

export class LandscapeSound {
  private buffers=new Map<Voice,AudioBuffer>()
  private layers=new Map<Voice,Layer>()
  private lastHit=-1
  constructor(private context:BaseAudioContext,private output:AudioNode){}

  private play(kind:Voice,level:Level){
    const ctx=this.context,time=ctx.currentTime
    let layer=this.layers.get(kind)
    if(level.gain<.008){
      if(layer)this.release(kind,layer)
      return
    }
    if(!layer){
      let buffer=this.buffers.get(kind)
      if(!buffer){
        const duration=kind==='impact'?.49:kind==='water'?2.54:kind==='wind'?3.63:4.17
        buffer=ctx.createBuffer(1,Math.floor(ctx.sampleRate*duration),ctx.sampleRate)
        noise(kind,ctx.sampleRate,buffer.getChannelData(0))
        this.buffers.set(kind,buffer)
      }
      const source=ctx.createBufferSource(),gain=ctx.createGain()
      const stereo=ctx.createStereoPanner?.()
      source.buffer=buffer
      source.loop=kind!=='impact'
      gain.gain.value=0
      source.connect(gain)
      if(stereo)gain.connect(stereo).connect(this.output)
      else gain.connect(this.output)
      source.onended=()=>{source.disconnect();gain.disconnect();stereo?.disconnect()}
      layer={source,gain,stereo,level:0,pan:0}
      if(source.loop)this.layers.set(kind,layer)
      source.start(time)
    }
    const hit=kind==='impact'
    if(Math.abs(layer.level-level.gain)>.004){
      layer.gain.gain.setTargetAtTime((hit?1.17:.72)*level.gain,time,hit?.001:.079)
      layer.level=level.gain
    }
    if(Math.abs(layer.pan-level.pan)>.01){
      layer.stereo?.pan.setTargetAtTime(.87*level.pan,time,hit?.001:.065)
      layer.pan=level.pan
    }
  }

  private release(kind:Voice,layer:Layer){
    this.layers.delete(kind)
    const now=this.context.currentTime
    layer.gain.gain.setTargetAtTime(0,now,.046)
    layer.source.stop(now+.24)
  }

  update(frame:WorldFrame,ear:Vec3,yaw:number){
    if(!frame.outdoors){this.quiet();return}
    // Check impacts every substep: the contact can finish before a draw.
    if(this.context.currentTime-this.lastHit>.09){
      let loudest=0,pan=0
      for(const e of frame.effects)if(e.type==='debris'){
        const dx=e.position.x-ear.x,dy=e.position.y-ear.y-1.52,dz=e.position.z-ear.z
        const d2=dx*dx+dy*dy+dz*dz
        const level=e.strength/(7*Math.sqrt(1+d2/24))
        if(level>loudest){
          loudest=level
          pan=(dx*Math.cos(yaw)-dz*Math.sin(yaw))/Math.sqrt(1+d2)
        }
      }
      if(loudest>.035){
        this.play('impact',{gain:Math.min(1,loudest),pan})
        this.lastHit=this.context.currentTime
      }
    }
    if(frame.tick%4)return
    const levels=listen(frame,ear,yaw)
    this.play('fire',levels.fire)
    this.play('water',levels.water)
    this.play('wind',levels.wind)
  }
  quiet(){
    for(const [kind,layer] of this.layers)this.release(kind,layer)
  }
}
