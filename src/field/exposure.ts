import {airBand,openDepth} from '../contracts/outdoors'
import {vec3,type Vec3,type WorldFrame} from '../contracts'

export interface Exposure {
  heat:number
  breath:number
}

const clamp=(x:number)=>Math.min(1,Math.max(0,x))
export function breathingAir(frame:WorldFrame,feet:Vec3) {
  return frame.air?.find(({center:p,half:r,yaw=0})=>{
    if(Math.abs(p.y-feet.y-1.5)>r.y) return false
    const c=Math.cos(yaw),s=Math.sin(yaw),x=feet.x-p.x,z=feet.z-p.z
    return Math.abs(x*c-z*s)<=r.x && Math.abs(x*s+z*c)<=r.z
  })
}

// Sample the existing flux, not an extra heat source. The traveller is a
// receptor outside the thermal ledger. The map from local intensity to
// stamina and hit points is a gameplay curve, not an injury simulation.
export function exposureAt(frame:WorldFrame,feet:Vec3,open:(a:Vec3,b:Vec3)=>boolean):Exposure {
  const air=breathingAir(frame,feet)
  let flux=0,scald=0,breath=0
  if(air) {
    const volume=Math.max(.001,air.volumeM3??8*air.half.x*air.half.y*air.half.z)
    const smoke=1-Math.exp(-((air.smokeKg??0)/volume)*680)
    const thin=clamp((.192-air.oxygen*Math.min(1,air.pressurePa/101325))/.103)
    breath=1-(1-thin)*(1-smoke)
    const humidity=clamp(air.steamKg/(volume*.19))
    scald=clamp((air.temperatureC-56)*(1+1.5*humidity)/125)
  }
  const skin=vec3(feet.x,feet.y+.47,feet.z)
  function radiate(x:number,y:number,z:number,r:number,power:number) {
    if(!(power>0)) return
    const d2=(x-skin.x)**2+(y-skin.y)**2+(z-skin.z)**2
    if(d2>16 || !open(skin,vec3(x,y,z))) return
    // Attenuate the outer edge of the local sample instead of a hard
    // radius. Finite emitter area prevents a singularity at contact.
    flux+=power*clamp((16-d2)/7)/(4*Math.PI*Math.max(.04,d2,r*r))
  }
  if(frame.outdoors){
    const field=frame.outdoors
    if(!air){
      const c=field.air.find(p=>Math.abs(p.x-feet.x)<=.5&&Math.abs(p.z-feet.z)<=.5)
      if(c){
        const h=feet.y+1.5-c.ground
        if(h>=(c.waterM??0)&&h<=11){
          const b=airBand(h),layer=c.layers?.find(s=>s.band===b)
          const o2=c.layers?layer?.oxygen??.2095:h>2?c.upperOxygen:c.oxygen
          const thin=clamp((.192-o2)/.103)
          const smoke=c.layers?(layer?.smokeKg??0)/Math.max(.001,openDepth(b,c.waterM)):h>2?c.plume/9:c.smoke/2
          if(layer)scald=clamp((layer.temperatureC-66)/160)
          breath=1-(1-thin)*Math.exp(-680*smoke)
        }
      }
    }
    for(const f of field.cover){
      if(f.watts>0)radiate(f.center.x,f.center.y+.18,f.center.z,.63,.088*f.watts)
    }
    for(const p of field.members){
      if(!p.watts||p.broken)continue
      const {x,y,z}=p.center,r=Math.max(.42,Math.min(p.half.x,p.half.z))
      const d=Math.max(.001,Math.hypot(x-skin.x,y-skin.y,z-skin.z))
      const k=Math.max(0,1-(r+.13)/d)
      radiate(skin.x+(x-skin.x)*k,skin.y+(y-skin.y)*k,skin.z+(z-skin.z)*k,r,.089*p.watts)
    }
    const water=field.runoff.find(p=>p.depthM>.001&&Math.floor(p.x)===Math.floor(feet.x)&&Math.floor(p.z)===Math.floor(feet.z))
    if(water){
      const h=water.ground+water.depthM-feet.y
      if(h>0)scald=Math.max(scald,clamp((water.temperatureC-52)/41))
      if(h>1.5)breath=1
    }
  }
  for(const b of frame.bodies) {
    if(b.flowing || !b.material || b.material==='Field' || b.material==='Plasma') continue
    const kelvin=(b.temperatureC??20)+273.15
    if(kelvin<450 && !b.burning) continue
    const r=b.size,{x,y,z}=b.position
    const area=(b.shape==='Cube'?24:4*Math.PI)*r*r
    const radiant=.78*5.67e-8*Math.max(0,kelvin**4-293.15**4)
    radiate(x,y,z,r,area*radiant*(b.airFraction??1))
  }
  for(const b of frame.basins??[]) {
    if(Math.abs(feet.x-b.center.x)>.5*b.nx*b.dx+4 || Math.abs(feet.z-b.center.z)>.5*b.nz*b.dx+4) continue
    for(const c of b.cells) {
      if(c.oilBurning && c.oilPowerW) radiate(c.x,c.level+b.dx,c.z,b.dx,.146*c.oilPowerW)
      if(c.kg>0 && c.temperatureC>52 && feet.y<c.level && feet.y>=b.center.y-.02 &&
        Math.abs(feet.x-c.x)<=.5*b.dx && Math.abs(feet.z-c.z)<=.5*b.dx) {
        scald=Math.max(scald,clamp((c.temperatureC-52)/41))
      }
    }
  }
  for(const f of frame.groundOil??[]) if(f.burning && f.oilPowerW) {
    const {x,y,z}=f.position
    radiate(x,y+f.radius,z,f.radius,.146*f.oilPowerW)
  }
  return {heat:Math.max(scald,clamp((flux-780)/12500)),breath}
}
