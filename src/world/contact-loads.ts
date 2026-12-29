import type RAPIER from '@dimforge/rapier3d-compat'
import type { MemberSpec } from '../contracts/outdoors'
import type { Body } from './arena'

export interface Reactions { n:number; mx:number; mz:number }
interface Support { spec:MemberSpec; detached:boolean; broken:boolean }
interface Link<T> extends Reactions { p?:T; body?:Body }
interface Node<T> { links:Link<T>[]; total:number; sent:number; available:number }

// The impact meter settles a fall's kinetic work. Its short stopping
// impulse must not also count as sustained compression. Use the solved
// reactions to allocate weight, buoyancy and ongoing applied forces.
export function restingLoads<T extends Support>(
  world:RAPIER.World,colliders:ReadonlyMap<number,Body>,members:ReadonlyMap<Body,T>,
  bodies:Iterable<Body>,g:number,
){
  const nodes=new Map<Body,Node<T>>(),loads=new Map<T,Reactions>()
  const dt=world.timestep
  let touches=false
  const measure=(b:Body)=>{
    const links:Link<T>[]=[]
    let total=0
    world.contactPairsWith(b.collider,other=>{
      const body=colliders.get(other.handle)
      const fixed=body&&members.get(body)
      const p=fixed&&!fixed.detached&&!fixed.broken?fixed:undefined
      const a=p?.spec.center,c=p?Math.cos(p.spec.yaw):1,s=p?Math.sin(p.spec.yaw):0
      const link:Link<T>={p,body,n:0,mx:0,mz:0}
      world.contactPair(b.collider,other,(m,flipped)=>{
        const up=(flipped?1:-1)*m.normal().y
        if(up<1e-5)return
        for(let k=0;k<m.numContacts();k++){
          const reaction=m.contactImpulse(k)*up/dt
          if(reaction<=1e-6)continue
          link.n+=reaction
          if(!a)continue
          const local=flipped?m.localContactPoint1(k):m.localContactPoint2(k)
          link.mx+=reaction*(local?a.x+c*local.x+s*local.z:a.x)
          link.mz+=reaction*(local?a.z-s*local.x+c*local.z:a.z)
        }
      })
      if(link.n){
        if(p)touches=true
        total+=link.n
        links.push(link)
      }
    })
    if(total)nodes.set(b,{links,total,sent:0,available:b.mass*g*b.rigid.gravityScale()-b.rigid.userForce().y})
  }
  for(const b of bodies)measure(b)
  if(!touches)return loads
  // Carry only unsent weight down a stack. Include ground in the
  // denominator even where it takes no load on a building. A cyclic
  // contact can pass at most the response actually measured there.
  for(let pass=0;pass<nodes.size;pass++){
    let changed=false
    for(const node of nodes.values()){
      const delta=Math.min(node.available,node.total)-node.sent
      if(delta<=1e-5)continue
      node.sent+=delta
      const fraction=delta/node.total
      for(const link of node.links){
        const {p,body}=link
        if(p){
          const load=loads.get(p)??{n:0,mx:0,mz:0}
          load.n+=link.n*fraction
          load.mx+=link.mx*fraction
          load.mz+=link.mz*fraction
          loads.set(p,load)
        }else{
          const below=body&&nodes.get(body)
          if(below){
            below.available+=link.n*fraction
            changed=true
          }
        }
      }
    }
    if(!changed)break
  }
  return loads
}
