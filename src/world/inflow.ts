import {X,Z,type Side} from '../contracts/edge'
import type {AirLoad,WaterLoad} from './frontier'

// All faces arriving at a voxel belong to one time level. Keep the
// incoming kinetic energy separate from that of the mean velocity:
// even completely opposing jets carry energy into the mixing layer.
export function airKinetic(a:AirLoad){
  return .5*a.mass*(a.u*a.u+a.v*a.v+a.w*a.w)
}
export class AirInlet {
  readonly parcel:AirLoad
  kineticJ:number
  constructor(a:AirLoad){
    this.parcel={...a,vapours:a.vapours&&{...a.vapours}}
    this.kineticJ=airKinetic(a)
  }
  add(a:AirLoad){
    const b=this.parcel
    this.kineticJ+=airKinetic(a)
    const m=b.mass+a.mass
    if(m>0){
      b.u=(b.mass*b.u+a.mass*a.u)/m
      b.v=(b.mass*b.v+a.mass*a.v)/m
      b.w=(b.mass*b.w+a.mass*a.w)/m
    }
    b.mass=m
    b.smoke+=a.smoke
    b.mist+=a.mist
    b.missing+=a.missing
    b.heatJ+=a.heatJ
    if(a.vapours){
      const v=b.vapours??={steamKg:0,fuelVaporKg:0,gasFuelJ:0}
      v.steamKg+=a.vapours.steamKg
      v.fuelVaporKg+=a.vapours.fuelVaporKg
      v.gasFuelJ+=a.vapours.gasFuelJ
    }
  }
}

// Express momentum in the receiver's axes before summing. Lift the
// combined water and sediment only once, then limit the vector by the
// remaining work. Sequential clipping gives the last arrival priority.
export class WaterInlet {
  kg=0
  sediment=0
  sootKg=0
  heatJ=0
  mechanicalJ=0
  px=0
  pz=0
  inertial=false
  add(side:Side,a:WaterLoad){
    const x=-X[side],z=-Z[side],lateral=a.lateral??0
    this.kg+=a.kg
    this.heatJ+=a.heatJ
    this.sediment+=a.sediment
    this.sootKg+=a.sootKg??0
    this.mechanicalJ+=a.mechanicalJ
    this.px+=a.kg*(x*a.speed-z*lateral)
    this.pz+=a.kg*(z*a.speed+x*lateral)
    this.inertial||=a.sediment>0||a.speed>.5
    return this
  }
}
