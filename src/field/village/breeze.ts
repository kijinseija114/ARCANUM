import {Vector2} from 'three'
import type {Vec3} from '../../contracts'

// Distance is the integral of the same weather samples the physics world
// receives. Using current wind * elapsed would teleport every particle
// whenever the weather changes.
export class Breeze {
  readonly speed={value:new Vector2()}
  readonly travel={value:new Vector2()}
  private last?:number
  update(seconds:number,v:Vec3,reduced:boolean) {
    const dt=this.last===undefined?0:seconds-this.last
    if(dt<0)this.travel.value.set(0,0)
    if(!reduced && dt>0){
      this.travel.value.addScaledVector(this.speed.value,.5*dt)
      this.travel.value.x+=.5*dt*v.x
      this.travel.value.y+=.5*dt*v.z
    }
    this.speed.value.set(v.x,v.z)
    this.last=seconds
  }
}

// A visual response to flow through the rotor plane. No motor or power
// output is added to the physical scene. Integrate the lag exactly so
// frame rate does not change the speed of the sails.
export class WindRotor {
  speed=0
  angle=0
  private last?:number
  update(seconds:number,yaw:number,v?:Vec3) {
    const dt=this.last===undefined?0:seconds-this.last
    this.last=seconds
    if(dt<0)this.speed=this.angle=0
    if(dt<=0)return this.angle
    const normal=v?Math.sin(yaw)*v.x+Math.cos(yaw)*v.z:0
    const target=Math.max(-1.6,Math.min(1.6,-.68*normal))
    const tau=1.7,approach=-Math.expm1(-dt/tau)
    this.angle+=target*dt+(this.speed-target)*tau*approach
    this.speed+=(target-this.speed)*approach
    return this.angle
  }
}
