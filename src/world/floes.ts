import type { FloeFrame } from '../contracts/world'
import { vec3, type Vec3 } from '../contracts/values'
import type { Body } from './arena'
import { plus,scale } from './dynamics'
import { angularInv, contactVelocity, disk, extent, floatStep, kinetic, omega, push,
  restoring, type Disk, type FloePose } from './floe-motion'
import { bodyHit, fracture, pairHit, sweep, wallHit } from './floe-impact'
import { PROPERTIES } from '../contracts/materials'
import type { FrostCell } from './frost'
import { WALL } from './basin-spec'

export interface FloeOutlet {
  bed: number
  rimM: number
  release: (pt:Vec3, velocity:Vec3, kg:number, heatJ:number, floe:FloeFrame) => boolean
}

export interface FrostFace {
  a: FrostCell
  b: FrostCell
  speed: number
  axis: 'x' | 'z'
}

interface Chunk extends FloePose {
  id:number
  cell:FrostCell
  kg:number
  initialKg:number
  initialRadius:number
  generation:number
}

const solidJ = -PROPERTIES.Ice.initial * PROPERTIES.Ice.cp
const axes = ['x','z'] as const

// The drifting solid is a constituent of its host column. Crossing a face
// exchanges equal masses of ice and displaced liquid, each at its OWN
// enthalpy. Neither the level nor the heat ledger counts the ice twice.
export class Floes {
  private readonly chunks = new Map<FrostCell,Chunk[]>()
  breaks=0
  lost=0
  private readonly incident = new Map<FrostCell,FrostFace[]>()
  private readonly index = new Map<FrostCell,number>()
  private faces?: readonly FrostFace[]
  private bed = -Infinity
  private serial = 0
  constructor(private readonly nx:number, private readonly nz:number, private readonly dx:number,
    private readonly cells:FrostCell[], private readonly density:number,
    private readonly thickness:(kg:number, heatJ:number, area:number)=>number,
    private readonly sidePresent:(edge:0|1|2|3)=>boolean) {
    for (const [i,c] of cells.entries()) this.index.set(c,i)
  }

  private mass(c: FrostCell) { return Math.min(c.kg, c.iceM * this.density * this.dx ** 2) }
  private shape(p:Chunk) {
    const r=p.initialRadius*Math.cbrt(Math.min(1,p.kg/p.initialKg))
    return disk(p,p.kg,r)
  }

  // A column owns its enthalpy. The individual floes share the solid
  // component in proportion to their previous solid mass, including
  // melting after crossing a warm cell boundary.
  private refresh(c: FrostCell) {
    c.iceM = this.thickness(c.kg,c.heatJ,this.dx ** 2)
    if (c.iceM < 1e-9) c.broken = c.flooded = false
    const parts=this.chunks.get(c)
    if(!parts)return
    if(!parts.length || !c.broken && !c.flooded) {
      this.chunks.delete(c)
      return
    }
    const total=parts.reduce((sum,p)=>sum+p.kg,0)
    const k=this.mass(c)/total
    for(const p of parts) p.kg*=k
  }

  private frame(p:Chunk): FloeFrame {
    const c=p.cell, s=this.shape(p), kg=p.kg
    return {id:p.id,kg,heatJ:kg*Math.min(solidJ,c.heatJ/c.kg),radius:s.r,thickness:s.h,
      position:vec3(p.x,p.y,p.z),velocity:vec3(p.vx,p.vy,p.vz),flooded:!!c.flooded,
      rotation:{...p.rotation},angularVelocity:{...p.omega},generation:p.generation,
      kineticJ:kinetic(p,s),restoringJ:restoring(p,s,c.level),yaw:p.yaw,spin:p.omega.y}
  }

  floeAt(c:FrostCell,pt?:Vec3) {
    const parts=this.chunks.get(c)
    if(!parts || !(c.broken || c.flooded))return
    const distance=(p:Chunk)=>(p.x-pt!.x)**2+(p.z-pt!.z)**2
    return this.frame(pt && parts.length>1 && distance(parts[1])<distance(parts[0])?parts[1]:parts[0])
  }

  spinAt(c:FrostCell,pt?:Vec3){return this.floeAt(c,pt)?.spin ?? 0}

  snapshot(): FloeFrame[] {
    const output: FloeFrame[] = []
    for(const parts of this.chunks.values())for(const p of parts)
      if(p.kg && (p.cell.broken || p.cell.flooded)) output.push(this.frame(p))
    return output
  }

  private absorb(p:Chunk,s:Disk,work:number,normal:Vec3) {
    const c=p.cell, parts=this.chunks.get(c)!
    const split=!p.generation && parts.length===1
      ? fracture(p,s,c.level,normal,work,this.dx,c.x,c.z) : undefined
    if(!split) {this.lost+=work;return}
    this.lost+=split.lost
    this.breaks++
    Object.assign(p,split.a,{kg:s.kg/2,initialKg:s.kg/2,initialRadius:s.r*Math.SQRT1_2,generation:1})
    parts.push({...p,...split.b,id:++this.serial})
  }

  impact(bodies:Iterable<Body>,dt:number) {
    if(!this.chunks.size)return
    for(const c of this.chunks.keys())this.refresh(c)
    for(const b of bodies) {
      if(!b.dynamic || b.flowing || b.role==='focus' || b.collider.isSensor()) continue
      // Query Rapier once per body rather than once per piece of ice.
      const motion=sweep(b,dt)
      for(const [c,parts] of this.chunks) {
        if(!c.broken && !c.flooded)continue
        for(const p of parts) {
          const s=this.shape(p)
          const hit=bodyHit(p,s,motion)
          if(hit) {
            this.absorb(p,s,hit.work,hit.normal)
            // Never apply the same impact to its own newly-made children.
            break
          }
        }
      }
    }
  }

  // A sample combines the two staggered faces in a row at their common
  // transverse coordinate. Their masses are half the adjacent liquid masses.
  private sample(c:FrostCell, axis:'x'|'z') {
    let mass = 0, momentum = 0
    const faces = this.incident.get(c) ?? []
    for (const f of faces) if (f.axis === axis) {
      const m = .5*(f.a.kg-this.mass(f.a) + f.b.kg-this.mass(f.b))
      mass += m
      momentum += m*f.speed
    }
    if (mass < 1e-10) return
    return { mass, speed:momentum/mass, apply(impulse:number) {
      this.speed += impulse/mass
      for (const f of faces) if (f.axis === axis) f.speed += impulse/mass
    }}
  }

  private drag(p:Chunk,s:Disk,dt:number) {
    const c=p.cell, {kg,r:radius,h}=s, draft=.917*h
    if(c.kg-this.mass(c)<1e-9 || c.level-draft < this.bed) {
      this.lost+=kinetic(p,s)
      p.vx=p.vy=p.vz=0
      p.omega=vec3(0,0,0)
      if(Number.isFinite(this.bed))p.y=this.bed+extent(s)
      return false
    }
    const wet=Math.min(1,Math.max(0,(c.level-p.y+extent(s))/draft))
    const wetArea=2*radius*draft*wet, inertia=s.polar
    const i=this.index.get(c)!
    let rotation=0,inv=0
    const couples:((j:number)=>void)[]=[]
    for (const axis of axes) {
      const row=this.sample(c,axis)
      if(!row)continue
      const x=axis==='x', other=x?'z':'x'
      const j=x ? Math.floor(i/this.nx) : i%this.nx, stride=x?this.nx:1
      const lo=j>0?this.sample(this.cells[i-stride],axis):undefined
      const hi=j+1<(x?this.nz:this.nx)?this.sample(this.cells[i+stride],axis):undefined
      const offset=p[other]-c[other],next=offset>0?hi:lo
      const t=next?Math.abs(offset)/this.dx:0
      // Horizontal drag acts through the centroid of the wet face.
      const arm=vec3(!next&&!x?-offset:0,-.0415*h,!next&&x?-offset:0)
      const dir=vec3(+x,0,+!x)
      const slip=(1-t)*row.speed+t*(next?.speed??0)-contactVelocity(p,arm)[axis]
      const k=dt*(kg*1.6*wet+.5*1000*1.1*wetArea*Math.abs(slip))
      const invWater=(1-t)**2/row.mass+t*t/(next?.mass??1)
      const inverse=1/kg+angularInv(s,arm,dir)+invWater
      const impulse=k*slip/(1+k*inverse)
      this.lost+=impulse*(slip-.5*inverse*impulse)
      push(p,s,arm,scale(dir,impulse))
      row.apply(-(1-t)*impulse)
      next?.apply(-t*impulse)
      if(!lo&&!hi)continue
      const a=lo??row,b=hi??row
      const gradient=(x?1:-1)/(lo&&hi?2*this.dx:this.dx)
      rotation+=(b.speed-a.speed)*gradient
      inv+=gradient**2*(1/a.mass+1/b.mass)
      couples.push(j=>{a.apply(gradient*j);b.apply(-gradient*j)})
    }
    const n=couples.length
    if(!n)return true
    const slip=rotation/n-p.omega.y
    const k=dt*(1.6*wet*inertia+.5*1000*1.1*wetArea*radius**3*Math.abs(slip))
    const du=omega(s,vec3(0,1,0))
    const inverse=du.y+inv/(n*n)
    const j=k*slip/(1+k*inverse)
    this.lost+=j*(slip-.5*inverse*j)
    p.omega=plus(p.omega,scale(du,j))
    for(const apply of couples)apply(j/n)
    return true
  }

  private travel(p:Chunk, axis:'x'|'z', dt:number, outlet?:FloeOutlet) {
    const key = axis === 'x' ? 'vx' : 'vz'
    const sign = Math.sign(p[key])
    if (!sign) return
    const proposed = p[axis] + dt*p[key]
    // Traverse every crossed face; a fast packet must not jump an
    // intact plate, a dry bank, another floe, or a vessel boundary.
    for (;;) {
      const src = p.cell, boundary = src[axis] + sign*this.dx*.5
      const i = this.index.get(src)!
      const horizontal = axis === 'x'
      const next = horizontal ? i%this.nx + sign : Math.floor(i/this.nx) + sign
      const dst = next >= 0 && next < (horizontal ? this.nx : this.nz)
        ? this.cells[i + (horizontal ? sign : sign*this.nx)] : undefined
      const gap=sign*(boundary-proposed), s=this.shape(p), radius=s.r
      if(gap>=radius){p[axis]=proposed;return}
      const kg=p.kg, parts=this.chunks.get(src)!
      if (!dst && outlet) {
        const side = horizontal ? (sign<0?0:1) : (sign<0?2:3)
        const crest = outlet.bed + (this.sidePresent(side) ? outlet.rimM : 0)
        const floe = this.frame(p)
        // The full draft must clear the sill. Transfer on centroid crossing,
        // outside the wall and the rotating box's swept footprint.
        if(p.y-extent(s)>=crest-1e-8){
          if(gap>0){p[axis]=proposed;return}
          const clearance=Math.hypot(radius*Math.sqrt(1.5),s.h*Math.PI/6)
          floe.position[axis]=boundary+sign*(WALL+clearance+.002)
          if (!outlet.release(floe.position,floe.velocity,kg,floe.heatJ,floe)) {
            p[axis] = boundary-sign*1e-8
            return
          }
          src.kg -= kg
          src.heatJ -= floe.heatJ
          src.level -= kg/(1000*this.dx**2)
          parts.splice(parts.indexOf(p),1)
          this.refresh(src)
          return
        }
      }
      const neighbors=dst&&this.chunks.get(dst)
      if(!dst || dst.iceM>=1e-9 && !neighbors || (neighbors?.length??0)>=2 ||
        dst.kg-this.mass(dst)<kg || dst.level-this.bed<kg/(1000*Math.PI*radius**2)) {
        p[axis]=boundary-sign*radius
        const n=vec3(horizontal?sign:0,0,horizontal?0:sign)
        const work=wallHit(p,s,n)
        if(work>0)this.absorb(p,s,work,n)
        return
      }
      if(gap>0){p[axis]=proposed;return}
      const iceHeat=kg*Math.min(solidJ,src.heatJ/src.kg)
      const displacedHeat=kg*(neighbors?solidJ+PROPERTIES.Ice.latent:dst.heatJ/dst.kg)
      src.heatJ+=displacedHeat-iceHeat
      dst.heatJ+=iceHeat-displacedHeat
      dst.broken ||= src.broken
      dst.flooded ||= src.flooded
      parts.splice(parts.indexOf(p),1)
      this.refresh(src)
      p.cell=dst
      p[axis]=boundary
      if(neighbors)neighbors.push(p)
      else this.chunks.set(dst,[p])
      this.refresh(dst)
      if(!this.chunks.has(dst))return
    }
  }

  private contacts() {
    for(const [c,parts] of this.chunks){
      const i=this.index.get(c)!
      const x=i%this.nx,z=Math.floor(i/this.nx)
      for(const p of parts.slice()){
        // At most two fragments in a host cell. One neighbour ring is
        // sufficient; even an intact floe has diameter below the pitch.
        for(let a=Math.max(x-1,0);a<=Math.min(x+1,this.nx-1);a++)
          for(let b=Math.max(z-1,0);b<=Math.min(z+1,this.nz-1);b++){
            const other=this.chunks.get(this.cells[b*this.nx+a])
            if(!other)continue
            for(const q of other.slice()){
              if(q.id<=p.id)continue
              if((p.x-q.x)**2+(p.z-q.z)**2>(p.initialRadius+q.initialRadius)**2)continue
              const s=this.shape(p), t=this.shape(q)
              const hit=pairHit(p,s,q,t)
              if(!hit)continue
              const share=t.kg/(s.kg+t.kg)
              this.absorb(p,s,share*hit.work,hit.normal)
              this.absorb(q,t,(1-share)*hit.work,hit.normal)
            }
          }
      }
    }
  }

  advance(faces:readonly FrostFace[], dt:number, outlet?:FloeOutlet) {
    this.bed = outlet?.bed ?? -Infinity
    for (const c of this.cells) {
      if (!c.broken && !c.flooded && !this.chunks.has(c)) continue
      this.refresh(c)
      if (!c.broken && !c.flooded) this.chunks.delete(c)
      else if (!this.chunks.has(c)) {
        const kg=this.mass(c), r=this.dx*.46
        const h=kg/(this.density*Math.PI*r**2)
        const y=Math.max(this.bed+.5*h,c.level+(.5-this.density/1000)*h)
        this.chunks.set(c,[{id:++this.serial,cell:c,x:c.x,y,z:c.z,vx:0,vy:0,vz:0,yaw:0,
          kg,initialKg:kg,initialRadius:r,generation:0,rotation:{x:0,y:0,z:0,w:1},omega:vec3(0,0,0)}])
      }
    }
    if (!this.chunks.size) return
    for (const c of this.cells) if (!this.chunks.has(c)) this.refresh(c)
    if (faces !== this.faces) {
      this.faces = faces
      this.incident.clear()
      for (const c of this.cells) this.incident.set(c,[])
      for (const f of faces) {
        this.incident.get(f.a)?.push(f)
        this.incident.get(f.b)?.push(f)
      }
    }
    // Snapshot iteration: transferring a floe changes the map key.
    for(const p of Array.from(this.chunks.values()).flat()){
      const s=this.shape(p)
      if(!this.drag(p,s,dt))continue
      this.lost+=floatStep(p,s,p.cell.level,this.bed,dt)
      this.travel(p,'x',dt,outlet)
      if(this.chunks.has(p.cell)&&this.chunks.get(p.cell)!.includes(p))this.travel(p,'z',dt,outlet)
    }
    this.contacts()
  }
}
