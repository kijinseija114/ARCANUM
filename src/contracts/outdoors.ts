import type { Vec3 } from './values'

export type Cover = 'wheat'|'grass'|'brush'
export type Member = 'awning'|'masonry'|'trunk'|'crown'|'straw'|'rail'|'wall'|'roof'|'post'
export interface FuelBed {
  kind:Cover
  /** Optional apical height (m) and water per kg of dry matter. */
  height?:number
  waterRatio?:number
  x0:number
  z0:number
  x1:number
  z1:number
}

export interface MemberSpec {
  key:string
  kind:Member
  /** Free vertical gap beneath an upright openwork span, excluding posts (m). */
  clearance?:number
  center:Vec3
  half:Vec3
  yaw:number
}
export interface OutdoorSpec {
  /** Open boundary at ±radius m, 1 m columns aligned on integral coordinates. */
  radius:number
  soil?:'loam'|'sand'
  /** Impermeable, non-excavatable foundations or paving, 1 m cell indices. */
  paving?:readonly number[]
  /** Initial water surfaces. No boundary replenishes them after a breach. */
  pools?:readonly {x0:number;x1:number;z0:number;z1:number;levelM:number;temperatureC:number}[]
  beds?:readonly FuelBed[]
  members?:readonly MemberSpec[]
}
export const coverKey=(x:number,z:number)=>'@'+Math.floor(x)+','+Math.floor(z)

interface Combustible {
  key:string
  center:Vec3
  half:Vec3
  temperatureC:number
  fuelKg:number
  fuelFraction:number
  moistureKg:number
  watts:number
}
export interface CoverFrame extends Combustible {kind:Cover;exposed:number}
export interface MemberFrame extends Combustible {
  kind:Member
  yaw:number
  rotation:{x:number;y:number;z:number;w:number}
  detached:boolean
  moving:boolean
  broken:boolean
  strength:number
  loadN:number
  /** Net transverse force from air and water in world axes, N. */
  forceX:number
  /** Upward aerodynamic force. Remaining axial load is carried by the supports. */
  forceY?:number
  forceZ:number
  lateralN:number
  loadRatio:number
  velocity:Vec3
}
/** Terrain-following finite volumes, metres above the local bed. */
export const airLevels=[0,2,3.5,5,6.5,8,9,11] as const
export const airDepth=[2,1.5,1.5,1.5,1.5,1,2] as const
export const airMid=[1,2.75,4.25,5.75,7.25,8.5,10] as const
export function airBand(y:number){return y<2?0:y<3.5?1:y<5?2:y<6.5?3:y<8?4:y<9?5:6}

/** Dry part of a terrain-following layer above a moving waterline. */
export function openDepth(b:number,water=0){
  return Math.max(0,airLevels[b+1]-Math.max(water,airLevels[b]))
}
export function openMid(b:number,water=0){
  return airLevels[b+1]-.5*openDepth(b,water)
}

/** Unlike the optical mist tracer, these stores participate in the phase
 * and combustion budgets. Oil vapour chemical energy is part of gasFuelJ. */
export interface VapourLoad {
  steamKg:number
  fuelVaporKg:number
  gasFuelJ:number
}
export interface AirSlice extends Partial<VapourLoad> {
  gasBurnW?:number
  band:number
  /** Mass in the voxel. Divide by layer thickness for kg/m³. */
  smokeKg:number
  mistKg:number
  oxygen:number
  temperatureC:number
  pressurePa:number
  vx:number
  vy:number
  vz:number
}

export interface AirColumn {
  /** Surface height relative to the bed. Omitted on dry land. */
  waterM?:number
  /** Only occupied layers are copied to the renderer. */
  layers?:readonly AirSlice[]
  windY?:number
  x:number
  z:number
  ground:number
  /** Soot tracer in breathing layer and rising plume, kg/m². */
  smoke:number
  plume:number
  plumeHeight:number
  mist:number
  /** Breathing layer and volume-weighted upper mean, 0..1. */
  oxygen:number
  upperOxygen:number
  /** Local breathing-layer velocity, including the passing gust. */
  windX:number
  windZ:number
  gustX:number
  gustZ:number
}
/** A parcel of heat carried by ash from fuel that has already oxidised. */
export interface EmberFrame {
  position:Vec3
  velocity:Vec3
  heatJ:number
}
export interface RunoffFrame {
  x:number
  z:number
  ground:number
  depthM:number
  /** Immersed part of moving solids. depthM includes their waterline rise. */
  displacedM3?:number
  /** Immobile water in this square metre of soil, separate from depthM. */
  soilKg:number
  sedimentKg?:number
  sootKg?:number
  shearPa?:number
  /** N/E/S/W bit mask of solid faces higher than this water surface. */
  blocked?:number
  temperatureC:number
  vx:number
  vz:number
}
/** Signed earth displacement at the 1 m centres. One interior nodal
 * metre integrates to exactly one cubic metre on the triangular mesh. */
export interface EarthFrame {
  /** Dry bulk mass per unit bed volume for the one-metre columns. */
  bulkDensityKgM3?:number
  radius:number
  heights:readonly number[]
  disturbed:readonly number[]
  movedKg:number
  erodedKg?:number
  depositedKg?:number
  paved?:readonly number[]
  mechanicalJ:number
}

/** Shared sight test for hand previews and VM casts across a raised bank. */
export function clearsTerrain(a:Vec3,b:Vec3,height:(x:number,z:number)=>number){
  const n=Math.ceil(Math.hypot(b.x-a.x,b.z-a.z)*6)
  for(let i=1;i<n;i++){
    const k=i/n
    if(a.y+(b.y-a.y)*k+.018<height(a.x+(b.x-a.x)*k,a.z+(b.z-a.z)*k))return false
  }
  return true
}

export function soilOffset(earth:EarthFrame|undefined,x:number,z:number,turned=false){
  if(!earth)return 0
  const {radius:r}=earth,n=2*r
  const u=x+r-.5,v=z+r-.5,i=Math.floor(u),j=Math.floor(v)
  if(i<0||i>=n-1||j<0||j>=n-1)return 0
  const h=turned?earth.disturbed:earth.heights,k=i+j*n,a=u-i,b=v-j
  return a+b<=1?(1-a-b)*h[k]+a*h[k+1]+b*h[k+n]:
    (a+b-1)*h[k+n+1]+(1-a)*h[k+n]+(1-b)*h[k+1]
}

/** A two metre mixing layer, blending back to the free stream aloft. */
export function windFraction(near:number,height:number){
  return 1-(1-near)*Math.max(0,Math.min(1,(5-height)/3))
}

export function windExposure(field:OutdoorFrame|undefined,x:number,z:number,height=0){
  if(!field?.windMask)return 1
  const r=field.radius
  if(x< -r||z< -r||x>=r||z>=r)return 1
  return windFraction(field.windMask[Math.floor(x)+r+(Math.floor(z)+r)*(2*r)],height)
}

/** Cumulative signed-boundary accounting. A transported parcel is absent
 * from both fields between its last donor step and its first receiver step. */
export interface TransportTotals extends VapourLoad {
  waterKg:number
  /** Liquid fuel, distinct from any vapour already in the air. */
  oilKg:number
  oilMechanicalJ:number
  solids:number
  solidKg:number
  solidFuelJ:number
  solidMechanicalJ:number
  /** Gravitational work of water displaced by the hull, included above. */
  solidHeadJ:number
  /** Simultaneous work at a solid squeezed between converging flows. */
  pressureJ:number
  /** Signed work transferred through two contacting resident hulls, counted by direction. */
  contactJ:number
  sedimentKg:number
  wetSootKg:number
  smokeKg:number
  mistKg:number
  oxygenDeficitKg:number
  embers:number
  ashJ:number
  surfaceJ:number
  heatJ:number
  /** Kinetic energy of transported air disturbances. */
  kineticJ:number
  /** Mechanical energy of water and suspended grains, including pressure work. */
  waterJ:number
}

export interface OutdoorFrame extends Partial<VapourLoad> {
  transfer?:{incoming:TransportTotals;outgoing:TransportTotals}
  earth?:EarthFrame
  /** Cumulative friction work reserved for pickup, outstanding work
   * still in mechanicalJ, work used by grains, and the unused portion
   * released for local heating (J). Only accepted heat enters riverHeatJ. */
  erosionWork?:{reservedJ:number;heldJ:number;spentJ:number;releasedJ:number}
  /** Fraction of background wind reaching each near-ground column. */
  windMask?:readonly number[]
  radius:number
  cover:readonly CoverFrame[]
  members:readonly MemberFrame[]
  air:readonly AirColumn[]
  embers:readonly EmberFrame[]
  runoff:readonly RunoffFrame[]
  thermalJ:number
  chemicalJ:number
  sedimentKg?:number
  sedimentOutKg?:number
  /** Cumulative outdoor oxygen shortfall relative to fresh air. The
   * room term is signed. Transfers use transfer.*.oxygenDeficitKg. */
  oxygenBalance?:{
    missingKg:number
    consumedKg:number
    displacedKg:number
    roomsKg:number
    escapedKg:number
    dilutedKg:number
  }
  /** Washed out airborne particles, stored and exported respectively. */
  wetSootKg?:number
  sootOutKg?:number
  /** Dissipated at the receiving end of a shared water face. */
  mixingJ?:number
  /** Heat actually recovered from merging currents within this
   * surface, already part of the cumulative riverHeatJ (J). */
  currentMixJ?:number
  airHeatJ?:number
  mechanicalJ:number
  waterKg:number
  soilKg:number
  vaporKg:number
  smokeKg:number
  smokeOutKg:number
  dryBurnedKg:number
  /** Intercepted precipitation. Snow is expressed as meltwater mass. */
  precipitationKg:number
  /** Percolation is included in waterOutKg. */
  percolatedKg:number
  waterOutKg:number
}
