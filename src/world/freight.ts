import RAPIER from '@dimforge/rapier3d-compat'
import { crystalHull } from '../contracts/crystal'
import type { Vec3 } from '../contracts/values'
import { DT,type Body } from './arena'
import type { SceneBody } from '../contracts/world'
import { minus,plus,scale } from './dynamics'
import type { ContactVolume } from './river-impact'
import { rigidJ } from './energy'
import { copy } from './guards'
import { resumeStress, stressHistory } from './stress'
import type { OutdoorGrid } from './outdoor-grid'
import type { Overland } from './overland'
import { X, Z, type Side } from '../contracts/edge'

// Transfer material state, never a WASM object, VM handle or constraint.
// The destination allocates its own handle and collider in its own world.
export interface Freight extends Pick<Body,
  'mass'|'size'|'halfHeight'|'shape'|'color'|'material'|'thermalMass'|'burning'|
  'measuredHull'|'solidHalfHeight'|'packing'|'openStack'|'fuelJ'|'integrity'|
  'stressPa'|'fragment'|'damage'|'age'> {
  role:'test'|'debris'
  history:ReturnType<typeof stressHistory>
  heatJ:number
  mechanicalJ:number
  // Included in mechanicalJ. Water stays upstream, but the work of
  // displacing it travels with the hull until it meets the new head.
  headJ:number
  position:Vec3
  rotation:{x:number;y:number;z:number;w:number}
  velocity:Vec3
  spin:Vec3
}
export interface Landing extends Freight {entry:Vec3;entryT:number}

// The floor query excludes the whole heightfield. Check clearance with the
// same oriented hull as the collider, including the tips of a crystal.
function landingShape(p:Pick<SceneBody,'shape'|'size'|'halfHeight'>):RAPIER.Shape{
  if(p.shape==='Cube')return new RAPIER.Cuboid(p.size,p.halfHeight??p.size,p.size)
  if(p.shape==='Crystal')return new RAPIER.ConvexPolyhedron(crystalHull(p.size))
  return new RAPIER.Ball(p.size)
}

function verticalExtent(p:Landing){
  const {x,y,z,w}=p.rotation
  const u=2*(x*y+w*z),v=1-2*(x*x+z*z),r=2*(y*z-w*x)
  if(p.shape==='Cube')return p.size*(Math.abs(u)+Math.abs(r))+p.halfHeight*Math.abs(v)
  if(p.shape!=='Crystal')return p.size
  const points=crystalHull(p.size)
  let height=0
  for(let i=0;i<points.length;i+=3)
    height=Math.max(height,Math.abs(u*points[i]+v*points[i+1]+r*points[i+2]))
  return height
}

// The sender already solved the vertical fall, spin and kinetic energy.
// Shorten only the horizontal tail on the new chart. Rapier receives two
// touching hulls with their full velocities and resolves the real impact.
function along(p:Landing,time:number){
  const a=p.entryT>=1?1:(time-p.entryT)/(1-p.entryT)
  return {...p.position,x:p.entry.x+(p.position.x-p.entry.x)*a,
    z:p.entry.z+(p.position.z-p.entry.z)*a}
}

function touching(a:Landing,b:Landing,sa:RAPIER.Shape,sb:RAPIER.Shape){
  const at=Math.max(a.entryT,b.entryT)
  const from=along(a,at),other=along(b,at)
  const hit=sa.castShape(from,a.rotation,minus(a.position,from),sb,other,b.rotation,
    minus(b.position,other),.00005,1,true)
  return hit?at+hit.time_of_impact*(1-at):undefined
}

export function freight(b:Body){
  const {role,rigid:r}=b
  if((role!=='test'&&role!=='debris')||b.conjured||b.verticalGuide||b.liquid||b.flowing||
    b.spent||b.charge||b.size>1||b.material==='Plasma'||b.material==='Field')return
  const {x,y,z,w}=r.rotation()
  const cargo:Freight={
    role,mass:b.mass,size:b.size,halfHeight:b.halfHeight,shape:b.shape,color:b.color,
    material:b.material,thermalMass:b.thermalMass,burning:b.burning,
    measuredHull:b.measuredHull,solidHalfHeight:b.solidHalfHeight,packing:b.packing,
    openStack:b.openStack,fuelJ:b.fuelJ,integrity:b.integrity,stressPa:b.stressPa,
    fragment:b.fragment,damage:b.damage,age:b.age,heatJ:b.heat,history:stressHistory(b),
    mechanicalJ:rigidJ(b),headJ:0,position:copy(b.position),velocity:copy(r.linvel()),
    rotation:{x,y,z,w},spin:copy(r.angvel()),
  }
  return cargo
}

export class ReceivingBank {
  private reserved=new Set<Landing>()
  private blocked=new Set<Landing>()
  get multiple(){return this.reserved.size>1||this.blocked.size>0}
  // Independent sources can reserve the same corner before either body
  // exists in the receiver's broad phase. Intersect their remaining paths
  // on the common clock, then recompute water head at the clipped pose.
  prepare(ordered:Landing[]){
    this.blocked.clear()
    const shapes=ordered.map(landingShape)
    const stop=new Float64Array(ordered.length).fill(1)
    for(let i=0;i<ordered.length;i++)for(let j=0;j<i;j++){
      if(this.blocked.has(ordered[j]))continue
      const t=touching(ordered[i],ordered[j],shapes[i],shapes[j])
      if(t===undefined)continue
      if(t<=ordered[i].entryT){
        if(shapes[i].intersectsShape(along(ordered[i],t),ordered[i].rotation,
          shapes[j],along(ordered[j],t),ordered[j].rotation)){
          this.blocked.add(ordered[i])
          break
        }
        continue
      }
      stop[i]=Math.min(t,stop[i])
      stop[j]=Math.min(t,stop[j])
    }
    for(let i=0;i<ordered.length;i++){
      const p=ordered[i]
      if(stop[i]<1)p.position=along(p,stop[i])
      // No clear part of the incoming path, or a third hull has occupied
      // the contact point. Only the later arrival must reflect or wait.
      for(let j=0;j<i;j++){
        const b=ordered[j]
        if(!this.blocked.has(b)&&shapes[i].intersectsShape(p.position,p.rotation,shapes[j],b.position,b.rotation)){
          this.blocked.add(p)
          break
        }
      }
    }
  }
  constructor(private physics:RAPIER.World,private grid:OutdoorGrid,private floor:RAPIER.Collider,
    private create:(p:Landing)=>Body,private available:()=>number,private water:Overland,
    private bodies:()=>readonly SceneBody[]){}
  private occupants:readonly SceneBody[]=[]
  publish(){
    this.occupants=this.bodies()
  }

  // Only the normal component pays for climbing a step. Downhill
  // pressure accelerates the hull. Spin and tangential momentum survive.
  private arrival(p:Landing,side:Side,published=false){
    const axis=side%2?'x':'z'
    const v=p.velocity[axis],delta=p.headJ-this.water.entryWork(p,published)
    if(!delta)return p.velocity
    const speed2=v*v+2*delta/p.mass
    if(speed2 < -1e-9)return
    const direction=Math.sign(v)||-(X[side]+Z[side])
    return {...p.velocity,[axis]:direction*Math.sqrt(Math.max(0,speed2))}
  }

  blockedWork(p:Landing,side:Side,footprint?:ContactVolume[]){
    const cost=this.water.entryWork(p,true,footprint)-p.headJ
    const normal=side%2?p.velocity.x:p.velocity.z
    if(2*cost>p.mass*(normal*normal+1e-9)&&this.clear(p))return cost
  }

  reserve(p:Landing,side:Side,published=true){
    if(this.reserved.size>=this.available()||!this.arrival(p,side,published)||!this.clear(p,published))return false
    this.reserved.add(p)
    return true
  }

  private clear(p:Landing,published=false){
    // The receiver owns the tail of the swept path. Do not spawn through
    // a thin wall, into another load or under a higher bank. The floor
    // is sampled separately so a rolling stone can touch it at the seam.
    if(this.blocked.has(p))return false
    const {rotation:q,entry,position:at}=p,extent=verticalExtent(p)
    for(const point of [entry,at]){
      if(this.grid.at(point.x,point.z)<0||point.y-extent<this.grid.ground(point.x,point.z)-.023)return false
    }
    const shape=landingShape(p)
    // The far bank may be one local solve ahead. Test its published
    // rigid poses at reservation, then current poses on receipt. The
    // snapshot holds only values and survives removal of its colliders.
    if(published)for(const b of this.occupants){
      if(b.flowing||b.role==='fixed')continue
      const d=p.size*2+p.halfHeight+2*b.size+(b.halfHeight??b.size)
      if(Math.abs(entry.x-b.position.x)>d+Math.abs(at.x-entry.x)||
        Math.abs(entry.z-b.position.z)>d+Math.abs(at.z-entry.z))continue
      // A receding hull can open the landing before the follower
      // arrives. Sweep both over the same tail of the common tick.
      const velocity=this.grid.frontier.seam?.velocity(b.handle.id)??b.velocity
      const start=plus(b.position,scale(velocity,DT*p.entryT))
      const tail=scale(velocity,DT*(1-p.entryT))
      if(shape.castShape(entry,q,minus(at,entry),landingShape(b),start,b.rotation,tail,0,1,true))return false
    }
    const flags=RAPIER.QueryFilterFlags.EXCLUDE_SENSORS|(published?RAPIER.QueryFilterFlags.ONLY_FIXED:0)
    if(this.physics.castShape(entry,q,minus(at,entry),shape,0,1,true,flags,undefined,this.floor))return false
    if(this.grid.geometry.blocked(entry,at))return false
    return true
  }

  release(p:Landing){
    this.blocked.delete(p)
    if(!this.reserved.delete(p))throw Error('跨区物体未预留落点')
  }

  accept(p:Landing,side:Side,coupled?:Vec3){
    // Check the actual receiver again. A wave or moving timber can
    // overtake the reservation, especially at a bend in the channel.
    const approach=coupled??this.arrival(p,side)
    if(!approach||(!coupled&&!this.clear(p)))return false
    this.release(p)
    const b=this.create(p)
    const {position,velocity,rotation,spin,heatJ,mechanicalJ,headJ,entry,entryT,history,...material}=p
    Object.assign(b,material)
    b.heat=heatJ
    if(p.shape==='Cube'&&p.halfHeight!==p.size){
      b.collider.setHalfExtents({x:p.size,y:p.halfHeight,z:p.size})
      b.collider.setMass(p.mass)
      b.rigid.recomputeMassPropertiesFromColliders()
    }
    b.rigid.setRotation(rotation,true)
    b.rigid.setLinvel(approach,true)
    b.rigid.setAngvel(spin,true)
    resumeStress(b,history)
    this.water.enter(b)
    return true
  }
}
