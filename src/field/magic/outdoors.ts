import {alongBanks,type Verge} from '../regions/verge'
import * as T from 'three'
import {airBand,openMid,openDepth,windExposure,type AirSlice,type AirColumn,type CoverFrame,type MemberFrame} from '../../contracts/outdoors'
import type {WorldFrame} from '../../contracts/world'
import {Kind,reactionSheet} from '../../rendering/reactions'
import {createRunoff} from '../../rendering/runoff'
import {commit,reducedMotion,stamp} from '../../rendering/shared'
import type {Lighting} from './lighting'

const ash=new T.Color(.065,.049,.065),vapor=new T.Color(.69,.81,.89)
const chaff=new T.Color(.85,.76,.38),gold=new T.Color(1.58,.47,.055),torch=new T.Color(1,.21,.022)
const index=(x:number,z:number)=>Math.floor(x)+128*Math.floor(z)
const jitter=(v:number)=>Math.sin(v*12.53+4.92)*.5+.5

export function createOutdoorView(scene:T.Scene,low:boolean,light:Lighting){
  const capacity=low?1536:3584
  const {behavior,seconds,mesh,quad}=reactionSheet(scene,capacity/2,false,4)
  mesh.name='Outdoor combustion and airborne tracers'
  const water=createRunoff(scene)
  const point=new T.Vector3(),offset=new T.Vector3(),tilt=new T.Color(),quat=new T.Quaternion()
  const flow=new Map<number,AirColumn>(),surface=new Map<number,number>()
  let latest:WorldFrame|undefined
  const reset=()=>{latest=undefined;mesh.visible=false;mesh.count=0;water.reset();flow.clear();surface.clear()}
  const sprite=(kind:Kind,c:T.Color,w:number,h:number,t:number,seed:number,a:number)=>{
    if(a<.009||mesh.count>=capacity)return
    behavior.setXYZW(mesh.count,kind,t,seed,a)
    stamp(mesh,point,c,w,h,1)
  }
  function upload(banks:readonly Verge[]=[]){
    if(!latest?.outdoors){reset();return}
    const field=alongBanks(latest.outdoors,banks)
    const quiet=reducedMotion?.matches
    const time=seconds.value=quiet?0:latest.tick/60
    water.update(field,time)
    flow.clear()
    surface.clear()
    for(const c of field.runoff)if(c.depthM>0)surface.set(index(c.x,c.z),c.ground+c.depthM)
    mesh.count=0
    for(const c of field.air)flow.set(index(c.x,c.z),c)
    const wind=latest.wind
    // Only the solver's hot ash has a long, wind-aligned trail. Cool
    // decorative sparks stay in the flame. Reserve space for the plume
    // even if many fuel patches are alight at once.
    for(const {position,velocity,heatJ} of field.embers){
      const heat=Math.min(1,heatJ/11000)
      point.copy(position)
      tilt.setRGB(velocity.x,velocity.y,velocity.z)
      sprite(Kind.Firebrand,tilt,.039+.019*heat,quiet?0:.046,heat,0,Math.min(1,2*heat))
    }
    // Bridge the last fraction of a metre, between the street sample
    // and the aperture. The two *measured* fluxes can oppose each other.
    for(const face of latest.fronts??[]){
      const f=face.smoke
      if(!f)continue
      const {center:p,half:h,yaw}=face,c=Math.cos(yaw),s=Math.sin(yaw)
      const v=flow.get(index(face.port.x,face.port.z))
      for(const sign of [-1,1]){
        const out=sign>0,q=out?f.intoStreet:f.intoRoom
        if(q<1e-6)continue
        const y=out?f.outletY:f.inletY
        const l=v?.layers?.find(a=>a.band===airBand(y-v.ground))
        const intensity=1-Math.exp(-2400*q/Math.max(.5,2*h.x))
        const n=low?3:6
        for(let i=0;i<n;i++){
          const seed=p.x*3.7+p.z*5.8+i*7.11+sign
          const age=(time*(.58+.63*intensity)+i/n)%1
          const reach=out?age:1-age,r=.05+reach*.75
          const size=(.14+.28*reach+.14*intensity)*(.85+.4*jitter(seed))
          const drift=(jitter(seed+6)-.5)*1.23*h.x+r*r*.18*(c*(l?.vx??0)-s*(l?.vz??0))
          point.set(p.x+c*drift+s*r,y+r*r*(.23+.13*(l?.vy??0)),p.z-s*drift+c*r)
          sprite(Kind.Haze,ash,size,size*.93,.13,seed,.82*intensity*Math.sin(age*Math.PI))
        }
      }
    }
    let lit=0,cells=0
    for(const f of field.cover)if(f.watts)cells++
    for(const f of field.members)if(f.watts&&!f.broken)cells+=3
    const stems=Math.max(1,Math.min(low?3:5,Math.floor((capacity-mesh.count)*.52/Math.max(1,cells))))
    function flame(f:CoverFrame|MemberFrame){
      if(!f.watts)return
      const {x,y,z}=f.center,c=flow.get(index(x,z))
      const ratio=windExposure(field,x,z,y-(c?.ground??0))
      const layer=c?.layers?.find(s=>s.band===airBand(y-c.ground))
      const a=layer?.vx??(wind?.x??0)*ratio+(c?.gustX??0),b=layer?.vz??(wind?.z??0)*ratio+(c?.gustZ??0)
      const lift=Math.max(.6,Math.min(1.55,1+.085*(layer?.vy??0)))
      const k=.093*Math.min(1,8/Math.max(.01,Math.hypot(a,b)))
      const power=Math.min(2.15,Math.cbrt(f.watts/750000))
      const solid='rotation' in f
      const seed=x*3.59+z*6.47
      const count=solid?Math.min(low?7:14,stems*3+2):stems
      if(solid)quat.copy(f.rotation)
      for(let i=0;i<count;i++){
        const s=seed+43.14*i
        const dx=2*jitter(s)-1,dz=2*jitter(s+17)-1
        point.set(x,y,z)
        if(solid){
          const h=f.half
          const side=i%3
          const u=side===1?(dx>0?1:-1):dx
          const v=side===2?(dz>0?1:-1):dz
          offset.set(u*h.x,side===0?h.y*.86:h.y*(1.65*jitter(s+.4)-.87),v*h.z)
          point.add(offset.applyQuaternion(quat))
        }else{
          point.x+=f.half.x*dx*.87
          point.z+=f.half.z*dz*.87
          point.y-=f.half.y+.035
        }
        const waterY=surface.get(index(point.x,point.z))
        if(waterY!==undefined&&point.y<waterY){
          if(solid||y+f.half.y<=waterY)continue
          point.y=waterY+.008
        }
        const size=jitter(s+1.77)
        const reach=solid?1.19+.8*size:.68+1.48*size*size
        const h=reach*(1+.15*Math.sin(7*time+s))*power*lift
        const sweep=k*(.91+.24*jitter(s+4))
        tilt.setRGB(sweep*a,sweep*b,0)
        const width=(solid?.3:.32)+.22*jitter(s+2.3)
        sprite(Kind.Flame,tilt,width*power,h,solid?.6:1,s,.88)
        if(!quiet&&!low&&i<2&&cells<250){
          const age=(time*(.71+.37*jitter(s))+jitter(s+.7))%1
          point.x+=a*.21*age+.13*Math.sin(age*7+s)
          point.z+=b*.21*age
          point.y+=h*(.75+.94*age)
          sprite(Kind.Ember,gold,.017,.054,age,s,.93*(1-age))
        }
      }
      if(lit++<(low?20:48)){
        point.set(x,Math.max(y,surface.get(index(x,z))??y)+.48,z)
        light.pool(point,torch,power*2,.29)
        // No star sprites on a uniform grid: only the ground receives glow.
      }
    }
    for(const f of field.members)if(!f.broken)flame(f)
    for(const f of field.cover)flame(f)
    // Sample the actual plume in world space. A depleted column has no
    // decorative emitter to keep producing smoke after extinction.
    const clouds:{p:AirColumn;s:AirSlice;amount:number}[]=[]
    for(const p of field.air)for(const s of p.layers??[]){
      const depth=openDepth(s.band,p.waterM)
      if(!depth)continue
      if(s.gasBurnW){
        const size=Math.min(1.5,Math.cbrt(s.gasBurnW/900000))
        const seed=p.x*3.6+p.z*6.2+s.band
        const h=openMid(s.band,p.waterM)
        point.set(p.x,p.ground+Math.max(p.waterM??0,h-.4*size),p.z)
        tilt.setRGB(s.vx*.07,s.vz*.07,0)
        sprite(Kind.Flame,tilt,.78*size,size*(1.18+.12*s.vy),0,seed,.78)
        if(lit++<(low?20:48))light.pool(point,torch,2.5*size,.5)
      }
      const amount=(s.smokeKg+Math.min(.05,s.mistKg)*.2)/depth
      if(amount>.000027)clouds.push({p,s,amount})
    }
    if(clouds.length>capacity-mesh.count)clouds.sort((a,b)=>b.amount-a.amount)
    for(const {p,s} of clouds){
      if(mesh.count===capacity)break
      const b=s.band,seed=p.x*41+p.z*7.32+b*11.29
      const d=openDepth(b,p.waterM),h=openMid(b,p.waterM),t=time*.81+seed
      const k=.14/Math.max(1,Math.hypot(s.vx,s.vy,s.vz)*.53)
      const x=p.x+.21*Math.sin(seed)+k*s.vx,z=p.z+.21*Math.cos(seed*.73)+k*s.vz
      const floor=p.ground+(p.waterM??0)
      const y=Math.max(floor+.03,p.ground+h+.15*d*Math.sin(t)+k*s.vy)
      const size=.82+.31*jitter(seed+8.44)
      if(s.smokeKg>.000003){
        point.set(x,y,z)
        sprite(Kind.Haze,ash,size,size*(1+.28*d),h/12,seed,.73*(1-Math.exp(-473*s.smokeKg/d)))
      }
      if(s.mistKg>.0001){
        point.set(x-.13*Math.sin(seed),Math.max(floor+.02,y-.14),z+.15)
        sprite(Kind.Smoke,vapor,size*.94,size*1.37,.61,seed+3,.8*(1-Math.exp(-100*s.mistKg/d)))
      }
    }
    // Swirling pollen shows both lift and downward flow. Use the
    // measured velocity at that height, not the ground-level gust.
    if(!quiet)for(const c of field.air)for(const s of c.layers??[]){
      if(mesh.count===capacity)break
      const speed=Math.hypot(s.vx,s.vy,s.vz)
      if(speed<.66||Math.abs(s.vy)+Math.abs(c.gustX)+Math.abs(c.gustZ)<.52)continue
      const seed=c.x*3.88+c.z*35.61+s.band*7.14
      for(let i=0;i<(low||s.band?1:2);i++){
        const t=(time*Math.min(4,.86+.37*speed)+jitter(i+seed))%1
        const dt=(t-.5)*Math.min(.56,1.73/speed)
        const y=openMid(s.band,c.waterM)+(jitter(seed*8+i)-.5)*.61+dt*(s.vy-.27)
        point.set(c.x+dt*s.vx,c.ground+Math.max((c.waterM??0)+.04,y),c.z+dt*s.vz)
        sprite(Kind.Ash,chaff,.042,.024,t,seed,.9*Math.sin(t*Math.PI)*Math.min(1,speed/3))
      }
    }
    if(mesh.count){
      behavior.clearUpdateRanges()
      behavior.addUpdateRange(0,mesh.count*4)
      behavior.needsUpdate=true
    }
    commit(mesh)
  }
  return {tick(f:WorldFrame){latest=f},upload,reset,dispose(){
    reset()
    water.dispose()
    mesh.removeFromParent()
    mesh.material.dispose()
    mesh.dispose()
    quad.dispose()
  }}
}
