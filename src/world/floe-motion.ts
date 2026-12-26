import { vec3, type Vec3 } from '../contracts/values'
import type { FloeFrame } from '../contracts/world'
import { plus, minus, scale, norm } from './dynamics'
import type { XYZ } from './guards'

type Quat = NonNullable<FloeFrame['rotation']>
const gravity=9.81, relativeDensity=.917
const xAxis=vec3(1,0,0), yAxis=vec3(0,1,0), zAxis=vec3(0,0,1)
export const dot=(a:XYZ,b:XYZ)=>a.x*b.x+a.y*b.y+a.z*b.z
export const cross=(a:XYZ,b:XYZ)=>vec3(a.y*b.z-a.z*b.y,a.z*b.x-a.x*b.z,a.x*b.y-a.y*b.x)
const rotate=(q:Quat,v:XYZ)=>{
  const t=scale(cross(q,v),2)
  return plus(v,plus(scale(t,q.w),cross(q,t)))
}
function product(a:Quat,b:Quat):Quat {
  const t=plus(cross(a,b),plus(scale(a,b.w),scale(b,a.w)))
  const w=a.w*b.w-dot(a,b), k=1/Math.hypot(t.x,t.y,t.z,w)
  return {x:t.x*k,y:t.y*k,z:t.z*k,w:w*k}
}
function axisRotation(axis:XYZ,radians:number):Quat {
  const s=Math.sin(radians*.5)
  return {x:axis.x*s,y:axis.y*s,z:axis.z*s,w:Math.cos(radians*.5)}
}

export interface FloePose {
  x:number; y:number; z:number
  vx:number; vy:number; vz:number
  yaw:number
  rotation:Quat
  omega:Vec3
}

export function disk(p:FloePose,kg:number,r:number) {
  const h=kg/(Math.PI*r*r*917)
  // Axisymmetric moments match the equal-volume Rapier box downstream.
  const polar=kg*r*r*.5, radial=kg*(r*r*.25+(h*Math.PI/3)**2/12)
  return {kg,r,h,polar,radial,n:rotate(p.rotation,yAxis)}
}
export type Disk=ReturnType<typeof disk>
export const velocity=(p:FloePose)=>vec3(p.vx,p.vy,p.vz)
export const momentum=(s:Disk,w:Vec3)=>plus(scale(w,s.radial),scale(s.n,(s.polar-s.radial)*dot(w,s.n)))
export const omega=(s:Disk,L:Vec3)=>plus(scale(L,1/s.radial),scale(s.n,(1/s.polar-1/s.radial)*dot(L,s.n)))
export const kinetic=(p:FloePose,s:Disk)=>.5*(s.kg*(p.vx**2+p.vy**2+p.vz**2)+dot(momentum(s,p.omega),p.omega))
export const contactVelocity=(p:FloePose,arm:Vec3)=>plus(velocity(p),cross(p.omega,arm))
export const angularInv=(s:Disk,arm:Vec3,axis:Vec3)=>{
  const j=cross(arm,axis)
  return dot(j,omega(s,j))
}
export function push(p:FloePose,s:Disk,arm:Vec3,impulse:Vec3) {
  p.vx+=impulse.x/s.kg
  p.vy+=impulse.y/s.kg
  p.vz+=impulse.z/s.kg
  p.omega=plus(p.omega,omega(s,cross(arm,impulse)))
}
export const extent=(s:Disk)=>.5*s.h*Math.abs(s.n.y)+s.r*Math.hypot(s.n.x,s.n.z)

// Free symmetric-top evolution: precess about world L, then rotate
// about the symmetry axis. This preserves both L and rotational energy.
function rotateFree(p:FloePose,s:Disk,dt:number) {
  const L=momentum(s,p.omega), length=norm(L)
  if(length<1e-18)return
  p.yaw=(p.yaw+dt*p.omega.y)%(2*Math.PI)
  const precession=axisRotation(scale(L,1/length),dt*length/s.radial)
  const spin=axisRotation(yAxis,dt*dot(L,s.n)*(1/s.polar-1/s.radial))
  p.rotation=product(precession,product(p.rotation,spin))
  s.n=rotate(p.rotation,yAxis)
  p.omega=omega(s,L)
}

// Four equal-area rods sample both in-plane second moments exactly.
// Integrate each rod's submerged length and first moment analytically.
// The bed takes the reaction to the depth-integrated water column.
function buoyancy(p:FloePose,s:Disk,level:number) {
  const half=s.h*.5, k=gravity*s.kg/(4*relativeDensity)
  const top=Math.abs(s.n.y)*s.h
  const equilibrium=level+(.5-relativeDensity)*s.h
  let potential=gravity*s.kg*(p.y-equilibrium-relativeDensity*half)
  let lift=-s.kg*gravity, tx=0,tz=0
  for(const axis of [xAxis,zAxis]) {
    const d=rotate(p.rotation,axis)
    for(const sign of [-1,1]) {
      const arm=sign*s.r*Math.SQRT1_2
      const immersion=level-p.y-arm*d.y
      const wet=Math.min(1,Math.max(0,.5+immersion/Math.max(1e-12,top)))
      const j=wet*k
      const a=-Math.sign(s.n.y)*half*(1-wet)
      potential+=j*(immersion-a*s.n.y)
      tx-=j*(arm*d.z+a*s.n.z)
      tz+=j*(arm*d.x+a*s.n.x)
      lift+=j
    }
  }
  return {potential:Math.max(0,potential),lift,torque:vec3(tx,0,tz)}
}

export function restoring(p:FloePose,s:Disk,level:number) {
  return buoyancy(p,s,level).potential
}

export function floatStep(p:FloePose,s:Disk,level:number,bed:number,dt:number) {
  // An unloaded horizontal floe at equilibrium needs no vertical substeps.
  // Horizontal drag and all collisions are still solved every tick.
  if(!p.vy && !p.omega.x && !p.omega.z && !s.n.x && !s.n.z &&
    Math.abs(p.y-level-(.5-relativeDensity)*s.h)<1e-12 && p.y>=bed+.5*s.h){
    if(p.omega.y)rotateFree(p,s,dt)
    return 0
  }
  let lost=0
  const steps=Math.min(24,Math.max(2,Math.ceil(dt*Math.sqrt(gravity/s.h)*3)))
  const ds=dt/steps
  let b=buoyancy(p,s,level)
  for(let i=0;i<steps;i++){
    const before=kinetic(p,s)+b.potential
    // Kick-drift-kick with anisotropic damping on heave and roll/pitch.
    const wet=Math.min(1,Math.max(0,(b.lift/s.kg/gravity+1)*relativeDensity))
    p.vy=(p.vy+b.lift*.5*ds/s.kg)*Math.exp(-8*wet*ds)
    const roll=minus(p.omega,scale(s.n,dot(s.n,p.omega)))
    p.omega=plus(plus(p.omega,scale(roll,Math.expm1(-5*wet*ds))),omega(s,scale(b.torque,ds*.5)))
    p.y+=p.vy*ds
    rotateFree(p,s,ds)
    const floor=bed+extent(s)
    if(p.y<floor) {
      p.y=floor
      if(p.vy<0)p.vy=0
    }
    b=buoyancy(p,s,level)
    p.vy+=b.lift*.5*ds/s.kg
    p.omega=plus(p.omega,omega(s,scale(b.torque,ds*.5)))
    const after=kinetic(p,s)+b.potential
    if(after>before+1e-14) {
      // Remove positive integration drift from the heave/rotation only.
      const moving=after-b.potential-.5*s.kg*(p.vx**2+p.vz**2)
      const f=moving>0?Math.sqrt(Math.max(0,1-(after-before)/moving)):1
      p.vy*=f
      p.omega=scale(p.omega,f)
    } else lost+=Math.max(0,before-after)
  }
  return lost
}
