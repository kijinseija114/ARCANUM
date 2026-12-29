import {vec3,type Vec3} from '../contracts/values'
import type {WaterGeometry} from './water-geometry'
import type {FuelElement} from './wildfire'

// A short-range view factor for the radiative part of a flame. Outside
// this radius the unresolved radiation goes to the ambient reservoir.
// Ash and hot gas may still carry energy for much longer distances.
export const radiationReach=4.2
export const flameK=1100

// Solid angle, in steradians, of a *finite* rectangle viewed obliquely.
// The sign of d excludes the hidden face of the box.
function rectangle(a:number,b:number,x:number,y:number,d:number){
  if(d<=0)return 0
  const corner=(u:number,v:number)=>Math.atan(u*v/(d*Math.hypot(d,u,v)))
  return corner(x+a,y+b)-corner(x-a,y+b)-corner(x+a,y-b)+corner(x-a,y-b)
}

// Reuse the actual material dimensions and inverse orientation for
// tilted members. A fallen roof is not its enclosing upright volume.
export function solidAngle(b:FuelElement,point:Vec3){
  const a=b.center,dx=point.x-a.x,dy=point.y-a.y,dz=point.z-a.z
  let u:number,r:number,v:number
  if(b.pose){
    const {x,y,z,w}=b.pose.rotation
    const i=2*(y*dz-z*dy),j=2*(z*dx-x*dz),k=2*(x*dy-y*dx)
    u=dx-w*i+y*k-z*j
    r=dy-w*j+z*i-x*k
    v=dz-w*k+x*j-y*i
  }else{
    const c=Math.cos(b.yaw),s=Math.sin(b.yaw)
    u=dx*c-dz*s
    r=dy
    v=dx*s+dz*c
  }
  const {x,y,z}=b.pose?.half??b.half
  if(Math.abs(u)<=x&&Math.abs(r)<=y&&Math.abs(v)<=z)return 2*Math.PI
  return Math.max(0,rectangle(x,y,u,r,Math.abs(v)-z)
    +rectangle(z,y,v,r,Math.abs(u)-x)
    +rectangle(x,z,u,v,Math.abs(r)-y))
}

// Share f.watts over the length of the burning timber. The bright
// centre of each section rises above the fuel, including after it falls.
export function sources(f:FuelElement){
  const h=f.pose?.half??f.half
  const major=h.x>=h.z,d=major?h.x:h.z
  const n=Math.min(7,Math.ceil(2*d))
  let ax:number,ay=0,az:number
  if(f.pose){
    const {x,y,z,w}=f.pose.rotation
    ax=major?1-2*(y*y+z*z):2*(x*z+w*y)
    ay=major?2*(x*y+w*z):2*(y*z-w*x)
    az=major?2*(x*z-w*y):1-2*(x*x+y*y)
  }else{
    const angle=f.yaw-(major?0:Math.PI/2)
    ax=Math.cos(angle)
    az=-Math.sin(angle)
  }
  const lift=.65*Math.min(2,Math.cbrt(f.watts/(750000*n)))
  const {x,y,z}=f.center,line:Vec3[]=[]
  for(let k=0;k<n;k++){
    const t=d*((2*k+1)/n-1)
    line.push(vec3(x+ax*t,y+ay*t+lift,z+az*t))
  }
  return line
}

// Fraction of the emitting hemisphere seen by a neighbour. Integrating
// along the beam resolves a hot end near a wall without radiating through
// a stone screen. Wildfire.spread normalises all receivers together.
export function viewFactor(line:readonly Vec3[],b:FuelElement,geometry:WaterGeometry){
  let angle=0
  for(const at of line){
    const dist=b.distance(at)
    if(dist>=radiationReach||geometry.blocked(at,b.center,true))continue
    angle+=solidAngle(b,at)*Math.min(1,radiationReach-dist)
  }
  return angle/(2*Math.PI*line.length)
}
