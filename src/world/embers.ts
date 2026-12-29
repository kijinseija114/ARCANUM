import RAPIER from '@dimforge/rapier3d-compat'
import type { MatterStats } from '../contracts/materials'
import type { Body } from './arena'
import { boundedExchange, phase, substance } from './enthalpy'
import { flameK } from './heat-view'
import type { Ash } from './frontier'
import { vec3, type Vec3 } from '../contracts/values'
import type { OutdoorAir } from './outdoor-air'
import type { OutdoorGrid } from './outdoor-grid'
import type { Overland } from './overland'
import type { FuelElement } from './wildfire'

// Resolve small flakes early enough to follow a short-lived eddy. The
// entire flake is debited from accumulated combustion heat before launch.
const PACKET=7200
const CAP=256
type Contact=(p:Vec3,q:number,m:MatterStats)=>number

// Advected packets of sensible heat in the outgoing ash. The source
// already paid the oxygen and dry mass. Never book new chemical energy
// on landing. Their momentum is negligible compared with the air cell.
export class Embers {
  private active:Ash[]=[]
  loads?:ReadonlyMap<number,Body>
  arrive(ash:Ash,m:MatterStats,contact:Contact){
    const p=ash.entry??ash.position,i=this.g.at(p.x,p.z)
    if(i<0||this.active.length>=CAP){m.ambientJ+=ash.heatJ;return}
    const bed=this.g.ground(p.x,p.z)+this.water.depth(i)
    if(p.y<=bed){
      m.ambientJ+=this.hit(vec3(p.x,bed,p.z),ash.heatJ,m,contact)
      return
    }
    if(ash.entry){
      const end=ash.position
      ash.position=p
      ash.entry=undefined
      if(!this.sweep(ash,end.x-p.x,end.y-p.y,end.z-p.z,m,contact))return
    }
    this.active.push(ash)
  }
  constructor(private g:OutdoorGrid,private air:OutdoorAir,private water:Overland){}

  release(f:FuelElement,q:number,u:number,w:number,port=f.index){
    const speed=Math.hypot(u,w)
    if(speed<=2||this.active.length>=CAP)return 0
    const heat=q*.023*Math.min(1,(speed-2)/1.08)
    f.ashJ+=heat
    // Bark and twigs form thicker flakes. With the same effective
    // temperature their heat scales with volume and cooling with area.
    const size=f.patch?1:f.kind==='crown'||f.kind==='trunk'?1.3:1.15
    const packet=PACKET*size**3
    while(f.ashJ>=packet&&this.active.length<CAP){
      f.ashJ-=packet
      const n=f.lofted++,y=f.center.y
      const x=f.patch?f.center.x:this.g.x[port],z=f.patch?f.center.z:this.g.z[port]
      // The heated plume carries light ash above the flame. A reproducible
      // spread in launch height and crosswind offset breaks up the row.
      const phase=x*3.13+z*7.03+n*2.39996, side=.26*Math.sin(phase)
      const h=f.half.y*(f.patch?f.exposed*(.12+1.88*f.fuelFraction)-1:.36+.34*Math.sin(phase*1.87))
      const rise=2.5+Math.min(2,Math.cbrt(f.watts/6e5))+.57*Math.cos(phase)
      this.active.push({
        age:0,heatJ:packet,size,
        position:vec3(x+w/speed*side,Math.max(y+h,this.water.kg[port]?this.water.stage(port):-Infinity)+.08,z-u/speed*side),
        velocity:vec3(u,rise,w),
      })
    }
    return heat
  }

  private hit(p:Vec3,q:number,m:MatterStats,contact:Contact){
    const i=this.g.at(p.x,p.z)
    if(i<0)return q
    if(this.water.kg[i]&&p.y<=this.g.ground(p.x,p.z)+this.water.depth(i)+1e-6){
      // A packet cannot ignite a solid through the free surface.
      return q-this.water.absorb(i,q,m,(k,v,stats,work)=>this.air.spray(k,this.water.depth(k),v,stats,work))
    }
    const accepted=contact(p,q,m)
    if(accepted>0)return q-accepted
    if(p.y<=this.g.bed[i]+.15+this.water.depth(i))
      q-=this.water.absorb(i,q,m,(k,v,stats,work)=>this.air.spray(k,this.water.depth(k),v,stats,work))
    return q
  }

  advance(dt:number,wind:Vec3,rain:number,m:MatterStats,contact:Contact){
    let n=0
    for(const p of this.active){
      const at=p.position,v=p.velocity
      const flow=this.air.sample(at,wind)
      // Reference settling speed 1.9 m/s. Weight scales as d³, area as d².
      // Use integrated displacements, including when the breeze reverses.
      const size=p.size??1, fall=flow.y-1.9*Math.sqrt(size), tau=.41*Math.sqrt(size), a=1-Math.exp(-dt/tau)
      const dx=dt*flow.x+(v.x-flow.x)*a*tau
      const dz=dt*flow.z+(v.z-flow.z)*a*tau
      const dy=dt*fall+(v.y-fall)*a*tau
      p.velocity=vec3(v.x+(flow.x-v.x)*a,v.y+(fall-v.y)*a,v.z+(flow.z-v.z)*a)
      p.age+=dt
      const loss=p.heatJ*(1-Math.exp(-dt*(.31/size+3.9*rain+.014*Math.hypot(v.x-flow.x,v.z-flow.z))))
      p.heatJ-=loss
      m.ambientJ+=loss
      if(p.heatJ<100||p.age>=6){m.ambientJ+=p.heatJ;continue}
      if(this.sweep(p,dx,dy,dz,m,contact))this.active[n++]=p
    }
    this.active.length=n
  }

  // Resolve the first solid face on this part of the trajectory. The
  // broad phase also rejects the many loads in a distant river channel.
  private intercept(a:Vec3,b:Vec3,ash:Ash,m:MatterStats){
    if(!this.loads?.size)return false
    let near=Infinity,target:Body|undefined,ray:RAPIER.Ray|undefined
    for(const body of this.loads.values()){
      if(!body.dynamic||body.flowing||body.liquid||body.falling||body.role==='focus'||
        !body.thermalMass||!substance(body.material))continue
      const p=body.position,r=Math.hypot(body.size,body.size,body.halfHeight)+.001
      if(p.x<Math.min(a.x,b.x)-r||p.x>Math.max(a.x,b.x)+r||
        p.z<Math.min(a.z,b.z)-r||p.z>Math.max(a.z,b.z)+r||
        p.y<Math.min(a.y,b.y)-r||p.y>Math.max(a.y,b.y)+r)continue
      ray??=new RAPIER.Ray(a,vec3(b.x-a.x,b.y-a.y,b.z-a.z))
      const t=body.collider.castRay(ray,1,true)
      if(t<0||t>1||t>=near)continue
      near=t
      target=body
    }
    if(!target||!ray)return false
    const p=ray.pointAt(near),i=this.g.at(p.x,p.z)
    if(i<0||p.y<=this.g.ground(p.x,p.z)+this.water.depth(i)||this.g.geometry.blocked(a,p))return false
    // Flakes cool in flight. Equilibrate their finite sensible heat
    // with the target, including any latent plateau. Ignition is left
    // to the material and local oxygen solve. Return residual heat to air.
    const q=ash.heatJ,c=PACKET*(ash.size??1)**3/(flameK-293.15)
    const solid=target
    const absorbed=boundedExchange(q,d=>phase(solid,solid.heat+d).temperatureC<=20+(q-d)/c)
    solid.heat+=absorbed
    m.contactJ+=absorbed
    const left=q-absorbed
    m.ambientJ+=left-this.air.warm(i,p.y-this.g.bed[i],left)
    return true
  }

  // Split at most once per border. The drag impulse and cooling already
  // cover the full step. Moving to a new chart must not apply them again.
  private sweep(p:Ash,dx:number,dy:number,dz:number,m:MatterStats,contact:Contact){
    const at=p.position
    const point=(t:number)=>vec3(at.x+dx*t,at.y+dy*t,at.z+dz*t)
    const steps=Math.max(1,Math.ceil(Math.hypot(dx,dy,dz)/.23))
    for(let j=1;j<=steps;j++){
      const previous=p.position,b=point(j/steps)
      if(this.intercept(previous,b,p,m))return false
      if(this.g.geometry.blocked(previous,b)){
        let lo=(j-1)/steps,hi=j/steps
        for(let k=0;k<9;k++){
          const mid=(lo+hi)*.5
          if(this.g.geometry.blocked(previous,point(mid)))hi=mid
          else lo=mid
        }
        m.ambientJ+=this.hit(point(lo),p.heatJ,m,contact)
        return false
      }
      const i=this.g.at(b.x,b.z)
      if(i<0){
        if(!this.g.frontier.ash(previous,b,p,point(1)))m.ambientJ+=p.heatJ
        return false
      }
      const bed=this.g.ground(b.x,b.z)+this.water.depth(i)
      if(b.y<=bed){
        m.ambientJ+=this.hit(vec3(b.x,bed,b.z),p.heatJ,m,contact)
        return false
      }
      // Foliage is porous on ascent.
      if(dy<0&&b.y<=this.g.bed[i]+1.2){
        const accepted=contact(b,p.heatJ,m)
        if(accepted>0){m.ambientJ+=p.heatJ-accepted;return false}
      }
      p.position=b
    }
    return true
  }

  snapshot(){
    return this.active.map(p=>({position:{...p.position},velocity:{...p.velocity},heatJ:p.heatJ}))
  }
}
