import {airDepth,airLevels,airMid,windFraction} from '../contracts/outdoors'
import type { Vec3 } from '../contracts/values'
import type { OutdoorGrid } from './outdoor-grid'

const bands=airDepth.length
// A partial upper cell is a conservative solid for lateral transport.
// Masks represent the union of thin beams, walls and fallen debris.
const profiles=airMid.map((_,b)=>b===0?0:
  2**Math.ceil(3*(airLevels[b+1]-2))-2**Math.floor(3*(airLevels[b]-2)))

// Volume fluxes live on the +X, +Z and +Y faces. The two negative open
// faces use separate ghosts. dx=dz=1. The diagonal is the sum of open
// face areas divided by centre separation. No pressure flux into solids.
export class AirProjection {
  readonly size:number
  readonly x:Float64Array
  readonly z:Float64Array
  readonly y:Float64Array
  readonly west:Float64Array
  readonly north:Float64Array
  readonly pressure:Float64Array
  readonly cx:Float64Array
  readonly cz:Float64Array
  readonly cy:Float64Array
  readonly cw:Float64Array
  readonly cn:Float64Array
  private readonly sx:Float64Array
  private readonly sz:Float64Array
  private readonly slopeX:Float64Array
  private readonly slopeZ:Float64Array
  private readonly diag:Float64Array
  private readonly rhs:Float64Array
  private readonly adjacent:Uint8Array
  private readonly px:Float64Array
  private readonly pz:Float64Array
  private readonly py:Float64Array
  private mesh=-1
  private water?:Float64Array
  waterline(depth:Float64Array|undefined){
    this.water=depth
    this.mesh=-1
  }
  solved=false
  before=0
  after=0
  constructor(readonly grid:OutdoorGrid){
    this.size=grid.count*bands
    const buffer=()=>new Float64Array(this.size)
    this.x=buffer()
    this.y=buffer()
    this.z=buffer()
    this.west=buffer()
    this.north=buffer()
    this.pressure=buffer()
    this.cx=buffer()
    this.cy=buffer()
    this.cw=new Float64Array(grid.n*bands)
    this.cn=new Float64Array(grid.n*bands)
    this.cz=buffer()
    this.sx=buffer()
    this.sz=buffer()
    this.slopeX=new Float64Array(grid.count)
    this.slopeZ=new Float64Array(grid.count)
    this.diag=buffer()
    this.rhs=buffer()
    // Neighbour indices are fixed, only their open areas change. Reuse
    // these masks across all pressure sweeps and geometry revisions.
    const {count,n}=grid
    this.adjacent=new Uint8Array(this.size)
    for(let j=0;j<this.size;j++){
      const i=j%count,col=i%n
      this.adjacent[j]=(col?1:0)|(col<n-1?2:0)|(i>=n?4:0)|(i<count-n?8:0)|
        (j>=count?16:0)|(j<this.size-count?32:0)
    }
    this.px=buffer()
    this.py=buffer()
    this.pz=buffer()
  }

  // Re-use the same conductances until a door, roof, water gate, bank
  // or moving obstacle actually changes the voxelisation.
  private geometry(){
    const {n,count,ceiling,interior,rimMask,airX,airZ,profileX,profileZ,revision}=this.grid
    if(revision===this.mesh)return
    this.mesh=revision
    const {bed}=this.grid
    // Centre differences in the surveyed height. Limit slopes below
    // the horizontal resolution of a voxel, including vertical cliffs.
    const grade=(l:number,r:number)=>Math.max(-1,Math.min(1,.5*(bed[r]-bed[l])))
    for(let i=0;i<count;i++){
      this.slopeX[i]=grade(i%n?i-1:i,i%n===n-1?i:i+1)
      this.slopeZ[i]=grade(i>=n?i-n:i,i>=count-n?i:i+n)
    }
    for(let b=0;b<bands;b++){
      const h=airDepth[b],mask=profiles[b]
      const d=(airMid[b+1]??airLevels[bands])-airMid[b]
      for(let i=0,j=b*count;i<count;i++,j++){
        const bit=1<<b,inside=interior[i]&bit
        this.cx[j]=inside||(i%n<n-1&&interior[i+1]&bit)?0:h*(b?(profileX[i]&mask?0:1):airX[i])
        this.cz[j]=inside||(i<count-n&&interior[i+n]&bit)?0:h*(b?(profileZ[i]&mask?0:1):airZ[i])
        this.cy[j]=inside||ceiling[i]&bit||interior[i]&(bit<<1)?0:1/d
        if(i%n===n-1&&rimMask[n+Math.floor(i/n)]&bit)this.cx[j]=0
        if(i>=count-n&&rimMask[2*n+i%n]&bit)this.cz[j]=0
        if(!(i%n))this.cw[b*n+i/n]=inside||rimMask[3*n+i/n]&bit?0:h
        if(i<n)this.cn[b*n+i]=inside||rimMask[i]&bit?0:h
      }
      // Only the common dry part of a face can carry a lateral current.
      // A submerged voxel also loses its upper pressure connection.
      const depth=this.water
      if(depth)for(let i=0,j=b*count;i<count;i++,j++){
        const base=airLevels[b],top=airLevels[b+1],d=depth[i]
        const right=i%n===n-1?d:Math.max(d,depth[i+1])
        const front=i>=count-n?d:Math.max(d,depth[i+n])
        if(right>base)this.cx[j]*=Math.max(0,(top-right)/h)
        if(front>base)this.cz[j]*=Math.max(0,(top-front)/h)
        if(d>=top)this.cy[j]=0
        if(d>base){
          const open=Math.max(0,(top-d)/h)
          if(!(i%n))this.cw[b*n+i/n]*=open
          if(i<n)this.cn[b*n+i]*=open
        }
      }
      // Resolve narrow or moving solids only on the faces they cross.
      if(b)for(const [key,edge] of this.grid.cuts){
        const area=key&1?this.cz:this.cx
        area[b*count+(key>>1)]*=edge.open(mask)
      }
      for(let i=0,j=b*count;i<count;i++,j++){
        const west=i%n?this.cx[j-1]:this.cw[b*n+i/n]
        const north=i>=n?this.cz[j-n]:this.cn[b*n+i]
        const sum=this.cx[j]+this.cz[j]+this.cy[j]+(b?this.cy[j-count]:0)+west+north
        this.diag[j]=sum>1e-7?1/sum:0
      }
    }
  }

  // Molecular and eddy diffusion still need the aperture mask on a
  // windless street. The zero-velocity projection is already exact.
  calm(){
    this.geometry()
    if(!this.solved)return
    this.solved=false
    this.x.fill(0)
    this.y.fill(0)
    this.z.fill(0)
    this.west.fill(0)
    this.north.fill(0)
    this.before=this.after=0
  }

  // Solve div(grad phi)=div(u*) for the pressure impulse phi=dt*p/rho.
  // The stopping rule and sweep cap are local to the game solver. Flow
  // rejected by a wall must be able to turn around it or over the eaves.
  project(wind:Vec3,u:Float64Array,v:Float64Array,w:Float64Array){
    this.geometry()
    const {n,count}=this.grid,mask=this.grid.windMask(wind)
    const {x,y,z,west,north,cx,cy,cz,cw,cn,sx,sz,diag,rhs,pressure:p,size,adjacent}=this
    this.solved=true
    let norm=0
    if(!mask){
      sx.set(u)
      sz.set(w)
    }
    for(let b=0;b<bands;b++){
      if(mask)for(let i=0,j=b*count;i<count;i++,j++){
        const k=windFraction(mask[i],airMid[b])
        sx[j]=wind.x*k+u[j]
        sz[j]=wind.z*k+w[j]
      }
      for(let i=0,j=b*count;i<count;i++,j++){
        x[j]=cx[j]*(i%n===n-1?sx[j]:.5*(sx[j]+sx[j+1]))
        z[j]=cz[j]*(i>=count-n?sz[j]:.5*(sz[j]+sz[j+n]))
        // Local altitude is Y - bed(X,Z). A level path over falling
        // terrain goes UP in layer coordinates, and vice versa. Bottom
        // no-penetration is imposed in this same coordinate system.
        const climb=sx[j]*this.slopeX[i]+sz[j]*this.slopeZ[i]
        y[j]=cy[j]?(wind.y+(b===bands-1?v[j]:.5*(v[j]+v[j+count]))-climb):0
        if(!(i%n))west[j]=cw[b*n+i/n]*sx[j]
        if(i<n)north[j]=cn[b*n+i]*sz[j]
        const div=x[j]+y[j]+z[j]-(i%n?x[j-1]:west[j])-(i>=n?z[j-n]:north[j])-(b?y[j-count]:0)
        rhs[j]=div
        norm+=div*div
      }
    }
    this.before=Math.sqrt(norm/size)
    p.fill(0)
    if(norm>1e-14){
      // Alternating traversal reduces the directional bias of short
      // Gauss-Seidel solves. Open faces have a zero-pressure neighbour.
      for(let k=0;k<6;k++){
        const inc=k%2?-1:1
        let error=0
        for(let j=k%2?size-1:0;j>=0&&j<size;j+=inc){
          const q=adjacent[j]
          // Interior indices have all six neighbours. Solid surfaces
          // still have zero conductance, exactly as on a boundary cell.
          const sum=q===63?
            cx[j-1]*p[j-1]+cx[j]*p[j+1]+cz[j-n]*p[j-n]+cz[j]*p[j+n]+cy[j-count]*p[j-count]+cy[j]*p[j+count]:
            (q&1?cx[j-1]*p[j-1]:0)+(q&2?cx[j]*p[j+1]:0)+(q&4?cz[j-n]*p[j-n]:0)+(q&8?cz[j]*p[j+n]:0)+
            (q&16?cy[j-count]*p[j-count]:0)+(q&32?cy[j]*p[j+count]:0)
          const next=diag[j]*(sum-rhs[j])
          const d=next-p[j]
          p[j]=next
          error+=d*d
        }
        if(error<1e-10)break
      }
    }
    let remaining=0
    for(let b=0;b<bands;b++){
      const h=airDepth[b]
      for(let i=0,j=b*count;i<count;i++,j++){
        const a=p[j],q=i%n
        const left=q?cx[j-1]*(p[j-1]-a):-cw[b*n+i/n]*a
        const back=i>=n?cz[j-n]*(p[j-n]-a):-cn[b*n+i]*a
        const bottom=b?cy[j-count]*(p[j-count]-a):0
        const right=cx[j]*(a-(q<n-1?p[j+1]:0))
        const front=cz[j]*(a-(i<count-n?p[j+n]:0))
        const top=cy[j]*(a-(j<size-count?p[j+count]:0))
        x[j]+=right
        z[j]+=front
        y[j]+=top
        if(!q)west[j]+=left
        if(i<n)north[j]+=back
        // Reconstruct the centre correction separately so a spell can
        // add momentum immediately between projection steps.
        this.px[j]=.5*(left+right)/h
        this.pz[j]=.5*(back+front)/h
        const climb=sx[j]*this.slopeX[i]+sz[j]*this.slopeZ[i]
        this.py[j]=.5*(top+bottom)+this.px[j]*this.slopeX[i]+this.pz[j]*this.slopeZ[i]+
          (b?0:.5*(climb-wind.y-v[j]))
        const d=rhs[j]+right+front+top-left-back-bottom
        remaining+=d*d
      }
    }
    this.after=Math.sqrt(remaining/size)
  }
  dx(j:number){return this.solved?this.px[j]:0}
  dz(j:number){return this.solved?this.pz[j]:0}
  dy(j:number){return this.solved?this.py[j]:0}
}
