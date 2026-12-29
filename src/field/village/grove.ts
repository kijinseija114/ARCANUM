import type { OutdoorSpec, FuelBed } from '../../contracts/outdoors'
import {outdoorRadius,regionEdge} from '../atlas/routes'
import { member,tree,walls } from '../regions/living'
import { dryingHouse } from './dryingHouse'
import { verge } from './paths'
import { houses,lanterns,stalls,trees } from './map'

export const shopEave=(i:number)=>houses[i].height>6.2?4.64+.17*(i%3):3.32
const stallFrame=(site:typeof stalls[number],i:number)=>{
  const {x,z,yaw,halfX:w,halfZ:d}=site,key='stall'+i
  return [
    member(key,'rail',{...site,height:1}),
    ...[-1,1].map(side=>member(key+'-'+side,'post',{
      x:x+side*(w-.05)*Math.cos(yaw),z:z-side*(w-.05)*Math.sin(yaw),
      halfX:.083,halfZ:d-.061,yaw,height:1.19},1)),
    member(key+'-roof','awning',{...site,halfX:w+.19,halfZ:d+.19,height:.64},2.19),
  ]
}

const occupied=[...houses,...stalls]
export const planted=(x:number,z:number)=>verge(x,z)>.12&&!occupied.some(b=>{
  const c=Math.cos(b.yaw),s=Math.sin(b.yaw),u=x-b.x,v=z-b.z
  return Math.abs(u*c-v*s)<b.halfX+.11&&Math.abs(u*s+v*c)<b.halfZ+.11
})
// Compress the planted strips between paved lanes. The same centre
// test is used for both foliage batches regardless of graphics quality.
const borders:FuelBed[]=[]
// Northern and southern grass continue to the shared transport face.
// The lane plan still cuts out paths and all paved yards at the edge.
const edge=regionEdge('village'),radius=outdoorRadius('village')
for(let z=-radius;z<radius;z++){
  let start:number|undefined
  for(let x=-edge;x<=edge;x++){
    if(x<edge&&planted(x+.5,z+.5))start??=x
    else if(start!==undefined){
      const prior=borders.find(b=>b.z1===z&&b.x0===start&&b.x1===x)
      if(prior)prior.z1++
      else borders.push({kind:'grass',x0:start,x1:x,z0:z,z1:z+1})
      start=undefined
    }
  }
}

// Tree trunk/crown pairs also address the instanced leaf buffers. The
// masonry footing of a shop supports four independent timber walls.
export const grove:OutdoorSpec={
  radius,beds:borders,soil:'loam',
  paving:Array.from({length:46*46},(_,i)=>i).filter(i=>verge(i%46-22.5,Math.floor(i/46)-22.5)<=0),
  members:[
    ...trees.flatMap(([x,z,h],i)=>tree('bough'+i,x,z,h,0,.32,.24,.451)),
    ...houses.flatMap((s,i)=>[
      member('shop'+i+'-base','masonry',{...s,height:.32}),
      ...walls('shop'+i,{...s,height:s.height-.32},s.halfX-.13,s.halfZ-.13,shopEave(i)-.32,.32),
    ]),
    ...stalls.flatMap(stallFrame),
    ...dryingHouse,
    ...lanterns.map(([x,z],i)=>member('lamp'+i,'post',{x,z,height:3.52,halfX:.15,halfZ:.15,yaw:0})),
  ],
}
