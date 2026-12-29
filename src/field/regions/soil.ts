import {farSoil,type Verge} from './verge'
import type * as T from 'three'
import { soilOffset,type EarthFrame } from '../../contracts/outdoors'

// The colour mesh and the directional shadow receiver share this buffer.
// Vertex positions always start at the surveyed surface, including on reset.
export function bindSoil(land:T.BufferGeometry){
  const p=land.getAttribute('position'),c=land.getAttribute('color')
  const xyz=p.array.slice(),rgb=c.array.slice()
  let last:EarthFrame|undefined
  let peers:(EarthFrame|undefined)[]=[]
  return (frame?:EarthFrame,banks:readonly Verge[]=[])=>{
    const earth=frame?.movedKg?frame:undefined
    if(last===earth&&peers.length===banks.length&&banks.every(({frame:f},i)=>peers[i]===f?.outdoors?.earth))return false
    peers=banks.map(({frame:f})=>f?.outdoors?.earth)
    const offset=(u:number,v:number,turned=false)=>soilOffset(earth,u,v,turned)+
      (Math.max(Math.abs(u),Math.abs(v))>=(earth?.radius??23)?farSoil(banks,u,v,turned):0)
    last=earth
    for(let i=0;i<p.count;i++){
      const x=p.getX(i),z=p.getZ(i),h=offset(x,z)
      p.setY(i,xyz[i*3+1]+h)
      const loosened=Math.min(1,offset(x,z,true)*12)
      const shade=1+.65*(offset(x+.5,z)-h)+.53*(offset(x,z+.5)-h)
      c.setXYZ(i,shade*rgb[i*3]*(1-.15*loosened),shade*rgb[i*3+1]*(1-.54*loosened),shade*rgb[i*3+2]*(1-.66*loosened))
    }
    p.needsUpdate=c.needsUpdate=true
    return true
  }
}
