import {vec3,type Vec3} from '../contracts/values'
import type {HeatExhaust} from '../contracts/world'
import type {Chamber} from './atmosphere'
import type {Rooms} from './rooms'
import {copy} from './guards'

type Space=NonNullable<HeatExhaust['space']>
interface Pocket extends Space { cells:Chamber[] }
const cache=new WeakMap<Chamber,Pocket>()

// Gridding a room around sills, windows and doors should not change the
// size of the visible hot front. Join the imaginary interior faces only.
// A real opening is always a boundary: the flow solver handles venting.
function pocket(rooms:Rooms,sink:Chamber):Pocket {
  const known=cache.get(sink)
  if(known)return known
  const origin=rooms.cells.findIndex(cell=>cell===sink)
  if(origin<0)return {cells:[sink],center:sink.spec.center,half:sink.spec.half,yaw:0}
  const neighbors=rooms.cells.map(()=>[] as number[])
  for(const {a,b,panel} of rooms.links)if(!panel && b>=0){
    neighbors[a].push(b)
    neighbors[b].push(a)
  }
  const ids=new Set([origin])
  const {yaw}=rooms.cells[origin].geometry,c=Math.cos(yaw),s=Math.sin(yaw)
  let x0=Infinity,y0=Infinity,z0=Infinity,x1=-Infinity,y1=-Infinity,z1=-Infinity
  const cells:Chamber[]=[]
  for(const i of ids){
    for(const j of neighbors[i])ids.add(j)
    const cell=rooms.cells[i]
    cells.push(cell)
    const {center:p,half:b}=cell.geometry,x=p.x*c-p.z*s,z=p.z*c+p.x*s
    x0=Math.min(x0,x-b.x);x1=Math.max(x1,x+b.x)
    y0=Math.min(y0,p.y-b.y);y1=Math.max(y1,p.y+b.y)
    z0=Math.min(z0,z-b.z);z1=Math.max(z1,z+b.z)
  }
  const x=(x0+x1)/2,z=(z0+z1)/2
  const center=vec3(x*c+z*s,(y0+y1)/2,z*c-x*s)
  const faces=new Set(rooms.links.filter(e=>e.panel?.part==='window' && (ids.has(e.a)||ids.has(e.b))).map(e=>e.panel))
  const windows=rooms.panels.flatMap((p,i)=>faces.has(p)?[i]:[])
  const value={cells,center,half:vec3((x1-x0)/2,(y1-y0)/2,(z1-z0)/2),yaw,windows}
  for(const cell of cells)cache.set(cell,value)
  return value
}

export function exhaustAt(rooms:Rooms,position:Vec3,radius:number,sink:Chamber|undefined,workJ:number,heatJ:number):HeatExhaust{
  const result:HeatExhaust={point:copy(position),radius,heatJ,workJ,pressureRisePa:0}
  if(sink){
    const {center,half,yaw,cells,windows}=pocket(rooms,sink)
    const volume=cells.reduce((v,c)=>v+c.volume,0)
    result.space={center:copy(center),half:copy(half),yaw,windows:windows?.slice()}
    // Volume-weighted mean of the initial pressure impulse. Do not
    // predict panel failure: openings, vapour and gas flow can change it.
    result.pressureRisePa=heatJ*sink.weight/(sink.capacity*volume)
  }
  return result
}
