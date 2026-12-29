import { vec3, type Vec3 } from '../contracts/values'
import { DT, type Body } from './arena'
import { type hull, submerged, type HullShape } from './buoyancy'
import { minus } from './dynamics'

const RHO=1000
type Slice={h:HullShape;y:number;max:number}
export type Footprints=Map<number,Slice[]>
export interface Patch {
  i:number
  dx:number
  dz:number
  share:number
  level:number
  volume:number
  arm:Vec3
  area:number
  weight:number
}

// Solve z = undisturbed head + excluded volume / 1 m² on EACH
// connected column. The centroid of displaced water cannot be above
// that column's own surface, even across a very steep bore.
export function column(h:HullShape,free:number,maxVolume:number){
  let level=free,sub=submerged(h,free)
  if(maxVolume){
    for(let k=0;k<12;k++){
      const next=free+maxVolume*sub.fraction
      if(Math.abs(next-level)<1e-10)break
      level=next
      sub=submerged(h,level)
    }
    if(Math.abs(level-free-maxVolume*sub.fraction)>1e-8){
      // A wide floor can occupy almost the entire plan area. Bound
      // the slower fixed point by the full, completely submerged hull.
      let lo=free,hi=free+maxVolume
      for(let k=0;k<28;k++){
        level=.5*(lo+hi)
        sub=submerged(h,level)
        if(level<free+maxVolume*sub.fraction)lo=level
        else hi=level
      }
    }
  }
  return {level,...sub}
}

// Two hulls pressing on the same column must both see its final head.
// Solve the sum of their displaced volumes, then sample every contact at
// that height. The bracket is finite even when their plan areas nearly
// fill a cell. Nothing is added for a dry, disconnected footprint.
export function sharedColumn(free:number,slices:Slice[]){
  let lo=0,hi=0,depth=0
  for(const s of slices)hi+=s.max
  for(let n=0;n<52;n++){
    let volume=0
    for(const s of slices)volume+=s.max*submerged(s.h,free+depth-s.y).fraction
    if(Math.abs(volume-depth)<1e-13)return volume
    if(volume>depth)lo=depth
    else hi=depth
    depth=n<9?volume:.5*(lo+hi)
  }
  return depth
}

// Opposite sides of a rolling box move vertically in opposite
// directions, even when its centre has no heave. Integrate their
// quadratic drag as a couple. A symmetric strip of half-width R has
// mean x² = R²/3 and mean |x|³ = R³/4. The bed takes the vertical
// reactions, so this term cannot add horizontal momentum.
export function rollDrag(h:ReturnType<typeof hull>,wetArea:number,heave:number){
  if(h.sphere)return 0
  const r=h.b.rigid,spin=r.angvel(),speed=Math.hypot(spin.x,spin.z)
  if(speed<1e-5)return 0
  const x=spin.x/speed,z=spin.z/speed,a=h.axes
  const radius=Math.hypot((a[0].z*x-a[0].x*z)*h.half.x,
    (a[1].z*x-a[1].x*z)*h.half.y,(a[2].z*x-a[2].x*z)*h.half.z)
  const roof=4*h.half.x*(h.half.y*(Math.abs(a[0].y)+Math.abs(a[2].y))+h.half.x*Math.abs(a[1].y))
  const strip=Math.min(roof,wetArea)*radius**2/3
  const k=.5*RHO*1.14*strip*Math.hypot(2*heave,.75*radius*speed)*DT
  const I=r.effectiveWorldInvInertia()
  const inverse=I.m11*x*x+2*I.m13*x*z+I.m33*z*z
  const impulse=k*speed/(1+k*inverse)
  r.applyTorqueImpulse(vec3(-x*impulse,0,-z*impulse),true)
  return impulse*(speed-.5*impulse*inverse)
}

// Average the hydrostatic force along the predicted vertical travel.
// A light box can break the surface in one rigid tick. Holding its old
// buoyancy to the end would supply more work than the fall of the water.
export function support(h:HullShape,patch:Patch[],y:number,vy:number,gravity:number,kg:number,lift:number){
  const limit=4*kg/DT,weightPerM3=lift/patch.reduce((s,c)=>s+c.volume,0)
  let force=Math.min(limit,lift)
  for(let n=0;n<4;n++){
    const dy=DT*(vy+.5*DT*(force/kg-gravity))
    if(Math.abs(dy)<1e-6)break
    let work=0
    for(const c of patch){
      const free=c.level-y-c.volume
      const maxVolume=h.volume*c.share
      const next=column(h,free-dy,maxVolume)
      const v=next.fraction*maxVolume
      work+=c.volume*(free+.5*c.volume-c.arm.y)-v*(free-dy+.5*v-next.arm.y)
    }
    const mean=Math.min(limit,Math.max(0,work/dy*weightPerM3))
    if(Math.abs(force-mean)<.001){force=mean;break}
    force+=.75*(mean-force)
  }
  return force
}

// Pressure work belongs to the step that actually moves the hull.
// Integrate the constant world torque along the shortest rotation from
// the pre-solve pose. Contact losses in Rapier stay separate.
export function riverWork(b:Body,load:NonNullable<Body['riverLoad']>){
  const {force:f,torque:t,rotation:p}=load
  const d=minus(b.rigid.translation(),b.position)
  const work=f.x*d.x+f.y*d.y+f.z*d.z
  if(!t.x&&!t.z)return work
  const q=b.rigid.rotation()
  // q * inverse(p), in world space.
  const x=q.x*p.w-q.w*p.x-q.y*p.z+q.z*p.y
  const y=q.y*p.w-q.w*p.y-q.z*p.x+q.x*p.z
  const z=q.z*p.w-q.w*p.z-q.x*p.y+q.y*p.x
  const w=q.w*p.w+q.x*p.x+q.y*p.y+q.z*p.z
  const r=Math.hypot(x,y,z)
  const angle=r>1e-10?2*Math.atan2(r,Math.abs(w))/r:2
  return work+(t.x*x+t.z*z)*angle*(w<0?-1:1)
}

// Integrate linear waterline interpolation over the projected width
// of the hull. A body centred on a column has no preferred direction.
// Continue the final column right up to the instant of crossing a seam.
const hat=(x:number)=>Math.max(0,1-Math.abs(x))
const integral=(x:number)=>x<=-1?0:x<0?.5*(1+x)**2:x<1?1-.5*(1-x)**2:1
// First moment of the same tent. At a steep shoreline, the wet and
// dry centroids move to opposite sides of the hull. Otherwise a small
// round-off error decides whether its flame samples air or deep water.
const moment=(x:number)=>Math.abs(x)>=1?0:x*x*(.5-Math.abs(x)/3)-1/6
export function kernel(p:number,r:number,half:number){
  const row:{x:number;w:number;d:number;m:number}[]=[]
  for(let k=Math.floor(p-half-.5)+.5;k<p+half+1;k++){
    const a=p-half-k,b=p+half-k
    const x=Math.max(.5-r,Math.min(r-.5,k))
    const w=(integral(b)-integral(a))/(2*half),d=(hat(b)-hat(a))/(2*half)
    if(w<1e-12)continue
    const m=(moment(b)-moment(a))/(2*half)+(k-p)*w
    const last=row.at(-1)
    if(last?.x===x){last.w+=w;last.d+=d;last.m+=m}
    else row.push({x,w,d,m})
  }
  return row
}
