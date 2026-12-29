import { across, rotate, X, Z, type Side } from '../contracts/edge'
import type { MatterStats } from '../contracts/materials'
import type { TransportTotals } from '../contracts/outdoors'
import { vec3, type Vec3 } from '../contracts/values'
import type { WorldEffect } from '../contracts/world'
import { comparePosition,DT,MAX_SPEED,type Body } from './arena'
import { minus, norm, plus, scale } from './dynamics'
import type { EnergyLedger } from './energy'
import { cross, dot } from './floe-motion'
import { copy, type XYZ } from './guards'
import type { OutdoorGrid } from './outdoor-grid'
import { contactPatch } from './swept-contact'
import { boxContacts } from './box-contacts'
import { depositImpact } from './thermal'

interface Route {to:Side;offset:number;resident:()=>{seam?:RiverSeam}|undefined}
interface Change {body:Body;point:Vec3;impulse:Vec3;work:number;loss:number;speed:number}
interface Pair {a:Point;b:Point;distance:number;time:number;index:number;local:boolean}
interface Velocity {v:Vec3;w:Vec3}
type State=Map<Body,Velocity>
const sides=[0,1,2,3] as const
const depth=(p:XYZ,r:number,s:Side)=>r-p.x*X[s]-p.z*Z[s]
const extent=(b:Body)=>1.74*Math.max(b.size,b.halfHeight)
const eligible=(b:Body)=>(b.role==='test'||b.role==='debris')&&b.dynamic&&!b.flowing&&!b.conjured&&!b.verticalGuide
const skin=.002
function turn(p:XYZ,from:Side,to:Side){
  const [x,z]=rotate(p.x,p.z,from,to)
  return vec3(x,p.y,z)
}

export function turnPose(q:{x:number;y:number;z:number;w:number},from:Side,to:Side){
  const [sin,cos]=rotate(0,1,from,to)
  const half=.5*Math.atan2(sin,cos),c=Math.cos(half),s=Math.sin(half)
  const {x,y,z,w}=q
  return {x:c*x+s*z,y:c*y+s*w,z:c*z-s*x,w:c*w-s*y}
}

// Evaluate the two inverse masses in the respective local frames. Reuse
// virtual velocities between constraints so a third hull cannot spend the
// kinetic energy that the first pair already dissipated.
class Point {
  private readonly t:Vec3
  private readonly dw:Vec3
  private readonly dv:Vec3
  private readonly state:Velocity
  readonly inv:number
  readonly restitution:number
  constructor(readonly body:Body,readonly p:Vec3,private n:Vec3,states:State,private changes:Change[]){
    const r=body.rigid,I=r.effectiveWorldInvInertia()
    this.state=states.get(body)??{v:copy(r.linvel()),w:copy(r.angvel())}
    states.set(body,this.state)
    this.dv=scale(n,r.invMass())
    this.restitution=body.collider.restitution()
    const t=this.t=cross(minus(p,r.worldCom()),n)
    this.dw=vec3(t.x*I.m11+t.y*I.m12+t.z*I.m13,t.x*I.m12+t.y*I.m22+t.z*I.m23,
      t.x*I.m13+t.y*I.m23+t.z*I.m33)
    this.inv=dot(n,this.dv)+dot(t,this.dw)
  }
  speed(){return dot(this.n,this.state.v)+dot(this.t,this.state.w)}
  push(j:number,work:number,loss:number,speed:number){
    this.state.v=plus(this.state.v,scale(this.dv,j))
    this.state.w=plus(this.state.w,scale(this.dw,j))
    this.changes.push({body:this.body,point:this.p,impulse:scale(this.n,j),work,loss,speed})
  }
}

function resolve({a,b,distance,local}:Pair){
  const va=a.speed(),speed=-va-b.speed(),inv=a.inv+b.inv
  // Speculative normal constraint: spend the free distance first. A
  // contact at rest has zero relative speed and supplies no heat.
  const e=.5*(a.restitution+b.restitution)
  // Retain a 2 mm contact skin for the subsequent water and gravity
  // solve. Recover existing compression only from this pair's closing
  // energy. With no approach there can be no restitution impulse.
  const limit=distance>skin?(distance-skin)/DT:-Math.max(e*speed,Math.min(.65*speed,-distance*.5/DT))
  if(!(speed>Math.max(.001,limit))||!(inv>0))return
  const j=(speed-limit)/inv
  const loss=.5*j*(speed+limit)
  const share=loss*.5
  // Delta K = v(point).J + 1/2 J^2 / effective mass.
  // Exchange the signed work, and leave half the loss in each bank.
  const work=local?0:j*(va+.5*j*a.inv)+share
  a.push(j,work,share,speed)
  b.push(j,-work,share,speed)
  return true
}

// Two separate Rapier worlds cannot see an approaching corner on the
// other bank. Before the first participant steps, build a shared contact
// set from the live, pre-step poses. No impulse is applied in a foreign
// world. Each bank commits its side exactly once, on its own step.
export class RiverSeam {
  private prepared=false
  private changes:Change[]=[]
  private motion?:Map<number,Vec3>
  velocity(id:number){return this.motion?.get(id)}
  constructor(private grid:OutdoorGrid,private bodies:ReadonlyMap<number,Body>,
    private links:readonly (Route|undefined)[]){}
  publish(){this.prepared=false;this.motion?.clear()}
  get pending(){return this.changes.length>0}

  private near(s:Side){
    let set:Body[]|undefined
    for(const b of this.bodies.values()){
      if(!eligible(b))continue
      const d=depth(b.position,this.grid.radius,s)
      if(d<0||d>extent(b)+1.74+2*MAX_SPEED*DT)continue
      if(b.collider.isSensor())continue
      set??=[]
      set.push(b)
    }
    return set
  }
  private clear(b:Body,s:Side,p:Vec3){
    const g=this.grid,d=g.radius-1e-6
    const rim=vec3(X[s]?d*X[s]:p.x,p.y,Z[s]?d*Z[s]:p.z)
    const i=g.at(rim.x,rim.z)
    return i>=0&&g.rimSill[g.rim(i,s)]<=p.y&&!g.geometry.blocked(b.position,rim)
  }
  private compare(a:Body,s:Side,peer:RiverSeam,b:Body,t:Side,offset:number,states:State,pairs:Pair[]){
    const x=a.position,q=b.position
    const local=this===peer
    const r=local?q:across(q.x,q.z,t,s,offset,this.grid.radius,-depth(q,peer.grid.radius,t))
    const y=local?q:vec3(r.x,q.y,r.z)
    const reach=extent(a)+extent(b),distance=norm(minus(y,x))
    if(distance>reach+2*DT*MAX_SPEED)return
    const ra=a.rigid,rb=b.rigid
    const relative=minus(ra.linvel(),turn(rb.linvel(),t,s))
    const closing=(local?Math.max(.4,norm(ra.linvel())+norm(rb.linvel())):norm(relative))+norm(ra.angvel())*extent(a)+norm(rb.angvel())*extent(b)
    if(closing<.001||distance>reach+DT*closing)return
    const u=ra.rotation(),v=turnPose(rb.rotation(),t,s),margin=DT*closing+.0001
    const manifold=a.shape==='Cube'&&b.shape==='Cube'?boxContacts(a,x,u,b,y,v,margin):undefined
    const patch=manifold?undefined:contactPatch(a.collider.shape,x,u,b.collider.shape,y,v,margin)
    const points=manifold??(patch?[{...patch,index:0}]:[])
    for(const {point,n,distance,index} of points){
      const other=plus(q,turn(minus(point,y),s,t))
      if(!local&&(!this.clear(a,s,point)||!peer.clear(b,t,other)))continue
      const left=new Point(a,point,n,states,this.changes)
      const right=new Point(b,other,scale(turn(n,s,t),-1),states,peer.changes)
      const speed=-left.speed()-right.speed()
      // Within 0.1 ms, prefer the centre of a parallel patch. A
      // roundoff-sized tilt must not make a single corner take the hit.
      const time=speed>.001?Math.round(10000*Math.max(0,distance)/speed):Infinity
      pairs.push({a:left,b:right,distance,index,local,time})
    }
  }
  private prepare(){
    let batch:{states:State;pairs:Pair[]}|undefined
    const banks:RiverSeam[]=[this]
    for(const a of banks){
      a.prepared=true
      for(const s of sides){
        const link=a.links[s]
        if(!link)continue
        const from=a.near(s)
        if(!from)continue
        const b=link.resident()?.seam
        if(!b||b.prepared)continue
        const t=link.to,to=b.near(t)
        if(!to)continue
        if(!banks.includes(b))banks.push(b)
        batch??={states:new Map(),pairs:[]}
        for(const m of from)for(const n of to){
          if(s<t||s===t&&comparePosition(m,n)<0)a.compare(m,s,b,n,t,link.offset,batch.states,batch.pairs)
          else b.compare(n,t,a,m,s,link.offset,batch.states,batch.pairs)
        }
      }
    }
    if(!batch)return
    const {pairs,states}=batch
    if(!pairs.some(p=>-p.a.speed()-p.b.speed()>Math.max(.001,(p.distance-skin)/DT)))return
    // A row of fragments can push the front row through a shared face
    // after it was stopped. Include the local support between them in
    // the same speculative solve. Local work never appears as freight.
    for(const bank of banks){
      const group=[...bank.bodies.values()].filter(b=>states.has(b))
      const near=new Set([...bank.bodies.values()].filter(b=>eligible(b)&&!b.collider.isSensor()))
      for(const a of group){
        near.delete(a)
        for(const b of near){
          const old=states.has(b)
          bank.compare(a,1,bank,b,3,0,states,pairs)
          if(!old&&states.has(b))group.push(b)
        }
      }
    }
    pairs.sort((u,v)=>u.time-v.time||u.index-v.index||u.a.p.x-v.a.p.x||u.a.p.z-v.a.p.z||u.a.p.y-v.a.p.y||
      u.a.body.handle.id-v.a.body.handle.id||u.b.body.handle.id-v.b.body.handle.id)
    for(let k=0;k<14;k++){
      let changed=false
      for(const p of pairs)if(resolve(p))changed=true
      if(!changed)break
    }
    for(const bank of banks)for(const {body} of bank.changes){
      bank.motion??=new Map()
      bank.motion.set(body.handle.id,states.get(body)!.v)
    }
  }
  apply(m:MatterStats,e:EnergyLedger,received:TransportTotals,sent:TransportTotals,effects:WorldEffect[]){
    if(!this.prepared)this.prepare()
    if(!this.pending)return false
    const hits=new Map<Body,{point:Vec3;speed:number;energy:number}>()
    for(const {body,point,impulse,work,loss,speed} of this.changes){
      body.rigid.applyImpulseAtPoint(impulse,point,true)
      e.recordLoss('contactsJ',loss)
      e.exchangeWork(work)
      if(work>0)received.contactJ+=work
      else sent.contactJ-=work
      if(speed<=.5)continue
      const hit=hits.get(body)??{point,speed,energy:0}
      if(speed>hit.speed){hit.point=point;hit.speed=speed}
      if(speed>=.8)hit.energy+=loss
      hits.set(body,hit)
    }
    // A contact patch may need several constraints and iterations. Damage
    // the material once from their combined budget, and show one impact.
    for(const [body,{point,speed,energy}] of hits){
      if(body.shape!=='Crystal')e.recordLoss('contactsJ',-depositImpact(body,energy,m))
      effects.push({type:'impact',position:point,strength:speed,color:body.color})
    }
    this.changes.length=0
    return true
  }
}
