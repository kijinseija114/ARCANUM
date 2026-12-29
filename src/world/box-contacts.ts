import type { Rotation } from '@dimforge/rapier3d-compat'
import { vec3,type Vec3 } from '../contracts/values'
import type { Body } from './arena'
import { minus, norm, plus, scale } from './dynamics'
import { cross, dot } from './floe-motion'

function box(b:Body,p:Vec3,q:Rotation){
  const {x,y,z,w}=q
  return {p,half:[b.size,b.halfHeight,b.size],axis:[
    vec3(1-2*(y*y+z*z),2*(x*y+w*z),2*(x*z-w*y)),
    vec3(2*(x*y-w*z),1-2*(x*x+z*z),2*(y*z+w*x)),
    vec3(2*(x*z+w*y),2*(y*z-w*x),1-2*(x*x+y*y)),
  ]}
}
type Box=ReturnType<typeof box>
function width({half,axis}:Box,n:Vec3){
  return half[0]*Math.abs(dot(axis[0],n))+half[1]*Math.abs(dot(axis[1],n))+half[2]*Math.abs(dot(axis[2],n))
}

// A face normal alone does not fix a point of application. Clip the
// opposing quadrilateral to the four side planes of the reference face.
function clip(points:Vec3[],p:Vec3,n:Vec3,h:number){
  if(!points.length)return points
  const kept:Vec3[]=[]
  let a=points[points.length-1],da=dot(minus(a,p),n)-h
  for(const b of points){
    const db=dot(minus(b,p),n)-h
    if((da>1e-7)!==(db>1e-7))
      kept.push(plus(a,scale(minus(b,a),Math.max(0,Math.min(1,da/(da-db))))))
    if(db<=1e-7)kept.push(b)
    a=b;da=db
  }
  return kept
}

function face(b:Box,n:Vec3){
  const d=b.axis.map(u=>dot(u,n))
  let j=0
  for(let i=1;i<3;i++)if(Math.abs(d[i])>Math.abs(d[j]))j=i
  const p=plus(b.p,scale(b.axis[j],d[j]>0?-b.half[j]:b.half[j]))
  const s=(j+1)%3,t=(j+2)%3,u=scale(b.axis[s],b.half[s]),v=scale(b.axis[t],b.half[t])
  return [plus(plus(p,u),v),plus(minus(p,u),v),minus(minus(p,u),v),minus(plus(p,u),v)]
}

// A near-zero GJK distance between two almost parallel faces can carry
// an arbitrary simplex normal. The separating axes give a continuous
// plane through first touch. For an edge/edge hit use the convex query.
export function boxContacts(a:Body,x:Vec3,u:Rotation,b:Body,y:Vec3,v:Rotation,margin:number){
  const A=box(a,x,u),B=box(b,y,v),r=minus(x,y)
  let gap=-Infinity,n!:Vec3,ref!:Box,index=-1
  for(const m of [A,B])for(let i=0;i<3;i++){
    const axis=m.axis[i],d=dot(r,axis)
    const g=Math.abs(d)-m.half[i]-width(m===A?B:A,axis)
    if(g>margin)return []
    if(g>gap){
      gap=g
      n=d>=0?axis:scale(axis,-1)
      ref=m
      index=i
    }
  }
  for(const f of A.axis)for(const g of B.axis){
    const t=cross(f,g),len=norm(t)
    if(len<1e-5)continue
    const h=Math.abs(dot(r,t))-width(A,t)-width(B,t)
    if(h>margin*len)return []
    if(h>(gap+.0001)*len)return
  }
  const outward=ref===A?scale(n,-1):n
  let quad=face(ref===A?B:A,outward)
  for(let i=0;i<3;i++)if(i!==index){
    quad=clip(quad,ref.p,ref.axis[i],ref.half[i])
    quad=clip(quad,ref.p,scale(ref.axis[i],-1),ref.half[i])
  }
  if(!quad.length)return
  const center=scale(quad.reduce(plus),1/quad.length)
  const set=[center,...quad].map((p,i)=>{
    const distance=dot(minus(p,ref.p),outward)-ref.half[index]
    const point=minus(p,scale(outward,.5*distance))
    return {point,n,distance,index:i}
  })
  // On a nearly central strike the supporting edge can switch sides
  // within a step. Constrain through the centres as well, with no torque.
  const length=norm(r)
  if(length>1e-8&&dot(n,r)>.93*length)
    set.unshift({point:scale(plus(x,y),.5),n:scale(r,1/length),distance:gap,index:-1})
  return set
}
