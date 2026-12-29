import RAPIER from '@dimforge/rapier3d-compat'
import { PROPERTIES } from '../contracts/materials'
import { vec3, type Vec3 } from '../contracts/values'
import type { Body } from './arena'
import {plateBands,type Bend} from './plate-bands'
import { Floes, type FrostFace, type FloeOutlet } from './floes'

export interface FrostCell {
  x: number
  z: number
  kg: number
  heatJ: number
  /** Outside waterline, already including the floating ice's mass displacement. */
  level: number
  iceM: number
  broken: boolean
  flooded?: boolean
  stressPa: number
  loadN: number
}

export const ICE_DENSITY = 917
export const ICE_FRICTION = .08
const RHO = 1000, G = 9.81
const E = 8e9, NU = .33
// Effective flexural strength of a flaw-bearing sheet near the melting point.
export const SHEET_STRENGTH_PA = 1.2e6
const D = E / (12 * (1 - NU ** 2))
export const MIN_SHEET = .001
export interface IceFoot {
  x: number
  y: number
  z: number
  massKg: number
  speed?: number
  impactSpeed?: number
  yaw?: number
}

/** Same support plane as the solid proxy, within the exact column footprint. */
export function iceSupport(cells: readonly FrostCell[], dx: number, x: number, z: number, nx?: number) {
  let top: number | undefined
  if (!cells.length) return top
  // Terrain queries also run on every sample of the spell's sight line.
  // On a regular grid only the cell underfoot, or up to four when exactly
  // on an edge, can support the traveller. Keep the unordered API as well.
  const stride=nx??cells.length
  const u=nx?(x-cells[0].x)/dx:0,v=nx?(z-cells[0].z)/dx:0,half=.5+1e-8/dx
  const left=nx?Math.max(0,Math.ceil(u-half)):0
  const right=nx?Math.min(stride-1,Math.floor(u+half)):stride-1
  const first=nx?Math.max(0,Math.ceil(v-half)):0
  const last=nx?Math.min(cells.length/stride-1,Math.floor(v+half)):0
  for (let row=first;row<=last;row++) for(let col=left;col<=right;col++) {
    const c=cells[row*stride+col]
    if (c.broken || c.flooded || c.iceM < MIN_SHEET ||
        Math.abs(c.x - x) > dx * .5 + 1e-8 || Math.abs(c.z - z) > dx * .5 + 1e-8) continue
    top = Math.max(top ?? -Infinity, c.level + (1 - ICE_DENSITY / RHO) * c.iceM)
  }
  return top
}
const CONTACTS = (1 << 16) | 2 | 4
const ice = PROPERTIES.Ice
const LIQUID_J_KG = ice.latent + (ice.melt - ice.initial) * ice.cp

// The column's mass and enthalpy already include both phases. A plate is a
// collision proxy, never a second inventory of ice or of latent energy.
export function iceThickness(kg: number, heatJ: number, area: number) {
  if (kg <= 0 || area <= 0) return 0
  const solid = Math.max(0, Math.min(kg, (kg * LIQUID_J_KG - heatJ) / ice.latent))
  // Different evaluation orders of the latent plateau can leave a few
  // ulps of apparent ice after a full melt.
  return solid < kg * 1e-13 ? 0 : solid / (area * ICE_DENSITY)
}

type Edge = 0 | 1 | 2 | 3
interface Tile {
  collider: RAPIER.Collider
  y: number
  h: number
  touching: Set<Body>
  loadedThickness?: number
}
interface Support { body: Body; i: number; impulse: number }

// A curvature stencil stores B*w, scaled by grid pitch squared. With
// K = spring + sum(B' D B / dx²), only the active sheet needs a solve.
function deflection(spring: Float64Array, bends: Bend[], force: Float64Array) {
  const n = force.length
  const w = new Float64Array(n)
  const diagonal = spring.slice()
  const p = new Float64Array(n), ap = new Float64Array(n)
  const r = force.slice()
  for (const t of bends) {
    diagonal[t.i] += t.stiffness * t.center ** 2
    if (t.a >= 0) diagonal[t.a] += t.stiffness
    if (t.b >= 0) diagonal[t.b] += t.stiffness
  }
  let rz = 0
  for (let i = 0; i < n; i++) {
    p[i] = r[i] / diagonal[i]
    rz += p[i] * r[i]
  }
  // Diagonal-preconditioned conjugate gradients. A positive water spring
  // regularises unattached islands without bonding them across a crack.
  const tol = rz * 1e-14
  for (let it = 0; it < Math.min(2 * n, 96) && rz > tol; it++) {
    for (let i = 0; i < n; i++) ap[i] = spring[i] * p[i]
    for (const t of bends) {
      const moment = t.stiffness * curvature(t, p)
      ap[t.i] += t.center * moment
      if (t.a >= 0) ap[t.a] += moment
      if (t.b >= 0) ap[t.b] += moment
    }
    let pap = 0
    for (let i = 0; i < n; i++) pap += p[i] * ap[i]
    if (!(pap > 0)) break
    const alpha = rz / pap
    let next = 0
    for (let i = 0; i < n; i++) {
      w[i] += alpha * p[i]
      r[i] -= alpha * ap[i]
      next += r[i] * r[i] / diagonal[i]
    }
    for (let i = 0; i < n; i++) p[i] = r[i] / diagonal[i] + p[i] * next / rz
    rz = next
  }
  return w
}

function curvature(t: Bend, w: Float64Array) {
  return t.center * w[t.i] + (t.a >= 0 ? w[t.a] : 0) + (t.b >= 0 ? w[t.b] : 0)
}

/** Local surface ice in a square finite-volume grid, X index fastest. */
export class Frost {
  private readonly tiles = new Map<number, Tile>()
  private readonly inactive = new Map<number, RAPIER.Collider>()
  private readonly indices = new Map<number, number>()
  private readonly area: number
  private readonly floes: Floes
  refundJ=0
  private stride = 0
  private landing = 0
  private landingSteps = 0
  private planted = false
  constructor(
    private readonly physics: RAPIER.World,
    private readonly nx: number,
    private readonly nz: number,
    private readonly dx: number,
    private readonly cells: FrostCell[],
    private readonly sidePresent: (edge: Edge) => boolean = () => true,
  ) {
    this.area = dx * dx
    this.floes = new Floes(nx, nz, dx, cells, ICE_DENSITY, iceThickness, sidePresent)
  }

  drift(faces: readonly FrostFace[], dt: number, outlet?: FloeOutlet) {
    this.floes.advance(faces, dt, outlet)
  }

  snapshotFloes() { return this.floes.snapshot() }
  spinAt(c: FrostCell, p?:Vec3) { return this.floes.spinAt(c,p) }
  floeAt(c:FrostCell,p:Vec3) { return this.floes.floeAt(c,p) }
  get floeBreaks(){return this.floes.breaks}
  get floeDissipationJ(){return this.floes.lost}

  private release(i: number) {
    const tile = this.tiles.get(i)
    if (!tile) return
    this.indices.delete(tile.collider.handle)
    // Removing a whole strip from the broad phase during a CCD crossing
    // can invalidate Rapier's next sweep. Cache at most one proxy per
    // column, and remove every interaction immediately by its group mask.
    for (const b of tile.touching) if (b.rigid.isValid()) b.rigid.wakeUp()
    tile.collider.setCollisionGroups(0)
    this.inactive.set(i, tile.collider)
    this.tiles.delete(i)
  }

  /** Called after heat transport and before the Rapier step. */
  prepare() {
    for (const [i, c] of this.cells.entries()) {
      c.loadN = c.stressPa = 0
      const h = c.iceM = iceThickness(c.kg, c.heatJ, this.area)
      if (h < 1e-9) c.broken = c.flooded = false
      if (h < MIN_SHEET || c.broken || c.flooded) {
        this.release(i)
        continue
      }
      const y = c.level + (.5 - ICE_DENSITY / RHO) * h
      const tile = this.tiles.get(i)
      const half = this.dx / 2
      if (!tile) {
        // Terrain membership. Hit dynamic bodies and projectiles, not the
        // containing vessel, water sensors, other sheets or authored scenery.
        let collider = this.inactive.get(i)
        if (collider) {
          this.inactive.delete(i)
          collider.setHalfExtents({ x: half, y: h / 2, z: half })
          collider.setTranslation({ x: c.x, y, z: c.z })
          collider.setCollisionGroups(CONTACTS)
        } else {
          collider = this.physics.createCollider(RAPIER.ColliderDesc.cuboid(half, h / 2, half)
            .setTranslation(c.x, y, c.z).setCollisionGroups(CONTACTS)
            .setFriction(ICE_FRICTION).setRestitution(0))
        }
        this.tiles.set(i, { collider, y, h, touching: new Set() })
        this.indices.set(collider.handle, i)
      } else {
        if (Math.abs(tile.h - h) > 1e-6) {
          tile.collider.setHalfExtents({ x: half, y: h / 2, z: half })
          tile.h = h
        }
        if (Math.abs(tile.y - y) > 1e-6) {
          tile.collider.setTranslation({ x: c.x, y, z: c.z })
          tile.y = y
        }
      }
    }
  }

  // Sum impulses for the whole field tick. A fast collision elsewhere
  // may force the rigid solver to refresh its contacts many times before
  // the sheet flexes. Only the last manifold survives a call to step().
  private supports?:Support[]
  private previousStep=0
  collect(bodies:Iterable<Body>){
    if(!this.tiles.size)return
    const all=this.supports??=[]
    for(const hit of this.loads(bodies)){
      const old=all.find(h=>h.i===hit.i&&h.body===hit.body)
      if(old)old.impulse+=hit.impulse
      else all.push(hit)
    }
  }

  private loads(bodies: Iterable<Body>) {
    const hits: Support[] = []
    const n=this.physics.numSolverIterations,step=this.physics.timestep
    const warm=this.previousStep/step
    this.previousStep=step
    for (const body of bodies) {
      if (!body.dynamic || body.flowing || body.collider.isSensor()) continue
      this.physics.contactPairsWith(body.collider, other => {
        const i = this.indices.get(other.handle)
        if (i === undefined) return
        let impulse = 0
        this.physics.contactPair(body.collider, other, (m, flipped) => {
          const ny = m.normal().y * (flipped ? 1 : -1)
          for (let j = 0; j < m.numContacts(); j++) impulse += ny * m.contactImpulse(j)
        })
        if (!impulse) return
        // A persisted manifold carries one solver slice from the
        // previous interval. Its duration changes at a split contact.
        // A first impact has no such contribution.
        if (this.tiles.get(i)!.touching.has(body)) impulse *= n / (n + warm)
        hits.push({ i, body, impulse })
      })
    }
    for (const tile of this.tiles.values()) tile.touching.clear()
    for (const { i, body } of hits) this.tiles.get(i)!.touching.add(body)
    return hits
  }

  // The character capsule is kinematic, so it produces no usable reaction
  // against static terrain. Integrate the two boot soles separately instead.
  private footsteps(foot?: IceFoot) {
    const top = foot && this.tiles.size ? iceSupport(this.cells, this.dx, foot.x, foot.z, this.nx) : undefined
    if (!foot || !(foot.massKg > 0) || top === undefined || Math.abs(top - foot.y) > .06) {
      this.planted = false
      this.landingSteps = 0
      return
    }
    const dt = this.physics.timestep
    if (!this.planted && foot.impactSpeed && foot.impactSpeed > 0) {
      // A compliant stance arrests the incoming downward momentum over
      // 100 ms. Total additional impulse over the contact is m * delta-v.
      this.landingSteps = Math.max(1, Math.round(.1 / dt))
      this.landing = foot.massKg * foot.impactSpeed / (dt * this.landingSteps)
    }
    this.planted = true
    const speed = Math.abs(foot.speed ?? 0)
    this.stride = (this.stride + Math.PI * speed * dt / .68) % (2*Math.PI)
    const transfer = Math.sin(this.stride) * Math.min(1, speed / 1.4)
    const sin = Math.sin(foot.yaw ?? 0), cos = Math.cos(foot.yaw ?? 0)
    const x0 = this.cells[0].x - this.dx*.5, z0 = this.cells[0].z - this.dx*.5
    const weights = new Map<number, number>()
    let total = 0
    // 10 x 24 cm sole patches centred 16 cm apart, in actor space.
    for (const side of [-1,1]) for (const across of [-.0375,-.0125,.0125,.0375]) {
      for (let j = -5; j < 6; j += 2) {
        const x = .08*side + across, z = .02*j
        const a = Math.floor((foot.x + x*cos + z*sin - x0) / this.dx)
        const b = Math.floor((foot.z - x*sin + z*cos - z0) / this.dx)
        const i = b*this.nx + a
        if (a < 0 || b < 0 || a >= this.nx || b >= this.nz || !this.tiles.has(i)) continue
        const c = this.cells[i]
        if (Math.abs(c.level + .083*c.iceM - top) > .025) continue
        const share = 1 + side * transfer
        weights.set(i, (weights.get(i) ?? 0) + share)
        total += share
      }
    }
    if (total < 1e-6) { this.planted = false; this.landingSteps = 0; return }
    const loadN = foot.massKg*G + (this.landingSteps ? this.landing : 0)
    if (this.landingSteps) this.landingSteps--
    for (const [i, weight] of weights) this.cells[i].loadN += loadN*weight/total
    return { level:top, loadN, supported:true }
  }

  /** Integrate bearing reactions after solving contacts, before updating incoming velocities. */
  resolve(bodies: Iterable<Body>, foot?: IceFoot,
    contact?:(body:Body,index:number,area:number,thinning:number)=>void) {
    this.refundJ=0
    const bearing = this.footsteps(foot)
    if(!this.tiles.size) {
      this.floes.impact(bodies,this.physics.timestep)
      return
    }
    const active=Array.from(bodies)
    this.floes.impact(active,this.physics.timestep)
    const hits = this.supports??this.loads(active)
    this.supports=undefined
    for(const hit of hits)this.cells[hit.i].loadN+=hit.impulse/this.physics.timestep
    if (contact) {
      // Only a loaded contact bridges the air gap above a sheet. Spread
      // a body's footprint over the tiles that actually support it.
      for(const tile of this.tiles.values()) if(!tile.touching.size) tile.loadedThickness=undefined
      if(hits.length) {
        const count=new Map<Body,number>()
        for(const {body} of hits) count.set(body,(count.get(body)??0)+1)
        for(const {body,i} of hits) {
          const tile=this.tiles.get(i)!
          tile.loadedThickness??=tile.h
          const face=(body.shape==='Cube'?4:Math.PI)*body.size**2
          contact(body,i,Math.min(this.area,face/count.get(body)!),Math.max(0,tile.loadedThickness-tile.h))
        }
      }
    }
    if (!hits.length && !bearing) return
    const { nx, nz, area, cells } = this
    const spring = new Float64Array(cells.length).fill(RHO * G * area)
    const force = new Float64Array(cells.length)
    const bends: Bend[] = []
    for (const i of this.tiles.keys()) {
      const c = cells[i], h = c.iceM
      const x = i % nx, z = Math.floor(i / nx)
      force[i] = c.loadN
      // Ice through the full column bears directly on the floor.
      if (c.kg - h * ICE_DENSITY * area < 1e-8) spring[i] += E * area / h
      const stiffness = D * h ** 3 / area
      // Negative indices denote wall faces halfway between samples. A
      // bonded rim fixes the displacement and resists rotation. Free
      // edges, including recently failed neighbours, transmit no moment.
      const strip = (a: number, b: number, edge: 0 | 2) => {
        const left = a < 0 && this.sidePresent(edge)
        const right = b < 0 && this.sidePresent((edge + 1) as Edge)
        if (left || right) bends.push({ i, a: -1, b: -1, center: 2, stiffness })
        if (!(left || this.tiles.has(a)) || !(right || this.tiles.has(b))) return
        bends.push({ i, a, b, center: -2 - Number(left) - Number(right), stiffness })
      }
      strip(x ? i - 1 : -1, x + 1 < nx ? i + 1 : -1, 0)
      strip(z ? i - nx : -1, z + 1 < nz ? i + nx : -1, 2)
      // Local punching shear also applies to a one-cell patch.
      c.stressPa = Math.abs(c.loadN) / (4 * this.dx * h)
    }
    const w = Math.min(nx,nz)<=16
      ? plateBands(nx,spring,bends,force)
      : deflection(spring,bends,force)
    for (const t of bends) {
      const c = cells[t.i]
      const moment = t.stiffness * curvature(t, w)
      c.stressPa = Math.max(c.stressPa, 6 * Math.abs(moment) / c.iceM ** 2)
    }
    for (const i of this.tiles.keys()) {
      const c = cells[i]
      if (c.stressPa > SHEET_STRENGTH_PA) c.broken = true
      else if (w[i] > c.iceM * (1 - ICE_DENSITY / RHO)) c.flooded = true
      if (c.broken || c.flooded) this.release(i)
    }
    // The contact solve assumed an unbreakable sheet. Give back only the
    // unsupported part of its vertical impulse, capped by incident motion.
    for (const { i, body, impulse } of hits) {
      if (this.tiles.has(i)) continue
      const c = cells[i]
      const supported = c.broken ? SHEET_STRENGTH_PA / c.stressPa : c.iceM * (1 - ICE_DENSITY / RHO) / w[i]
      const vy = body.rigid.linvel().y
      const rejected = Math.min(Math.abs(impulse) * (1 - supported),
        Math.max(0, (vy - body.incoming.y) * Math.sign(impulse)) * body.mass)
      if (rejected > 0) {
        body.rigid.applyImpulse(vec3(0, -Math.sign(impulse) * rejected, 0), true)
        // The rigid solver already counted the initial contact as a loss.
        // Charge the recovered kinetic energy only once, even for several tiles.
        this.refundJ+=.5*body.mass*(body.rigid.linvel().y**2-vy**2)
      }
    }
    if (bearing && foot) {
      const top = iceSupport(this.cells, this.dx, foot.x, foot.z, this.nx)
      bearing.supported = top !== undefined && Math.abs(top - foot.y) <= .06
      this.planted = bearing.supported
    }
    return bearing
  }
}
