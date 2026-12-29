import type { MatterStats } from '../contracts/materials'
import { vec3, type Vec3 } from '../contracts/values'
import { ATM, STEAM_BASE, type Chamber } from './atmosphere'
import { groundDew } from './air-mixture'
import type { Outdoors } from './outdoors'
import { liquidHeat } from './water-heat'

interface Submerged {
  point:Vec3
  pressure:number
  depth:number
  area:number
}
export interface AirPort {
  field:Outdoors
  point:Vec3
  normal:Vec3
  pressure:number
  submerged?:Submerged
}

// Clip both sides of a mouth to the same air column. The hydraulic
// stage may already include this tick's arrivals while advection
// still uses the last pressure mesh. Both must expose the port.
export function exposedPort(field:Outdoors,at:Vec3,normal:Vec3,half:number,wet:number,area:number){
  const {air,water,grid}=field
  if(air.layer(at)<0)return
  const i=grid.at(at.x,at.z),bottom=grid.bed[i]
  const depth=water.depth(i),level=bottom+depth
  const dry=air.aperture(at,half)
  const top=at.y+half
  const opening=half>1e-8?Math.min(1,Math.max(0,(top-level)/(2*half))):Number(at.y>=level)
  const open=Math.min(dry.open,opening)
  const point=vec3(at.x,top-half*Math.min(open,1-wet),at.z)
  const surface=vec3(at.x,Math.max(level,air.surfaceY(i)),at.z)
  const above=ATM+air.pressure(surface)
  const pressure=open?ATM+air.pressure(point):above
  const backPressure=open===1?pressure:above+1000*9.81*Math.min(depth,Math.max(0,level-at.y))
  // The fraction open to gas INSIDE but covered by water OUTSIDE
  // permits one-way bubbling only above the actual overburden.
  const covered=Math.max(0,1-wet-opening)
  const centre=top-half*(opening+1-wet)
  const head=Math.min(depth,Math.max(0,level-centre))
  const submerged=covered>0&&head>0&&water.kg[i]>0?
    {point:surface,area:covered*area,depth:head,pressure:above+1000*9.81*head}:undefined
  return {field,normal,point,pressure,open,backPressure,submerged}
}

interface Flow {
  out:number
  back:number
  incomingKg:number
  swept:number
  speed:number
  dp:number
}

// Approximate the submerged passage within this step. Its exposure time
// grows with depth. The displaced water volume limits thermal contact and
// the actual column must be able to accept the heat of condensation.
function wash(cell:Chamber,field:Outdoors,path:Submerged,k:number,m:MatterStats){
  const {water,grid}=field,i=grid.at(path.point.x,path.point.z)
  const travel=path.depth/.28
  const captured=cell.smokeKg*k*-Math.expm1(-.65*travel)
  water.collectSoot(i,captured)
  const volume=k*cell.volume
  const capacity=4180*Math.min(water.kg[i],1000*volume)
  const film=groundDew(cell.steam*k,cell.sensible*k+capacity*(water.temperature(i)-20),
    k*cell.capacity+capacity,volume,travel)
  if(!film)return {captured,kg:0}
  const boiling=liquidHeat(1,100)
  const room=Math.max(0,boiling*(water.kg[i]+water.soil[i])-water.heat[i])
  const kg=Math.min(film.kg,room/(STEAM_BASE-boiling))
  if(kg>0){
    // Incoming condensate carries its original latent energy into the
    // river. Pay the change in water head from the chamber only once.
    const work=water.dew(i,kg,kg*STEAM_BASE)
    cell.sensible-=work
    m.gasWorkJ+=work
    m.dewKg=(m.dewKg??0)+kg
    m.escapedSteamKg-=kg
    m.ambientJ-=kg*STEAM_BASE
  }
  return {captured,kg}
}

// One exchange path for windows and vessel openings in the resolved
// atmosphere. Read the intake before the exhaust. Adjacent openings share
// finite inventories, even when mixing in both directions at zero head.
export function exchangeOutside(cell:Chamber,field:Outdoors,point:Vec3,normal:Vec3,
  flow:Flow,m:MatterStats,path?:Submerged){
  const {out,back,incomingKg,swept,speed,dp}=flow
  const {air,grid}=field,k=out/cell.volume
  const incoming=air.intake(point,back)
  const wet=path?wash(cell,field,path,k,m):undefined
  const smoke=cell.smokeKg*k-(wet?.captured??0)
  const steam=cell.steam*k-(wet?.kg??0)
  const gas=wet?.kg?Math.max(0,1-cell.steamFraction*wet.kg/(cell.steam*k)):1
  if(gas)air.exhaust(point,out*gas,back,cell.oxygen/gas)
  if(smoke||steam)field.emit(point,smoke,steam)
  if(k>0&&(steam||cell.gasFuelJ||cell.fuelVaporKg))air.retain(air.layer(point),{
    steamKg:steam,fuelVaporKg:cell.fuelVaporKg*k,gasFuelJ:cell.gasFuelJ*k
  },m)
  if(out||incoming)field.invalidateAir()
  let work=0
  if(swept>0){
    // An opposing flow can return work to the gas. Debit the jet before
    // apportioning the remaining sensible heat to the discharged share.
    work=air.jet(point,normal,speed,swept*gas,Math.min(.2*dp*swept*gas,.001*cell.capacity*cell.temperature))
    cell.sensible-=work
    m.gasWorkJ+=work
  }
  // exchange() initially books the exhaust to ambient. Cancel only
  // the amounts actually retained in the receiving gas layer.
  const i=grid.at(point.x,point.z)
  if(i>=0&&k)m.ambientJ-=air.exchangeHeat(i,point.y-grid.bed[i],cell.sensible*k)
  cell.exchange(k,incomingKg,m,true)
  if(incoming)cell.inhale(incoming)
  return {work,inwardSmokeKg:(incoming?.smoke??0)-smoke}
}

export function bubble(cell:Chamber,port:AirPort,lid:number,dt:number,m:MatterStats){
  const path=port.submerged
  if(!path||!path.area)return
  const dp=cell.pressure-path.pressure
  if(dp<=1e-6)return
  const density=(cell.dry+cell.steam)/cell.volume
  const speed=.65*Math.sqrt(2*dp/density)
  const out=Math.min(.99*cell.volume,cell.volume*dp/cell.pressure,lid*path.area*speed*dt)
  if(out>0)exchangeOutside(cell,port.field,path.point,vec3(0,1,0),
    {out,back:0,incomingKg:0,swept:out,speed,dp},m,path)
}
