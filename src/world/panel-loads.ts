import { vec3, type Vec3 } from '../contracts/values'
import { minus } from './dynamics'
import type { Panel, Throat, Volume } from './enclosure'
import type { BasinSpec } from './basin-spec'
import { seatHalf } from './water-hammer'

// Additional gauge pressure in Pa. The gas solver supplies the air pressure
// separately. A dry point must return zero on either side of the panel.
export type LiquidHead = (point: Vec3) => number
// A fixed x,z in a shallow-water grid has an exact piecewise-linear
// pressure law. Ice supports a film above the waterline. Keep all three
// interfaces so a metre-thick layer and a thin moving slick use the same
// integration rule, even when the oil arrived after area creation.
export interface PressureColumn {
  bed: number
  level: number
  oilBase: number
  oilM: number
  oilPa: number
}
export type ProfileAt = (p:Vec3)=>PressureColumn|undefined
export function columnPressure(c:PressureColumn|undefined,y:number) {
  if(!c || y<c.bed) return 0
  const oil=c.oilM>0 ? c.oilPa*Math.max(0,1-Math.max(0,y-c.oilBase)/c.oilM) : 0
  return 9810*Math.max(0,c.level-y)+oil
}

const dot = (a: Vec3, b: Vec3) => a.x*b.x + a.y*b.y + a.z*b.z
const cuts = (xs: number[]) => xs.sort((a,b)=>a-b).filter((x,i,a) => !i || x-a[i-1] > 1e-8)

// Two orthogonal sets of simply supported strips. Equal deflection under a
// uniform load (w L^4/EI) sets the share carried in each direction. K converts
// uniform pressure to the governing bending moment per unit breadth, N m / m.
function shares(w: number, h: number) {
  const u = h**4 / (w**4 + h**4), v = w**4 / (w**4 + h**4)
  return { u, v, K: Math.max(u*w*w, v*h*h)/8 }
}

function dimensions(p: Panel) {
  const {axis, half} = p
  return { w: 2*(axis === 'x' ? half.z : half.x), h: 2*(axis === 'y' ? half.z : half.y), t: 2*half[axis] }
}

// Legacy material presets describe a reference panel. Similar panels have
// section modulus t²/6 per metre. An explicit design pressure supersedes this.
const references = {
  window: [3200, 1, 1, .12], door: [6000, 1, 2, .06],
  wall: [12000, 2.4, 2.4, .12], roof: [16000, 3.2, 2.8, .12],
}

export function panelRating(p: Panel) {
  const {w,h,t} = dimensions(p)
  const [rating,width,height,thickness] = references[p.part]
  return rating * (t/thickness)**2 * shares(width,height).K / shares(w,h).K
}

// Exact solution for a strip with piecewise linear pressure. q holds the
// two one-sided values for each interval, preserving pressure discontinuities
// at cell edges. Test every station with zero shear and every load boundary.
function moment(nodes: number[], q: Float64Array) {
  let shear = 0, m = 0, peak = 0
  const span = nodes[nodes.length-1]
  for (let i = 0; i < nodes.length-1; i++) {
    const x = nodes[i], dx = nodes[i+1]-x, a = q[2*i], b = q[2*i+1]
    shear += dx * ((span-x)*(a+b)/2 - dx*(a+2*b)/6) / span
  }
  for (let i = 0; i < nodes.length-1; i++) {
    const dx = nodes[i+1]-nodes[i], a = q[2*i], b = q[2*i+1], slope = (b-a)/dx
    const d = a*a + 2*slope*shear
    if (!slope) {
      // A horizontal strip has constant q across each span.
      const s = a ? shear/a : 0
      if (s > 0 && s < dx) peak = Math.max(peak, Math.abs(m+s*(shear-s*a/2)))
    } else if (d >= 0) {
      // Quadratic roots of V = shear - a*s - slope*s²/2. Use the product
      // form for the smaller root to avoid cancellation for near-uniform q.
      const t = a + (a < 0 ? -1 : 1)*Math.sqrt(d)
      const s = t ? 2*shear/t : 0
      if (s > 0 && s < dx) peak = Math.max(peak, Math.abs(m+s*(shear-s*(a/2+slope*s/6))))
      const other = -t/slope
      if (other > 0 && other < dx) peak = Math.max(peak, Math.abs(m+other*(shear-other*(a/2+slope*other/6))))
    }
    m += dx*(shear-dx*(a/2+slope*dx/6))
    peak = Math.max(peak, Math.abs(m))
    shear -= dx*(a+b)/2
  }
  return peak
}

interface Face {
  u0: number; u1: number; v0: number; v1: number
  link: Throat; sign: number
}

class Grid {
  private readonly cells: (Face | undefined)[]
  private readonly q: Float64Array
  private readonly strip: Float64Array
  private readonly sum: Float64Array
  constructor(readonly u: number[], readonly v: number[], faces: Face[]) {
    const nx = u.length-1, ny = v.length-1
    this.cells = new Array(nx*ny)
    this.q = new Float64Array(2*nx*ny)
    this.strip = new Float64Array(2*Math.max(nx,ny))
    this.sum = new Float64Array(this.strip.length)
    for (const face of faces) {
      const left = u.findIndex(x=>x >= face.u0-1e-8)
      const bottom = v.findIndex(y=>y >= face.v0-1e-8)
      for (let j = bottom; j < ny && v[j] < face.v1-1e-8; j++)
        for (let i = left; i < nx && u[i] < face.u1-1e-8; i++)
          this.cells[j*nx+i] = face
    }
  }

  evaluate(p: Panel, gas: (link: Throat) => number, head?: (x:number, y:number, i:number)=>number) {
    const {u,v,q} = this, nx = u.length-1, ny = v.length-1
    let force = 0, mu = 0, mv = 0, peak = 0
    for (let i = 0; i < nx; i++) {
      const x = (u[i]+u[i+1])/2
      for (let j = 0; j < ny; j++) {
        const k = j*nx+i, f = this.cells[k]
        const dp = f ? f.sign * gas(f.link) : 0
        const area = (u[i+1]-u[i]) * (v[j+1]-v[j])
        // Sample just inside this interval. The two sides of a floor or
        // liquid surface need not have the same head.
        const a = q[2*k] = dp + (head?.(x,v[j]+1e-9,i) ?? 0)
        const b = q[2*k+1] = dp + (head?.(x,v[j+1]-1e-9,i) ?? 0)
        peak = Math.max(peak, Math.abs(a), Math.abs(b))
        const dF = area*(a+b)/2
        force += dF
        mu += (x-u[nx]/2)*dF
        mv += (v[j]-v[ny]/2)*dF + area*(v[j+1]-v[j])*(a+2*b)/6
      }
    }
    p.loadN = force
    p.peakPa = peak
    p.momentNm = Math.hypot(mu,mv)
    if (!peak) { p.stressPa = p.bendNm = 0; return }
    const {u:hu,v:hv,K} = shares(u[nx],v[ny])
    const hor = this.direction(u,v,true), vert = this.direction(v,u,false)
    p.bendNm = Math.max(hu*hor.overall,hv*vert.overall)
    p.stressPa = Math.max(hu*hor.local,hv*vert.local) / K
  }

  // Local fracture is driven by the most loaded strip. Integrating across
  // the full panel also yields the actual section moment for instrumentation.
  private direction(along: number[], across: number[], horizontal: boolean) {
    const {q,strip,sum} = this, nx = this.u.length-1
    sum.fill(0)
    let local = 0
    for (let j = 0; j < across.length-1; j++) {
      const width = across[j+1]-across[j]
      let linear = false, loaded = false
      for (let i = 0; i < along.length-1; i++) {
        const k = 2*(horizontal ? j*nx+i : i*nx+j)
        const a = q[k], b = q[k+1]
        strip[2*i] = a
        strip[2*i+1] = horizontal ? a : b
        linear ||= horizontal && a !== b
        loaded ||= a !== 0 || b !== 0
        sum[2*i] += width*(horizontal ? (a+b)/2 : a)
        sum[2*i+1] += width*(horizontal ? (a+b)/2 : b)
      }
      if(!loaded) continue
      local = Math.max(local,moment(along,strip))
      // Along a horizontal strip the moment varies linearly with height.
      // Both limits matter. Averaging would depend on arbitrary cell splits.
      if (linear) {
        for (let i = 0; i < nx; i++) strip[2*i] = strip[2*i+1] = q[2*(j*nx+i)+1]
        local = Math.max(local,moment(along,strip))
      }
    }
    return { local, overall:moment(along,sum) }
  }
}

export class PanelLoads {
  private readonly normal: Vec3
  private readonly u: Vec3
  private readonly v: Vec3
  private readonly faces: Face[]
  private readonly dry: Grid
  private readonly columns?: number[]
  private readonly seat?: [number,number]
  private layered = false
  private readonly nearWater:boolean
  private previous?: (PressureColumn|undefined)[]
  constructor(readonly panel: Panel, cells: readonly Volume[], links: Throat[], basins: readonly BasinSpec[]) {
    const {w,h,t} = dimensions(panel)
    const c = Math.cos(panel.yaw), s = Math.sin(panel.yaw)
    const x = vec3(c,0,-s), y = vec3(0,1,0), z = vec3(s,0,c)
    // The liquid profile callback samples the fixed shallow-water grids.
    // Even at oblique yaw a far-away window cannot see one of those beds.
    const r=panel.half,at=panel.center
    const rx=Math.abs(r.x*c)+Math.abs(r.z*s)+.001,rz=Math.abs(r.x*s)+Math.abs(r.z*c)+.001
    this.nearWater=!basins.length||basins.some(b=>Math.abs(b.center.x-at.x)<=rx+b.nx*b.dx/2&&
      Math.abs(b.center.z-at.z)<=rz+b.nz*b.dx/2)
    this.normal = {x,y,z}[panel.axis]
    this.u = panel.axis === 'x' ? z : x
    this.v = panel.axis === 'y' ? z : y
    this.faces = links.map(link => {
      const cell = cells[link.a], delta = minus(cell.center, panel.center)
      const c = Math.cos(cell.yaw), s = Math.sin(cell.yaw), r = cell.half
      const radius = (d: Vec3) => Math.abs(d.x*c-d.z*s)*r.x + Math.abs(d.z*c+d.x*s)*r.z + Math.abs(d.y)*r.y
      const u = w/2 + dot(delta,this.u), v = h/2 + dot(delta,this.v)
      return { link, sign: Math.sign(dot(link.normal,this.normal)),
        u0:Math.max(0,u-radius(this.u)), u1:Math.min(w,u+radius(this.u)),
        v0:Math.max(0,v-radius(this.v)), v1:Math.min(h,v+radius(this.v)) }
    })
    this.dry = new Grid(cuts([0,w,...this.faces.flatMap(f=>[f.u0,f.u1])]),
      cuts([0,h,...this.faces.flatMap(f=>[f.v0,f.v1])]),this.faces)
    // The hydraulic grid and the generated panels share a bed and axis.
    // Align the strips to the actual cells, including unloaded end returns.
    if (panel.axis === 'y' || panel.yaw) return
    const along = panel.axis === 'x' ? 'z' : 'x'
    for (const b of basins) {
      const n = along === 'x' ? b.nx : b.nz, m = along === 'x' ? b.nz : b.nx
      const offset = Math.abs(panel.center[panel.axis]-b.center[panel.axis])
      if (Math.abs(offset-(m*b.dx+t)/2)>1e-7 || Math.abs(panel.center[along]-b.center[along])>1e-7 ||
          Math.abs(panel.center.y-h/2-b.center.y)>1e-7 || w < n*b.dx-1e-7) continue
      this.columns = cuts([...this.dry.u,...Array.from({length:n+1},(_,i)=>(w-n*b.dx)/2+i*b.dx)])
      this.layered = !!b.oil?.length
      if (b.pipe && panel.axis==='x' && panel.center.x>b.center.x) {
        const r = seatHalf(b.pipe), y = b.pipe.diameterM/2
        this.columns = cuts([...this.columns,w/2-r,w/2+r])
        this.seat = [y-r,y+r]
      }
      break
    }
  }

  update(gas: (link: Throat)=>number, liquid?: LiquidHead, surge?: LiquidHead, profile?: ProfileAt) {
    const p = this.panel
    // Reuse only an unchanged, purely hydrostatic result. A gas link,
    // broken panel, or valve seat always invalidates it. The separate
    // integrity integrator still accumulates fatigue on every step.
    const prior=this.previous
    this.previous=undefined
    if (p.passable) {
      p.loadN = p.momentNm = p.bendNm = p.peakPa = p.stressPa = 0
      return
    }
    if ((!liquid||profile&&!this.nearWater) && !(surge && this.seat)) return this.dry.evaluate(p,gas)
    const {w,h,t} = dimensions(p)
    const position = (x:number,y:number,side:number) => {
      const a = x-w/2, b = y-h/2, d = side*(t/2+1e-5)
      return vec3(
        p.center.x + a*this.u.x + b*this.v.x + d*this.normal.x,
        p.center.y + a*this.u.y + b*this.v.y + d*this.normal.y,
        p.center.z + a*this.u.z + b*this.v.z + d*this.normal.z)
    }
    const sample = (x:number,y:number,side:number,includeSurge=false) => {
      const at=position(x,y,side)
      return (liquid?.(at) ?? 0) + (includeSurge && this.seat && surge ? surge(at) : 0)
    }
    // A wet panel can exist without *any* air cell, e.g. an open tank.
    // Fit the vertical pressure profile on either side independently. Insert
    // each waterline as an integration boundary, even in a very shallow fill.
    const steps = (size:number) => Array.from({length:7},(_,i)=>size*(i+1)/8)
    const us = this.columns ?? cuts([...this.dry.u,...steps(w)])
    if (profile && p.axis!=='y') {
      const hs=[...this.dry.v,...(this.seat??[])]
      const base=p.center.y-h/2
      const profiles:(PressureColumn|undefined)[]=[]
      let wet=false,unchanged=!!prior
      for(let i=0;i<us.length-1;i++) for(const sign of [-1,1]){
        const c=profile(position((us[i]+us[i+1])*.5,0,sign))
        const old=prior?.[profiles.length]
        if(unchanged && c!==old && (!old || !c || c.level!==old.level || c.bed!==old.bed ||
            c.oilM!==old.oilM || c.oilBase!==old.oilBase || c.oilPa!==old.oilPa)) unchanged=false
        profiles.push(c)
        if(!c || c.bed>base+h || Math.max(c.level,c.oilBase+c.oilM)<=base) continue
        wet=true
        for(const y of c.oilM>0?[c.bed,c.level,c.oilBase,c.oilBase+c.oilM]:[c.bed,c.level])
          if(y>base && y<base+h) hs.push(y-base)
      }
      if(this.columns && !this.faces.length && !this.seat) {
        this.previous=profiles
        if(unchanged) return
      }
      if(!wet && !this.seat) return this.dry.evaluate(p,gas)
      const grid=new Grid(us,cuts(hs),this.faces)
      grid.evaluate(p,gas,(x,y,i)=>{
        const q=columnPressure(profiles[2*i],base+y)-columnPressure(profiles[2*i+1],base+y)
        if(!this.seat || !surge || y<this.seat[0] || y>this.seat[1]) return q
        return q+surge(position(x,y,-1))-surge(position(x,y,1))
      })
      return
    }
    const vs = cuts([...this.dry.v,...steps(h)])
    const levels = [...vs,...(this.seat ?? [])]
    if (p.axis !== 'y') for (let i = 0; i < us.length-1; i++) for (const side of [-1,1]) {
      const x = (us[i]+us[i+1])/2
      if (this.columns) {
        // Basin.pressure uses a hydrostatic water column above the common bed.
        // Recover its head exactly without a search for each moving waterline.
        const depth = sample(x,0,side)/9810
        if (depth > 0 && depth < h) levels.push(depth)
        if (this.layered && depth>0) {
          // Oil changes the pressure gradient at each interface. Refine
          // only segments where a single linear head would miss a kink.
          const refine = (lo:number,hi:number,a:number,b:number,n:number) => {
            if (!n) return
            const mid=(lo+hi)/2, m=sample(x,mid,side)
            if (Math.abs(m-(a+b)/2)<.05) return
            levels.push(mid)
            refine(lo,mid,a,m,n-1)
            refine(mid,hi,m,b,n-1)
          }
          refine(0,h,9810*depth,sample(x,h,side),10)
        }
        continue
      }
      let prev = sample(x,1e-9,side) > 0
      for (let j = 1; j < vs.length; j++) {
        let a = vs[j-1], b = vs[j]
        const wet = sample(x,b-1e-9,side) > 0
        if (wet !== prev) {
          for (let k = 0; k < 32; k++) {
            const mid = (a+b)/2
            if ((sample(x,mid,side)>0) === prev) a = mid
            else b = mid
          }
          levels.push((a+b)/2)
        }
        prev = wet
      }
    }
    const grid = new Grid(us,cuts(levels),this.faces)
    grid.evaluate(p,gas,(x,y)=>sample(x,y,-1,true)-sample(x,y,1,true))
  }
}
