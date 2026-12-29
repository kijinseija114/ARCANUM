import {airMid} from '../contracts/outdoors'
import {FaceColumn} from './face-column'
import type {TiltedBox} from './member-shape'
import type {OutdoorGrid} from './outdoor-grid'
import type {WaterBarrier} from './water-geometry'

// A narrow post falling through a cell centre must not imprison the
// whole square metre of water. Sample the section on four parallel
// strips. Overlapping obstacles obstruct the same strip only once.
const lanes=[-.375,-.125,.125,.375]
export class DebrisFace {
  readonly crests:number[]
  private clear:number[]
  private sections:FaceColumn[]
  private high=lanes.map(()=>0)
  constructor(fixed:FaceColumn|undefined,bed:number,prior?:DebrisFace){
    this.sections=lanes.map((_,k)=>new FaceColumn(prior?.sections[k]??fixed))
    if(prior)this.high=prior.high.slice()
    this.crests=this.sections.map(a=>a.sill(bed))
    this.clear=this.sections.map(a=>a.open(bed))
  }
  include(lane:number,base:number,top:number,y:number){
    const section=this.sections[lane]
    section.add(base,top)
    this.crests[lane]=section.sill(y)
    this.clear[lane]=section.open(y)
    const start=Math.min(27,Math.max(0,Math.floor(3*(base-y-2))))
    const end=Math.min(27,Math.max(0,Math.ceil(3*(top-y-2))))
    if(end>start)this.high[lane]|=(1<<end)-(1<<start)
  }
  get near(){
    return .25*(this.clear[0]+this.clear[1]+this.clear[2]+this.clear[3])
  }
  open(mask:number){
    let sum=0
    for(const h of this.high)if(!(h&mask))sum+=.25
    return sum
  }
}

export function rasterDebris(grid:OutdoorGrid,barriers:readonly WaterBarrier[],fixed:ReadonlyMap<number,FaceColumn>,
  start:number,end:number,prior?:ReadonlyMap<number,DebrisFace>){
  const {cuts,radius:r}=grid
  cuts.clear()
  if(prior)for(const [key,edge] of prior)cuts.set(key,edge)
  if(start===end)return
  function face(body:TiltedBox,i:number,x:number,z:number,y:number,axis:number){
    const key=2*i+axis
    let edge=cuts.get(key)
    for(let lane=0;lane<4;lane++){
      const h=lanes[lane]
      const span=axis?body.slice(x+h,z,0,1):body.slice(x,z+h,1,0)
      if(!span||span.hi<=y)continue
      if(!edge||edge===prior?.get(key))cuts.set(key,edge=new DebrisFace(fixed.get(key),y,edge))
      edge.include(lane,span.lo,span.hi,y)
    }
  }
  for(let index=start;index<end;index++){
    const b=barriers[index]
    const body=b.tilted
    if(!body||b.open)continue
    const range=Math.hypot(b.halfX,b.halfZ)+1.5
    for(let v=Math.max(-r,Math.floor(b.z-range));v<=b.z+range&&v<r;v++){
      for(let u=Math.max(-r,Math.floor(b.x-range));u<=b.x+range&&u<r;u++){
        const x=u+.5,z=v+.5,i=grid.at(x,z),y=grid.bed[i]
        const vertical=body.slice(x,z)
        if(vertical&&vertical.hi>y+.5){
          grid.canopy[i]=1
          for(let l=0;l<airMid.length;l++){
            const low=y+airMid[l],high=y+(airMid[l+1]??11)
            if(vertical.lo<high&&vertical.hi>low)grid.ceiling[i]|=1<<l
          }
        }
        face(body,i,x,z,y,0)
        face(body,i,x,z,y,1)
        if(Math.max(Math.abs(x),Math.abs(z))<r-.5)continue
        const rim=(side:number,dx:number,dz:number)=>{
          const q=body.slice(x,z,dx,dz)
          if(!q)return
          const j=grid.rim(i,side)
          if(q.lo<y+.09)grid.rimSill[j]=Math.max(grid.rimSill[j],q.hi)
          for(let l=0;l<airMid.length;l++)if(q.lo<y+airMid[l]&&q.hi>y+airMid[l])grid.rimMask[j]|=1<<l
        }
        if(u===-r)rim(3,-.5,0)
        if(u===r-1)rim(1,.5,0)
        if(v===-r)rim(0,0,-.5)
        if(v===r-1)rim(2,0,.5)
      }
    }
  }
  for(const [key,edge] of cuts){
    if(edge===prior?.get(key))continue
    const i=key>>1,axis=key&1
    const sill=axis?grid.sillZ:grid.sillX,air=axis?grid.airZ:grid.airX
    sill[i]=Math.min(...edge.crests)
    air[i]=edge.near
  }
}
