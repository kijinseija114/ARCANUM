import { across, rotate, X, Z, type Side } from '../../contracts/edge'
import {exits,outdoorRadius,regionIds,type Direction,type Exit,type RegionId} from './routes'

const side:Record<Direction,Side>={'北':0,'东':1,'南':2,'西':3}
function atGate(e:Exit){
  const s=side[e.direction]
  return X[s]*e.z-Z[s]*e.x
}

function link(id:RegionId,e:Exit){
  const back=exits(e.to).find(q=>q.to===id)!
  const from=side[e.direction],to=side[back.direction]
  // Match the one-metre cells even when the waystone sits on a half metre.
  const offset=Math.round(atGate(e)+atGate(back))
  const radius=outdoorRadius(id),peer=outdoorRadius(e.to)
  const [u,w]=rotate(0,-1,from,to)
  return {id:e.to,from,to,radius,peer,offset,yaw:Math.atan2(-u,-w),
    distance:(x:number,z:number)=>radius-X[from]*x-Z[from]*z,
    near:(x:number,z:number)=>peer-X[to]*x-Z[to]*z,
    there:(x:number,z:number,depth:number)=>across(x,z,from,to,offset,peer,depth),
    here:(x:number,z:number)=>across(x,z,to,from,offset,radius,X[to]*x+Z[to]*z-peer)}
}
export type Join=ReturnType<typeof link>
const routes=new Map(regionIds.map(id=>[id,exits(id).map(e=>link(id,e))]))
export const joins=(id:RegionId):readonly Join[]=>routes.get(id)!
