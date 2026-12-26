import type RAPIER from '@dimforge/rapier3d-compat'
import {vec3,type Vec3} from '../contracts/values'
import {DT,type Body} from './arena'
import {afterImpulse,AIR_DENSITY,dragArea,minus,norm,plus,scale} from './dynamics'

// Read-only, short look-ahead. The hull keeps its current attitude until
// first contact. Never advance the solver, a weather clock, or another
// actor to preview a gesture. Only show the airborne part of the motion.
export function flight(world:RAPIER.World,b:Body,j:Vec3,air:(p:Vec3)=>Vec3,water:(p:Vec3)=>number|undefined) {
  const r=b.rigid,shape=b.collider.shape,q=r.rotation()
  const g=world.gravity.y*r.gravityScale()
  const dt=3*DT,points:Vec3[]=[]
  const extent=b.shape==='Cube'?
    b.size*(Math.abs(2*(q.x*q.y+q.z*q.w))+Math.abs(2*(q.y*q.z-q.x*q.w)))+
      b.halfHeight*Math.abs(1-2*(q.x*q.x+q.z*q.z)):b.size
  let p=b.position,v=afterImpulse(b,r.linvel(),j)
  if(p.y-extent<(water(p)??-Infinity)-.012)return
  for(let i=0;i<16;i++){
    const wind=air(p),u=minus(v,wind),speed=norm(u)
    if(speed>1e-6) {
      const k=.5*AIR_DENSITY*dragArea(b,u,speed)*speed/b.mass
      v=plus(wind,scale(u,1/(1+k*dt)))
    }
    const d=vec3(v.x*dt,(v.y+.5*g*dt)*dt,v.z*dt)
    const solid=world.castShape(p,q,d,shape,0,1,false,undefined,b.collider.collisionGroups(),undefined,r)
    const next=plus(p,d)
    const level=water(next)
    const t=solid?.time_of_impact??Infinity
    if(level!==undefined && d.y<=0 && next.y-extent<=level) {
      const fraction=d.y<-.00001?(level+extent-p.y)/d.y:1
      const wet=fraction>0?fraction:1
      // Put the mark on the surface rather than a radius above it.
      if(wet<=t && wet<=1)
        return {points,impact:vec3(p.x+d.x*wet,level,p.z+d.z*wet)}
    }
    if(t<=1)return {points,impact:plus(p,scale(d,Math.max(0,t)))}
    points.push(next)
    p=next
    v=scale(vec3(v.x,v.y+dt*g,v.z),1/(1+dt*r.linearDamping()))
  }
  return {points}
}
