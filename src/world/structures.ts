import RAPIER from '@dimforge/rapier3d-compat'
import type { MatterStats } from '../contracts/materials'
import { soilOffset, type EarthFrame, type Member, type MemberFrame, type MemberSpec } from '../contracts/outdoors'
import { restingLoads, type Reactions } from './contact-loads'
import { balance, bearingPatch, type Bearing } from './bearing'
import { color, vec3, type Vec3 } from '../contracts/values'
import { solidGroup, type Body } from './arena'
import { movingJ, type EnergyLedger } from './energy'
import { kinetic } from './dynamics'
import { copy } from './guards'
import type { FieldCharacter } from './field'
import { footprint, TiltedBox } from './member-shape'
import type { OutdoorAir } from './outdoor-air'
import type { OutdoorGrid } from './outdoor-grid'
import type { WaterBarrier } from './water-geometry'
import { SATURATION_WEAKENING, type Overland } from './overland'
import type { FuelElement } from './wildfire'

interface Piece {
  spec:MemberSpec
  half:Vec3
  material:FuelElement
  body:Body
  bearing:{below:Piece;sites:Bearing[]}[]
  foot?:Bearing[]
  support:number
  momentX:number
  momentZ:number
  tipping:boolean
  detached:boolean
  broken:boolean
  damage:number
  strength:number
  loadN:number
  forceX:number
  forceY:number
  forceZ:number
  lateralN:number
  loadRatio:number
  pressure?:ReturnType<Overland['pressureOn']>
  ratingN:number
  breakJ:number
  thrust?:Vec3
  moving:boolean
  hit:boolean
  barrier?:WaterBarrier
  shape?:TiltedBox
  frame?:MemberFrame
  contact?:Reactions
  energy?:number
}
const bulk={awning:5,masonry:135,trunk:420,crown:6,rail:43,post:145,wall:74,roof:16,straw:28}
const toughness={awning:34,masonry:52,trunk:125, crown:45, rail:61, post:78, wall:121, roof:62, straw:28}
const G=9.81
// Undisturbed earth already supported the surveyed structure. Sample
// subsequent changes under the whole footprint (including a tilted wall).
function foundation(spec:MemberSpec,earth:EarthFrame){
  const h=spec.half,a=spec.center,c=Math.cos(spec.yaw),s=Math.sin(spec.yaw)
  const nx=Math.max(2,Math.ceil(6*h.x)),nz=Math.max(2,Math.ceil(6*h.z))
  const sites:Bearing[]=[]
  let contact=0
  for(let i=0;i<nx;i++)for(let j=0;j<nz;j++){
    const u=h.x*((2*i+1)/nx-1),v=h.z*((2*j+1)/nz-1)
    const x=a.x+c*u+s*v,z=a.z-s*u+c*v
    // Embedment tolerates a shallow surface scrape, then loses purchase
    // through the depth of the soil key. Heaping soil cannot glue a joint.
    const area=Math.max(0,Math.min(1,(.168+soilOffset(earth,x,z))/.14))
    if(area)sites.push({x,z,area,share:0})
    contact+=area
  }
  return {sites,support:contact/(nx*nz)}
}

export class Structures {
  readonly pieces:Piece[]=[]
  private map=new Map<Body,Piece>()
  private sorted:Piece[]
  private dirty=false
  private redistribute=true
  private released=false
  private flooded=false
  private windAt=-1
  private windGrid=-1
  private still=false
  private lastWind=vec3(0,0,0)
  private readonly windSample=vec3(0,0,0)
  private energy?:number
  private loaded=false

  constructor(private readonly g:OutdoorGrid,private readonly air:OutdoorAir,
    specs:readonly MemberSpec[],materials:FuelElement[],create:(spec:MemberSpec)=>Body){
    for(const [i,spec] of specs.entries()){
      const material=materials[i],body=create(spec),h=spec.half
      body.mass=Math.max(4,8*h.x*h.y*h.z*bulk[spec.kind])
      if(spec.kind==='crown'){
        // A leafy skirt may overhang a roof, but only the woody core
        // can bear a falling beam. Using the whole fuel envelope for
        // hard contact ejects overlapping scenery when a joint fails.
        const r=.33*Math.min(h.x,h.y,h.z)
        body.collider.setShape(new RAPIER.RoundCuboid(.52*h.x-r,h.y-r,.52*h.z-r,r))
      }
      body.collider.setMass(body.mass)
      body.rigid.recomputeMassPropertiesFromColliders()
      const piece:Piece={spec,body,material,half:spec.half,bearing:[],detached:false,broken:false,
        support:1,momentX:0,momentZ:0,tipping:false,
        damage:0,strength:1,forceX:0,forceY:0,forceZ:0,lateralN:0,loadRatio:0,loadN:body.mass*G,ratingN:body.mass*G*(spec.kind==='masonry'?9:spec.kind==='trunk'?4.5:spec.kind==='wall'?4.07:3.25),
        breakJ:Math.max(950,body.mass*toughness[spec.kind]),moving:false,hit:false}
      this.pieces.push(piece)
      this.map.set(body,piece)
    }
    this.sorted=this.pieces.slice().sort((a,b)=>b.spec.center.y-a.spec.center.y)
    for(const p of this.pieces)for(const below of this.pieces){
      const sites=bearingPatch(p.spec,below.spec)
      if(sites.length)p.bearing.push({below,sites})
    }
    this.load()
    for(const p of this.pieces)p.loadRatio=p.loadN/p.ratingN
  }

  material(body:Body){return this.map.get(body)?.material}
  lookup(material:FuelElement){return this.pieces.find(p=>p.material===material&&!p.broken)}
  impact(body:Body,joules:number){
    const p=this.map.get(body)
    if(p&&!p.detached)p.damage+=joules/p.breakJ
  }
  strike(f:FuelElement,energy:number,direction:Vec3,m:MatterStats){
    const p=this.lookup(f)
    if(!p||p.detached)throw new Error('这里没有固定的承重构件')
    p.damage+=energy/p.breakJ
    p.thrust=direction
    // Crushing the joint leaves heat in the material. Part can do
    // mechanical work the instant the support gives way.
    f.heat+=energy
    m.heatingJ+=energy
    m.breachJ=(m.breachJ??0)+energy
  }

  regrade(earth:EarthFrame,point:Vec3|{x0:number;x1:number;z0:number;z1:number}){
    for(const p of this.pieces){
      if(p.broken)continue
      if(p.detached){
        // A sleeper is supported by the old terrain. A cut can take that
        // bearing away at the far end of a beam, outside its centre cell.
        const {center:c,half:h}=p.material
        const gap='x' in point?Math.hypot(c.x-point.x,c.z-point.z)-4:
          Math.hypot(Math.max(0,c.x-point.x1,point.x0-c.x),Math.max(0,c.z-point.z1,point.z0-c.z))-1
        if(gap<Math.hypot(h.x,h.z))p.body.rigid.wakeUp()
        continue
      }
      if(p.bearing.length)continue
      const {sites,support}=foundation(p.spec,earth)
      p.support=support
      p.foot=support<1?sites:undefined
    }
    this.redistribute=true
  }

  private *loose(props:Iterable<Body>){
    for(const b of props)if(b.dynamic&&!b.flowing&&!b.collider.isSensor())yield b
    if(this.released)for(const p of this.pieces)if(p.detached&&!p.broken)yield p.body
  }

  contacts(world:RAPIER.World,colliders:ReadonlyMap<number,Body>,props:Iterable<Body>){
    if(!this.pieces.length)return
    const loads=restingLoads(world,colliders,this.map,this.loose(props),G)
    if(!loads.size&&!this.loaded)return
    this.loaded=!!loads.size
    this.redistribute=true
    for(const p of this.pieces)p.contact=loads.get(p)
  }

  private load(){
    if(!this.redistribute)return
    this.redistribute=false
    for(const p of this.pieces){
      p.loadN=p.detached||p.broken?0:p.body.mass*G-p.forceY
      p.momentX=p.loadN*p.spec.center.x
      p.momentZ=p.loadN*p.spec.center.z
      if(p.contact&&!p.detached&&!p.broken){
        p.loadN+=p.contact.n
        p.momentX+=p.contact.mx
        p.momentZ+=p.contact.mz
      }
      p.tipping=false
    }
    for(const p of this.sorted){
      if(p.loadN<=0){
        // An unloaded joint cannot put tension into the column below.
        // Fasteners stay seated until suction exceeds their pull-out limit.
        if(p.loadN<0&&!p.broken&&!p.detached)p.tipping=-p.loadN>.08*p.ratingN*p.strength
        p.loadN=0
        continue
      }
      const x=p.momentX/p.loadN,z=p.momentZ/p.loadN
      if(!p.bearing.length){
        const a=p.spec.center
        p.tipping=p.foot?!balance(p.foot,x,z):a.y-p.half.y>this.g.ground(a.x,a.z)+.18
        continue
      }
      const live=p.bearing.filter(({below:b})=>!b.detached&&!b.broken)
      p.tipping=!balance(live.flatMap(b=>b.sites),x,z)
      if(p.tipping)continue
      for(const {below:b,sites} of live)for(const point of sites){
        const force=p.loadN*point.share
        b.loadN+=force
        b.momentX+=force*point.x
        b.momentZ+=force*point.z
      }
    }
  }
  private drop(p:Piece,m:MatterStats){
    const {body:b,material:f,spec}=p
    const r=b.rigid
    p.detached=this.dirty=this.redistribute=this.released=p.moving=true
    this.energy=undefined
    m.fractures++
    // Spalled joints and crushed ends leave a physical gap. Otherwise
    // four pristine full-height boxes jam under the roof indefinitely.
    if(spec.kind==='wall'||spec.kind==='masonry'){
      const h=spec.half
      // An axial overload crushes the courses into a low rubble bed.
      // Lateral strikes instead release the surviving panel as a slab.
      p.half=spec.kind==='masonry'?vec3(h.x*1.1,h.y*.27,h.z*1.1):
        h.y<.35*Math.min(h.x,h.z)?vec3(h.x*.93,h.y*.85,h.z*.93):
        p.thrust?vec3(h.x*.86,h.y*.79,h.z):vec3(h.x*.82,h.y*.19,Math.min(.45,h.z*3.6))
      // Broken edges do not keep their infinitely sharp contact. Round
      // them before recomputing inertia without changing external spans.
      const a=p.half,d=Math.min(.03,.08*Math.min(a.x,a.y,a.z))
      b.collider.setShape(new RAPIER.RoundCuboid(a.x-d,a.y-d,a.z-d,d))
      b.collider.setMass(b.mass)
      b.collider.setFriction(.38)
    }else if(spec.kind==='post'&&p.pressure&&Math.hypot(p.pressure.x,p.pressure.z)>0){
      // The bearing end shears off under transverse failure. Round the
      // broken shoe so the bottom can slip out from under the deck.
      const h=spec.half,cut=Math.min(.08,.33*h.x,.33*h.z,.22*h.y)
      p.half=vec3(h.x,h.y-cut,h.z)
      // The remaining flat end is one third as wide on a square
      // column. A broken foot can rock under an eccentric reaction.
      const d=Math.min(2*h.x/3,2*h.z/3,.5*p.half.y)
      b.collider.setShape(new RAPIER.RoundCuboid(h.x-d,p.half.y-d,h.z-d,d))
      b.collider.setFriction(.24)
      b.collider.setFrictionCombineRule(RAPIER.CoefficientCombineRule.Min)
      b.collider.setMass(b.mass)
    }else if(spec.kind==='trunk'||spec.kind==='rail'&&spec.clearance){
      // A round trunk rolls over a fallen post. A sharp box edge can
      // penetrate the post, then gain height from contact correction.
      // Keep the external spans and mass, including the smaller rail bevel
      // that avoids catching on successive heightfield triangles.
      const h=p.half,d=(spec.kind==='trunk'?.74:.2)*Math.min(h.x,h.y,h.z)
      b.collider.setShape(new RAPIER.RoundCuboid(h.x-d,h.y-d,h.z-d,d))
      b.collider.setMass(b.mass)
    }
    b.color=Object.freeze(spec.kind==='masonry'?color(.68,.63,.57):color(.67,.46,.27))
    b.falling={spin:vec3(0,0,0),beforeJ:0,deposit:q=>{f.heat+=q}}
    b.collider.setCollisionGroups(solidGroup)
    b.collider.setActiveEvents(RAPIER.ActiveEvents.COLLISION_EVENTS)
    r.setBodyType(RAPIER.RigidBodyType.Dynamic,true)
    r.setGravityScale(1,true)
    r.enableCcd(true)
    // Broad faces need predictive contact before the impact step. A
    // heavy roof penetrating centimetres can gain false potential energy
    // when the solver separates the stack over subsequent steps.
    r.setSoftCcdPrediction(.18)
    b.collider.setRestitution(0)
    // A millimetre of penetration recovery costs about 2 J at 200 kg
    // and 5 J at 510 kg. Tighten the contact solve before those stacks
    // sink far enough to need a lift on a later step.
    // On long beams a small tip impulse can also become a large
    // angular error at the opposite end. Resolve both ends together.
    const slender=Math.max(p.half.x,p.half.z)>6*Math.min(p.half.x,p.half.z)
    // Increase iterations on the heavy body itself. When a light
    // support switches from fixed to dynamic under it, both steps
    // of that contact need the same resolution to avoid a false kick.
    r.setAdditionalSolverIterations(b.mass*G*.001>5?64:b.mass>200?32:slender?15:7)
    r.setAngularDamping(spec.kind==='trunk'?.8:1.94)
    r.recomputeMassPropertiesFromColliders()
    // Unsupported roofs and crowns simply fall. A failed foot can hinge
    // into the wind or the blow. Bound the release by available work.
    const energy=Math.min(Math.max(0,f.heat)*.075,(spec.kind==='trunk'?8:3.4)*b.mass)
    if(!energy||p.bearing.length&&!p.thrust) return
    const before=movingJ(b)
    let x=p.thrust?.x??p.forceX
    let z=p.thrust?.z??p.forceZ
    if(spec.kind==='wall'||spec.kind==='rail'){
      const side=x*Math.sin(spec.yaw)+z*Math.cos(spec.yaw)<0?-1:1
      x=Math.sin(spec.yaw)*side
      z=Math.cos(spec.yaw)*side
    }
    if(Math.hypot(x,z)<.001){x=.13;z=1}
    const j=Math.sqrt(.46*b.mass*energy)/Math.hypot(x,z)
    r.applyImpulseAtPoint(vec3(x*j,0,z*j),vec3(f.center.x,f.center.y+spec.half.y*.79,f.center.z),true)
    const work=movingJ(b)-before
    f.heat-=work
    m.bucklingWorkJ=(m.bucklingWorkJ??0)+work
  }

  flood(water:Overland,soil:boolean){
    if(!water.present&&!this.flooded)return
    this.flooded=water.present
    this.windAt=-1
    for(const p of this.pieces)if(!p.detached){
      p.pressure=this.flooded?water.pressureOn(p.spec):undefined
      if(p.pressure&&(!soil||p.bearing.length))p.pressure.saturation=0
    }
  }

  resolve(wind:Vec3,m:MatterStats){
    const calm=!wind.x&&!wind.y&&!wind.z&&!this.air.windy
    const last=this.lastWind
    const sameWind=this.windAt>=this.air.projectedAt&&this.windGrid===this.g.revision&&this.still===calm&&
      wind.x===last.x&&wind.y===last.y&&wind.z===last.z
    // Compute the applied loads once. Every subsequent redistribution
    // uses the same pressure field, even when several supports fail.
    for(const p of this.pieces){
      if(p.broken)continue
      const f=p.material,h=p.spec.half
      const soften=Math.min(.56,Math.max(0,(f.temperatureC-135)/1150))
      const soil=1-SATURATION_WEAKENING*(p.pressure?.saturation??0)
      p.strength=Math.max(0,1-p.damage)*f.fuelFraction**1.65*(1-soften)*p.support*soil
      if(p.detached)continue
      let x=p.pressure?.x??0,z=p.pressure?.z??0,y=0
      if(!calm){
        const ports=f.surfaces(this.g)
        // A change in strength or bearing is tested every step below.
        // Reuse only the pressure load, and only while ALL its ports
        // still see the same velocity and the same surface geometry.
        if(sameWind){
          let touched=false
          for(const i of ports)if(this.air.windChange[i]>this.windAt){touched=true;break}
          if(!touched)continue
        }
        const c=Math.cos(f.yaw),s=Math.sin(f.yaw)
        for(const face of ports){
          const {x:u,z:v,y:lift}=face<0?wind:this.air.readWind(face,f.center.y,wind,this.windSample)
          const areaSpeed=4*h.y*(h.z*Math.abs(c*u-s*v)+h.x*Math.abs(s*u+c*v))
          const factor=.5*1.2*areaSpeed/ports.length
          x+=factor*u
          z+=factor*v
          y+=.5*1.2*4*h.x*h.z*lift*Math.abs(lift)/ports.length
        }
      }
      p.forceX=x
      p.forceZ=z
      p.lateralN=Math.hypot(x,z)
      if(Math.abs(y-p.forceY)>.01||y===0&&p.forceY!==0){
        p.forceY=y
        this.redistribute=true
      }
    }
    last.x=wind.x
    last.y=wind.y
    last.z=wind.z
    this.still=calm
    this.windAt=this.air.windVersion
    this.windGrid=this.g.revision
    let changed=true
    while(changed){
      changed=false
      this.load()
      for(const p of this.pieces){
        if(p.broken)continue
        if(p.detached){p.forceX=p.forceZ=p.forceY=p.lateralN=p.loadRatio=0;continue}
        p.loadRatio=(p.loadN+p.lateralN)/Math.max(.001,p.ratingN*p.strength)
        if(p.tipping||p.loadRatio>1){
          this.drop(p,m)
          changed=true
        }
      }
    }
  }

  refresh(actor?:FieldCharacter){
    if(!this.released)return false
    const a=actor?.feet()
    for(const p of this.pieces){
      if(!p.detached||p.broken)continue
      const {body:b,material:f}=p,r=b.rigid
      if(f.spent){
        p.moving=false
        p.broken=this.dirty=true
        this.energy=undefined
        p.material.absent=true
        r.setEnabled(false)
        continue
      }
      if(r.isSleeping()&&!p.moving)continue
      this.dirty=true
      p.barrier=p.frame=undefined
      p.moving=!r.isSleeping()
      const at=r.translation()
      b.position=f.center=vec3(at.x,at.y,at.z)
      f.index=this.g.at(at.x,at.z)
      f.pose={half:p.half,rotation:r.rotation()}
      p.shape=new TiltedBox(f.center,p.half,f.pose.rotation)
      const shape=footprint(f.center,p.half,f.pose.rotation)
      f.half=vec3(shape.halfX,(shape.height-shape.base)/2,shape.halfZ)
      f.yaw=shape.yaw
      if(actor&&a&&!p.hit){
        const v=r.linvel(),speed=Math.hypot(v.x,v.y,v.z)
        if(speed>1.35&&f.distance(vec3(a.x,a.y+1,a.z))<.55){
          actor.hurt(Math.min(75,.012*b.mass*speed**2),0,'debris')
          p.hit=true
        }
      }
    }
    const dirty=this.dirty
    this.dirty=false
    return dirty
  }

  tow(water:Overland,dt:number,e:EnergyLedger,warm?:(i:number,q:number)=>number){
    if(!this.released||!water.present)return 0
    const before=this.mechanical()
    let dissipated=0
    const heat=warm?(i:number,q:number)=>{
      const accepted=warm(i,q)
      dissipated+=accepted
      return accepted
    }:undefined
    for(const p of this.pieces)if(p.detached&&!p.broken){
      const {center,half,yaw}=p.material
      const loss=water.tow(p.body,center,half,yaw,dt,p.shape,heat)
      if(loss===undefined)continue
      dissipated+=loss
      e.recordLoss('waterDragJ',loss)
      this.energy=p.frame=undefined
      p.moving=true
    }
    // Net energy drawn from the moving water, including the share
    // already thermalised by drag and inelastic mixing in the wake.
    return this.mechanical()-before+dissipated
  }

  // The same air that bends a flame also acts on each released surface.
  // Project all three rotated faces onto the 3-D relative velocity.
  blow(dt:number,wind:Vec3,e:EnergyLedger){
    if(!this.released)return
    for(const p of this.pieces){
      if(!p.detached||p.broken)continue
      const b=p.body,r=b.rigid,f=p.material,h=p.half
      const ports=f.surfaces(this.g),{x,y,z,w}=f.pose!.rotation
      const start=r.linvel()
      let vx=start.x,vy=start.y,vz=start.z,work=0,change=0
      const still=r.isSleeping()
      for(const i of ports){
        if(i<0)continue
        const air=this.air.readWind(i,f.center.y,wind,this.windSample)
        const u=air.x-vx,v=air.z-vz,lift=air.y-vy
        const speed=Math.hypot(u,lift,v)
        if(speed<(still?2.5:.025))continue
        const a=2*(y*v-z*lift),d=2*(z*u-x*v),c=2*(x*lift-y*u)
        const projected=h.y*h.z*Math.abs(u-w*a+y*c-z*d)+h.x*h.z*Math.abs(lift-w*d+z*a-x*c)
          +h.x*h.y*Math.abs(v-w*c+x*d-y*a)
        // Broad flat slabs have more form drag than a rounded trunk.
        const cd=p.spec.kind==='roof'||p.spec.kind==='awning'||p.spec.kind==='wall'?1.4:1
        const area=4*cd*projected/(ports.length*speed)
        const j=this.air.drag(i,wind,vec3(vx,vy,vz),b.mass,area,dt,f.center.y)
        if(!j)continue
        vx+=j.x/b.mass
        vy+=j.y/b.mass
        vz+=j.z/b.mass
        work+=j.work
        change+=j.change
      }
      // Do not restart Rapier's sleep timer for every breeze. On a
      // resting piece the ground can absorb a tangential impulse up to
      // μ·mg·dt. The air still loses its momentum to the obstacle.
      const normal=G*dt-(vy-start.y)
      const wake=still&&(normal<=0||Math.hypot(vx-start.x,vz-start.z)>b.collider.friction()*normal)
      if((!still||wake)&&(vx!==start.x||vy!==start.y||vz!==start.z)){
        r.setLinvel(vec3(vx,vy,vz),wake)
        if(wake)p.moving=true
        p.frame=undefined
        this.energy=undefined
      }
      const bodyChange=kinetic(b.mass,r.linvel())-kinetic(b.mass,start)
      // Background wind is an external source. Gusts are already inside
      // the control volume and cannot do work for a second time.
      e.airWorkJ+=work
      e.recordLoss('airJ',Math.max(0,work-change-bodyChange))
    }
  }

  barriers(walls:Body[],barriers:WaterBarrier[]){
    const add=(p:Piece)=>{
      const f=p.material
      // A trunk or pile narrower than one cell cannot seal four faces
      // just because it contains the centre sample. Use the same
      // transverse sections as for a toppled member, even while fixed.
      const section=()=>p.shape??(!p.spec.clearance&&Math.hypot(f.half.x,f.half.z)<.5?
        new TiltedBox(f.center,f.half,{x:0,y:Math.sin(f.yaw*.5),z:0,w:Math.cos(f.yaw*.5)}):undefined)
      const b=p.barrier??={
        x:f.center.x,z:f.center.z,halfX:f.half.x,halfZ:f.half.z,yaw:f.yaw,
        tilted:section(),
        base:f.center.y-f.half.y+(p.detached?0:p.spec.clearance??0),height:f.center.y+f.half.y,furnishing:true,
      }
      walls.push(p.body)
      barriers.push(b)
    }
    for(const p of this.pieces)if(!p.detached)add(p)
    const fixed=barriers.length
    for(const p of this.pieces)if(p.detached&&!p.broken)add(p)
    return fixed
  }

  beforeSolve(){
    if(!this.released)return 1
    let subdivisions=1
    for(const p of this.pieces)if(p.detached&&!p.broken){
      const {body:b}=p,r=b.rigid
      b.incoming=copy(r.linvel())
      b.falling!.spin=copy(r.angvel())
      b.falling!.beforeJ=p.energy??movingJ(b)
      // A heavy slab can pin a lighter frame. Long beams and posts
      // can change their point of support even with little centre motion.
      // Rebuild their contact manifolds during the fall, so recovering
      // penetration on a later step does not lift the whole stack.
      if(!r.isSleeping()){
        const h=p.half
        const length=Math.max(h.x,h.y,h.z),thickness=Math.min(h.x,h.y,h.z)
        const width=h.x+h.y+h.z-length-thickness
        // A thin plate also has a small thickness, but spans a broad
        // support polygon. Only beam-like members pivot on narrow ends.
        if(b.mass>200||(length>6*thickness&&length>2*width))subdivisions=3
      }
    }
    this.energy=undefined
    return subdivisions
  }

  mechanical(){
    if(this.energy!==undefined)return this.energy
    let total=0
    for(const p of this.pieces){
      if(p.broken)continue
      if(!p.detached)total+=p.body.mass*G*p.spec.center.y
      else{
        p.energy=movingJ(p.body)
        total+=p.energy
      }
    }
    this.energy=total
    return total
  }

  snapshot():MemberFrame[]{
    return this.pieces.map(p=>{
      const f=p.material,last=p.frame
      if(last&&p.loadN===last.loadN&&p.forceX===last.forceX&&p.forceY===last.forceY&&p.forceZ===last.forceZ&&p.loadRatio===last.loadRatio&&p.strength===last.strength&&f.temperatureC===last.temperatureC&&
        f.fuelKg===last.fuelKg&&f.watts===last.watts&&f.moistureKg===last.moistureKg&&
        p.broken===last.broken&&p.detached===last.detached&&p.moving===last.moving)return last
      const v=p.body.rigid.linvel(),q=p.body.rigid.rotation()
      const value={...f.snapshot(),half:{...p.half},yaw:p.spec.yaw,kind:f.kind as Member,
        rotation:{x:q.x,y:q.y,z:q.z,w:q.w},velocity:vec3(v.x,v.y,v.z),loadN:p.loadN,
        detached:p.detached,broken:p.broken,moving:p.moving,strength:p.strength,
        forceX:p.forceX,forceY:p.forceY,forceZ:p.forceZ,lateralN:p.lateralN,loadRatio:p.loadRatio}
      Object.freeze(value.center)
      Object.freeze(value.half)
      Object.freeze(value.rotation)
      Object.freeze(value.velocity)
      return p.frame=Object.freeze(value)
    })
  }
}
