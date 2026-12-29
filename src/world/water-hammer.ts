import type { Vec3 } from '../contracts/values'
import { DT } from './arena'
import type { BasinSpec } from './basin-spec'
import { scalar } from './guards'

export interface PipeSpec {
  /** Optional receiving basin index. Submerged one-way transfer. */
  target?:number
  lengthM: number
  diameterM: number
  opening: number
  /** Wave speed of the coupled pipe and water, not the flow speed. */
  speedMps?: number
}

export function copyPipe(p:PipeSpec, b:BasinSpec):PipeSpec {
  return {
    target:p.target,
    lengthM:scalar(p.lengthM,'排水管长度',1,200),
    diameterM:scalar(p.diameterM,'排水管直径',.005,Math.min(.5,b.nz*b.dx,b.rimM)),
    opening:scalar(p.opening,'排水阀开度',0,1),
    speedMps:scalar(p.speedMps ?? 240,'管道压力波速',30,1500),
  }
}

// Represent the valve seat by an equal-area square centred at one radius
// above the bed. Its reaction loads only this patch of the +X end panel.
export const seatHalf = (p:PipeSpec) => Math.sqrt(Math.PI)*p.diameterM/4

const RHO = 1000, G = 9.81, CD = .68
const friction = .025, damping = .30

// Finite-volume characteristics between a supply of known pressure
// and a check valve at the wall. Transient storage of mass is neglected.
export class WaterHammer {
  opening: number
  speed = 0
  /** Mass-weighted outlet velocity. speed is the volume flux per area. */
  jetSpeed = 0
  surgePa = 0
  private readonly a: number
  private readonly area: number
  private readonly n: number
  private readonly substeps: number
  private plus: Float64Array
  private minus: Float64Array
  private nextP: Float64Array
  private nextM: Float64Array
  private supplyPa = 0
  private seatPa = 0

  constructor(readonly spec:PipeSpec, readonly basin:BasinSpec) {
    this.opening = spec.opening
    this.a = spec.speedMps ?? 240
    this.area = Math.PI*(spec.diameterM/2)**2
    const travel = this.a*DT/spec.lengthM
    this.n = Math.max(2,Math.min(16,Math.floor(96/travel)))
    this.substeps = Math.ceil(travel*this.n)
    this.plus = new Float64Array(this.n)
    this.minus = new Float64Array(this.n)
    this.nextP = new Float64Array(this.n)
    this.nextM = new Float64Array(this.n)
  }

  dissipatedJ=0
  valveLossJ=0
  diffusionJ=0

  // Equal-length cells store u ± (p-p_supply)/(ρ a). The line is
  // pre-filled and passes equal mass at both ends. Its static reference
  // follows the reservoirs, while a pressure disturbance travels at a.
  get energyJ() {
    let total=0
    for(let i=0;i<this.n;i++)total+=this.plus[i]**2+this.minus[i]**2
    return total*RHO*this.area*this.spec.lengthM/(4*this.n)
  }

  /** Gauge pressure along the hydraulic line, Pa. */
  linePa(distanceM:number) {
    if(distanceM<=0)return this.supplyPa
    if(distanceM>=this.spec.lengthM)return this.seatPa
    const i=Math.min(this.n-1,Math.floor(this.n*distanceM/this.spec.lengthM))
    return this.supplyPa+RHO*this.a*.5*(this.plus[i]-this.minus[i])
  }

  advance(headM:number,maxKg:number,fallPerKg=0,risePerKg=0,gapM=0) {
    const a=this.a,n=this.n,L=this.spec.lengthM
    if(maxKg<=0||headM<=0){
      this.dissipatedJ+=this.energyJ
      this.speed=this.jetSpeed=this.surgePa=this.supplyPa=this.seatPa=0
      this.plus.fill(0)
      this.minus.fill(0)
      return 0
    }
    const dt=DT/this.substeps, c=Math.min(1,a*dt*n/L)
    const massUnit=RHO*this.area*dt, cellKg=RHO*this.area*L/n
    const k=friction/(2*this.spec.diameterM)
    const valve=CD*Math.max(0,Math.min(1,this.opening))
    let mass=0, peak=0, jetJ=0, momentum=0
    for(let s=0;s<this.substeps;s++){
      const p=this.plus,m=this.minus,P=this.nextP,M=this.nextM
      for(let i=0;i<n;i++){
        const u=(p[i]+m[i])*.5
        const loss=u-u/(1+dt*(damping+k*Math.abs(u)))
        this.dissipatedJ+=.5*cellKg*loss*(2*u-loss)
        p[i]-=loss
        m[i]-=loss
      }

      // Solve u = Cd opening sqrt(2 p/rho) at the check valve. The mean
      // head includes both moving surfaces. Only the submerged part of
      // a rising tail provides back pressure.
      const start=mass*risePerKg-gapM
      const back=(kg:number)=>{
        const end=start+kg*risePerKg
        return end<=0?0:start>=0?.5*(start+end):.5*end*end/(end-start)
      }
      const head=(kg:number)=>headM-(mass+.5*kg)*fallPerKg-back(kg)
      const drive=p[n-1]+G*head(0)/a
      let kg=0
      if(valve>0&&drive>0){
        const slope=1+.5*G*massUnit*(fallPerKg+(start>=0?risePerKg:0))/a
        const v=2*drive/(slope+Math.sqrt(slope*slope+2*drive/(a*valve*valve)))
        kg=Math.max(0,Math.min(maxKg-mass,v*massUnit))
        if(start<0&&start+kg*risePerKg>0){
          // Crossing the outlet lip is the only nonlinear case.
          let lo=-start/risePerKg,hi=kg
          for(let i=0;i<36;i++){
            const q=.5*(lo+hi),u=q/massUnit
            if(a*(p[n-1]-u)+G*head(q)>.5*(u/valve)**2)lo=q
            else hi=q
          }
          kg=lo
        }
      }
      const u=kg/massUnit
      this.supplyPa=RHO*G*head(kg)
      this.seatPa=this.supplyPa+RHO*a*(p[n-1]-u)
      const exitJ=this.spec.target===undefined ? .5*u*u : 0
      const drop=start<0 ? back(kg)-(start+.5*kg*risePerKg) : 0
      this.valveLossJ+=kg*(Math.max(0,this.seatPa/RHO-exitJ)+G*drop)
      jetJ+=kg*exitJ
      momentum+=kg*u
      mass+=kg
      // Constant pressure at the inlet, prescribed discharge at the
      // outlet. Include boundary jumps in the upwind variance loss.
      let variance=0
      for(let i=0;i<n;i++){
        const dp=(i?p[i-1]:m[0])-p[i]
        const dm=(i+1<n?m[i+1]:2*u-p[i])-m[i]
        P[i]=p[i]+c*dp
        M[i]=m[i]+c*dm
        variance+=dp*dp+dm*dm
      }
      this.diffusionJ+=.25*cellKg*c*(1-c)*variance
      this.plus=P; this.minus=M; this.nextP=p; this.nextM=m
      const base=Math.max(0,this.supplyPa-RHO*L*(damping+k*u)*u)
      const surge=Math.max(-99000,this.seatPa-base)
      if(Math.abs(surge)>Math.abs(peak))peak=surge
    }
    this.speed=mass/(DT*RHO*this.area)
    this.jetSpeed=mass?momentum/mass:0
    if(jetJ){
      // The parcel carries the mass-weighted velocity; the spread
      // of substep velocities is lost on mixing.
      this.valveLossJ+=Math.max(0,jetJ-.5*mass*this.jetSpeed**2)
    }
    this.surgePa=Math.abs(peak)<1e-6?0:peak
    return mass
  }

  pressure(p:Vec3) {
    const b=this.basin, half=seatHalf(this.spec)
    return Math.abs(p.x-b.center.x-b.nx*b.dx/2)<=.0001 &&
      Math.abs(p.z-b.center.z)<=half &&
      Math.abs(p.y-b.center.y-this.spec.diameterM/2)<=half ? this.surgePa : 0
  }
}
