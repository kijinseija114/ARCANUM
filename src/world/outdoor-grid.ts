import { airLevels, airMid } from '../contracts/outdoors'
import { Frontier } from './frontier'
import {FaceColumn} from './face-column'
import {rasterDebris,type DebrisFace} from './debris-faces'
import type { Vec3 } from '../contracts/values'
import type { FieldOptions } from './field'
import { groundHeight, WaterGeometry, type WaterBarrier } from './water-geometry'

// Terrain samples, sheet-flow faces and the bottom atmospheric layer share
// cells. Each face is owned by its negative-X or negative-Z neighbour.
export class OutdoorGrid {
  readonly frontier:Frontier
  readonly n:number
  readonly count:number
  readonly x:Float64Array
  readonly z:Float64Array
  readonly bed:Float64Array
  readonly sillX:Float64Array
  readonly sillZ:Float64Array
  readonly airX:Float64Array
  readonly airZ:Float64Array
  readonly profileX:Uint32Array
  readonly profileZ:Uint32Array
  readonly canopy:Float64Array
  /** A bit per horizontal face above a cell, including thin roofs. */
  readonly ceiling:Uint32Array
  /** Voxels occupied by the higher-resolution indoor gas solver. */
  readonly interior:Uint8Array
  revision=0
  readonly channel:Uint8Array
  // Published on both sides of a seam. A wall in either chart can
  // obstruct an edge. West and north have no ordinary +face samples.
  readonly rimMask:Uint32Array
  readonly rimSill:Float64Array
  rim(i:number,side:number){
    return side*this.n+(side%2?Math.floor(i/this.n):i%this.n)
  }
  readonly geometry=new WaterGeometry()
  private banks?:WaterGeometry
  get fixedGeometry(){return this.banks??this.geometry}
  readonly cuts=new Map<number,DebrisFace>()
  constructor(readonly radius:number,private readonly field?:FieldOptions){
    this.n=2*radius
    this.count=this.n**2
    const make=()=>new Float64Array(this.count)
    this.x=make()
    this.z=make()
    this.bed=make()
    this.sillX=make()
    this.sillZ=make()
    this.airX=make()
    this.airZ=make()
    this.profileX=new Uint32Array(this.count)
    this.profileZ=new Uint32Array(this.count)
    this.canopy=make()
    this.ceiling=new Uint32Array(this.count)
    this.interior=new Uint8Array(this.count)
    this.channel=new Uint8Array(this.count)
    this.rimMask=new Uint32Array(4*this.n)
    this.rimSill=new Float64Array(4*this.n).fill(-Infinity)
    for(let i=0;i<this.count;i++){
      const x=this.x[i]=i%this.n+.5-radius
      const z=this.z[i]=Math.floor(i/this.n)+.5-radius
      this.bed[i]=groundHeight(field,x,z)
      // A water-column solver already owns this footprint. A second sheet
      // under the same channel would create an unphysical return path.
      if(field?.basins?.some(b=>Math.abs(x-b.center.x)<b.nx*b.dx*.5&&Math.abs(z-b.center.z)<b.nz*b.dx*.5))
        this.channel[i]=1
    }
    this.frontier=new Frontier(this)
    this.barriers(field?.obstacles??[])
  }

  ground(x:number,z:number){return groundHeight(this.field,x,z)}

  at(x:number,z:number){
    const r=this.radius
    if(x< -r||z< -r||x>=r||z>=r) return -1
    return Math.floor(x)+r+(Math.floor(z)+r)*this.n
  }

  excludeRooms(rooms:readonly {geometry:{center:Vec3;half:Vec3};contains:(p:Vec3)=>boolean}[]){
    if(!rooms.length)return
    this.interior.fill(0)
    for(const room of rooms){
      const {center:p,half:h}=room.geometry,r=Math.hypot(h.x,h.z)
      for(let x=Math.floor(p.x-r);x<=p.x+r;x++)for(let z=Math.floor(p.z-r);z<=p.z+r;z++){
        const i=this.at(x,z)
        if(i<0)continue
        for(let b=0;b<airMid.length;b++){
          const y=this.bed[i]+airMid[b]
          if(Math.abs(y-p.y)<=h.y+1e-7&&room.contains({kind:'Vec3',x:x+.5,y,z:z+.5}))this.interior[i]|=1<<b
        }
      }
    }
    this.revision++
  }

  private fixed?:{count:number;fields:(Float64Array|Uint32Array)[];cuts:Map<number,DebrisFace>}
  private readonly columns=new Map<number,FaceColumn>()
  // Doors, earthworks and support failures invalidate this cache. While
  // rubble rolls, only rasterise the moving suffix of the obstacle list.
  barriers(boxes:readonly WaterBarrier[],fixed=boxes.length,rebuild=true){
    this.shelter=undefined
    this.revision++
    this.geometry.rebuild([],boxes)
    // A drifting beam deflects flux at faces and pushes a wake. It
    // cannot divide a liquid column in two by crossing a sampling ray.
    if(fixed===boxes.length)this.banks=undefined
    else if(!this.banks||rebuild||fixed!==this.fixed?.count){
      this.banks??=new WaterGeometry()
      this.banks.rebuild([],boxes.slice(0,fixed))
    }
    const fields=[this.sillX,this.sillZ,this.airX,this.airZ,this.canopy,this.profileX,this.profileZ,this.ceiling,this.rimMask,this.rimSill]
    if(rebuild||!this.fixed||fixed!==this.fixed.count){
      this.sillX.fill(-Infinity)
      this.sillZ.fill(-Infinity)
      this.airX.fill(1)
      this.airZ.fill(1)
      this.profileX.fill(0)
      this.profileZ.fill(0)
      this.canopy.fill(0)
      this.ceiling.fill(0)
      this.rimMask.fill(0)
      this.rimSill.fill(-Infinity)
      this.columns.clear()
      this.raster(boxes,0,fixed,this.columns)
      rasterDebris(this,boxes,this.columns,0,fixed)
      this.fixed={count:fixed,fields:fields.map(v=>v.slice()),cuts:new Map(this.cuts)}
    }else{
      for(let i=0;i<fields.length;i++)fields[i].set(this.fixed.fields[i])
    }
    let sections=this.columns
    for(let k=fixed;k<boxes.length;k++)if(!boxes[k].tilted&&!boxes[k].open){
      sections=new Map(this.columns)
      this.raster(boxes,fixed,boxes.length,sections)
      break
    }
    rasterDebris(this,boxes,sections,sections===this.columns?fixed:0,boxes.length,
      sections===this.columns?this.fixed.cuts:undefined)
  }
  private raster(boxes:readonly WaterBarrier[],start:number,end:number,sections:Map<number,FaceColumn>){
    const record=(key:number,lo:number,hi:number)=>{
      let section=sections.get(key)
      if(!section||(sections!==this.columns&&section===this.columns.get(key))){
        section=new FaceColumn(section)
        sections.set(key,section)
      }
      section.add(lo,hi)
      return section
    }
    for(let k=start;k<end;k++){
      const b=boxes[k]
      if(b.open||b.tilted)continue
      const r=Math.hypot(b.halfX,b.halfZ)+1
      const c=Math.cos(b.yaw??0),s=Math.sin(b.yaw??0)
      // Clip a segment between cell centres against a rotated footprint.
      // A thin plank between samples must still obstruct transport.
      const crosses=(u:number,v:number,du:number,dv:number)=>{
        const a=(-b.halfX-u)/(du||1e-14), f=(b.halfX-u)/(du||1e-14)
        const h=(-b.halfZ-v)/(dv||1e-14), k=(b.halfZ-v)/(dv||1e-14)
        return Math.max(0,Math.min(a,f),Math.min(h,k))<=Math.min(1,Math.max(a,f),Math.max(h,k))
      }
      for(let z=Math.max(-this.radius,Math.floor(b.z-r));z<=b.z+r&&z<this.radius;z++){
        for(let x=Math.max(-this.radius,Math.floor(b.x-r));x<=b.x+r&&x<this.radius;x++){
          const i=this.at(x,z)
          const u=c*(x+.5-b.x)-s*(z+.5-b.z),v=s*(x+.5-b.x)+c*(z+.5-b.z)
          const y=this.bed[i],base=b.base??y
          if(Math.abs(u)<b.halfX&&Math.abs(v)<b.halfZ&&b.height>y+.5){
            this.canopy[i]=1
            for(let l=0;l<airMid.length;l++){
              const low=airMid[l],high=airMid[l+1]??airLevels[7]
              if(base<y+high&&b.height>y+low)this.ceiling[i]|=1<<l
            }
          }
          if(Math.max(Math.abs(x+.5),Math.abs(z+.5))>=this.radius-.5){
            const close=(side:number)=>{
              const k=this.rim(i,side)
              this.rimSill[k]=record(2*this.count+k,base,b.height).sill(y)
              for(let l=0;l<airMid.length;l++)
                if(base<y+airMid[l]&&b.height>y+airMid[l])this.rimMask[k]|=1<<l
            }
            if(x===-this.radius&&crosses(u,v,-.5*c,-.5*s))close(3)
            if(x===this.radius-1&&crosses(u,v,.5*c,.5*s))close(1)
            if(z===-this.radius&&crosses(u,v,.5*s,-.5*c))close(0)
            if(z===this.radius-1&&crosses(u,v,-.5*s,.5*c))close(2)
          }
          // Occupied thirds of a metre in the upper (2..11 m) layer.
          // Union rather than a single height leaves a clear path under
          // arches and eaves. The same mask is used for both flow signs.
          const start=Math.min(27,Math.max(0,Math.floor(3*(base-y-2))))
          const end=Math.min(27,Math.max(0,Math.ceil(3*(b.height-y-2))))
          const mask=end<=start?0:(1<<end)-(1<<start)
          if(crosses(u,v,c,s)){
            this.profileX[i]|=mask
            const section=record(2*i,base,b.height)
            this.sillX[i]=section.sill(y)
            this.airX[i]=section.open(y)
          }
          if(crosses(u,v,-s,c)){
            this.profileZ[i]|=mask
            const section=record(2*i+1,base,b.height)
            this.sillZ[i]=section.sill(y)
            this.airZ[i]=section.open(y)
          }
        }
      }
    }
  }
  private shelter?:{sector:number;mask:readonly number[]}
  private lastWind?:Vec3

  // Steady upstream sweep of the bottom two metres. A blocked fraction
  // loses its incident horizontal speed. Vertical mixing restores it
  // exponentially along the streamline, more slowly under a canopy.
  // Mix from both upstream faces, not just the dominant cardinal axis.
  // No memory of a wall is retained after the barrier mesh changes.
  windMask(wind:Vec3):readonly number[]|undefined{
    if(!wind.x&&!wind.z)return
    if(this.shelter&&this.lastWind===wind)return this.shelter.mask
    this.lastWind=wind
    const sx=wind.x<0?-1:1,sz=wind.z<0?-1:1
    const weight=Math.round(64*Math.abs(wind.x)/(Math.abs(wind.x)+Math.abs(wind.z)))
    const sector=weight+(sx<0?65:0)+(sz<0?130:0)
    if(this.shelter?.sector===sector)return this.shelter.mask
    const wx=weight/64,wz=1-wx
    const ds=Math.hypot(wx,wz),clear=Math.exp(-.5*ds/2.1),roof=Math.exp(-.5*ds/5.4)
    const n=this.n,mask=new Array<number>(this.count)
    for(let z=0;z<n;z++)for(let x=0;x<n;x++){
      const i=(sx>0?x:n-1-x)+n*(sz>0?z:n-1-z)
      const k=this.canopy[i]?roof:clear
      const u=x?this.airX[sx>0?i-1:i]*(1-k*(1-mask[i-sx])):1
      const w=z?this.airZ[sz>0?i-n:i]*(1-k*(1-mask[i-sz*n])):1
      mask[i]=1-k*(1-wx*u-wz*w)
    }
    this.shelter={sector,mask:Object.freeze(mask)}
    return mask
  }

  // Optical and convective contact across neighbouring fuel cells.
  gap(i:number,j:number){
    if(i===j) return 1
    const east=this.x[j]>this.x[i]?1:-1,south=this.z[j]>this.z[i]?this.n:-this.n
    if(this.x[j]===this.x[i]) return this.airZ[Math.min(i,j)]
    if(this.z[j]===this.z[i]) return this.airX[Math.min(i,j)]
    const a=i+east,b=i+south
    return .5*(this.airX[Math.min(i,a)]*this.airZ[Math.min(a,j)]
      +this.airZ[Math.min(i,b)]*this.airX[Math.min(b,j)])
  }
}
