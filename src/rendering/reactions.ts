import * as T from 'three'
import {flameStrength} from './groundOil'
import type { AirFrame,ChamberFrame, SceneBody, WorldFrame } from '../contracts/world'
import { batch, commit, randomStream, reducedMotion, stamp, STEP, TAU } from './shared'
import { halfHeight, wetLine } from './surface'

export const enum Kind { Flame, Smoke, Ash, Ember, Droplet, Dust, Glass, Shock, Haze, Firebrand }
const orange = new T.Color(1, .38, .032)
const smoke = new T.Color(.11, .098, .087)
const steam = new T.Color(.77, .83, .91)
const sprayTint = new T.Color(.31,.84,1.06)
const ash = new T.Color(.25, .22, .19)
const soot=new T.Color(.049,.038,.051)
function localAir(air:readonly AirFrame[],p:{x:number;y:number;z:number}) {
  return air.find(({center,half,yaw=0})=>{
    const x=p.x-center.x,z=p.z-center.z
    if(Math.abs(p.y-center.y)>half.y+.0001) return false
    const c=Math.cos(yaw),s=Math.sin(yaw)
    return Math.abs(x*c-z*s)<=half.x+.0001 && Math.abs(x*s+z*c)<=half.z+.0001
  })
}

// One instanced pass for the hot plume and the detached, wind-borne flecks.
// The village uses a linear render target. The workshop compositor reads
// display values, so the shader converts explicitly on that path.
const vertexShader = /* glsl */`
  attribute vec4 behavior;
  varying vec4 vMode;
  varying vec2 vUV;
  varying vec3 vTint;
  void main(){
    vUV=uv;
    vMode=behavior;
    vTint=instanceColor;
    vec3 pos=instanceMatrix[3].xyz;
    vec3 right=vec3(viewMatrix[0].x,viewMatrix[1].x,viewMatrix[2].x);
    float width=instanceMatrix[0][0], height=instanceMatrix[1][1];
    if(behavior.x<.5){
      // Anchor the foot in world space, then bend only the tip.
      pos+=right*(position.x*width);
      pos.y+=uv.y*height;
      pos.xz+=instanceColor.rg*height*uv.y*uv.y;
    }
    vec4 eye=viewMatrix*vec4(pos,1.);
    if(behavior.x>8.5){
      vec2 v=(viewMatrix*vec4(instanceColor,0.)).xy;
      vec2 axis=length(v)>.01 ? normalize(v) : vec2(0.,1.);
      eye.xy+=vec2(axis.y,-axis.x)*position.x*width
        +axis*(position.y*width-min(.47,height*length(v))*(1.-uv.y));
    }else if(behavior.x>.5) eye.xy+=position.xy*vec2(width,height);
    gl_Position=projectionMatrix*eye;
  }
`
const fragmentShader = /* glsl */`
  varying vec4 vMode;
  varying vec2 vUV;
  varying vec3 vTint;
  uniform float seconds;
  float hash(vec2 p){
    vec3 f=fract(p.xyx*vec3(.1031,.103,.0973));
    f+=dot(f,f.yzx+33.33);
    return fract((f.x+f.y)*f.z);
  }
  float noise(vec2 p){
    vec2 cell=floor(p), f=fract(p);
    f=f*f*(3.-2.*f);
    return mix(mix(hash(cell),hash(cell+vec2(1.,0.)),f.x),
               mix(hash(cell+vec2(0.,1.)),hash(cell+1.),f.x),f.y);
  }
  void main(){
    vec2 p=vUV*2.-1.;
    float mode=vMode.x, t=vMode.y, seed=vMode.z;
    float alpha=vMode.w;
    vec3 color=vTint;
    if(mode<.5){
      float y=vUV.y;
      float wild=t;
      vec2 w=vec2(1.9*p.x+seed,3.7*y-seconds*(3.4+wild*.56*sin(seed))+.73*wild*seed);
      float curl=noise(w*.83)-.5;
      float detail=noise(w*2.6+curl)-.5;
      float x=abs(p.x+curl*y*.93);
      float core=.88-x-.67*y+curl*.63+detail*.29;
      core-=.29*y*y;
      if(wild>.0){
        // The foot remains attached to the fuel. Break its horizontal
        // silhouette into several strands with different rise speeds.
        float braid=noise(vec2(4.7*p.x+seed+.72*curl,2.1*y-3.1*seconds));
        float split=sin(9.3*p.x+1.36*curl+seed+.44*sin(seconds*5.+seed));
        float strand=.46*(braid-.5)+.092*split;
        core+=wild*(strand*(.47+.8*y)+detail*.25+.045-.136*x);
        y+=wild*(.085*(braid-.7)-.072*x*x);
      }
      color=mix(vec3(.85,.043,.001),vec3(1.5,.43,.014),smoothstep(.04,.41,core));
      color=mix(color,vec3(1.85,1.21,.36),smoothstep(.42,.76,core));
      color=mix(color,vec3(2.12,1.57,.69),wild*.55*smoothstep(.31,.73,core));
      alpha*=smoothstep(-.12,.22,core)*smoothstep(-.055*wild,.11+.09*wild,y)
        *(1.-smoothstep(.78,1.,vUV.y))*(1.-smoothstep(.78,.99,abs(p.x)));
    }else if(mode>8.5){
      float core=1.-smoothstep(.14,.88,abs(p.x));
      color=mix(vec3(.89,.061,.011),vec3(2.,1.04,.15),core*t*vUV.y);
      alpha*=core*smoothstep(0.,.72,vUV.y)*(1.-smoothstep(.82,1.,vUV.y));
    }else if(mode>7.5){
      vec2 q=(p+vec2(.23*t,-.26*t))*1.9+seed;
      float f=noise(q+vec2(.14,-.36)*seconds);
      float whorl=noise(2.29*q+f*.74+vec2(.04,-.98)*seconds);
      float dist=dot(p,p)+.59*(f-.45)+.35*(whorl-.5);
      float shell=1.-smoothstep(.13,.94,dist);
      float lit=clamp(.29+.5*p.y-.21*p.x+.68*(f-.5)+.5*(whorl-.5),0.,1.);
      float glow=exp(-5.1*t)*(1.-vUV.y);
      color=mix(vec3(.028,.02,.037),vec3(.225,.185,.194),lit)+vec3(.102,.123,.158)*t;
      color+=vec3(.42,.091,.018)*glow;
      alpha*=shell*(.3+.38*f+.29*whorl);
    }else if(mode<1.5){
      vec2 q=p*2.15+seed+vec2(.86*t,-1.46*t);
      float f=noise(q);
      float wisps=noise(q*2.37+f*.75);
      float edge=dot(p,p)+.38*(f-.43)+.162*(wisps-.45);
      alpha*=(.34+.43*f+.23*wisps)*(1.-smoothstep(.045,.84,edge));
      // Soot nearest a fire catches a little amber light. Steam stays pale.
      float black=1.-smoothstep(.065,.16,color.g);
      color+=black*(vec3(.18,.052,.006)*exp(-7.*t)+vec3(.06,.082,.113)*t);
    }else if(mode>6.5){
      float ring=abs(length(p)-.81);
      alpha*=exp(-ring*33.)+.31*exp(-ring*9.);
    }else if(mode>5.5){
      float a=t*10.+seed;
      vec2 q=mat2(cos(a),-sin(a),sin(a),cos(a))*p;
      q.x*=1.4+.28*sin(13.*t+seed);
      float facet=max(.7*abs(q.x)+.24*q.y,-q.y*.39);
      alpha*=1.-smoothstep(.23,.26,facet);
      color*=q.x>0.?1.12:.46;
    }else if(mode>3.5 && mode<4.5){
      color+=.57*exp(-12.*dot(p+.28,p+.28));
      alpha*=1.-smoothstep(.52,.97,dot(p,p));
    }else{
      float a=t*8.+seed;
      vec2 q=abs(mat2(cos(a),-sin(a),sin(a),cos(a))*p);
      alpha*=1.-smoothstep(.51,.84,q.x+q.y*.73);
    }
    #ifdef WORKSHOP
      color=sqrt(max(color,vec3(0.)));
    #endif
    gl_FragColor=vec4(color,alpha);
    #include <colorspace_fragment>
  }
`

export function reactionSheet(scene:T.Scene,cap:number,workshop=false,segments=1){
  const behavior = new T.InstancedBufferAttribute(new Float32Array(cap * 2 * 4), 4).setUsage(T.DynamicDrawUsage)
  const quad = new T.PlaneGeometry(2,2,1,segments)
  quad.setAttribute('behavior', behavior)
  const seconds = { value: 0 }
  const mesh = batch(scene, quad, new T.ShaderMaterial({
    transparent: true, depthWrite: false, vertexShader, fragmentShader,
    defines: workshop ? { WORKSHOP: 1 } : {},
    uniforms: { seconds },
  }), cap * 2, 11)
  mesh.name = 'Material reactions'
  mesh.visible = false
  return {behavior,quad,seconds,mesh}
}

export function createReactions(scene: T.Scene, low: boolean, workshop = false,
  motion:Pick<MediaQueryList,'matches'>|undefined=reducedMotion) {
  const cap = low ? 192 : 512
  const {behavior,quad,seconds,mesh}=reactionSheet(scene,cap,workshop)
  const pool = Array.from({ length: cap }, () => ({
    mode: Kind.Ash as Kind, start: -1, ttl: 0, radius: 0, seed: 0, opacity: 1,
    chamber: undefined as ChamberFrame | undefined,
    p: new T.Vector3(), velocity: new T.Vector3(), tint: new T.Color(),
  }))
  const point = new T.Vector3(), tint = new T.Color(), wind = new T.Vector3()
  const spin = new T.Quaternion(), up = new T.Vector3(), offset = new T.Vector3(), flow = new T.Vector3()
  let cursor = 0, last = -1, random = randomStream(31891), dirty = false
  let list: readonly SceneBody[] = []
  let basins:WorldFrame['basins']
  let air:readonly AirFrame[]=[]
  let still:WorldFrame|undefined
  function reset() {
    for (const p of pool) { p.start = -1; p.chamber = undefined }
    mesh.count = cursor = 0
    mesh.visible = dirty = false
    last = -1
    list = []
    basins=undefined
    air=[]
    still=undefined
    random = randomStream(31891)
  }
  function puff(mode: Kind, pos: { x: number; y: number; z: number }, color: T.Color, r: number, speed: number) {
    const p = pool[cursor++ % cap]
    const a = TAU * random(), f = (.21 + .79 * random()) * speed
    p.start = last
    p.mode = mode
    p.opacity = 1
    p.chamber = undefined
    p.p.copy(pos)
    p.tint.copy(color)
    p.radius = r * (.64 + random() * .72)
    p.seed = random() * 40
    const heavy = mode === Kind.Droplet || mode === Kind.Dust || mode === Kind.Glass
    p.ttl = (.68 + random() * .32) * (heavy ? .57 : mode === Kind.Smoke ? 1.38 : .95)
    p.velocity.set(Math.cos(a) * f, speed * (.65 + 1.16 * random()), Math.sin(a) * f)
    p.velocity.addScaledVector(wind, heavy ? .04 : .48)
    return p
  }
  function vent(c: ChamberFrame) {
    if (c.ruptured || c.valve <= 0 || c.outflowKgS <= .002 || c.steamKg <= .000001) return
    const rate = Math.sqrt(Math.min(1, c.outflowKgS / .12))
    if (last % (low ? 2 : 1)) return
    point.copy(c.center)
    point.y += c.half.y * 1.49
    const width = .074 * Math.min(c.half.x, c.half.z) * (1 + rate)
    const p = puff(Kind.Smoke, point, steam, width, .13)
    p.velocity.y = 1.3 + 2.8 * rate
    p.velocity.x *= .37
    p.velocity.z *= .37
    p.ttl = .31 + .33 * rate
  }
  function exhaust(frame:WorldFrame,budget:number,quiet:boolean) {
    // The room renderer owns the enclosed cloud. Only a real outward jet
    // can seed a trail beyond the opening. On inflow there is no exhaust.
    for(const j of frame.jets??[]) {
      if(j.speed<.035 || budget<1) continue
      flow.copy(j.normal)
      point.copy(j.center).addScaledVector(flow,-.15)
      const c=localAir(air,point)
      if(!c) continue
      const volume=Math.max(.001,c.volumeM3??8*c.half.x*c.half.y*c.half.z)
      const dark=(c.smokeKg??0)*6700/volume,white=c.steamKg*115/volume
      const density=1-Math.exp(-dark-white)
      if(density<.045) continue
      point.copy(j.center).addScaledVector(flow,.13)
      const color=tint.copy(steam).lerp(soot,dark/(dark+white))
      const radius=(.08+.39*density)*Math.min(1,j.radius*2)
      if(quiet) {
        for(let i=0;i<3;i++){
          const t=i*.38
          point.copy(j.center).addScaledVector(flow,.13+t*Math.min(j.speed,1.1))
          point.y+=t*t*.41
          sprite(Kind.Smoke,color,radius*(1+t),radius,t,i+4,.75*density*(1-t))
        }
        budget--
        continue
      }
      const p=puff(Kind.Smoke,point,color,radius,.38)
      p.velocity.multiplyScalar(.24).addScaledVector(flow,Math.min(3.5,j.speed)*.65)
      p.velocity.y+=Math.min(1.5,Math.max(.08,(c.temperatureC-20)*.009))
      p.ttl=.62+.86*density
      budget--
    }
    return budget
  }
  function tick(frame: WorldFrame) {
    if (frame.tick < last) reset()
    list = frame.bodies
    basins=frame.basins
    air=frame.air??[]
    dirty = true
    if (last === frame.tick && !!still===!!motion?.matches) return
    last = frame.tick
    seconds.value = motion?.matches ? 0 : last * STEP
    wind.set(frame.wind?.x ?? 0, 0, frame.wind?.z ?? 0).clampLength(0, 10)
    if(motion?.matches){
      if(!still) for(const p of pool) p.start=-1
      still=frame
      return
    }
    still=undefined
    let budget = cap / 2
    for (const c of frame.chambers ?? []) vent(c)
    for (const e of frame.effects) {
      if (!budget) break
      if (e.type === 'debris') {
        // Short, local dust spray, driven by the actual contact speed at
        // the tip or edge. Avoid magical rings around falling architecture.
        const speed = Math.min(3, e.strength * .39)
        const count = Math.min(budget, Math.ceil((low ? 3 : 7) * speed))
        budget -= count
        tint.setRGB(e.color.r, e.color.g, e.color.b, T.SRGBColorSpace)
        for (let i = 0; i < count; i++) puff(Kind.Dust, e.position, tint, .04 + speed*.019, .61 + speed*.67)
        continue
      }
      if (e.type === 'rupture') {
        const r = e.radius ?? .55
        const speed = 1.6 + 3.7 * Math.sqrt(Math.min(1, Math.max(0, e.strength) / 18000))
        const count = Math.min(budget, low ? 20 : 45)
        for (let i = 0; i < count; i++) {
          const a = random() * TAU
          point.copy(e.position)
          point.x += Math.sin(a) * .81 * r
          point.z += Math.cos(a) * .81 * r
          point.y += (random() - .5) * 1.4 * r
          if (i % 3) {
            const shard = puff(Kind.Glass, point, steam, r * .205, speed)
            shard.velocity.set(Math.sin(a) * speed, (random() - .21) * speed, Math.cos(a) * speed)
          } else puff(Kind.Smoke, point, steam, r * .52, speed * .46)
        }
        const wave = puff(Kind.Shock, e.position, steam, r, 0)
        wave.ttl = .43
        wave.radius = r
        wave.velocity.setScalar(0)
        budget -= count
        continue
      }
      if (e.type === 'steam' && e.strength > 0) {
        const c = frame.chambers?.find(({ center, half, ruptured }) => !ruptured
          && Math.abs(center.x - e.position.x) <= half.x && Math.abs(center.y - e.position.y) <= half.y
          && Math.abs(center.z - e.position.z) <= half.z)
        // Indoor vapour already lives in the finite gas volumes. A second
        // free-flying smoke sprite would drift out through a locked door.
        if (!c && frame.air?.some(({ center, half, yaw = 0 }) => {
          if (Math.abs(center.y - e.position.y) > half.y + .0001) return false
          const dx = e.position.x - center.x, dz = e.position.z - center.z
          const co = Math.cos(yaw), si = Math.sin(yaw)
          return Math.abs(dx * co - dz * si) <= half.x + .0001 && Math.abs(dx * si + dz * co) <= half.z + .0001
        })) continue
        const gain = Math.sqrt(Math.min(1, e.strength * 500))
        const count = Math.min(budget, Math.ceil((low ? 2 : 4) * gain))
        budget -= count
        for (let i = 0; i < count; i++) {
          const p = puff(Kind.Smoke, e.position, steam, (.044 + (e.radius ?? .12) * .39) * (.41 + gain), .63)
          if (c) {
            p.chamber = c
            p.velocity.set((random() - .5) * .41, .7 + random() * .45, (random() - .5) * .41)
          }
        }
        continue
      }
      if (e.type === 'deflagration') {
        const count = Math.min(budget, low ? 6 : 14)
        for (let i = 0; i < count; i++) puff(Kind.Ember, e.position, orange, .05, 1.25)
        budget -= count
        continue
      }
      if (e.type !== 'ignite' && e.type !== 'fracture' && e.type !== 'melt' && e.type !== 'extinguish') continue
      const mass = Math.min(2, Math.sqrt(Math.max(0, e.strength)))
      const count = Math.min(budget, Math.ceil(4 + mass * (low ? 6 : 13)))
      budget -= count
      tint.setRGB(e.color.r, e.color.g, e.color.b, T.SRGBColorSpace)
      for (let i = 0; i < count; i++) {
        if (e.type === 'ignite') puff(Kind.Ember, e.position, orange, .038, 1.7)
        if (e.type === 'fracture') puff(Kind.Dust, e.position, tint, .064, 1.8)
        if (e.type === 'melt') puff(Kind.Droplet, e.position, tint, .046, 1)
        if (e.type === 'extinguish') puff(Kind.Smoke, e.position, steam, .26, .81)
      }
    }
    if(last%(low?5:3)===0) budget=exhaust(frame,budget,false)
    let plumes=low?3:6,mist=low?7:16
    const burn=(x:number,y:number,z:number,r:number,seed:number)=>{
      if(r<.012 || !plumes || !budget || (last+seed*13)%(low?23:16)) return
      point.set(x,y+.025,z)
      if(localAir(air,point)) return
      const size=Math.min(1,5*r)
      point.y+=Math.min(.49,2.23*r)
      // Adjacent burning cells share a plume. Keep its base translucent
      // enough to see which edge is gaining fuel, even in still weather.
      const p=puff(Kind.Smoke,point,soot,.065+.238*size,.48)
      p.opacity=(.54+.29*random())*Math.sqrt(size)
      p.velocity.x=p.velocity.x*.46+wind.x*.34
      p.velocity.z=p.velocity.z*.46+wind.z*.34
      p.velocity.y=.54+.91*size+.56*random()
      p.ttl=.86+.52*size+.47*random()
      if(budget>1 && random()>.47) {puff(Kind.Ember,point,orange,.024,.78);budget--}
      plumes--; budget--
    }
    for(const b of frame.basins??[]) {
      for(let i=0;i<b.cells.length && (plumes || mist);i++) {
        const c=b.cells[i]
        if(c.oilBurning && (c.oilM??0)>.00002)
          burn(c.x,c.level,c.z,b.dx*flameStrength(c.oilPowerW,b.dx*b.dx,c.oilM!),i)
        // Only actual mass loss creates a plume. A finite gas chamber
        // renders its own steam cloud and exhaust, never an extra puff here.
        if(c.vaporKg && c.vaporKg>1e-7 && mist && budget) {
          point.set(c.x,c.level+.015,c.z)
          if(localAir(air,point)) continue
          const gain=Math.min(1,Math.sqrt(c.vaporKg*110))
          const count=Math.min(mist,budget,1+Math.floor(7*gain))
          for(let j=0;j<count;j++) {
            point.set(c.x+(random()-.5)*b.dx,c.level+.014+random()*.065,c.z+(random()-.5)*b.dx)
            const p=puff(Kind.Smoke,point,steam,(.068+gain*.15)*(.74+random()*.54),.23)
            p.velocity.x=p.velocity.x*.47+wind.x*.16
            p.velocity.z=p.velocity.z*.47+wind.z*.16
            p.velocity.y=.43+.67*gain+random()*.52
            p.ttl=.56+.87*gain+random()*.28
            p.opacity=.31+.52*gain
          }
          budget-=count
          mist-=count
        }
      }
    }
    for(const p of frame.groundOil??[]) if(p.burning) burn(p.position.x,p.position.y,p.position.z,p.radius*flameStrength(p.oilPowerW,Math.PI*p.radius**2,p.depth),p.parcelId??0)
    // Leave a few short-lived highlights in the actual wake of airborne
    // water. A diverted or intercepted jet takes its wake with it.
    if(!workshop && frame.basins?.length && frame.water?.length){
      let glints=low?1:3
      for(const c of frame.water){
        if(!budget || !glints)break
        const v=c.velocity
        if(c.grounded!==false || c.kg<.01 || v.x*v.x+v.y*v.y+v.z*v.z<5)continue
        const drop=puff(Kind.Droplet,c.position,sprayTint,.026+Math.min(.033,c.radius*.7),.36)
        drop.velocity.addScaledVector(offset.copy(v),.21)
        drop.ttl=.20
        drop.opacity=.84
        glints--;budget--
      }
    }
    for (const b of list) {
      if (!budget) break
      // Mist at the point of contact, not at a spell's intended target.
      // Drops that miss the body never cool it or leave an impact plume.
      const cycle = last + b.handle.id
      const temp=b.temperatureC??20
      const splash=b.wetContact
      if(splash?.medium==='spray' && splash.joules>24 && !workshop){
        const s=Math.min(1,Math.sqrt(splash.joules/1800))
        const size=.043+.094*s
        const spray=puff(Kind.Droplet,splash.point,steam,size*.34,.95+.65*s)
        spray.velocity.x*=1.8
        spray.velocity.z*=1.8
        budget--
        if(budget && temp>98) {
          const vapor=puff(Kind.Smoke,splash.point,steam,size,.72)
          vapor.ttl=.62
          vapor.opacity=.68+s*.32
          budget--
        }
      }
      if(!budget)break
      const wake=b.riverContact
      // A wavelet has two shoulders downstream of the bow. The relative
      // velocity selects the upstream face even when the hull overtakes
      // the current. A resting, co-moving or drowned box throws no spray.
      if(wake&&!workshop&&wake.dragJ>.012&&(b.airFraction??0)>.005&&cycle%(low?5:2)===0){
        const {x,z}=wake.slip,h=Math.hypot(x,z)
        const strength=Math.min(1,Math.sqrt(wake.dragJ/1.6))
        const a=h>.05?Math.atan2(x,z):cycle*2.4
        const side=random()<.5?-1:1,u=Math.sin(a),v=Math.cos(a),r=b.size
        point.set(b.position.x+(.7*side*v-.76*u)*r,wake.level+.02,b.position.z-(.7*side*u+.76*v)*r)
        const drop=puff(Kind.Droplet,point,sprayTint,.012+.025*strength,.35+.97*strength)
        drop.velocity.x+=b.velocity.x+.42*x+side*v*strength
        drop.velocity.z+=b.velocity.z+.42*z-side*u*strength
        drop.opacity=.38+.5*strength
        drop.ttl=.15+.2*strength
        if(!--budget)break
      }
      const onIce=splash?.medium==='ice' && splash.joules>12
      const level=!workshop&&(wake?wake.vaporKg>1e-8:temp>80&&(b.airFraction??1)>0)?
        (onIce?splash.point.y:wetLine(b,basins)):undefined
      if(level!==undefined && cycle%(low?5:3)===0) {
        const angle=onIce?Math.atan2(splash.point.x-b.position.x,splash.point.z-b.position.z)+.42*Math.cos(cycle):cycle*2.4
        const r=b.size
        point.set(b.position.x+Math.sin(angle)*r,level+.034,b.position.z+Math.cos(angle)*r)
        const mist=puff(Kind.Smoke,point,steam,.043+.29*r,.42)
        mist.ttl=.64
        mist.opacity=wake?Math.min(1,Math.sqrt(wake.vaporKg/.00032)):T.MathUtils.smoothstep(temp,80,232)
        budget--
      }
      // The wood next to a flame warms before it ignites. A thin thread of
      // smoke is deliberately quieter than the plume of burning material.
      if(!workshop && budget && !b.burning && b.material==='Wood' && temp>155 &&
        (b.fuelFraction??1)>.02 && (b.airFraction??1)>.1 && cycle%(low?9:5)===0) {
        point.copy(b.position)
        point.y+=halfHeight(b)
        if(wake)point.y=Math.max(point.y,wake.level+.02)
        point.x+=Math.sin(1.6*cycle)*b.size*.48
        const wisp=puff(Kind.Smoke,point,ash,.046+.16*b.size,.56)
        wisp.velocity.x*=.23
        wisp.velocity.z*=.23
        wisp.opacity=.73*T.MathUtils.smoothstep(temp,155,271)
        budget--
      }
      if(!budget)break
      if (!b.burning) continue
      if(localAir(air,b.position)) continue
      if (cycle % (low ? 6 : 3)) continue
      const r = b.size*Math.sqrt(b.airFraction??1), angle = TAU * random()
      point.copy(b.position)
      point.y += halfHeight(b) + .38 * r
      if(wake)point.y=Math.max(point.y,wake.level+.02)
      point.x += Math.cos(angle) * .71 * r
      point.z += Math.sin(angle) * .71 * r
      if (cycle % (low ? 12 : 6) === 0) puff(Kind.Smoke, point, smoke, r * .77, 1.03)
      else if (random() < .5) puff(Kind.Ash, point, ash, r * .086, .8)
      else puff(Kind.Ember, point, orange, r * .073, 1.16)
      pool[(cursor - 1) % cap].velocity.addScaledVector(offset.copy(b.velocity), .23)
      budget--
    }
  }
  function sprite(kind: Kind, color: T.Color, width: number, height: number, t: number, seed: number, alpha: number) {
    if (mesh.count >= cap * 2) return
    behavior.setXYZW(mesh.count, kind, t, seed, alpha)
    stamp(mesh, point, color, width, height, 1)
  }
  // Keep the direction, density and position of a plume readable without
  // spawning any moving specks. These silhouettes only follow the source.
  function stillPlumes(frame:WorldFrame) {
    let left=exhaust(frame,low?12:24,true)
    function column(x:number,y:number,z:number,r:number,color:T.Color,alpha:number) {
      if(!left || r<.012 || localAir(air,point.set(x,y+.02,z))) return
      const size=Math.min(1,5*r)
      for(let i=0;i<3;i++) {
        const t=i*.35, height=(.06+.42*size)*(1+t*1.5)
        const width=(.055+.16*size)*(1+t)
        point.set(x,y+height,z).addScaledVector(wind,height*(.08+t*.24))
        sprite(Kind.Smoke,color,width,width*1.48,t,x*13+z*31+i,alpha*(1-t)*Math.sqrt(size))
      }
      left--
    }
    for(const b of list)if(b.burning){
      const top=b.position.y+halfHeight(b)
      column(b.position.x,Math.max(top,b.riverContact?.level??top),b.position.z,b.size,smoke,.56*(b.airFraction??1))
    }
    for(const p of frame.groundOil??[]) if(p.burning) {
      const r=p.radius*flameStrength(p.oilPowerW,Math.PI*p.radius**2,p.depth)
      column(p.position.x,p.position.y,p.position.z,r,soot,.55)
    }
    for(const b of frame.basins??[]) for(const c of b.cells){
      if(!left)return
      if(c.oilBurning && (c.oilM??0)>.00002)
        column(c.x,c.level,c.z,b.dx*flameStrength(c.oilPowerW,b.dx*b.dx,c.oilM!),soot,.42)
      if(c.vaporKg && c.vaporKg>1e-7)column(c.x,c.level,c.z,.18*Math.min(1,Math.sqrt(c.vaporKg*110)),steam,.63)
    }
  }
  function upload() {
    if (!dirty) return
    dirty = false
    mesh.count = 0
    if(still)stillPlumes(still)
    for (const p of pool) {
      if (p.start < 0) continue
      const elapsed = (last - p.start) * STEP
      const t = elapsed / p.ttl
      if (t >= 1) { p.start = -1; continue }
      const heavy = p.mode === Kind.Droplet || p.mode === Kind.Dust || p.mode === Kind.Glass
      point.copy(p.p).addScaledVector(p.velocity, elapsed * (heavy ? 1 : 1 - .21 * t))
      if (heavy) point.y -= 4.905 * elapsed ** 2
      const plume = p.mode === Kind.Smoke
      if (plume) {
        const swirl = .12 * t * t
        point.x += swirl * Math.cos(6 * elapsed + p.seed)
        point.z += swirl * Math.sin(8 * elapsed + p.seed)
      }
      let r = p.radius * (plume ? .72 + 1.65 * t : p.mode === Kind.Shock ? .8 + 5 * t : 1 - .3 * t)
      if (p.chamber) {
        const { center, half } = p.chamber
        r = Math.min(r, half.x - Math.abs(point.x - center.x), half.z - Math.abs(point.z - center.z),
          center.y + half.y - point.y)
        if (r <= 0) { p.start = -1; continue }
      }
      sprite(p.mode, p.tint, r, r * (p.mode === Kind.Droplet ? 1.44 : 1), t, p.seed, (plume ? .54 : 1) * p.opacity * (1 - t * t))
    }
    for (const b of list) {
      if (mesh.count >= cap * 2) break
      if (!b.burning) continue
      const count = low ? 4 : 7, r = b.size
      const cell=localAir(air,b.position)
      const oxygen=cell?T.MathUtils.smoothstep(cell.oxygen,.105,.209):1
      const level=wetLine(b,basins)
      const intensity=.26+.74*T.MathUtils.smoothstep(b.temperatureC??350,235,345)
      const fuel = (.5 + .5 * Math.sqrt(Math.max(0, b.fuelFraction ?? 1)))*(.28+.72*oxygen)*Math.sqrt(b.airFraction??1)*intensity
      // Intersect a vertical ray with the rotated cuboid, so turning a crate
      // upside down does not bury its flame beneath the floor.
      spin.copy(b.rotation).invert()
      up.set(0, 1, 0).applyQuaternion(spin)
      const draft=cell?.velocity??wind
      flow.set(draft.x - b.velocity.x, 0, draft.z - b.velocity.z).clampLength(0, 10)
      tint.setRGB(flow.x * .074, flow.z * .074, 0)
      const ry = halfHeight(b)
      const rim = Math.min(r, ry) * .84
      for (let i = 0; i < count; i++) {
        const a = TAU * i / count + b.handle.id, seed = 17 * i + .137 * b.handle.id
        point.set(rim * Math.cos(a), 0, rim * Math.sin(a))
        offset.copy(point).applyQuaternion(spin)
        const exit = Math.min(
          (r - Math.sign(up.x) * offset.x) / Math.abs(up.x),
          (ry - Math.sign(up.y) * offset.y) / Math.abs(up.y),
          (r - Math.sign(up.z) * offset.z) / Math.abs(up.z))
        point.add(b.position)
        if(level!==undefined && point.y+exit<level)continue
        point.y = Math.max(level??-Infinity,point.y+exit-.3*r)
        const h = r * (2.1 + .45 * Math.sin(seed + seconds.value * 6.4)) * fuel
        sprite(Kind.Flame, tint, r * .81, h, 0, seed, .58+.33*oxygen)
      }
    }
    if (mesh.count) {
      behavior.clearUpdateRanges()
      behavior.addUpdateRange(0, mesh.count * 4)
      behavior.needsUpdate = true
    }
    commit(mesh)
  }
  return { tick, upload, reset, dispose() {
    reset()
    mesh.removeFromParent()
    mesh.material.dispose()
    quad.dispose()
    mesh.dispose()
  } }
}
