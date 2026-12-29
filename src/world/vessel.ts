import RAPIER from '@dimforge/rapier3d-compat'
import { vec3, type Vec3 } from '../contracts/values'
import type { VesselFrame, WaterCell, WorldEffect } from '../contracts/world'
import { scalar, vector, type XYZ } from './guards'
import { minus, norm, plus, scale } from './dynamics'
import { liquidHeat } from './water-heat'
import type { Outflow } from './basin'
import { DT } from './arena'
import { PROPERTIES, type MatterStats } from '../contracts/materials'
import { ATM, type Atmosphere } from './atmosphere'
import { exposedPort } from './gas-port'
import { displacePlugs, HydraulicCircuit, partition } from './pockets'
import { AMBER } from './fuel'
import { Cargo as Cell, Pocket, rho, iceRatio, oilRatio, transport } from './cargo'
import type { Baffle } from './cavity'

/** Bottom up, rows +Z, characters +X. A dot is exterior, '#' a cavity.
 * Each of the six arrow characters opens just that boundary face. */
export interface VesselSpec {
  center: Vec3
  layers: readonly (readonly string[])[]
  baffles?:readonly Baffle[]
  dx: number
  dryKg: number
  waterKg: number
  temperatureC?: number
  /** Frozen part of waterKg at the fusion plateau. */
  iceKg?:number
  oilKg?:number
  oilTemperatureC?:number
  lid?:number
  reliefPa?:number
  velocity?: Vec3
  angularVelocity?: Vec3
  rotation?: VesselFrame['rotation']
}

const dirs=[vec3(-1,0,0),vec3(1,0,0),vec3(0,-1,0),vec3(0,1,0),vec3(0,0,-1),vec3(0,0,1)]
const ports='<>v^fb'
const faceKey=(x:number,y:number,z:number,a:number)=>a+3*(x+32*(y+32*z))
const dot=(a:XYZ,b:XYZ)=>a.x*b.x+a.y*b.y+a.z*b.z
const cross=(a:XYZ,b:XYZ)=>vec3(a.y*b.z-a.z*b.y,a.z*b.x-a.x*b.z,a.x*b.y-a.y*b.x)
const origin=vec3(0,0,0)
const unit={x:0,y:0,z:0,w:1}
function rotate(q:RAPIER.Rotation,p:XYZ,inverse=false) {
  const t=scale(cross(q,p),2)
  return plus(plus(p,scale(t,inverse?-q.w:q.w)),cross(q,t))
}
function interior(s:VesselSpec,x:number,y:number,z:number) {
  const ch=s.layers[y]?.[z]?.[x]
  return !!ch && ch!=='.'
}
export function copyVessels(specs:readonly VesselSpec[]=[]): VesselSpec[] {
  if(specs.length>6) throw new Error('动态容器过多')
  let total=0
  return specs.map(s=>{
    const dx=scalar(s.dx,'内腔格距',.025,.35)
    const nx=s.layers[0]?.[0]?.length, nz=s.layers[0]?.length, ny=s.layers.length
    if(!nx || !nz || Math.max(nx,nz,ny)>24) throw new Error('内腔网格尺寸无效')
    let count=0, walls=0
    for(let y=0;y<ny;y++) {
      if(s.layers[y].length!==nz) throw new Error('各层行数必须一致')
      for(let z=0;z<nz;z++) {
        const row=s.layers[y][z]
        if(row.length!==nx || !/^[.#<>v^fb]+$/.test(row)) throw new Error('内腔行无效')
        for(let x=0;x<nx;x++) if(row[x]!=='.') {
          count++
          const open=ports.indexOf(row[x])
          for(const [j,d] of dirs.entries()) {
            const other=interior(s,x+d.x,y+d.y,z+d.z)
            if(j===open && other) throw new Error('开孔必须指向内腔外部')
            if(!other && j!==open) walls++
          }
        }
      }
    }
    const faces=new Set<number>()
    const baffles=s.baffles?.map(({x,y,z,axis})=>{
      const key=faceKey(x,y,z,axis)
      if(![x,y,z,axis].every(Number.isSafeInteger) || axis<0 || axis>2 || faces.has(key))
        throw new Error('内隔板坐标或方向无效')
      const d=dirs[2*axis+1]
      if(!interior(s,x,y,z) || !interior(s,x+d.x,y+d.y,z+d.z)) throw new Error('内隔板必须在相邻腔格之间')
      faces.add(key)
      walls++
      return {x,y,z,axis}
    })
    total+=count
    if(!count || !walls || total>2048 || walls>1200) throw new Error('内腔为空或过于复杂')
    const r=s.rotation??unit, n=Math.hypot(r.x,r.y,r.z,r.w)
    if(!Number.isFinite(n)||n<1e-6) throw new Error('无效容器旋转')
    const waterKg=scalar(s.waterKg,'装水量',0,count*rho*dx**3+1e-10)
    const iceKg=scalar(s.iceKg??0,'冰量',0,waterKg)
    const oilKg=scalar(s.oilKg??0,'装油量',0,count*AMBER.density*dx**3+1e-10)
    if(waterKg+iceKg*(1/iceRatio-1)+oilKg/oilRatio>count*rho*dx**3+1e-10)
      throw new Error('油、水和冰的总体积超过内腔容量')
    if(iceKg && s.temperatureC) throw new Error('初始冰水混合物应为 0 ℃')
    return {center:vector(s.center,40),layers:s.layers.map(rows=>rows.slice()),dx,baffles,
      dryKg:scalar(s.dryKg,'空重',.05,5000),waterKg,iceKg,oilKg,
      oilTemperatureC:scalar(s.oilTemperatureC??20,'油温',-40,400),lid:scalar(s.lid??1,'开盖比例',0,1),
      reliefPa:s.reliefPa===undefined ? undefined : scalar(s.reliefPa,'开盖压差',1,1e7),
      temperatureC:scalar(s.temperatureC??(iceKg?0:20),'水温',0,100),velocity:vector(s.velocity??origin,25),
      angularVelocity:vector(s.angularVelocity??origin,15),rotation:{x:r.x/n,y:r.y/n,z:r.z/n,w:r.w/n}}
  })
}

type ReleaseOil=(p:Vec3,u:Vec3,kg:number,heat:number,burning:boolean)=>boolean
interface Opening {
  c:Cell; dir:Vec3; center:Vec3
  kg:number; energy:number; momentum:Vec3; at:Vec3; age:number
  exterior?:ReturnType<typeof exposedPort>
}

const g=vec3(0,-9.81,0)

// In the moving frame, every voxel stores liquid and enthalpy. Only
// face neighbours exchange either quantity. Partial cells expose a free
// surface, full cells transmit head to submerged side ports.
export class Vessel {
  private readonly body:RAPIER.RigidBody
  private readonly cells:Cell[]=[]
  private readonly walls:VesselFrame['walls'][number][]=[]
  private readonly edges:{a:Cell;b:Cell;u:number;oilU:number}[]=[]
  private readonly holes:Opening[]=[]
  private readonly pockets:Pocket[]=[]
  private readonly circuits:HydraulicCircuit[]
  private lid=0
  private relief=false
  private spilledOil=0
  private escapedOilHeat=0
  private burnedOil=0
  private escapedVapour=0
  private lastV:XYZ
  private spilled=0
  private escapedHeat=0
  private captured=0
  private readonly cap:number
  private readonly half:Vec3
  private cargoKg=0
  private wetCenter=origin
  private up=vec3(0,1,0)
  private turn=0
  constructor(private readonly spec:VesselSpec,world:RAPIER.World) {
    const {center,dx,dryKg,layers,velocity,angularVelocity,rotation}=spec
    this.cap=rho*dx**3
    this.lastV=velocity??origin
    this.body=world.createRigidBody(RAPIER.RigidBodyDesc.dynamic().setTranslation(center.x,center.y,center.z)
      .setRotation(rotation??unit).setLinvel(this.lastV.x,this.lastV.y,this.lastV.z)
      .setAngvel(angularVelocity??origin).setCcdEnabled(true).setAngularDamping(.1))
    const nx=layers[0][0].length,nz=layers[0].length,ny=layers.length
    this.half=scale(vec3(nx,ny,nz),dx/2)
    const map=new Map<number,Cell>()
    const baffles=new Set(spec.baffles?.map(({x,y,z,axis})=>faceKey(x,y,z,axis)))
    const id=(x:number,y:number,z:number)=>x+32*(z+32*y)
    // Assemble compound shell and link each internal face once.
    for(let y=0;y<ny;y++) for(let z=0;z<nz;z++) for(let x=0;x<nx;x++) {
      if(!interior(spec,x,y,z)) continue
      const p=minus(scale(vec3(x+.5,y+.5,z+.5),dx),this.half)
      const cell=new Cell(p,dx)
      map.set(id(x,y,z),cell)
      this.cells.push(cell)
      for(const [j,d] of dirs.entries()) {
        const a=x+d.x,b=y+d.y,c=z+d.z
        if(interior(spec,a,b,c)) {
          const other=map.get(id(a,b,c))
          if(other && baffles.has(faceKey(a,b,c,j>>1))) {
            const half=scale(vec3(d.x ? .033 : .5,d.y ? .033 : .5,d.z ? .033 : .5),dx)
            this.walls.push({center:plus(p,scale(d,dx*.5)),half})
            continue
          }
          if(other) {
            cell.neighbors.push(other)
            other.neighbors.push(cell)
            this.edges.push({a:other,b:cell,u:0,oilU:0})
          }
        } else if(ports[j]===layers[y][z][x]) {
          this.holes.push({c:cell,dir:d,center:plus(p,scale(d,dx*.5)),
            kg:0,energy:0,at:origin,momentum:origin,age:0})
        } else {
          const half=scale(vec3(d.x ? .055 : .5,d.y ? .055 : .5,d.z ? .055 : .5),dx)
          this.walls.push({center:plus(p,scale(d,dx*.555)),half})
        }
      }
    }
    for(const {center:p,half:h} of this.walls) {
      world.createCollider(RAPIER.ColliderDesc.cuboid(h.x,h.y,h.z)
        .setTranslation(p.x,p.y,p.z).setMass(dryKg/this.walls.length).setFriction(.65),this.body)
    }
    const up=rotate(this.body.rotation(),vec3(0,1,0),true)
    this.circuits=HydraulicCircuit.build(this.cells)
    this.lid=this.holes.length?(spec.lid??1):0
    this.up=up
    this.fill(spec.waterKg,up)
    this.inertia()
  }

  // Find an initial horizontal cut plane to within floating point roundoff.
  private fill(kg:number,up:Vec3) {
    const {dx,iceKg=0,oilKg=0,oilTemperatureC=20}=this.spec
    const water=kg+iceKg*(1/iceRatio-1)
    const height=dx*Math.max(Math.abs(up.x),Math.abs(up.y),Math.abs(up.z))
    const fill=(c:Cell,h:number)=>Math.max(0,Math.min(1,(h-c.base)/height))*this.cap
    for(const c of this.cells) c.base=dot(c.p,up)-height*.5
    const plane=(volume:number)=>{
      let lo=-norm(this.half)-dx, hi=-lo
      for(let i=0;i<58;i++) {
        const h=(lo+hi)*.5
        if(this.cells.reduce((s,c)=>s+fill(c,h),0)<volume) lo=h
        else hi=h
      }
      return hi
    }
    const lower=plane(water),upper=oilKg ? plane(water+oilKg/oilRatio) : lower
    for(const c of this.cells) {
      const level=kg ? fill(c,lower) : 0
      c.kg=kg ? level*(kg/water) : 0
      c.heatJ=liquidHeat(c.kg,this.spec.temperatureC??20)-(kg?c.kg*iceKg/kg*PROPERTIES.Ice.latent:0)
      c.oil.kg=oilKg ? Math.max(0,fill(c,upper)-level)*oilRatio : 0
      c.oil.energy=c.oil.kg*AMBER.cp*(oilTemperatureC-20)
    }
    partition(this.cells,this.pockets)
    for(const {c,dir} of this.holes) {
      const {wet,area}=this.aperture(c,dir)
      if((1-wet)*area>1e-12)c.pocket.openings++
    }
  }

  private inertia() {
    let m=0, p=origin
    for(const c of this.cells) {m+=c.mass; p=plus(p,scale(c.p,c.mass))}
    p=m?scale(p,1/m):origin
    let x=0,y=0,z=0
    for(const c of this.cells) {
      x+=c.mass*(c.p.x-p.x)**2
      y+=c.mass*(c.p.y-p.y)**2
      z+=c.mass*(c.p.z-p.z)**2
    }
    const k=m*this.spec.dx**2/6
    if(m===this.cargoKg && norm(minus(p,this.wetCenter))<1e-8 && this.turn>0) return
    this.cargoKg=m
    this.wetCenter=p
    this.body.setAdditionalMassProperties(m,p,vec3(y+z+k,x+z+k,x+y+k),unit,false)
    this.body.recomputeMassPropertiesFromColliders()
  }

  cellAt(point:Vec3) {
    const p=rotate(this.body.rotation(),minus(point,this.body.translation()),true)
    let d=this.spec.dx*.62, best:Cell|undefined
    for(const c of this.cells) {
      const distance=Math.max(Math.abs(p.x-c.p.x),Math.abs(p.y-c.p.y),Math.abs(p.z-c.p.z))
      if(distance<=d) {d=distance;best=c}
    }
    return best
  }
  contains(point:Vec3){return !!this.cellAt(point)}
  get kg(){return this.cells.reduce((s,c)=>s+c.kg,0)}
  get oilKg(){return this.cells.reduce((s,c)=>s+c.oil.kg,0)}
  get iceKg(){return this.cells.reduce((s,c)=>s+c.ice,0)}
  setLid(open:number) {
    if(!this.holes.length) throw new Error('封闭内腔没有开孔')
    this.lid=scalar(open,'开盖比例',0,1)
    this.relief=false
  }
  get opening(){return this.lid}
  get pocketCount(){return this.pockets.length}
  get rigidEnergyJ(){
    const r=this.body,vel=r.linvel()
    const local=rotate(r.rotation(),r.angvel(),true)
    const w=rotate(r.principalInertiaLocalFrame(),local,true)
    const I=r.principalInertia()
    return r.mass()*(9.81*r.worldCom().y+.5*dot(vel,vel))+.5*(I.x*w.x*w.x+I.y*w.y*w.y+I.z*w.z*w.z)
  }
  get spill(){return this.spilled}
  private angularResponse(j:Vec3) {
    const a=this.body.effectiveWorldInvInertia()
    return vec3(a.m11*j.x+a.m12*j.y+a.m13*j.z,a.m12*j.x+a.m22*j.y+a.m23*j.z,a.m13*j.x+a.m23*j.y+a.m33*j.z)
  }

  // A swipe requests angular speed. Inertia changes as the vessel turns,
  // fills and drains. Quote only a feasible impulse, leaving the hard VM
  // limits below in force even for handwritten spells.
  planTip(axis:Vec3, strength:number) {
    const n=norm(axis)
    if(n<1e-7) return
    const u=scale(axis,1/n),v=this.angularResponse(u),w=this.body.angvel()
    if(norm(w)>=18 || norm(v)<1e-8) return
    let lo=0,hi=Math.min(24.99,(4+12*strength)/norm(v))
    for(let i=0;i<22;i++) {
      const j=(lo+hi)/2
      const work=j*dot(u,w)+.5*j*j*dot(u,v)
      if(work<63.99 && norm(plus(w,scale(v,j)))<17.999) lo=j
      else hi=j
    }
    return lo>1e-7?scale(u,lo):undefined
  }

  // Exact incremental rigid rotation energy J·ω + J·I⁻¹J/2.
  tip(j:Vec3) {
    const v=this.angularResponse(j)
    const w=this.body.angvel()
    const cost=dot(j,w)+.5*dot(j,v)
    if(cost>64 || norm(plus(w,v))>18) throw new Error('角冲量超过做功或转速上限')
    this.body.applyTorqueImpulse(j,true)
    return cost
  }

  // Capture a whole parcel only through an inward-facing wetted aperture.
  capture(p:WaterCell) {
    if(!this.lid || !p.kg || p.heatJ===undefined || p.radius>this.spec.dx*.73) return false
    const q=this.body.rotation(), d=this.spec.dx
    const local=rotate(q,minus(p.position,this.body.translation()),true)
    if(norm(local)>norm(this.half)+d) return false
    const v=minus(p.velocity,this.body.velocityAtPoint(p.position))
    for(const h of this.holes) {
      const delta=minus(local,h.center)
      const along=dot(delta,h.dir)
      if(along<-.6*d || along>p.radius || norm(minus(delta,scale(h.dir,along)))>d*.64 ||
        dot(v,rotate(q,h.dir))>=0 || h.c.volume+p.kg>this.cap || p.radius>this.spec.dx*.73*Math.sqrt(this.lid)) continue
      h.c.kg+=p.kg
      h.c.heatJ+=p.heatJ
      this.captured+=p.kg
      this.inertia()
      this.body.applyImpulseAtPoint(scale(v,p.kg),p.position,true)
      return true
    }
    return false
  }

  private flush(release:Outflow) {
    for(const h of this.holes) {
      if(!h.kg || h.kg<Math.max(.018,this.spec.waterKg/32) && ++h.age<8) continue
      if(!release(scale(h.at,1/h.kg),scale(h.momentum,1/h.kg),h.kg,h.energy)) continue
      h.kg=h.energy=h.age=0
      h.at=h.momentum=origin
    }
  }

  private thermal(stats:MatterStats) {
    const area=this.spec.dx**2
    for(const c of this.cells) if(c.oil.kg && c.kg) c.exchange(c,area)
    for(const {a,b} of this.edges) {
      if(a.oil.kg && b.kg) b.exchange(a,area*Math.min(1,a.volume/this.cap,b.volume/this.cap))
      if(b.oil.kg && a.kg) a.exchange(b,area*Math.min(1,a.volume/this.cap,b.volume/this.cap))
      if(!a.kg || !b.kg || a.heatJ*b.kg===b.heatJ*a.kg) continue
      const contact=Math.min(1,a.waterVolume/this.cap,b.waterVolume/this.cap)
      const q=(a.temperatureC-b.temperatureC)*Math.min(50*area*contact*DT,1050*Math.min(a.kg,b.kg))
      a.heatJ-=q
      b.heatJ+=q
    }
    for(const c of this.cells) c.boil(stats)
    // Push expansion through saturated neighbours. Propagate each free
    // volume backwards along a face-connected path, never through a wall.
    for(const c of this.cells) if(c.volume>this.cap+1e-10 && c.mass-c.ice>1e-12) {
      const prev=new Map<Cell,Cell>([[c,c]])
      const queue=[c]
      for(const node of queue) {
        if(c.volume<=this.cap+1e-10) break
        if(node!==c && node.volume<this.cap-1e-10) {
          let gap=Math.min(this.cap-node.volume,c.volume-this.cap)
          for(let n=node;n!==c;){
            const from=prev.get(n)!
            from.prepare(this.cap)
            const oil=Math.min(gap*oilRatio,from.oilAvailable)
            const water=Math.min(gap-oil/oilRatio,from.available)
            from.moveOil(n,oil)
            from.moveWater(n,Math.max(0,water))
            gap=water+oil/oilRatio
            n=from
          }
        }
        if(node.mass-node.ice>1e-12)
          for(const other of node.neighbors) if(!prev.has(other)) {queue.push(other);prev.set(other,node)}
      }
    }
  }

  private aperture(c:Cell,dir:Vec3) {
    const sign=dot(dir,this.up)
    const wet=sign>.99 ? Number(c.volume>=this.cap-1e-9) :
      sign<-.99 ? Number(c.volume>1e-10) : Math.min(1,c.volume/this.cap)
    return {wet,area:this.spec.dx**2*Math.max(0,1-c.ice/(iceRatio*this.cap))}
  }

  private pressure(stats:MatterStats,vent:boolean,air?:Atmosphere,effects:WorldEffect[] = []) {
    partition(this.cells,this.pockets,stats)
    for(const pocket of this.pockets) {
      pocket.openings=0
      pocket.ports.clear()
      if(vent) {
        pocket.gas.spec.center=plus(this.body.translation(),rotate(this.body.rotation(),pocket.localCenter()))
        pocket.react(stats,effects)
        this.burnedOil+=pocket.gas.oilBurnedKg
        pocket.resize(stats)
      }
    }
    const q=this.body.rotation(),position=this.body.translation()
    const vertical=vent&&air?.outdoors&&rotate(q,vec3(0,1,0),true)
    for(const hole of this.holes) {
      const {c,dir,center}=hole,pocket=c.pocket
      const {wet,area}=this.aperture(c,dir)
      const point=vent&&air?plus(position,rotate(q,center)):undefined
      const room=point?air?.at(point):undefined
      if(vent){
        hole.exterior=undefined
        if(point&&!room&&air?.outdoors&&vertical){
          // Project both tangents of the moving square onto world Y.
          const normal=rotate(q,dir)
          const span=Math.abs(vertical.x)+Math.abs(vertical.y)+Math.abs(vertical.z)-Math.abs(normal.y)
          hole.exterior=exposedPort(air.outdoors,point,normal,.5*this.spec.dx*Math.max(0,span),wet,area)
        }
      }
      // Liquid inside and the external flood can obstruct the same
      // part of a slot. Only the remaining common gap carries gas.
      const open=hole.exterior?.open??1,breathing=Math.min(open,1-wet)
      if(breathing*area>1e-12)pocket.openings++
      if(!vent)continue
      const peer=room??hole.exterior
      let port=pocket.ports.get(peer)
      if(!port) {port={dry:0,wet:0};pocket.ports.set(peer,port)}
      port.dry+=breathing*area
      port.wet+=(open-breathing)*area
      if(this.spec.reliefPa && this.lid<1 && pocket.gas.pressure-(hole.exterior?.backPressure??room?.pressure??ATM)>=this.spec.reliefPa) {
        this.lid=1
        this.relief=true
      }
    }
    if(vent)for(const pocket of this.pockets) {
      const before=pocket.gas.fuelVaporKg
      pocket.vent(this.lid,stats)
      this.escapedVapour+=before-pocket.gas.fuelVaporKg
    }
  }

  advance(release:Outflow,stats:MatterStats,releaseOil:ReleaseOil,air?:Atmosphere,effects?:WorldEffect[]) {
    this.turn++
    const r=this.body, q=r.rotation(), dx=this.spec.dx, v=r.linvel()
    const acc=minus(g,scale(minus(v,this.lastV),1/DT))
    this.lastV=v
    this.flush(release)
    if(!this.cargoKg) {this.pressure(stats,true,air,effects);return}
    this.thermal(stats)
    // The support acceleration vanishes in free fall, but a spinning
    // container still has a centrifugal potential.
    const gravity=Math.max(.001,Math.min(norm(acc),78.48))
    const up=norm(acc)<.001 ? this.up : rotate(q,scale(acc,-1/norm(acc)),true)
    this.up=up
    const omega=rotate(q,r.angvel(),true)
    // Centrifugal potential of the rotating frame, relative to the rigid COM.
    const pivot=r.localCom()
    const phi=(p:Vec3)=>dot(p,up)*gravity-.5*norm(cross(omega,minus(p,pivot)))**2
    const gradient=(p:Vec3)=>plus(scale(up,gravity),cross(omega,cross(omega,minus(p,pivot))))
    for(const c of this.cells) {
      const v=gradient(c.p)
      c.span=dx*Math.max(Math.abs(v.x),Math.abs(v.y),Math.abs(v.z))
      c.base=phi(c.p)-.5*c.span
    }
    const steps=Math.max(2,Math.ceil(DT*Math.sqrt(gravity*dx)/(.22*dx)))
    const dt=DT/steps
    const full=this.cap*(1-1e-8)
    partition(this.cells,this.pockets,stats)
    const earthUp=rotate(q,vec3(0,9.81,0),true)
    const specificJ=(c:Cell)=>dot(c.p,earthUp)+.5*norm(cross(omega,minus(c.p,pivot)))**2
    for(const h of this.circuits)h.begin(specificJ)
    displacePlugs(this.pockets,stats)
    for(const h of this.circuits)h.saveFlow()
    for(let k=0;k<steps;k++) {
      // Freeze the donor state during a sweep. Previously a tiny amount of
      // fluid could cross an entire chain of dry cells in one substep.
      for(const c of this.cells) c.prepare(this.cap)
      const backwards=(k+this.turn)%2
      for(let i=0;i<this.edges.length;i++) transport(this.edges[backwards?this.edges.length-1-i:i],dt,dx)
    }
    for(const h of this.circuits)h.limitFlow(specificJ)
    partition(this.cells,this.pockets,stats)
    for(const h of this.circuits)h.finish(specificJ,stats)
    this.pressure(stats,true,air,effects)

    // Flood saturated neighbours only. A high dry saddle isolates pockets.
    const seen=new Set<Cell>()
    for(const c of this.cells) c.prepare(this.cap)
    for(const c of this.cells) if(c.volume>=full && !seen.has(c)) {
      let head=c.head, top=c.top
      const queue=[c]
      seen.add(c)
      for(const a of queue) for(const b of a.neighbors) {
        if(b.mass>0) {head=Math.max(head,b.head);top=Math.max(top,b.top)}
        if(b.volume>=full && !seen.has(b)) {seen.add(b);queue.push(b)}
      }
      for(const a of queue) {a.head=head;a.top=top}
    }
    for(const h of this.holes) {
      const {c,dir}=h
      if(!this.lid || c.mass<=1e-12) continue
      const side=norm(cross(gradient(h.center),dir))
      const sign=dot(gradient(h.center),dir)
      const normal=rotate(q,dir)
      const port=plus(r.translation(),rotate(q,h.center))
      const open=this.lid*Math.max(0,1-c.ice/(iceRatio*this.cap))
      if(!open) continue
      const bottom=phi(h.center)-.5*dx*side
      const span=Math.max(1e-7,dx*side)
      const surface=c.top-bottom
      if(surface<=1e-7) continue
      // Intersect the mouth with each phase. A downward drain sees
      // water first. Tangential openings can feed two separate jets.
      const face=Math.min(1,surface/span)
      const interfaceHead=c.base+c.span*c.waterVolume/this.cap-bottom
      const waterFace=c.oil.kg<1e-8 ? face : c.available<1e-8 ? 0 :
        Math.abs(sign)>side ? (sign<0?face:0) : Math.max(0,Math.min(face,interfaceHead/span))
      const dp=c.pocket.gas.pressure-(h.exterior?.backPressure??air?.at(port)?.pressure??ATM)
      const flux=(density:number,head:number,portion:number,inventory:number)=>{
        const drive=head-.5*Math.min(head,dx*side)+dp/density
        if(drive<=0 || portion<=0) return
        const speed=.62*Math.sqrt(2*drive)
        const kg=Math.min(inventory,density*dx*dx*open*portion*speed*DT)
        if(kg<1e-8) return
        const jet=scale(normal,speed)
        const start=plus(port,scale(normal,dx*.15+Math.cbrt(kg/density)*.67))
        return {kg,start,jet,u:plus(r.velocityAtPoint(port),jet)}
      }
      const water=flux(rho,c.head-bottom,waterFace,c.available)
      if(water) {
        const {kg,start,u,jet}=water
        const heat=c.mobileHeat*kg
        h.at=plus(h.at,scale(start,kg))
        h.momentum=plus(h.momentum,scale(u,kg))
        h.kg+=kg
        h.energy+=heat
        r.applyImpulseAtPoint(scale(jet,-kg),port,true)
        this.spilled+=kg
        this.escapedHeat+=heat
        c.kg-=kg
        c.heatJ-=heat
      }
      const oil=flux(AMBER.density,surface,face-waterFace,c.oil.kg)
      if(oil) {
        const {kg,start,u,jet}=oil
        const heat=c.oil.energy*(kg/c.oil.kg)
        if(!releaseOil(start,u,kg,heat,c.pocket.gas.oilBurnedKg>0)) continue
        c.oil.kg-=kg
        c.oil.energy-=heat
        this.spilledOil+=kg
        this.escapedOilHeat+=heat
        r.applyImpulseAtPoint(scale(jet,-kg),port,true)
      }
    }
    this.pressure(stats,false)
    this.inertia()
  }

  snapshot():VesselFrame {
    const r=this.body
    const ids=new Map(this.pockets.map((p,i)=>[p,i]))
    const sloshJ=this.circuits.reduce((q,h)=>q+h.sloshJ,0)
    return {up:this.up,center:scale(r.translation(),1),rotation:{...r.rotation()},velocity:scale(r.linvel(),1),
      angularVelocity:scale(r.angvel(),1),totalKg:r.mass(),kg:this.kg,wetCenter:this.wetCenter,
      sloshJ,mechanicalJ:this.rigidEnergyJ+sloshJ
        +this.holes.reduce((q,h)=>q+(h.kg>0?9.81*h.at.y+.5*dot(h.momentum,h.momentum)/h.kg:0),0),
      fuelVaporKg:this.pockets.reduce((v,p)=>v+p.gas.fuelVaporKg,0),
      gasFuelJ:this.pockets.reduce((v,p)=>v+p.gas.gasFuelJ,0),
      gasBurnJ:this.pockets.reduce((v,p)=>v+p.gas.gasBurnJ,0),burnedOilKg:this.burnedOil,
      escapedOilKg:this.escapedVapour,
      pockets:this.pockets.map(p=>{
        const gas=p.gas
        return {center:plus(r.translation(),rotate(r.rotation(),p.localCenter())),volumeM3:gas.volume,
          pressurePa:gas.pressure,oxygen:gas.oxygen,temperatureC:gas.temperature-273.15,
          steamKg:gas.steam,smokeKg:gas.smokeKg,fuelVaporKg:gas.fuelVaporKg,gasFuelJ:gas.gasFuelJ,gasJ:gas.heat,
          gasBurnJ:gas.gasBurnJ,dryKg:gas.dry,oxygenKg:gas.oxygenKg,openings:p.openings}
      }),
      oilKg:this.oilKg,oilJ:this.cells.reduce((s,c)=>s+c.oil.energy,0),iceKg:this.iceKg,
      spilledOilKg:this.spilledOil,spilledOilJ:this.escapedOilHeat,lid:this.lid,relief:this.relief,
      pressurePa:Math.max(...this.pockets.map(p=>p.gas.pressure)),
      airVolumeM3:this.pockets.reduce((v,p)=>v+p.gas.volume,0),
      airTemperatureC:Math.max(...this.pockets.map(p=>p.gas.temperature))-273.15,
      vaporKg:this.pockets.reduce((v,p)=>v+p.gas.steam,0),
      evaporatedKg:this.pockets.reduce((v,p)=>v+p.evaporated,0),
      gasJ:this.pockets.reduce((q,p)=>q+p.gas.heat,0),
      heatJ:this.cells.reduce((s,c)=>s+c.heatJ,0),spilledKg:this.spill,spilledJ:this.escapedHeat,
      pendingKg:this.holes.reduce((s,h)=>s+h.kg,0),pendingJ:this.holes.reduce((s,h)=>s+h.energy,0),
      capturedKg:this.captured,dx:this.spec.dx,walls:this.walls,
      cells:this.cells.map(c=>{
        const volume=Math.max(c.volume,this.cap)
        return {center:c.p,pocket:ids.get(c.pocket),fraction:c.volume/volume,iceFraction:c.ice/(iceRatio*volume),
          oilFraction:c.oil.kg/(oilRatio*volume),temperatureC:c.temperatureC,oilTemperatureC:c.oil.temperatureC}
      })}
  }
}
