import { vec3, type Vec3 } from '../contracts/values'
import type { Body } from './arena'
import { minus,norm,plus,scale } from './dynamics'
import type { XYZ } from './guards'
import { angularInv,contactVelocity,cross,disk,dot,kinetic,momentum,push,restoring,
  type Disk,type FloePose } from './floe-motion'

const restitution=.18
// Work per projected crack area in the game material. This coefficient
// covers both newly exposed surfaces and the process zone at the crack.
const toughness=70

// Effective inverse mass of a rigid point in the world impulse direction.
// Includes the guide's reaction and the moment about the centre of mass.
export function contactInv(b:Body,arm:XYZ,normal:XYZ) {
  const r=cross(arm,normal), i=b.rigid.effectiveWorldInvInertia()
  return b.rigid.invMass()*(b.verticalGuide?normal.y**2:1)+r.x*r.x*i.m11+r.y*r.y*i.m22+r.z*r.z*i.m33+
    2*(r.x*r.y*i.m12+r.x*r.z*i.m13+r.y*r.z*i.m23)
}

// Solve one rigid contact at a common world point. An active body receives
// the reverse impulse at that point. Rejected impulse can never become
// additional kinetic energy. Return only the work available for fracture.
export function sweep(b:Body,dt:number) {
  const center=b.rigid.worldCom(),v=b.rigid.linvel()
  const reach=Math.max(b.size*2,Math.hypot(b.halfHeight,b.size,b.size))
  return {b,dt,center,v,reach,range:reach+dt*norm(v)}
}
export function bodyHit(p:FloePose,s:Disk,motion:ReturnType<typeof sweep>) {
  const {b,dt,center,v,reach,range}=motion
  const extent=Math.hypot(s.r,s.h*.5)+range
  if(Math.abs(center.x-p.x)>extent || Math.abs(center.y-p.y)>extent || Math.abs(center.z-p.z)>extent)return
  // Candidate impact on either face of the disk. Sweep the support point
  // along the incoming velocity to avoid missing small, fast projectiles.
  const offset=minus(center,p), speed=dot(v,s.n)
  const sign=dot(offset,s.n)-dt*speed<0?-1:1
  const normal=scale(s.n,sign)
  const bottom=b.collider.projectPoint(minus(center,scale(normal,reach+.01)),true)?.point
  if(!bottom)return
  const gap=dot(minus(bottom,p),normal)-s.h/2
  const relative=minus(b.rigid.velocityAtPoint(bottom),vec3(p.vx,p.vy,p.vz))
  const approach=-dot(relative,normal)
  if(gap>.001 || approach<=.0001 || gap+dt*approach<-.002)return
  const arm=minus(minus(bottom,p),scale(relative,Math.max(0,-gap/approach)))
  if(dot(arm,arm)>s.r**2+s.h**2/4+1e-9)return
  const point=plus(p,arm)
  const slip=dot(minus(contactVelocity(p,arm),b.rigid.velocityAtPoint(point)),normal)
  if(slip<=0)return
  const inv=contactInv(b,minus(point,center),normal)
  const j=(1+restitution)*slip/(1/s.kg+angularInv(s,arm,normal)+inv)
  push(p,s,arm,scale(normal,-j))
  b.rigid.applyImpulseAtPoint(scale(normal,j),point,true)
  return {work:.5*(1-restitution)*slip*j, normal}
}

export function wallHit(p:FloePose,s:Disk,normal:Vec3) {
  // Centre of the submerged side lies below the centre of mass at
  // flotation. At a tilted edge the contact arm follows the disk plane.
  const lateral=minus(normal,scale(s.n,dot(s.n,normal)))
  const offset=Math.abs(dot(s.n,normal))>.1?Math.sign(dot(s.n,normal))*.5:-.0415*Math.sign(s.n.y)
  const arm=plus(scale(lateral,s.r/Math.max(1e-10,norm(lateral))),scale(s.n,s.h*offset))
  const slip=dot(contactVelocity(p,arm),normal)
  if(slip<=0)return 0
  const j=(1+restitution)*slip/(1/s.kg+angularInv(s,arm,normal))
  push(p,s,arm,scale(normal,-j))
  const tangent=vec3(normal.z,0,-normal.x)
  const u=dot(contactVelocity(p,arm),tangent)
  const inv=1/s.kg+angularInv(s,arm,tangent)
  const friction=Math.min(.12*j,Math.abs(u)/inv)
  push(p,s,arm,scale(tangent,-Math.sign(u)*friction))
  return .5*(1-restitution)*slip*j+friction*(Math.abs(u)-.5*inv*friction)
}

export function pairHit(a:FloePose,s:Disk,b:FloePose,t:Disk) {
  const delta=minus(b,a), distance=Math.hypot(delta.x,delta.z)
  if(distance<1e-9||distance>s.r+t.r)return
  const gap=.5*(s.h*Math.abs(s.n.y)+t.h*Math.abs(t.n.y))+
    s.r*Math.hypot(s.n.x,s.n.z)+t.r*Math.hypot(t.n.x,t.n.z)
  if(Math.abs(delta.y)>gap)return
  const n=vec3(delta.x/distance,0,delta.z/distance)
  const arm=scale(delta,s.r/(s.r+t.r)), other=minus(arm,delta)
  const slip=dot(minus(contactVelocity(a,arm),contactVelocity(b,other)),n)
  if(slip<=0)return
  const inv=1/s.kg+1/t.kg+angularInv(s,arm,n)+angularInv(t,other,n)
  const j=(1+restitution)*slip/inv
  push(a,s,arm,scale(n,-j))
  push(b,t,other,scale(n,j))
  return {work:.5*(1-restitution)*slip*j,normal:n}
}

// Split a disk into two equal masses. The common rotation of the
// fragments is determined by their aggregate inertia, including the
// parallel-axis shift. Momentum and world angular momentum are conserved.
// The extra separation energy must come from the compression loss.
export function fracture(p:FloePose,s:Disk,level:number,normal:Vec3,work:number,dx:number,ox:number,oz:number) {
  const cost=toughness*2*s.r*s.h
  if(s.kg<.001 || work<cost)return
  const m=s.kg/2, radius=s.r*Math.SQRT1_2
  let d=cross(s.n,vec3(0,1,0))
  if(norm(d)<1e-8)d=norm(cross(normal,s.n))>.001?cross(normal,s.n):vec3(1,0,0)
  d=scale(d,1/norm(d))
  const offset=Math.min(.5*s.r,
    (.5*dx-Math.abs(p.x-ox)-1e-9)/Math.max(1e-9,Math.abs(d.x)),
    (.5*dx-Math.abs(p.z-oz)-1e-9)/Math.max(1e-9,Math.abs(d.z)))
  if(offset<s.r*.01)return
  const child=disk(p,m,radius), L=momentum(s,p.omega), tangent=cross(s.n,d)
  const shift=s.kg*offset*offset
  const w=plus(scale(d,dot(L,d)/(2*child.radial)),
    plus(scale(tangent,dot(L,tangent)/(2*child.radial+shift)),scale(s.n,dot(L,s.n)/(2*child.polar+shift))))
  const a=scale(d,offset)
  const make=(sign:number,speed:number)=>{
    const pos=plus(p,scale(a,sign)), v=plus(vec3(p.vx,p.vy,p.vz),scale(plus(cross(w,a),scale(d,speed)),sign))
    return {x:pos.x,y:pos.y,z:pos.z,vx:v.x,vy:v.y,vz:v.z,omega:w,rotation:p.rotation,yaw:p.yaw}
  }
  const energy=(v:FloePose)=>kinetic(v,child)+restoring(v,child,level)
  const extra=energy(make(1,0))+energy(make(-1,0))-kinetic(p,s)-restoring(p,s,level)
  if(work<cost+extra)return
  const impulseJ=Math.min(.5*s.kg*1.6**2,.12*(work-cost-extra))
  const speed=Math.sqrt(2*impulseJ/s.kg)
  return {a:make(1,speed),b:make(-1,speed),lost:work-extra-impulseJ}
}
