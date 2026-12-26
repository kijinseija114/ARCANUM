import * as T from 'three'
import type {BasinFrame,ColumnFrame,WorldFrame} from '../contracts'
import {SHEET_STRENGTH_PA} from '../world/frost'
import {randomStream,reducedMotion,TAU} from './shared'

// Surface tracers, ice fissures and small wakes share one bounded dynamic
// buffer. Tick samples every physics step even if WebGL draws just once
// after an impact. There is no state fed back into the solver here.
const limit=4096
const solid=(c:ColumnFrame)=>!c.broken && !c.flooded && c.iceM>=.001
const top=(c:ColumnFrame)=>c.level+(solid(c)?.083*c.iceM:0)+.004
const phase=(x:number)=>x-Math.floor(x)
const at=(b:BasinFrame,x:number,z:number)=>{
  const i=Math.floor((x-b.center.x)/b.dx+b.nx/2),j=Math.floor((z-b.center.z)/b.dx+b.nz/2)
  return i>=0 && i<b.nx && j>=0 && j<b.nz?b.cells[j*b.nx+i]:undefined
}

interface Front { id:number;cell:number;born:number;strength:number;fracture:boolean }
const enum Ink { Water, Ice, Foam }
export function createSurfaceSigns(scene:T.Scene) {
  const geometry=new T.BufferGeometry(),index=new Uint16Array(limit*6)
  const positions=new T.BufferAttribute(new Float32Array(limit*12),3).setUsage(T.DynamicDrawUsage)
  const state=new T.BufferAttribute(new Float32Array(limit*16),4).setUsage(T.DynamicDrawUsage)
  for(let i=0;i<limit;i++) index.set([i*4,i*4+1,i*4+2,i*4+1,i*4+3,i*4+2],i*6)
  geometry.setAttribute('position',positions)
  geometry.setAttribute('ink',state)
  geometry.setIndex(new T.BufferAttribute(index,1))
  const material=new T.ShaderMaterial({
    depthWrite:false,transparent:true,side:T.DoubleSide,forceSinglePass:true,
    vertexShader:`
    attribute vec4 ink;
    varying vec4 k;
    void main(){k=ink;gl_Position=projectionMatrix*viewMatrix*vec4(position,1.);}`,
    fragmentShader:`
    varying vec4 k;
    void main(){
      float d=abs(k.x),a=k.z*(1.-smoothstep(.54,1.,d));
      vec3 c=vec3(.62,.95,1.);
      if(k.w>.5 && k.w<1.5) {
        c=mix(vec3(.004,.025,.068),vec3(.76,1.,1.),smoothstep(.18,.72,k.x));
      }else if(k.w<.5) {
        c=mix(vec3(.04,.39,.52),vec3(.93,1.,1.),k.y);
        a*=smoothstep(.0,.29,k.y)*(1.-smoothstep(.83,1.,k.y));
      }
      gl_FragColor=vec4(c,a);
      #include <colorspace_fragment>
    }`,
  })
  const mesh=new T.Mesh(geometry,material)
  mesh.name='Ice faults and surface wakes'
  mesh.frustumCulled=false
  mesh.visible=false
  mesh.renderOrder=8
  scene.add(mesh)
  let beds:readonly BasinFrame[]=[],now=-1,count=0
  let fronts:Front[]=[]
  const travel:Float32Array[]=[]
  const through=new Map<number,number>()
  function reset() {
    mesh.visible=false
    now=-1;count=0;beds=[];fronts=[];travel.length=0
    through.clear()
  }
  function tick(frame:WorldFrame) {
    if(now===frame.tick) return
    if(now>frame.tick) reset()
    const elapsed=now<0?0:frame.tick-now
    now=frame.tick
    const next=frame.basins??[]
    through.clear()
    if(!next.length) {beds=[];fronts=[];travel.length=0;return}
    if(fronts.length) fronts=fronts.filter(f=>now-f.born<(f.fracture?132:51))
    for(let id=0;id<next.length;id++) {
      const b=next[id],old=beds[id]
      if(!old || old.cells.length!==b.cells.length) {
        travel[id]=new Float32Array(b.cells.length)
        continue
      }
      if(b.pipe && old.pipe && b.pipe.drainedKg>old.pipe.drainedKg) {
        const rate=(b.pipe.drainedKg-old.pipe.drainedKg)*60
        through.set(id,Math.min(1,Math.sqrt(rate/2.7)))
      }
      let quota=7
      for(let i=0;i<b.cells.length;i++) {
        const c=b.cells[i],prev=old.cells[i]
        // Integrate actual travel instead of multiplying current speed by
        // world time. Acceleration must not teleport a streak after long play.
        if(c.velocity && c.kg && !solid(c)) {
          const speed=Math.hypot(c.velocity.x,c.velocity.z)
          travel[id][i]=phase(travel[id][i]+elapsed*Math.min(.062,speed/(60*b.dx)))
        }
        if(!quota || !c.kg) continue
        const fracture=solid(prev) && (c.broken || !!c.flooded || c.stressPa>=SHEET_STRENGTH_PA)
        const contact=(c.displacedM3-prev.displacedM3)/(b.dx*b.dx)
        const crest=c.level-prev.level
        if(!fracture && contact<.0014 && crest<.0036) continue
        if(fronts.some(f=>f.id===id && f.cell===i && now-f.born<17)) continue
        const strength=Math.min(1,Math.max(.25,Math.abs(crest)*84,contact*55,c.stressPa/SHEET_STRENGTH_PA))
        fronts.push({id,cell:i,born:now,strength,fracture})
        if(fronts.length>64) fronts.shift()
        quota--
      }
    }
    beds=next
  }
  function stroke(x:number,y:number,z:number,u:number,v:number,w:number,r:number,a:number,ink:Ink) {
    if(count===limit || a<.025) return
    const d=Math.hypot(x-u,z-w)
    if(d<.0001) return
    const i=4*count++,dx=(z-w)*r/d,dz=(u-x)*r/d,tip=ink===Ink.Ice?.8:1
    positions.setXYZ(i,x-dx,y,z-dz)
    positions.setXYZ(i+1,x+dx,y,z+dz)
    positions.setXYZ(i+2,u-tip*dx,v,w-tip*dz)
    positions.setXYZ(i+3,u+tip*dx,v,w+tip*dz)
    state.setXYZW(i,-1,0,a,ink);state.setXYZW(i+1,1,0,a,ink)
    state.setXYZW(i+2,-1,1,a,ink);state.setXYZW(i+3,1,1,a,ink)
  }
  function crack(b:BasinFrame,i:number,intensity:number,shattered:boolean) {
    const c=b.cells[i],rand=randomStream(i*5987+865)
    const n=2+Math.ceil(5*intensity)
    for(let j=0;j<n;j++) {
      let a=TAU*(j+rand()*.63)/n,x=c.x,z=c.z,y=top(c)
      const length=b.dx*(.74+1.57*intensity)*(.68+.65*rand())
      for(let k=0;k<6;k++) {
        a+=(rand()-.5)*1.27
        const u=x+Math.sin(a)*length/6,w=z+Math.cos(a)*length/6
        const p=at(b,u,w)
        if(!p) break
        const v=top(p)
        // A break leaves an open hole, never a dark line painted on water.
        if(solid(p)) {
          const width=Math.min(.022,b.dx*.115)*(.64+.57*intensity)*(1-k*.112)
          stroke(x,y,z,u,v,w,width,intensity,Ink.Ice)
          if(k===2 || k===4 && rand()>.39) {
            const side=a+(rand()>.5?1:-1)*.86
            const X=u+Math.sin(side)*length*.28,Z=w+Math.cos(side)*length*.28
            const fork=at(b,X,Z)
            if(fork && solid(fork)) stroke(u,v,w,X,top(fork),Z,width*.56,.83*intensity,Ink.Ice)
          }
        } else if(!shattered || k>2) break
        x=u;z=w;y=v
      }
    }
  }
  function ripple(b:BasinFrame,c:ColumnFrame,age:number,energy:number) {
    if(age>=1 || reducedMotion?.matches) return
    const r=(.12+.53*energy)*Math.sqrt(age)
    for(let i=0;i<28;i++) {
      if((i+Math.floor(c.x*7))%11===4) continue
      const a=TAU*i/28,t=TAU*(i+1.03)/28
      const x=c.x+r*Math.sin(a),z=c.z+r*Math.cos(a)
      const u=c.x+r*Math.sin(t),w=c.z+r*Math.cos(t),water=at(b,x,z),next=at(b,u,w)
      if(!water?.kg || !next?.kg || solid(water) || solid(next)) continue
      stroke(x,top(water),z,u,top(next),w,.012+.017*energy,(1-age)*.89,Ink.Foam)
    }
  }
  // The valve is below the waterline. The intake narrows towards the
  // right wall and bubbles radiate at the receiving cell, without drawing a
  // waterfall over the bank. Both ends disappear if there is no discharge.
  function port(b:BasinFrame,k:number,rate:number,draw:boolean) {
    const c=b.cells[k]
    if(!c?.kg || solid(c)) return
    const t=reducedMotion?.matches?0:now
    const gain=.26+.73*rate,span=Math.min(.32,b.dx*(.71+rate*.7))
    for(let i=0;i<24;i++) {
      const phase0=phase(.381966*i+t*.026*(.39+rate))
      const r=span*(draw?1-phase0:phase0)
      const a=TAU*i/24+(draw?-1.71:1)*phase0
      const x=c.x+r*Math.sin(a),z=c.z+r*Math.cos(a)
      const u=x+.026*Math.cos(a),w=z-.026*Math.sin(a)
      const v=at(b,x,z),q=at(b,u,w)
      if(!v?.kg || !q?.kg || solid(v) || solid(q)) continue
      const ink=.52+.48*Math.sin(phase0*Math.PI)
      stroke(x,top(v),z,u,top(q),w,.011+.012*ink,gain*ink,Ink.Foam)
    }
    ripple(b,c,phase(.23+t*.029),rate*.65)
    ripple(b,c,phase(.75+t*.029),rate*.65)
  }
  function upload() {
    count=0
    for(const [id,rate] of through) {
      const b=beds[id],target=b.pipe?.target
      port(b,(Math.floor(b.nz/2)+1)*b.nx-1,rate,true)
      if(target!==undefined && beds[target]) {
        const dst=beds[target]
        port(dst,Math.floor(dst.nz/2)*dst.nx,rate,false)
      }
    }
    for(const f of fronts) {
      const b=beds[f.id],c=b?.cells[f.cell],age=now-f.born
      if(!c) continue
      if(f.fracture) crack(b,f.cell,Math.min(1,(132-age)/70),true)
      ripple(b,c,age/51,f.strength)
    }
    for(let id=0;id<beds.length;id++) {
      const b=beds[id]
      for(let i=0;i<b.cells.length && count<limit;i++) {
        const c=b.cells[i],v=c.velocity
        if(solid(c)) {
          const ratio=c.stressPa/SHEET_STRENGTH_PA
          if(ratio>.11 && (c.loadN>0 || ratio>.62)) crack(b,i,Math.min(1,ratio*1.32),false)
        } else if(v && c.kg && !reducedMotion?.matches) {
          const speed=Math.hypot(v.x,v.z)
          if(speed<.012) continue
          const nx=v.x/speed,nz=v.z/speed
          const drift=phase(i*.381966+travel[id][i])
          const length=Math.min(.26,b.dx*(.35+speed))
          const x=c.x+(drift-.5)*nx*b.dx,z=c.z+(drift-.5)*nz*b.dx
          const u=x+length*nx,w=z+length*nz
          const next=at(b,u,w)
          if(!next?.kg || solid(next)) continue
          const a=Math.min(1,Math.sqrt(speed)*1.7)*Math.sin(Math.PI*drift)
          stroke(x,top(c),z,u,top(next),w,Math.min(.037,.012+.021*speed),a,Ink.Water)
        }
      }
    }
    mesh.visible=count>0
    if(!count) return
    geometry.setDrawRange(0,count*6)
    for(const a of [positions,state]) {
      a.clearUpdateRanges()
      a.addUpdateRange(0,count*4*a.itemSize)
      a.needsUpdate=true
    }
  }
  return {tick,upload,reset,dispose(){reset();mesh.removeFromParent();material.dispose();geometry.dispose()}}
}
