import {vec3,type Vec3} from '../contracts/values'

// A weighted change of velocity v_i += direction * k * w_i.
// Energy is quadratic in the common scale. Braking a current dissipates
// its energy; it is never a source of mana or free caster recoil.
export function flowDrive(direction:Vec3,mass:number,square:number,work:number,
  budget:number,limit:number,recoil:(j:Vec3)=>number){
  const {x,y,z}=direction
  const impulse=(k:number)=>vec3(mass*k*x,mass*k*y,mass*k*z)
  const energy=(k:number)=>k*(work+.5*k*square)
  const cost=(k:number)=>Math.max(0,energy(k))+recoil(impulse(k))
  let peak=Math.max(0,Math.min(limit,(-work+Math.sqrt(work**2+2*square*budget))/square))
  if(cost(peak)>budget){
    let low=0,high=peak
    for(let j=0;j<30;j++){
      const mid=.5*(low+high)
      if(cost(mid)<=budget)low=mid
      else high=mid
    }
    peak=low
  }
  const j=impulse(peak)
  return {peak,impulse:j,change:energy(peak),recoil:recoil(j)}
}
