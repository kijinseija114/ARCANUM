import { airBand } from '../contracts/outdoors'
import { vec3, type Vec3 } from '../contracts/values'
import type { AirFrame, WorldEffect } from '../contracts/world'
import { oxidise } from './smoke'
import { AMBIENT_C, AMBIENT_OXYGEN, WATER_LATENT_VAPOR_J_KG, type MatterStats } from '../contracts/materials'
import { DT } from './arena'
import { ATM, Chamber } from './atmosphere'
import { exchangeOutside } from './gas-port'
import { enclosures, type Box, type Panel, type Throat, type Volume } from './enclosure'
import { PanelLoads, type LiquidHead, type ProfileAt } from './panel-loads'
import type { BasinSpec } from './basin-spec'
import { minus, norm, plus, scale } from './dynamics'

const rho0 = ATM / (287.05 * (273.15 + AMBIENT_C))
const dot = (p: Vec3, q: Vec3) => p.x*q.x + p.y*q.y + p.z*q.z

// Each cut cell owns the same species, oxygen and energy ledger as a vessel.
// Only real solid faces can conduct heat to the shell or collect liquid film.
class Parcel extends Chamber {
  sealed = true
  work = 0
  contact = false
  velocity = vec3(0,0,0)
  readonly flux = vec3(0,0,0)
  readonly c: number
  readonly s: number
  constructor(readonly geometry: Volume) {
    super({ center: geometry.center, half: geometry.half, burstPa: Infinity })
    this.c = Math.cos(geometry.yaw)
    this.s = Math.sin(geometry.yaw)
  }
  contains(p: Vec3) {
    const { center, half } = this.geometry
    const x = p.x - center.x, z = p.z - center.z
    return Math.abs(p.y - center.y) <= half.y + 1e-7 &&
      Math.abs(this.c*x - this.s*z) <= half.x + 1e-7 && Math.abs(this.s*x + this.c*z) <= half.z + 1e-7
  }
  reading(): AirFrame {
    const { center, half, yaw } = this.geometry
    return { center: { ...center }, half: { ...half }, yaw, velocity: { ...this.velocity },
      volumeM3:this.volume, liquidM3:this.liquidM3,
      pressurePa: this.pressure, oxygen: this.oxygen, temperatureC: this.temperature - 273.15,
      smokeKg: this.smokeKg, gasFuelJ: this.gasFuelJ, gasBurnJ: this.gasBurnJ, fuelVaporKg: this.fuelVaporKg,
      steamKg: this.steam, sealed: this.sealed }
  }
}

interface Jet { center: Vec3; normal: Vec3; speed: number; radius: number; source: number }

// Simultaneous two-way exchange of *fractions* of each inventory. This also
// advects the heat and oxidizer associated with the transported dry gas.
function swap(a: Parcel, b: Parcel, out: number, back: number) {
  const dry = a.dry*out - b.dry*back, vapor = a.steam*out - b.steam*back
  const fuelVapor = a.fuelVaporKg*out - b.fuelVaporKg*back
  a.fuelVaporKg -= fuelVapor
  b.fuelVaporKg += fuelVapor
  const oxygen = a.oxygenKg*out - b.oxygenKg*back, q = a.sensible*out - b.sensible*back
  const fuel = a.gasFuelJ*out - b.gasFuelJ*back, smoke = a.smokeKg*out - b.smokeKg*back
  a.gasFuelJ -= fuel
  b.gasFuelJ += fuel
  a.smokeKg -= smoke
  b.smokeKg += smoke
  a.dry -= dry
  b.dry += dry
  a.steam -= vapor
  b.steam += vapor
  a.oxygenKg -= oxygen
  b.oxygenKg += oxygen
  a.sensible -= q
  b.sensible += q
}

export class Rooms {
  outdoors?:import('./outdoors').Outdoors
  facade?:import('./facade').Facade
  readonly cells: Parcel[]
  readonly panels: Panel[]
  readonly links: Throat[]
  readonly index = new Map<Box, Panel>()
  private readonly loads: PanelLoads[]
  private readonly pressures=new Map<Throat,number>()
  private readonly parcels=new Map<number,Parcel[]>()
  private readonly jets: Jet[] = []
  // Applied across a real opening, for precisely one 60 Hz step.
  private readonly drives=new Map<Throat,number>()
  private active: Throat[] = []
  private readonly lips=new Map<Throat,Vec3>()
  private reverse = false
  private idle = true
  constructor(boxes: readonly Box[], basins: readonly BasinSpec[] = []) {
    const { volumes, panels, links } = enclosures(boxes)
    this.panels = panels
    this.links = links
    this.cells = volumes.map(v => new Parcel(v))
    // Chamber geometry is fixed even when liquid displaces the gas. Keep
    // candidates in cut-cell order so ties on a wall resolve as before.
    for(const cell of this.cells){
      const {center:p,half:r}=cell.geometry
      const dx=Math.abs(cell.c)*r.x+Math.abs(cell.s)*r.z+2e-7
      const dz=Math.abs(cell.c)*r.z+Math.abs(cell.s)*r.x+2e-7
      for(let z=Math.floor((p.z-dz)/2);z<=Math.floor((p.z+dz)/2);z++)
        for(let x=Math.floor((p.x-dx)/2);x<=Math.floor((p.x+dx)/2);x++){
          const key=256*z+x,bin=this.parcels.get(key)
          if(bin)bin.push(cell)
          else this.parcels.set(key,[cell])
        }
    }
    const faces = new Map<Panel, Throat[]>()
    for (const p of panels) faces.set(p,[])
    for (const e of links) if (e.panel) faces.get(e.panel)!.push(e)
    this.loads = panels.map(p => new PanelLoads(p,volumes,faces.get(p)!,basins))
    for (const p of panels) this.index.set(p.box, p)
    this.connect()
  }

  at(p: Vec3) {
    const bin=this.parcels.get(256*Math.floor(p.z/2)+Math.floor(p.x/2))
    if(bin)for(let i=0;i<bin.length;i++)if(bin[i].contains(p))return bin[i]
  }
  panelAt(p: Vec3) {
    let best = .221, found: Panel | undefined
    for (const panel of this.panels) {
      const d = panel.distance(p)
      if (d < best) { found = panel; best = d }
    }
    return found
  }
  connect() {
    this.jets.length = 0
    this.active = this.links.filter(e => !e.panel || e.panel.passable)
    const neighbors: number[][] = this.cells.map(() => [])
    const queue: number[] = []
    for (const c of this.cells) c.sealed = true
    for (const { a,b } of this.active) {
      if (b < 0) { queue.push(a); this.cells[a].sealed = false }
      else { neighbors[a].push(b); neighbors[b].push(a) }
    }
    // A newly opened facade has no cached street samples until its
    // first exchange. Still air inside must not prevent that first step.
    if(queue.length&&this.facade)this.idle=false
    for (let i = 0; i < queue.length; i++) for (const j of neighbors[queue[i]]) {
      if (this.cells[j].sealed) { this.cells[j].sealed = false; queue.push(j) }
    }
  }

  react(stats: MatterStats, effects: WorldEffect[]) {
    if (!this.cells.some(c => c.gasFuelJ || c.gasBurnJ)) return
    for (const c of this.cells) c.contact = false
    for (const e of this.active) {
      if (e.b < 0) continue
      const a = this.cells[e.a], b = this.cells[e.b]
      if (a.gasBurnJ > 0) b.contact = true
      if (b.gasBurnJ > 0) a.contact = true
    }
    for (const c of this.cells) oxidise(c, c.contact, stats, effects)
  }

  flowAt(p: Vec3, wind: Vec3) {
    return this.sample(p, wind).velocity
  }

  sample(p: Vec3, wind: Vec3) {
    const cell = this.at(p)
    let source = cell
    if(!cell&&this.outdoors) wind=this.outdoors.air.sample(p,wind)
    let v = cell?.velocity ?? wind
    let closest = Infinity
    for (const j of this.jets) {
      const d = minus(p, j.center), axial = dot(d, j.normal)
      const r2 = dot(d, d) - axial*axial
      const spread = j.radius + Math.abs(axial)*.18
      if (r2 > spread*spread || Math.abs(axial) > 1.8) continue
      const dist = Math.max(0, r2) / (spread*spread) + Math.abs(axial) / 1.8
      if (dist >= closest || this.panels.some(wall => wall.blocks(j.center, p))) continue
      closest = dist
      const jet = scale(j.normal, j.speed * Math.exp(-1.4*dist))
      source = this.cells[j.source]
      v = cell ? jet : plus(wind, jet)
    }
    return { velocity: v, source }
  }

  private openArea(e:Throat) {
    const a=this.cells[e.a],b=this.cells[e.b]
    if(e.normal.y)return e.area
    const outer=b?b.volume/b.shellVolume:this.outdoors?
      this.outdoors.air.aperture(this.exterior(e),a.geometry.half.y).open:
      this.facade?.face(e,a,a.geometry.center)?.dry??1
    return e.area*Math.min(a.volume/a.shellVolume,outer)
  }

  /** An actuator disk spanning the free portion of a real opening.
   * J = Δp A dt, induced speed = sqrt(|Δp| / 2ρ). The pressure step still
   * decides which way gas actually moves. All species follow that flux.
   * Unresolved jet work thermalises on the receiving side. */
  canDrive(panel:Panel) {
    return panel.passable && this.active.some(e=>e.panel===panel && e.normal.y===0 && this.openArea(e)>=.001)
  }
  drive(panel:Panel,requested:Vec3,joules:number,recoil:(j:Vec3)=>number,stats:MatterStats,commit:boolean) {
    const ports=this.active.filter(e=>e.panel===panel && e.normal.y===0)
    const area=ports.reduce((s,e)=>s+this.openArea(e),0)
    const zero={impulse:vec3(0,0,0),work:0,recoil:0}
    if(!panel.passable || area<.001) return zero
    const n=ports[0].normal
    const along=dot(n,requested),sign=Math.sign(along)
    if(!sign) return zero
    // Simultaneous spells share the pressure ceiling; no last-writer win.
    let cap=720
    for(const e of ports) cap=Math.min(cap,720-sign*dot(n,e.normal)*(this.drives.get(e)??0))
    let j=Math.max(0,Math.min(Math.abs(along),cap*area*DT))
    const vector=(v:number)=>scale(n,v*sign)
    const power=(v:number)=>v*Math.sqrt(v/(2*rho0*area*DT))
    if(power(j)+recoil(vector(j))>joules) {
      let lo=0,hi=j
      for(let i=0;i<25;i++) {
        const v=(lo+hi)/2
        if(power(v)+recoil(vector(v))>joules) hi=v
        else lo=v
      }
      j=lo
    }
    const impulse=vector(j),work=power(j)
    if(commit && j) {
      this.idle=false
      for(const e of ports) {
        const bias=dot(impulse,e.normal)/(area*DT)
        this.drives.set(e,(this.drives.get(e)??0)+bias)
        const sink=this.cells[bias>0?e.b:e.a]
        const share=work*this.openArea(e)/area
        if(sink) sink.sensible+=share
        else stats.ambientJ+=share
      }
      stats.draftJ=(stats.draftJ??0)+work
    }
    return {impulse,work,recoil:recoil(impulse)}
  }

  private exterior(e:Throat){
    let p=this.lips.get(e)
    if(p)return p
    // Sample the individual cut face, including its elevation, rather
    // than repeatedly draining the voxel at the middle of a tall panel.
    const a=this.cells[e.a].geometry.center,g=this.outdoors!.grid
    for(let dist=.31;dist<=1.51;dist+=.3){
      p=plus(a,scale(e.normal,e.length+dist))
      const i=g.at(p.x,p.z)
      if(i<0||!(g.interior[i]&(1<<airBand(p.y-g.bed[i]))))break
    }
    this.lips.set(e,p!)
    return p!
  }

  private transfer(e: Throat, wind: Vec3, stats: MatterStats, dt: number, first: boolean) {
    const a = this.cells[e.a], b = this.cells[e.b]
    const exterior=!b&&this.outdoors?this.outdoors.air.aperture(this.exterior(e),e.normal.y?0:a.geometry.half.y).point:undefined
    const outside=this.outdoors
    const street=b?undefined:this.facade?.face(e,a,a.geometry.center)
    const temperature=exterior?outside!.air.temperature(exterior):street?.temperature??AMBIENT_C
    const rhoA=(a.dry+a.steam)/a.volume
    const rhoB=b?(b.dry+b.steam)/b.volume:rho0*(273.15+AMBIENT_C)/(273.15+temperature)
    const ambient=exterior?outside!.air.sample(exterior,wind):street?.wind??wind
    const windNormal=b?0:dot(ambient,e.normal)
    const staticPa=exterior?outside!.air.pressure(exterior):street?.pressure??0
    const pA=a.pressure,pB=b?.pressure??ATM+staticPa-.5*rhoB*windNormal*Math.abs(windNormal)
    // Hydrostatic head at the common face. Use excess density relative to
    // outside, so a column of room-temperature air starts exactly at rest.
    const rise = e.normal.y * e.length * .5
    const bias=this.drives.get(e)??0
    const stack=(street||exterior)&&e.panel&&!e.normal.y?
      9.81*(rhoB-rhoA)*(a.geometry.center.y-e.panel.center.y):0
    const head = pA - pB - 9.81 * rise * (rhoA + rhoB - 2*rho0) + bias + stack
    const dp = Math.abs(head)<1e-9 ? 0 : head
    const upstream = dp > 0 ? rhoA : rhoB
    // The flooded part of a vertical port cannot carry air. Geometry cuts
    // already align the vertical extent of the cell with window and sill.
    const area = this.openArea(e)*(street?.areaFactor??1)
    if(!area)return
    const speed = Math.sign(dp) * Math.min(90, .64 * Math.sqrt(2 * Math.abs(dp) / upstream))
    // Limit the volume transferred to the pressure equalisation point and
    // a local Courant bound. No subtraction can drain a donor completely.
    const compliance = (dp > 0 ? pA : pB) * (1/a.volume + (b ? 1/b.volume : 0))
    const small = Math.min(a.volume, b?.volume ?? Infinity)
    const swept = Math.sign(dp) * Math.min(.4 * small, Math.abs(speed) * area * dt, .92 * Math.abs(dp) / compliance)
    // The pressure drop decreases during equalisation. Reserve at most half
    // of the initial drop times the advected volume for mechanical work.
    const source = dp >= 0 || !b ? a : b
    source.work += .5 * Math.abs(dp * swept)
    // Equal-volume counterflow: Fick mixing, plus stronger overturning when
    // denser gas sits above lighter gas or a tall opening exchanges with air.
    const unstable = e.normal.y * (rhoB-rhoA)
    const buoyancy = Math.sqrt(9.81 * e.length * Math.max(0, b ? unstable : Math.abs(rhoB-rhoA)) / rho0)
    // The turbulent annulus entrains gas in both directions even after
    // closed-room pressure catches up to the fan. No extra oxygen source.
    const entrained=bias ? .28*Math.sqrt(Math.abs(bias)/(2*rho0)) : 0
    const crossflow=street||exterior ? .14*Math.abs(windNormal) : 0
    const mixing = .12 / Math.max(.1, e.length) + .33 * buoyancy + .045 * Math.abs(speed) + (b ? 0 : .25) + entrained+crossflow
    const exchange = Math.min(small * .14, area * dt * mixing)
    const out = exchange + Math.max(0, swept), back = exchange - Math.min(0, swept)
    if (b) swap(a, b, out/a.volume, back/b.volume)
    else if(exterior&&outside){
      const change=exchangeOutside(a,outside,exterior,e.normal,{out,back,incomingKg:rhoB*back,swept,speed,dp},stats)
      a.work-=Math.max(0,change.work)
      if(e.panel)e.panel.smokeFlux+=change.inwardSmokeKg/DT
    }else{
      const k=out/a.volume
      if(street)a.work-=street.vent(out,back,swept,speed,dp)
      else if(e.panel)e.panel.smokeFlux-=a.smokeKg*k/DT
      a.exchange(k,rhoB*back,stats,!!street)
    }

    // Integrate the resolved face flux for the bulk field. Keep the faster
    // vena-contracta velocity confined to the vicinity of an actual hole.
    const add = (cell: Parcel) => {
      const k = .5 * swept * e.length / (cell.volume * DT)
      cell.flux.x += k * e.normal.x
      cell.flux.y += k * e.normal.y
      cell.flux.z += k * e.normal.z
    }
    add(a)
    if (b) add(b)
    if (first && e.panel && Math.abs(speed) > .02) {
      const origin = a.geometry.center
      const t = dot(minus(e.panel.center, origin), e.normal)
      this.jets.push({ center: plus(origin, scale(e.normal, t)), normal: e.normal, speed,
        radius: Math.max(.12, Math.sqrt(area)*.72), source: source === a ? e.a : e.b })
    }
  }

  step(wind: Vec3, stats: MatterStats, breakPart: (p: Panel) => void, liquid?: LiquidHead, surge?: LiquidHead, profile?:ProfileAt) {
    if (this.cells.length) this.exchangeGas(wind,stats)
    this.drives.clear()
    if (!this.panels.length) return
    // A load grid can sample the same throat across several strips.
    // All panels see one pressure field before any of them breaks.
    this.pressures.clear()
    const gas = (e: Throat) => {
      const prior=this.pressures.get(e)
      if(prior!==undefined)return prior
      const p=e.b<0&&this.outdoors?this.exterior(e):undefined
      const a=this.cells[e.a],street=e.b<0?this.facade?.face(e,a,a.geometry.center):undefined
      const ambient=p?this.outdoors!.air.sample(p,wind):street?.wind??wind
      const normal = e.b < 0 ? dot(ambient,e.normal) : 0
      const staticPa=p?this.outdoors!.air.pressure(p):street?.pressure??0
      const dp = this.cells[e.a].pressure - (this.cells[e.b]?.pressure ?? ATM+staticPa - .5*rho0*normal*Math.abs(normal))
      // At equal pressure, recomputing absolute pressure from density can
      // leave a few ulps of noise. A sensor must read zero in a resting room.
      const pressure=Math.abs(dp)<1e-9?0:dp
      this.pressures.set(e,pressure)
      return pressure
    }
    // Sample all supports before any breach can change the boundary conditions.
    for (const support of this.loads) support.update(gas,liquid,surge,profile)
    for (const p of this.panels) {
      if (p.passable || p.box.hidden) continue
      const ratio = p.stressPa / p.rating
      p.integrity = Math.max(0, p.integrity - Math.max(0, ratio - .8) * DT * .06)
      if (ratio >= p.integrity) breakPart(p)
    }
  }

  private exchangeGas(wind: Vec3, stats: MatterStats) {
    this.jets.length = 0
    for(const panel of this.panels)panel.smokeFlux=0
    if(this.idle&&this.cells.every(c=>(c.sealed||!norm(wind)&&!this.facade?.active)&&
      !c.steam&&!c.sensible&&!c.gasFuelJ&&!c.smokeKg&&c.dry===c.initialAir&&!c.fuelVaporKg&&Math.abs(c.oxygen-AMBIENT_OXYGEN)<1e-9)){
      const out=this.outdoors?.air
      if(!out?.busy||!this.active.some(e=>e.b<0&&out.reaches(this.exterior(e))))return
    }
    this.idle = false
    for (const c of this.cells) {
      c.flux.x = c.flux.y = c.flux.z = c.outflow = c.work = 0
      if (c.geometry.area) c.walls(stats, c.geometry.area)
    }
    const slices = 4
    for (let s = 0; s < slices; s++) {
      for (let k = 0; k < this.active.length; k++) {
        const e = this.active[this.reverse ? this.active.length - k - 1 : k]
        this.transfer(e, wind, stats, DT / slices, s === 0)
      }
      this.reverse = !this.reverse
    }
    this.reverse = !this.reverse
    for (const c of this.cells) {
      const flow = plus(scale(c.velocity, .55), scale(c.flux, .45))
      c.velocity = scale(flow, Math.min(1, 65 / Math.max(.01, norm(flow))))
      stats.gasJ += c.heat
      stats.vaporJ += c.steam * WATER_LATENT_VAPOR_J_KG
    }
  }
  snapshot() {
    if (!this.panels.length) return {}
    return { panels: this.panels.map(p => p.frame()), air: this.cells.map(c => c.reading()),
      jets: this.jets.map(j => ({ speed: j.speed, radius: j.radius, center: { ...j.center }, normal: { ...j.normal } })) }
  }
}
