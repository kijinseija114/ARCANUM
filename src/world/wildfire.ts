import { PROPERTIES, WATER_LATENT_VAPOR_J_KG, type MatterStats } from '../contracts/materials'
import { coverKey, type EarthFrame, type Cover, type CoverFrame, type Member, type MemberSpec, type OutdoorSpec } from '../contracts/outdoors'
import { vec3, type Vec3 } from '../contracts/values'
import type { OutdoorGrid } from './outdoor-grid'
import type {Crossing} from './frontier'
import {X,Z,rotate} from '../contracts/edge'
import type { OutdoorAir } from './outdoor-air'
import { ventSteam, type Overland } from './overland'
import { PER_OXYGEN_KG } from './smoke'
import { liquidHeat } from './water-heat'
import { Embers } from './embers'
import {flameK,radiationReach,sources,viewFactor} from './heat-view'
import { boundedExchange } from './enthalpy'

const WOOD=PROPERTIES.Wood.fuel
const SPOT_AREA=.025
const WATER=liquidHeat(1,20), STEAM=4180*80+WATER_LATENT_VAPOR_J_KG
// Effective exposed dry fuel, moisture ratio, heated skin mass, ignition
// and oxidation rate (kg/s). The massive load-bearing core is separate.
const stock={
  awning:[2.75,.011,.29,241,.34],
  masonry:[0,0,29,Infinity,0],
  wheat:[.44,.039,.29,265,.066],
  grass:[.28,.075,.18,259,.061],
  brush:[.83,.084,.42,283,.106],
  trunk:[12,.004,.61,310,.38],
  crown:[4.4,.028,.44,278,.54],
  rail:[3.5,.016,.52,300,.24],
  straw:[5.2,.007,.31,250,.27],
  wall:[16,.002,.69,310,.57],
  roof:[14,.003,.62,290,.6],
  post:[3.1,.014,.48,300,.24],
} as const

export class FuelElement {
  readonly key:string
  readonly kind:Member|Cover
  center:Vec3
  half:Vec3
  yaw:number
  index:number
  readonly initialKg:number
  readonly equilibriumKg:number
  readonly capacity:number
  readonly ignition:number
  readonly rate:number
  fuelKg:number
  heat=0 // sensible, relative to 20 °C
  moistureKg:number
  watts=0
  exposed=1
  absent=false
  pose?:{half:Vec3;rotation:{x:number;y:number;z:number;w:number}}
  incoming=0
  /** A concentrated share of heat, never an extra energy reservoir. */
  pilotJ=0
  ashJ=0
  lofted=0
  constructor(g:OutdoorGrid,spec:Omit<MemberSpec,'kind'>&{kind:Cover|Member},scale=1,waterRatio?:number){
    this.kind=spec.kind
    this.key=spec.key
    this.center=spec.center
    this.half=spec.half
    this.yaw=spec.yaw
    this.index=g.at(this.center.x,this.center.z)
    const [kg,moisture,skin,ignition,rate]=stock[spec.kind]
    this.initialKg=this.fuelKg=scale*kg
    this.capacity=scale*skin*(spec.kind==='masonry'?PROPERTIES.Rock.cp:PROPERTIES.Wood.cp)
    this.equilibriumKg=this.moistureKg=(waterRatio??moisture)*this.initialKg
    this.ignition=ignition
    this.rate=rate*scale
  }
  get fuelFraction(){return this.initialKg?this.fuelKg/this.initialKg:1}
  get spent(){return this.initialKg>0&&!this.fuelKg}
  get temperatureC(){return 20+this.heat/(this.capacity+4180*this.moistureKg)}
  // Equilibrium temperature after an enthalpy increment. The liquid in
  // the skin evaporates on the 100 °C plateau before dry heating resumes.
  temperatureAfter(deltaJ:number){
    const heat=this.heat+deltaJ,water=this.moistureKg,capacity=this.capacity+4180*water
    if(heat<=80*capacity)return 20+heat/capacity
    return Math.max(100,20+(heat-water*STEAM)/this.capacity)
  }
  get thermalJ(){return this.heat+this.ashJ+WATER*this.moistureKg}
  get patch(){return this.key[0]==='@'}
  get grounded(){return this.kind!=='roof'&&this.kind!=='crown'}
  private ports:number[]=[]
  private anchored?:Vec3
  /** Four exposed sides, about one sample per metre. Cache until a
   * detached member moves. Patches already fill one ground cell. */
  surfaces(g:OutdoorGrid){
    if(this.anchored===this.center)return this.ports
    this.anchored=this.center
    this.ports.length=0
    if(this.patch)this.ports.push(this.index)
    else{
      const c=Math.cos(this.yaw),s=Math.sin(this.yaw)
      const sample=(x:number,z:number)=>{
        const i=g.at(this.center.x+c*x+s*z,this.center.z-s*x+c*z)
        if(i>=0&&!this.ports.includes(i))this.ports.push(i)
      }
      for(const sign of [-1,1]){
        const {x,z}=this.half,n=Math.ceil(2*x),k=Math.ceil(2*z)
        for(let a=0;a<n;a++)sample(x*((2*a+1)/n-1),sign*(z+.56))
        for(let a=0;a<k;a++)sample(sign*(x+.56),z*((2*a+1)/k-1))
      }
      if(!this.ports.length)this.ports.push(this.index)
    }
    return this.ports
  }
  private cached?:CoverFrame
  coverFrame(){
    const last=this.cached
    if(last&&last.fuelKg===this.fuelKg&&last.temperatureC===this.temperatureC&&
      last.moistureKg===this.moistureKg&&last.watts===this.watts)return last
    // Untilled roots are fixed. Share only immutable data
    // between successive frames, never the living fuel itself.
    const value=Object.freeze({key:this.key,kind:this.kind as Cover,temperatureC:this.temperatureC,exposed:this.exposed,
      center:last?.center??Object.freeze({...this.center}),half:last?.half??Object.freeze({...this.half}),
      fuelKg:this.fuelKg,fuelFraction:this.fuelFraction,moistureKg:this.moistureKg,watts:this.watts})
    this.cached=value
    return value
  }
  till(y:number,turned:number){
    if(!this.patch||!turned)return
    this.center=vec3(this.center.x,y+this.half.y,this.center.z)
    // Buried stalks are still present in the dry-mass inventory. Only
    // their exposed portion can intercept radiation or contact oxygen.
    this.exposed=Math.max(0,1-turned/.135)**1.6
    this.cached=undefined
  }
  snapshot(){
    const {key,center,half,temperatureC,fuelKg,fuelFraction,moistureKg,watts}=this
    return {key,center:{...center},half:{...half},temperatureC,fuelKg,fuelFraction,moistureKg,watts}
  }
  distance(p:Vec3){
    const dx=p.x-this.center.x,dy=p.y-this.center.y,dz=p.z-this.center.z
    if(this.pose){
      // Transform into the actual body, including pitch and roll. The
      // conservative plan-view footprint is only the broad phase here.
      const {half:h,rotation:{x,y,z,w}}=this.pose
      const a=2*(y*dz-z*dy),b=2*(z*dx-x*dz),c=2*(x*dy-y*dx)
      return Math.hypot(Math.max(0,Math.abs(dx-w*a+y*c-z*b)-h.x),
        Math.max(0,Math.abs(dy-w*b+z*a-x*c)-h.y),Math.max(0,Math.abs(dz-w*c+x*b-y*a)-h.z))
    }
    const c=Math.cos(this.yaw),s=Math.sin(this.yaw)
    return Math.hypot(Math.max(0,Math.abs(dx*c-dz*s)-this.half.x),
      Math.max(0,Math.abs(dy)-this.half.y),Math.max(0,Math.abs(dx*s+dz*c)-this.half.z))
  }
}

export class Wildfire {
  readonly cover:FuelElement[]=[]
  readonly members:FuelElement[]=[]
  readonly all:FuelElement[]=[]
  readonly embers:Embers
  private readonly patches:(FuelElement|undefined)[]
  private readonly near=new Map<FuelElement,FuelElement[]>()
  private readonly links:{other:FuelElement;factor:number}[]=[]
  private readonly distant:{dest:Crossing;factor:number}[]=[]
  burning=false
  dryBurnedKg=0
  vaporKg=0
  precipitationKg=0
  constructor(private readonly g:OutdoorGrid,spec:OutdoorSpec,
    private readonly air:OutdoorAir,private readonly water:Overland){
    this.embers=new Embers(g,air,water)
    this.patches=new Array(g.count)
    water.vegetation=this.patches
    for(const b of spec.beds??[]){
      const h=b.height??(b.kind==='wheat'?.96:b.kind==='brush'?1.12:.48)
      for(let z=Math.floor(b.z0);z<b.z1;z++) for(let x=Math.floor(b.x0);x<b.x1;x++){
        const i=g.at(x,z)
        const l=Math.max(x,b.x0),r=Math.min(x+1,b.x1),back=Math.max(z,b.z0),front=Math.min(z+1,b.z1)
        const f=new FuelElement(g,{kind:b.kind,key:coverKey(x,z),yaw:0,
          center:vec3((l+r)/2,g.ground((l+r)/2,(back+front)/2)+h/2,(back+front)/2),half:vec3((r-l)/2,h/2,(front-back)/2)},
          (r-l)*(front-back),b.waterRatio)
        this.patches[i]=f
        if(Math.max(Math.abs(g.x[i]),Math.abs(g.z[i]))>=g.radius-1)g.frontier.plant(i,()=>f.coverFrame())
        this.cover.push(f)
      }
    }
    for(const a of this.cover){
      const row:FuelElement[]=[]
      for(let z=-2;z<=2;z++) for(let x=-2;x<=2;x++){
        const b=this.patches[g.at(g.x[a.index]+x,g.z[a.index]+z)]
        if(b&&b!==a)row.push(b)
      }
      this.near.set(a,row)
    }
    for(const member of spec.members??[]) this.members.push(new FuelElement(g,member))
    this.all.push(...this.cover,...this.members)
  }
  regrade(earth:EarthFrame){
    for(const f of this.cover)f.till(this.g.ground(f.center.x,f.center.z),earth.disturbed[f.index])
  }
  at(p:Vec3){
    const patch=this.patches[this.g.at(p.x,p.z)]
    const solid=this.members.find(f=>!f.absent&&Math.abs(f.center.x-p.x)<f.half.x+f.half.z+.04&&
      Math.abs(f.center.z-p.z)<f.half.x+f.half.z+.04&&f.distance(p)<.04)
    if(solid)return solid
    if(patch&&patch.exposed>0&&patch.distance(p)<.04)return patch
  }
  /** Nearby fuel hit by radiation or a low flame. Visit only nearby
   * planting cells and the finite set of moving members. */
  nearby(p:Vec3,r:number,visit:(f:FuelElement,d:number)=>void){
    const test=(f:FuelElement)=>{
      if(f.spent||f.absent||!f.exposed||Math.abs(p.x-f.center.x)>f.half.x+f.half.z+r||
        Math.abs(p.z-f.center.z)>f.half.x+f.half.z+r)return
      const d=f.distance(p)
      if(d<r&&!this.g.geometry.blocked(p,f.center,true))visit(f,d)
    }
    for(let z=Math.floor(p.z-r);z<=p.z+r;z++)for(let x=Math.floor(p.x-r);x<=p.x+r;x++){
      const f=this.patches[this.g.at(x,z)]
      if(f)test(f)
    }
    for(const f of this.members)test(f)
  }
  private steam=(i:number,kg:number,m:MatterStats,work:number)=>this.air.spray(i,this.water.depth(i),kg,m,work)
  private dry(f:FuelElement,m:MatterStats){
    if(f.moistureKg<=0) return
    const excess=f.heat-80*(f.capacity+4180*f.moistureKg)
    if(excess<=0) return
    const vapor=Math.min(f.moistureKg,excess/WATER_LATENT_VAPOR_J_KG)
    f.moistureKg-=vapor
    f.heat-=vapor*STEAM
    ventSteam(m,vapor)
    this.air.steam(f.index,f.center.y-this.g.bed[f.index],vapor,m)
    this.vaporKg+=vapor
  }
  // Positive transfer enters the land. Both endpoints may be on latent
  // plateaux. Quoting only samples them, never evaporates bound water.
  conduct(f:FuelElement,limit:number,other:(deltaJ:number)=>number,m?:MatterStats){
    const delta=other(0)-f.temperatureAfter(0)
    if(Math.abs(delta)<1e-7)return 0
    const sign=Math.sign(delta)
    const room=sign>0?3400*f.capacity-f.heat:f.heat
    const moved=sign*boundedExchange(Math.max(0,Math.min(room,limit)),q=>
      sign*(other(-sign*q)-f.temperatureAfter(sign*q))>=0)
    if(m&&moved){
      f.heat+=moved
      this.dry(f,m)
      f.pilotJ=Math.min(f.heat,f.pilotJ)
      m.transferJ+=Math.abs(moved)
    }
    return moved
  }
  // A single conservative link between two independent skins. Only
  // one of them can boil during this transfer. Check both for the two
  // possible orientations, including a pending heat pulse at either end.
  connect(a:FuelElement,b:FuelElement,limit:number,m?:MatterStats){
    const available=a.temperatureAfter(0)>b.temperatureAfter(0)?a.heat:3400*a.capacity-a.heat
    const moved=this.conduct(b,Math.min(limit,available),q=>a.temperatureAfter(q),m)
    if(m&&moved){
      a.heat-=moved
      this.dry(a,m)
      a.pilotJ=Math.min(a.pilotJ,a.heat)
    }
    return moved
  }

  /** Localised contact (hot ejecta or a particle impact) first pays to
   * boil the water in the exposed spot. Diffuse heating uses the entire
   * skin. Once a pilot exists its growth draws on the same dry stock. */
  spot(f:FuelElement,available:number,m:MatterStats){
    if(f.spent||available<=0)return 0
    const q=Math.min(available,Math.max(0,3400*f.capacity-f.heat))
    if(!q)return 0
    const area=SPOT_AREA
    const water=area*f.moistureKg
    const required=water*STEAM+area*f.capacity*(f.ignition-20)
    if(q>=required&&!f.watts&&!f.pilotJ){
      f.moistureKg-=water
      this.vaporKg+=water
      ventSteam(m,water)
      this.air.steam(f.index,f.center.y-this.g.bed[f.index],water,m)
      f.pilotJ=q-water*STEAM
      f.heat+=f.pilotJ
    }else f.heat+=q
    return q
  }

  radiation(i:number,q:number,m:MatterStats){
    const f=this.patches[i]
    if(!f||!f.exposed||f.spent||f.absent)m.ambientJ+=q
    else this.irradiate(f,q,m)
  }

  // Passive radiation cannot heat a surface beyond the flame. Boiling
  // water in the skin consumes its own share before the dry limit.
  private irradiate(f:FuelElement,q:number,m:MatterStats){
    if(f.patch&&this.water.kg[f.index]){
      const top=f.center.y+f.half.y*(f.exposed*(.15+1.85*f.fuelFraction)-1)
      const cover=this.water.stage(f.index)-top
      // The submerged fuel receives only the radiation transmitted
      // through its overlying water. The rest warms that same column.
      if(cover>0)q-=this.water.absorb(f.index,q*-Math.expm1(-8*cover),m,this.steam)
    }
    const room=(flameK-293.15)*f.capacity+STEAM*f.moistureKg-f.heat
    const received=Math.max(0,Math.min(q,room))
    f.heat+=received
    m.ambientJ+=q-received
    this.dry(f,m)
  }

  // Weight each receiving surface by distance, exposed area, buoyancy
  // and flame tilt. Missing neighbours lose their share to the far field.
  private spread(f:FuelElement,q:number,u:number,w:number,m:MatterStats){
    const speed=Math.hypot(u,w)
    // Bulk tilt follows the ratio of crossflow to a buoyant rise speed,
    // sqrt(g' H). Use a representative 1100 K flame in 293 K ambient
    // air; exposed fuel height, not frame rate, sets the length scale.
    const rise=f.patch?Math.sqrt(9.81*(1-293/flameK)*2*f.half.y):1.7
    const a=f.center,line=f.patch?undefined:sources(f)
    this.links.length=0
    this.distant.length=0
    let sum=0
    const intercept=(b:Pick<FuelElement,'half'>,span:number,alignment:number)=>{
      const height=2*b.half.y
      const view=height/Math.hypot(height,span)
      return (view+(1-view)*Math.max(0,alignment)**2)*(4*b.half.x*b.half.z)/Math.max(.55,span**2)
    }
    const tilt=(h:number,alignment:number)=>Math.max(.38,Math.min(1.5,1+.45*h))*
      Math.max(.09,1+1.42*alignment+2.15*Math.max(0,alignment)**2)
    const consider=(b:FuelElement)=>{
      if(f===b||b.spent||b.absent||!b.exposed) return
      const p=b.center,x=p.x-a.x,z=p.z-a.z,h=p.y-a.y
      if(!f.patch||!b.patch){
        // Conservative broad phase for tilted, fallen or standing solids.
        const reach=line&&!b.patch?radiationReach+f.half.x+f.half.z+b.half.x+b.half.z:
          3.02+Math.max(f.half.x+f.half.z,b.half.x+b.half.z)
        if(Math.abs(x)>reach||Math.abs(z)>reach||Math.abs(h)>1.85+f.half.y+b.half.y)return
      }
      const span=Math.hypot(x,z)
      const alignment=(u*x+w*z)/(Math.max(.01,span)*(rise+speed))
      let weight=0
      if(f.patch&&b.patch){
        const gap=Math.max(Math.abs(this.g.x[f.index]-this.g.x[b.index]),Math.abs(this.g.z[f.index]-this.g.z[b.index]))
        const reach=gap<=1?1:Math.max(0,alignment-.36)*.53
        if(!reach)return
        const middle=gap>1?this.g.at((a.x+p.x)/2,(a.z+p.z)/2):b.index
        if(middle<0)return
        const visibility=this.g.gap(f.index,middle)*this.g.gap(middle,b.index)
        // Only the angular height occupied by the neighbouring stand
        // intercepts the hot front. Short ground cover loses more heat
        // to the sky. A wind-tilted flame can reach down into the row.
        weight=visibility*reach*intercept(b,span,alignment)
      }else if(line&&!b.patch){
        weight=6*viewFactor(line,b,this.g.geometry)
      }else{
        const distance=Math.min(f.distance(p),b.distance(a))
        const vertical=Math.max(0,Math.abs(h)-b.half.y-f.half.y)
        const gap=Math.max(0,distance-Math.min(.81,Math.min(f.half.x+f.half.z,b.half.x+b.half.z)*.5))
        if(gap>2.2||vertical>1.85||this.g.geometry.blocked(a,p,true)) return
        weight=(1.4-.52*gap)/(1+gap**2+vertical**2)
      }
      if(weight<=0)return
      const factor=weight*b.exposed*tilt(h,alignment)
      this.links.push({other:b,factor})
      sum+=factor
    }
    if(f.patch) for(const b of this.near.get(f)!) consider(b)
    else {
      const r=3.1+Math.max(1,f.half.x+f.half.z)
      for(let z=Math.floor(a.z-r);z<=a.z+r;z++)for(let x=Math.floor(a.x-r);x<=a.x+r;x++){
        const b=this.patches[this.g.at(x,z)]
        if(b)consider(b)
      }
    }
    for(const b of this.members) consider(b)
    // A directly neighbouring stand across a shared face competes for
    // the same finite heat budget. No path through a wall or a bare row.
    const g=this.g,border=g.frontier,i=f.index
    if(f.patch&&border.connected&&Math.max(Math.abs(g.x[i]),Math.abs(g.z[i]))>=g.radius-1){
      for(const s of [0,1,2,3] as const){
        if(X[s]*g.x[i]+Z[s]*g.z[i]<g.radius-.51||!border.clear(i,s))continue
        const dest=border.facing(s,i)
        if(!dest||!dest.peer.clear(dest.index,dest.side))continue
        const {peer,index:j}=dest,b=peer.stand(j)
        if(!b||!b.exposed||b.fuelKg<=0)continue
        const [du,dv]=rotate(b.center.x-peer.grid.x[j],b.center.z-peer.grid.z[j],dest.side,s)
        const x=g.x[i]+X[s]+du-a.x,z=g.z[i]+Z[s]+dv-a.z
        const span=Math.hypot(x,z),h=b.center.y-a.y
        // A high cliff blocks line-of-sight between the crowns of two
        // stands. A flying ember or rising plume can still clear it.
        if(Math.abs(h)>f.half.y+b.half.y+.38)continue
        const alignment=(x*u+z*w)/(Math.max(.01,span)*(rise+speed))
        const factor=intercept(b,span,alignment)*b.exposed*tilt(h,alignment)
        if(factor>0){
          this.distant.push({dest,factor})
          sum+=factor
        }
      }
    }
    const unit=q/Math.max(6,sum)
    for(const {other,factor} of this.links) other.incoming+=unit*factor
    for(const {dest,factor} of this.distant)border.warm(dest,unit*factor)
    m.ambientJ+=Math.max(0,q-sum*unit)
  }

  arrive(ash:import('./frontier').Ash,m:MatterStats){this.embers.arrive(ash,m,this.deposit)}
  private deposit=(p:Vec3,q:number,m:MatterStats)=>{
    const f=this.at(p)
    if(!f||f.spent||f.absent||!f.exposed||f.watts)return 0
    const i=f.index
    if(f.patch){
      const top=f.center.y+f.half.y*(f.exposed*(.15+1.85*f.fuelFraction)-1)
      if(p.y>top)return 0
      const wet=Math.min(1,4*(this.water.kg[i]+this.water.soil[i]))
      const taken=wet>0?this.water.absorb(i,q*wet,m,this.steam):0
      return taken+this.spot(f,q-taken,m)
    }
    return this.spot(f,q,m)
  }

  private weather(f:FuelElement,dt:number,wet:number,snow:number,sky:number,speed:number,m:MatterStats){
    if(!f.fuelKg||f.absent||!f.exposed)return
    const area=4*f.half.x*f.half.z*f.exposed
    if(wet||snow){
      // Use the same 12 mm/h rain and 3 mm/h snow equivalents as bodies.
      // Model interception only. Uncaught precipitation remains outdoors.
      const flux=(12*wet+3*snow)/3600
      const kg=Math.max(0,Math.min(flux*area*sky*dt,.42*f.initialKg-f.moistureKg))
      if(!kg)return
      const ice=kg*(3*snow)/(12*wet+3*snow)
      const melt=Math.min(f.heat,ice*(PROPERTIES.Ice.latent+4180*20))
      f.heat-=melt
      f.moistureKg+=kg
      this.precipitationKg+=kg
      m.precipitationJ+=melt
      m.ambientJ+=melt-kg*WATER
    }else if(f.moistureKg>f.equilibriumKg&&f.temperatureC<100){
      // Evaporation to unsaturated air. The reference humidity is set
      // by the species and region. Wind thins the boundary layer. Only
      // boiling produces a visible puff. Slow evaporation is invisible.
      const t=Math.max(0,f.temperatureC-20)
      const latent=STEAM-4180*t
      const fromAir=area*dt*(.24+.76*sky)*(108+71*Math.sqrt(speed))
      const fromSkin=area*dt*(6+3*Math.sqrt(speed))*t
      const kg=Math.min(f.moistureKg-f.equilibriumKg,(fromAir+fromSkin)/latent)
      const cooling=Math.min(f.heat,kg*4180*t+Math.max(0,kg*latent-fromAir))
      f.moistureKg-=kg
      f.heat-=cooling
      this.vaporKg+=kg
      // The air supplies the balance of the exported vapor enthalpy.
      ventSteam(m,kg)
      m.ambientJ-=kg*STEAM-cooling
    }
  }

  advance(dt:number,wind:Vec3,rain:number,m:MatterStats,snow=0){
    const weather=Math.min(1,rain+snow)
    this.burning=false
    for(const f of this.all){
      if(f.ashJ){
        const lost=f.ashJ<.001?f.ashJ:f.ashJ*(1-Math.exp(-dt*(.51+weather*3.9)))
        f.ashJ-=lost
        m.ambientJ+=lost
      }
      if(!f.heat&&!weather&&!f.watts&&!f.pilotJ&&f.moistureKg<=f.equilibriumKg&&
        (!this.water.present||f.patch&&this.water.temperature(f.index)<=20))continue
      const ports=f.surfaces(this.g),y=f.center.y
      let u=0,w=0,o2=0,exposed=0,open=0
      const bottom=y-f.half.y
      const height=f.patch?f.half.y*f.exposed*(.15+1.85*f.fuelFraction):2*f.half.y
      let dry:number[]|undefined,heights:number[]|undefined
      for(let k=0;k<ports.length;k++){
        const i=ports[k]
        if(i>=0&&!this.g.canopy[i])exposed++
        // Keep soil burial distinct from temporary immersion. Only the
        // dry part of a face samples wind, draws oxygen and emits smoke.
        const depth=i>=0&&this.water.kg[i]?this.water.stage(i)-bottom:0
        let share=1,level=y
        if(depth>0){
          share=height>0?Math.max(0,1-depth/height):0
          level=bottom+.5*(height+depth)
          ;(dry??=[])[k]=share
          ;(heights??=[])[k]=level
        }
        if(!share)continue
        open+=share
        u+=share*(i<0?wind.x:this.air.windX(i,wind,level))
        w+=share*(i<0?wind.z:this.air.windZ(i,wind,level))
        o2+=share*this.air.oxygen(i,level)
      }
      if(open){u/=open;w/=open;o2/=open}
      if(weather||f.moistureKg>f.equilibriumKg)
        this.weather(f,dt,rain,snow,exposed/ports.length,Math.hypot(u,w),m)
      this.dry(f,m)
      // The flowing film can preheat the next stand as well as cooling
      // the first. Use the same phase-aware bound as a magical heat link.
      for(const i of ports)if(i>=0&&(bottom<=this.g.bed[i]+.25||
        this.water.kg[i]>0&&this.water.stage(i)>bottom)){
        const wet=Math.min(1,1.6*this.water.kg[i]+this.water.soil[i])
        if(!wet)continue
        const fraction=height>0?Math.max(0,Math.min(1,(this.water.stage(i)-bottom)/height)):0
        let conductance=5200*wet*(.55+.45*Math.sqrt(fraction))/ports.length
        // A particle heats a small dry spot. The wet edge around it
        // scales with the perimeter. Using the patch mean temperature
        // here lets the cold stalks insulate a hot spark from a wet film.
        // Reserve this share of the conductance and debit its heat once.
        if(f.pilotJ>0&&f.heat>0){
          const hot=Math.min(f.heat,f.pilotJ)
          const share=Math.min(1,Math.max(SPOT_AREA,hot/(f.capacity*(flameK-293.15))))
          const edge=Math.sqrt(share),skin=f.capacity*share
          const capacity=1/(1/skin+1/(4180*(this.water.kg[i]+this.water.soil[i])))
          const delta=20+hot/skin-this.water.temperature(i)
          if(delta>0){
            const limit=delta*capacity*-Math.expm1(-conductance*edge*dt/capacity)
            const moved=this.water.absorb(i,Math.min(hot,limit),m,this.steam)
            f.heat-=moved
            f.pilotJ=hot-moved
            m.contactJ+=moved
            conductance*=1-edge
          }
        }
        // Roots or a wet sole conduct through a smaller area than an
        // immersed stand. Integrate the two finite heat capacities over
        // the tick instead of equilibrating even a shallow splash at once.
        const bath=4180*(this.water.kg[i]+this.water.soil[i])
        if(!bath||!conductance)continue
        const delta=f.temperatureC-this.water.temperature(i)
        const shell=f.capacity+4180*f.moistureKg
        const capacity=shell*bath/(shell+bath)
        const max=Math.abs(delta)*capacity*-Math.expm1(-conductance*dt/capacity)
        const intoSkin=this.conduct(f,max,q=>this.water.temperature(i,q))
        const q=intoSkin>0?this.water.release(i,intoSkin):-this.water.absorb(i,-intoSkin,m,this.steam)
        f.heat+=q
        m.contactJ+=Math.abs(q)
      }
      const was=f.watts>0
      f.watts=0
      const threshold=was?208:f.ignition
      const bulk=f.temperatureC>=threshold
      f.pilotJ=Math.min(f.pilotJ,f.heat)
      // The hot area can only grow as fast as oxidation heats fresh
      // fuel. A film of water or a cold stroke drains the very same heat.
      const area=bulk?1:f.pilotJ>=SPOT_AREA*f.capacity*(threshold-20)?
        Math.min(1,Math.max(SPOT_AREA,f.pilotJ/(f.capacity*(threshold-20)+f.moistureKg*STEAM))):0
      if(bulk||!area)f.pilotJ=0
      if(f.fuelKg>0&&f.exposed>0&&area>0&&o2>.63){
        const ventilation=Math.min(1.65,.95+.09*Math.hypot(u,w))*Math.min(1,(o2-.63)/.21)
        const required=Math.min(f.fuelKg,dt*f.rate*ventilation*area*f.exposed*(open/ports.length))*WOOD
        let oxygen=0
        const need=required/PER_OXYGEN_KG
        const quota=need/open
        // Several surfaces can share one combustion front. If a face
        // draws from an oxygen-starved pocket, the remaining hot faces
        // may supply its shortfall, still debiting only real gas.
        let fed=0
        for(let k=0;k<ports.length;k++){
          const weight=dry?.[k]??1
          if(!weight)continue
          const take=quota*weight,share=this.air.oxidize(ports[k],take,heights?.[k]??y)
          oxygen+=share
          if(share>=take)fed+=weight
        }
        if(fed&&fed<open){
          const extra=(need-oxygen)/fed
          for(let k=0;k<ports.length;k++){
            const i=ports[k],weight=dry?.[k]??1,level=heights?.[k]??y
            if(weight&&this.air.oxygen(i,level)>0)
              oxygen+=this.air.oxidize(i,Math.min(extra*weight,Math.max(0,need-oxygen)),level)
          }
        }
        const q=oxygen>=need*(1-1e-12)?required:oxygen*PER_OXYGEN_KG
        f.fuelKg=q>=f.fuelKg*WOOD?0:Math.max(0,f.fuelKg-q/WOOD)
        this.dryBurnedKg+=q/WOOD
        f.watts=q/dt
        this.burning||=f.watts>0
        if(!was)m.ignitions++
        m.chemicalJ+=q
        m.oxygenUsedKg+=oxygen
        const soot=q/WOOD*(.022+.15*(1-o2))
        m.smokeProducedKg=(m.smokeProducedKg??0)+soot
        for(let k=0;k<ports.length;k++){
          const i=ports[k],weight=dry?.[k]??1
          if(weight)this.air.emit(i,soot*weight/open,0,f.watts*weight/open,i<0?0:(heights?.[k]??y)-this.g.bed[i])
        }
        const retained=Math.min(.115*q,Math.max(0,760*f.capacity-f.heat))
        f.heat+=retained
        if(f.pilotJ)f.pilotJ+=retained
        this.spread(f,q*.43,u,w,m)
        // Ash production is nonlinear in velocity. Evaluate the wind
        // on each exposed side before averaging the heat releases.
        let carried=0
        if(f.patch)carried=this.embers.release(f,q,u,w)
        else for(let k=0;k<ports.length;k++){
          const i=ports[k],weight=dry?.[k]??1,level=heights?.[k]??y
          if(i>=0&&weight)carried+=this.embers.release(f,q*weight/open,
            this.air.windX(i,wind,level),this.air.windZ(i,wind,level),i)
        }
        m.ambientJ+=q*.57-retained-carried
      }
      const cooling=f.heat*(1-Math.exp(-dt*(.089+.013*Math.hypot(u,w)+.00000019*(f.temperatureC-20)**2)))
      const loss=Math.abs(f.heat-cooling)<.001?f.heat:cooling
      if(f.pilotJ&&f.heat>0)f.pilotJ*=Math.max(0,1-loss/f.heat)*Math.exp(-.16*dt)
      f.heat-=loss
      m.ambientJ+=loss
    }
    this.embers.advance(dt,wind,weather,m,this.deposit)
    // A single explicit front step, independent of the planting order.
    for(const f of this.all) if(f.incoming){
      this.irradiate(f,f.incoming,m)
      f.incoming=0
    }
  }

  snapshot(){
    let thermalJ=0,chemicalJ=0
    for(const f of this.all){
      thermalJ+=f.thermalJ
      chemicalJ+=WOOD*f.fuelKg
    }
    const cover=this.cover.map(f=>f.coverFrame())
    const embers=this.embers.snapshot()
    for(const p of embers)thermalJ+=p.heatJ
    return {thermalJ,chemicalJ,cover,embers,precipitationKg:this.precipitationKg,dryBurnedKg:this.dryBurnedKg,vaporKg:this.vaporKg+this.water.evaporated}
  }
}
