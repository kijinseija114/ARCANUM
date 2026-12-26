import {vec3} from '../contracts/values'
import type {FieldCharacter} from './field'
import {MIN_SHEET,type FrostCell} from './frost'

interface Contact extends FrostCell {
  bedY:number
  displacedM3:number
  displacedMoment:number
  freeKg:number
}
interface Face {a:Contact;b:Contact;speed:number;axis:'x'|'z'}
interface Footprint {volume:number;moment:number}
const liquid=(c:Contact)=>c.freeKg>0 && (c.broken || c.flooded || c.iceM<MIN_SHEET)
const g=9.81,rho=1000
// Two narrow, independently planted legs. The traveller is kinematic and
// stays outside the fluid energy inventory. Book the work at this boundary
// explicitly. No water or thermal energy is created on entering the stream.
export class Wading {
  private previous=new Map<Contact,Footprint>()
  private stride=0
  lost=0
  occupied=0
  constructor(private dx:number){}

  step(actor:FieldCharacter|undefined,cells:readonly Contact[],faces:readonly Face[],bed:number,dt:number) {
    this.lost=this.occupied=0
    if(!actor && !this.previous.size) return 0
    const marks=new Map<Contact,Footprint>()
    const dx=this.dx,area=dx*dx
    let work=0
    const feet=actor?.feet()
    const v=actor?.velocity?.()??vec3(0,0,0)
    if(actor && feet && feet.y>=bed-.015) {
      const bottom=Math.max(bed,feet.y),yaw=actor.footfall?.().yaw??0
      this.stride+=Math.hypot(v.x,v.z)*dt*4.5
      const radius=Math.max(.127,1.23*dx)
      const offset=Math.sin(this.stride)*Math.min(.135,Math.hypot(v.x,v.z)*.047)
      const ux=Math.cos(yaw),uz=-Math.sin(yaw)
      for(const sign of [-1,1]) {
        const x=feet.x+sign*(.093*ux-offset*uz),z=feet.z+sign*(.093*uz+offset*ux)
        const patch:{cell:Contact;weight:number}[]=[]
        let sum=0
        for(const c of cells) {
          const s=1-((c.x-x)**2+(c.z-z)**2)/(radius*radius)
          if(s<=0) continue
          sum+=s*s
          if(liquid(c) && c.level>bottom) patch.push({cell:c,weight:s*s})
        }
        for(const {cell:c,weight} of patch) {
          const base=Math.max(bottom,c.bedY)
          const wet=Math.min(.68,c.level-base)
          const volume=Math.min(.0087*weight/sum,.31*area)*wet
          const m=marks.get(c)??{volume:0,moment:0}
          m.volume+=volume
          m.moment+=volume*(base+wet*.5)
          this.occupied+=volume
          marks.set(c,m)
        }
      }
    }

    // Exact change in the gravitational energy of the displaced column
    // at fixed water inventory, including the submerged centre of volume.
    function potential(c:Contact,m:Footprint) {
      const surface=c.bedY+(c.kg/rho+c.displacedM3)/area
      return rho*g*(m.volume*(surface+.5*m.volume/area)-m.moment)
    }
    for(const [c,m] of this.previous) work-=potential(c,m)
    for(const [c,m] of marks) {
      work+=potential(c,m)
      c.displacedM3+=m.volume
      c.displacedMoment+=m.moment
    }
    this.previous=marks
    if(!actor || !marks.size) return work

    // Relative drag at wet faces. Solve the slip implicitly with the same
    // staggered masses as the pressure step, then apply opposite impulses.
    const wet:Face[]=[]
    const mass={x:0,z:0},momentum={x:0,z:0}
    for(const f of faces) {
      if((!marks.has(f.a) && !marks.has(f.b)) || !liquid(f.a) || !liquid(f.b)) continue
      const m=.5*(f.a.freeKg+f.b.freeKg)
      wet.push(f)
      mass[f.axis]+=m
      momentum[f.axis]+=m*f.speed
    }
    const reaction=vec3(0,0,0)
    const inv=actor.massKg && actor.impulse && actor.velocity?1/actor.massKg:0
    const frontal=this.occupied*.205/.0174
    for(const axis of ['x','z'] as const) {
      if(!mass[axis]) continue
      const slip=v[axis]-momentum[axis]/mass[axis],inverse=inv+1/mass[axis]
      const k=.5*rho*.91*frontal*dt*Math.abs(slip)
      const j=k*slip/(1+k*inverse)
      this.lost+=j*(slip-.5*inverse*j)
      work+=j*(v[axis]-.5*inv*j)
      reaction[axis]=-j
      for(const f of wet) if(f.axis===axis) f.speed+=j/mass[axis]
    }
    if(inv && Math.hypot(reaction.x,reaction.z)>1e-8) actor.impulse!(reaction)
    return work
  }
}
