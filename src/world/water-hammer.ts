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

// Characteristic integration of an elastic line between a supply at a known
// pressure (station 0) and a check valve at the wall (station n). The pipe
// is pre-filled. Storage effects on discharged mass are neglected.
export class WaterHammer {
  opening: number
  speed = 0
  surgePa = 0
  private readonly a: number
  private readonly area: number
  private readonly n: number
  private readonly substeps: number
  private plus: Float64Array
  private minus: Float64Array
  private nextP: Float64Array
  private nextM: Float64Array
  private charged = false

  constructor(readonly spec:PipeSpec, readonly basin:BasinSpec) {
    this.opening = spec.opening
    this.a = spec.speedMps ?? 240
    this.area = Math.PI*(spec.diameterM/2)**2
    const travel = this.a*DT/spec.lengthM
    this.n = Math.max(2,Math.min(16,Math.floor(96/travel)))
    this.substeps = Math.ceil(travel*this.n)
    this.plus = new Float64Array(this.n+1)
    this.minus = new Float64Array(this.n+1)
    this.nextP = new Float64Array(this.n+1)
    this.nextM = new Float64Array(this.n+1)
  }

  dissipatedJ=0
  valveLossJ=0
  diffusionJ=0

  // E = ∫ ρ A [u² + (p/ρa)²] dx / 2, using the same two travelling
  // characteristics and half-length end stations as the line solver.
  get energyJ() {
    let total=0
    for(let i=0;i<=this.n;i++) total+=(i===0||i===this.n ? .5 : 1)*(this.plus[i]**2+this.minus[i]**2)
    return total*RHO*this.area*this.spec.lengthM/(4*this.n)
  }

  /** Gauge pressure at a station along the hydraulic line, Pa. */
  linePa(distanceM:number) {
    const i = Math.min(this.n,Math.max(0,Math.round(this.n*distanceM/this.spec.lengthM)))
    return RHO*this.a*.5*(this.plus[i]-this.minus[i])
  }

  advance(headM:number,maxKg:number) {
    const a = this.a, n = this.n, L = this.spec.lengthM
    if (maxKg <= 0 || headM <= 0) {
      this.dissipatedJ+=this.energyJ
      this.speed = this.surgePa = 0
      this.plus.fill(0)
      this.minus.fill(0)
      this.charged = false
      return 0
    }
    const supply = G*headM/a
    if (!this.charged) {
      this.plus.fill(supply)
      this.minus.fill(-supply)
      this.charged = true
    }
    const dt = DT/this.substeps, c = a*dt*n/L
    const k = friction/(2*this.spec.diameterM)
    const valve = CD*Math.max(0,Math.min(1,this.opening))
    let mass = 0, peak = 0
    for (let s=0;s<this.substeps;s++) {
      const p = this.plus, m = this.minus, P = this.nextP, M = this.nextM
      // The invariants u ± p/(ρ a) travel in opposite directions. Apply
      // distributed velocity losses to both, without damping a static head.
      for (let i=0;i<=n;i++) {
        const u = (p[i]+m[i])*.5
        const loss = u-u/(1+dt*(damping+k*Math.abs(u)))
        this.dissipatedJ+=(i===0||i===n ? .5 : 1)*RHO*this.area*L/(2*n)*loss*(2*u-loss)
        p[i]-=loss
        m[i]-=loss
      }
      // Linear upwinding of a travelling characteristic loses a known
      // quadratic variance c(1-c)(a-b)² per interval. This is numerical
      // dissipation, separate from actual friction and valve turbulence.
      let variance=0
      for(let i=1;i<=n;i++) variance+=(p[i]-p[i-1])**2+(m[i]-m[i-1])**2
      this.diffusionJ+=RHO*this.area*L/(4*n)*c*(1-c)*variance
      for (let i=1;i<=n;i++) P[i] = p[i]+c*(p[i-1]-p[i])
      for (let i=0;i<n;i++) M[i] = m[i]+c*(m[i+1]-m[i])
      // Constant-head upstream end reflects pressure waves with opposite sign.
      P[0] = M[0]+2*supply
      // Outgoing velocity solves u = Cd opening sqrt(2 p/rho). The same
      // mass limit constrains both the actual discharge and the reflection.
      const v = valve>0 && P[n]>0 ? 2*P[n]/(1+Math.sqrt(1+2*P[n]/(a*valve*valve))) : 0
      const kg = Math.max(0,Math.min(maxKg-mass,v*RHO*this.area*dt))
      mass += kg
      const u = kg/(RHO*this.area*dt)
      M[n] = 2*u-P[n]
      // A submerged outlet mixes into a still column. At a free outlet
      // the exported parcel continues to carry its directed kinetic energy.
      const exitJ=this.spec.target===undefined ? .5*u*u : 0
      this.valveLossJ+=kg*Math.max(0,a*(P[n]-u)-exitJ)
      this.plus=P; this.minus=M; this.nextP=p; this.nextM=m
      // Subtract the quasi-steady valve head to isolate the transient.
      const base = Math.max(0,G*headM-L*(damping+k*u)*u)
      const surge = Math.max(-99000,RHO*(a*(P[n]-u)-base))
      if (Math.abs(surge)>Math.abs(peak)) peak=surge
    }
    this.speed = mass/(DT*RHO*this.area)
    this.surgePa = Math.abs(peak)<1e-6 ? 0 : peak
    return mass
  }

  pressure(p:Vec3) {
    const b=this.basin, half=seatHalf(this.spec)
    return Math.abs(p.x-b.center.x-b.nx*b.dx/2)<=.0001 &&
      Math.abs(p.z-b.center.z)<=half &&
      Math.abs(p.y-b.center.y-this.spec.diameterM/2)<=half ? this.surgePa : 0
  }
}
