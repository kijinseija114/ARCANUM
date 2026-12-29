import * as T from 'three'
import type {BasinFrame,ColumnFrame,WorldFrame} from '../contracts'
import {exposedOil} from '../contracts/world'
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
interface Change { id:number;cell:number;born:number;oil:boolean;degrees:number }
const enum Ink { Water, Ice, Foam, Frost, Wake, Glaze, Warm, Chill }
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
      if(k.w>5.5) {
        vec3 core=k.w>6.5?vec3(.36,.91,1.46):vec3(1.55,.87,.28);
        c=mix(vec3(.013,.16,.26),core,smoothstep(-.67,.44,k.x));
      }else if(k.w>4.5) {
        c=mix(vec3(.006,.064,.16),vec3(.83,1.35,1.52),smoothstep(-.39,.32,k.x));
        c+=.16*sin(19.*k.y)*max(0.,k.x);
      }else if(k.w>3.5) {
        c=mix(vec3(.002,.04,.12),vec3(.04,.56,.84),smoothstep(-.33,.35,k.x));
      }else if(k.w>2.5) {
        c=mix(vec3(.22,.99,.86),vec3(1.2,1.35,1.4),1.-d);
      }else if(k.w>.5 && k.w<1.5) {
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
  const changes:Change[]=[]
  const travel:Float32Array[]=[]
  const frozenAt:Int32Array[]=[]
  const through=new Map<number,number>()
  function reset() {
    mesh.visible=false
    now=-1;count=0;beds=[];fronts=[];travel.length=frozenAt.length=changes.length=0
    through.clear()
  }
  function tick(frame:WorldFrame) {
    if(now===frame.tick) return
    if(now>frame.tick) reset()
    const elapsed=now<0?0:frame.tick-now
    now=frame.tick
    const next=frame.basins??[]
    through.clear()
    if(!next.length) {beds=[];fronts=[];travel.length=frozenAt.length=changes.length=0;return}
    while(changes.length && now-changes[0].born>=116)changes.shift()
    if(fronts.length) fronts=fronts.filter(f=>now-f.born<(f.fracture?132:51))
    for(let id=0;id<next.length;id++) {
      const b=next[id],old=beds[id]
      if(!old || old.cells.length!==b.cells.length) {
        travel[id]=new Float32Array(b.cells.length)
        frozenAt[id]=new Int32Array(b.cells.length).fill(-1000)
        continue
      }
      if(b.pipe && old.pipe && b.pipe.drainedKg>old.pipe.drainedKg) {
        const rate=(b.pipe.drainedKg-old.pipe.drainedKg)*60
        through.set(id,Math.min(1,Math.sqrt(rate/2.7)))
      }
      let quota=7
      for(let i=0;i<b.cells.length;i++) {
        const c=b.cells[i],prev=old.cells[i]
        // A load, a rising wave or a passing floe is not a freeze.
        if(c.kg && solid(c) && (prev.iceM<.001 || c.iceM-prev.iceM>.0007))
          frozenAt[id][i]=now
        // A liquid may take up a substantial amount of heat without
        // boiling. Show the measured change in the exposed layer, not a
        // simulated steam puff. A new oil film is not a temperature jump.
        const oil=exposedOil(c)
        if(c.kg && prev.kg && !solid(c) && oil===exposedOil(prev)){
          const degrees=oil?(c.oilTemperatureC??0)-(prev.oilTemperatureC??0):c.temperatureC-prev.temperatureC
          if(Math.abs(degrees)>(oil?5:1.4)){
            const old=changes.findIndex(f=>f.id===id && f.cell===i)
            if(old>=0)changes.splice(old,1)
            if(changes.length===20)changes.shift()
            changes.push({id,cell:i,born:now,oil,degrees})
          }
        }
        // Integrate actual travel instead of multiplying current speed by
        // world time. Acceleration must not teleport a streak after long play.
        if(c.velocity && c.kg && !solid(c)) {
          const speed=Math.hypot(c.velocity.x,c.velocity.z)
          travel[id][i]=phase(travel[id][i]+elapsed*Math.min(.062,speed/(60*b.dx)))
        }
        if(!quota || !c.kg) continue
        const fracture=solid(prev) && (c.broken || !!c.flooded || c.stressPa>=SHEET_STRENGTH_PA)
        const thaw=solid(prev) && c.iceM<.001 && !oil
        const contact=(c.displacedM3-prev.displacedM3)/(b.dx*b.dx)
        const crest=c.level-prev.level
        if(!fracture && !thaw && contact<.0014 && crest<.0036) continue
        if(fronts.some(f=>f.id===id && f.cell===i && now-f.born<17)) continue
        const strength=Math.min(1,Math.max(thaw?.54:.25,Math.abs(crest)*84,contact*55,c.stressPa/SHEET_STRENGTH_PA))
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
    const i=4*count++,dx=(z-w)*r/d,dz=(u-x)*r/d,tip=ink===Ink.Frost?.24:ink===Ink.Ice?.8:1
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
  function glaze(b:BasinFrame,c:ColumnFrame,i:number,age:number,birth:Int32Array) {
    if(age>=210)return
    // Trace only the outline of newly solid material. Shared edges
    // cancel, including when one long gesture freezes several cells.
    const lift=reducedMotion?.matches?0:1-T.MathUtils.smoothstep(age,9,67)
    const strength=1-T.MathUtils.smoothstep(age,96,210)
    const r=b.dx*.41,y=top(c)+.003
    for(let k=0;k<4;k++){
      const nx=k===0?1:k===2?-1:0,nz=k===1?1:k===3?-1:0
      const j=i+nx+nz*b.nx
      const next=at(b,c.x+nx*b.dx,c.z+nz*b.dx)
      if(next?.kg && solid(next) && !exposedOil(next) && now-birth[j]<210)continue
      const a=c.x+nx*r,d=c.z+nz*r
      const h=y+lift*b.dx*(.17+.22*phase(i*.313+k*.73))
      const wide=b.dx*.118
      stroke(a+nz*r,y,d-nx*r,a,h,d,wide,strength,Ink.Glaze)
      stroke(a,h,d,a-nz*r,y,d+nx*r,wide,strength,Ink.Glaze)
    }
  }
  // Branches grow in place and taper towards the rim. Keeping each one
  // inside its own cell prevents a bridge across a gap or a wet edge.
  function frost(b:BasinFrame,c:ColumnFrame,i:number,age:number) {
    const fresh=age<159 && !reducedMotion?.matches
    const seed=phase(Math.sin(i*4.863+c.z*4.55)*4287.64)
    if(!fresh && seed>.135)return
    const t=fresh?Math.min(1,.24+age/26):1
    const settled=seed>.135?0:.35+Math.min(.24,c.iceM*8)
    const a=fresh?T.MathUtils.lerp(1,settled,T.MathUtils.smoothstep(age,79,159)):settled
    const r=b.dx*t*(.37+.11*phase(i*.72)),y=top(c)
    for(let j=0;j<6;j++){
      const angle=seed*5+j*TAU/6,x=Math.cos(angle)*r,z=Math.sin(angle)*r
      stroke(c.x,y,c.z,c.x+x,y,c.z+z,b.dx*(.074+a*.037),a,Ink.Frost)
      if(t>.54)for(const side of [-1,1])
        stroke(c.x+x*.48,y,c.z+z*.48,c.x+.77*x-side*.24*z,y,c.z+.77*z+side*.24*x,b.dx*.042,.83*a,Ink.Frost)
    }
  }
  function thermalRipple(f:Change) {
    const basin=beds[f.id],c=basin?.cells[f.cell]
    if(!c?.kg || solid(c) || f.oil!==exposedOil(c) || c.oilBurning)return
    const age=(now-f.born)/116
    const gain=Math.min(1,Math.sqrt(Math.abs(f.degrees)/30))
    const still=reducedMotion?.matches
    const fade=still?.78:1-T.MathUtils.smoothstep(age,.45,1)
    const t=still?.38:age
    for(let j=0;j<2;j++){
      const r=basin.dx*(.36+j*.48+t*(.63+gain*.61))
      for(let i=0;i<20;i++){
        if((i+3*j)%7===3)continue
        const a=TAU*(i/20+t*.35),b=a+TAU/20
        const x=c.x+r*Math.sin(a),z=c.z+r*Math.cos(a)
        const u=c.x+r*Math.sin(b),w=c.z+r*Math.cos(b)
        const left=at(basin,x,z),right=at(basin,u,w)
        if(!left?.kg || !right?.kg || solid(left) || solid(right) ||
          f.oil!==exposedOil(left) || f.oil!==exposedOil(right))continue
        stroke(x,top(left)+(left.oilM??0)+.006,z,u,top(right)+(right.oilM??0)+.006,w,
          basin.dx*(.081+gain*.097),fade*(.49+gain*.48)*(1-j*.33),f.degrees>0?Ink.Warm:Ink.Chill)
      }
    }
  }
  function ripple(b:BasinFrame,c:ColumnFrame,age:number,energy:number,commons=false) {
    if(age>=1 || reducedMotion?.matches) return
    const r=(.12+.53*energy)*Math.sqrt(age)
    for(let i=0;i<28;i++) {
      if((i+Math.floor(c.x*7))%11===4) continue
      const a=TAU*i/28,t=TAU*(i+1.03)/28
      const x=c.x+r*Math.sin(a),z=c.z+r*Math.cos(a)
      const u=c.x+r*Math.sin(t),w=c.z+r*Math.cos(t),water=at(b,x,z),next=at(b,u,w)
      if(!water?.kg || !next?.kg || solid(water) || solid(next)) continue
      stroke(x,top(water),z,u,top(next),w,.012+.017*energy,(1-age)*.89,commons?Ink.Wake:Ink.Foam)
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
  function upload(commons=false) {
    count=0
    if(commons)for(const f of changes)thermalRipple(f)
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
      ripple(b,c,age/51,f.strength,commons)
    }
    for(let id=0;id<beds.length;id++) {
      const b=beds[id]
      for(let i=0;i<b.cells.length && count<limit;i++) {
        const c=b.cells[i],v=c.velocity
        if(solid(c)) {
          const ratio=c.stressPa/SHEET_STRENGTH_PA
          if(commons && c.kg && ratio<.28 && !exposedOil(c)) {
            const age=now-frozenAt[id][i]
            glaze(b,c,i,age,frozenAt[id])
            frost(b,c,i,age)
          }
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
