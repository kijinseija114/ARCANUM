import type RAPIER from '@dimforge/rapier3d-compat'
import type { CollisionEvent } from '../contracts/values'
import { DT,type Body } from './arena'
import { minus,plus,scale,norm } from './dynamics'
import { contactInv } from './floe-impact'
import { copy } from './guards'

export interface Intercept { a:Body;b:Body;time:number;event?:CollisionEvent;loss?:number }

// A point contact between two fast corners can form and disappear inside
// a single 60 Hz step. A fast hull can strike a slow one, and a corner
// can swing in while both centres are stationary. Reject by pair.
export function sweptContacts(active:Body[]){
  if(active.length<2)return
  let hits:Intercept[]|undefined
  for(let i=0;i<active.length;i++)for(let j=0;j<i;j++){
    let a=active[i],b=active[j]
    if(a.handle.id>b.handle.id)[a,b]=[b,a]
    const p=a.position,q=b.position,v=a.incoming,u=b.incoming
    const x=p.x-q.x,y=p.y-q.y,z=p.z-q.z
    const reach=1.74*(Math.max(a.size,a.halfHeight)+Math.max(b.size,b.halfHeight))
    const dx=v.x-u.x,dy=v.y-u.y,dz=v.z-u.z
    if(Math.max(Math.abs(x)-DT*Math.abs(dx),
      Math.abs(y)-DT*Math.abs(dy),Math.abs(z)-DT*Math.abs(dz))>reach)continue
    if(a.collider.isSensor()||b.collider.isSensor())continue
    const slip=Math.hypot(dx,dy,dz)
    const spin=(a.shape==='Cube'?norm(a.rigid.angvel())*Math.hypot(a.size,a.size,a.halfHeight):0)+
      (b.shape==='Cube'?norm(b.rigid.angvel())*Math.hypot(b.size,b.size,b.halfHeight):0)
    if((slip+spin)*DT<.005)continue
    const wa=a.rigid.rotation(),wb=b.rigid.rotation()
    // A linear sweep cannot predict the instant of a rotating contact.
    // Start refreshing the manifold before the nominal time of impact.
    if(spin*DT>.004){
      if(!a.collider.shape.contactShape(p,wa,b.collider.shape,q,wb,(slip+spin)*DT+.001))continue
      hits??=[]
      hits.push({a,b,time:0})
      continue
    }
    const hit=a.collider.shape.castShape(p,wa,v,b.collider.shape,q,wb,u,.0001,DT,false)
    if(hit&&hit.time_of_impact<DT){
      hits??=[]
      hits.push({a,b,time:hit.time_of_impact})
    }
  }
  return hits?.sort((x,y)=>x.time-y.time)
}

// Distance between two parallel edges is not unique. Use the middle
// of their contact patch when that point is equally close.
export function contactPatch(sa:RAPIER.Shape,x:RAPIER.Vector,u:RAPIER.Rotation,
  sb:RAPIER.Shape,y:RAPIER.Vector,v:RAPIER.Rotation,margin:number){
  const c=sa.contactShape(x,u,sb,y,v,margin)
  if(!c)return
  const middle=scale(plus(x,y),.5)
  const pa=sa.projectPoint(x,u,middle,true).point,pb=sb.projectPoint(y,v,middle,true).point
  const point=scale(norm(minus(pa,pb))<=Math.max(0,c.distance)+1e-5?plus(pa,pb):plus(c.point1,c.point2),.5)
  const n=copy(c.normal2)
  return {point,n,distance:c.distance}
}

// Resolve at the measured separation, not the prospective pose. An
// intervening collision, lift or spin may have invalidated the sweep.
export function meet(h:Intercept){
  const {a,b}=h,ra=a.rigid,rb=b.rigid
  const x=ra.translation(),y=rb.translation(),u=ra.rotation(),v=rb.rotation()
  const sa=a.collider.shape,sb=b.collider.shape
  const patch=contactPatch(sa,x,u,sb,y,v,.001)
  if(!patch||patch.distance<-.001)return
  const {point,n}=patch
  const relative=minus(rb.velocityAtPoint(point),ra.velocityAtPoint(point))
  const speed=n.x*relative.x+n.y*relative.y+n.z*relative.z
  if(!(speed>.01))return
  const inv=contactInv(a,minus(point,ra.worldCom()),n)+contactInv(b,minus(point,rb.worldCom()),n)
  if(!(inv>0))return
  const e=.5*(a.collider.restitution()+b.collider.restitution())
  const j=(1+e)*speed/inv
  ra.applyImpulseAtPoint(scale(n,j),point,true)
  rb.applyImpulseAtPoint(scale(n,-j),point,true)
  h.event={kind:'CollisionEvent',entity:a.handle,other:b.handle,point,normal:n,speed}
  h.loss=.5*speed*j*(1-e)
}

// Bound the distance travelled at a spinning contact between manifold
// refreshes. A resolved central impact with no spin needs no extra solve.
export function impactSteps(h:Intercept){
  const {a,b}=h
  const spin=norm(a.rigid.angvel())*Math.hypot(a.size,a.size,a.halfHeight)+
    norm(b.rigid.angvel())*Math.hypot(b.size,b.size,b.halfHeight)
  if(h.event&&spin<.05)return 1
  const slip=norm(minus(a.rigid.linvel(),b.rigid.linvel()))
  return Math.max(1,Math.min(64,Math.ceil(DT*(slip+spin)/.006)))
}
