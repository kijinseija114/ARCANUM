import { vec3, type EntityHandle, type Vec3 } from '../contracts/values'
import type { ChamberFrame, WaterCell } from '../contracts/world'
import type { FieldOptions } from './field'
import type { Buoyancy } from './buoyancy'
import { WaterGeometry, groundHeight, type WaterBarrier } from './water-geometry'
import { liquidHeat, refreshWater } from './water-heat'
export { groundHeight, type WaterBarrier }

export interface WaterSample {
  source: EntityHandle
  jet?:boolean
  gravityDrive?: Vec3
  position: Vec3
  velocity: Vec3
  kg: number
  temperatureC: number
  heatJ?: number
  boilingC?: number
  previous?: readonly WaterCell[]
}

const DT = 1 / 60
const G = 9.81
const RHO = 1000
const H = .14
const FILM_KERNEL = 3 / (Math.PI * H ** 2)
const POLY6 = 315 / (64 * Math.PI)
const COUNT = 13

export class Parcel {
  gravityDrive?: Vec3
  vx = 0; vy = 0; vz = 0
  ax = 0; ay = 0; az = 0
  grounded = false
  supported = false
  density = 0
  film = 0
  volume = 0
  radius = 0
  depth = 0
  bead = 0
  kernel = 0

  constructor(public x: number, public y: number, public z: number, readonly parcelId = 0) {}

  resize(volume: number) {
    this.volume = volume
    this.bead = Math.cbrt(volume / (2 * Math.PI))
    this.kernel = Math.min(H, 4 * this.bead)
    this.reshape()
  }

  reshape() {
    const previous = this.depth
    // Contact footprints spread as a shallow film. An airborne parcel
    // has equal height and diameter. Both preserve π r² d = m/ρ.
    this.depth = this.grounded
      ? Math.min(2 * this.bead, Math.max(FILM_KERNEL * this.volume, this.film))
      : 2 * this.bead
    this.radius = Math.sqrt(this.volume / (Math.PI * this.depth))
    if (this.grounded) this.y += (this.depth - previous) / 2
  }
}

interface Pool { parcels: Parcel[]; vx: number; vy: number; vz: number }
interface Link { p: Parcel; q: Parcel; x: number; y: number; z: number; r: number; h: number }

const key = (p: Parcel) => Math.floor(p.x / H) + 2048 * Math.floor(p.y / H) + 4194304 * Math.floor(p.z / H)
const adjacent: number[] = []
for (let i = -1; i <= 1; i++) for (let j = -1; j <= 1; j++) for (let k = -1; k <= 1; k++) {
  const delta = i + j * 2048 + k * 4194304
  if (delta > 0) adjacent.push(delta)
}

// Pairwise pressure, including the vertical component. Every force on
// one particle has the opposite reaction on its neighbour, even between
// parcels belonging to different, partially evaporated sources.
function pressure(points: Parcel[], geometry: WaterGeometry, buoyancy?: Buoyancy) {
  const bins = new Map<number, Parcel[]>()
  const links: Link[] = []
  const grouped: [Parcel, Parcel][] = []
  for (const p of points) {
    const id = key(p), bin = bins.get(id)
    if (bin) bin.push(p)
    else bins.set(id, [p])
  }
  // Bound the number of pressure pairs at coincident releases. Dense
  // neighbours share a volume-weighted quadrature point only for this
  // force evaluation. Their individual mass, heat and trajectories survive.
  for (const bin of bins.values()) {
    if (bin.length > 48) {
      const samples = new Map<number, Parcel>()
      for (const p of bin) {
        const scale = 5 / H
        const id = Math.floor(p.x * scale) + 8192 * Math.floor(p.y * scale) +
          67108864 * Math.floor(p.z * scale) + (p.grounded ? 2 ** 44 : 0)
        let q = samples.get(id)
        if (!q) {
          q = new Parcel(0, 0, 0)
          q.grounded = p.grounded
          samples.set(id, q)
        }
        const weight = p.volume / (p.volume + q.volume)
        q.volume += p.volume
        q.x += (p.x - q.x) * weight
        q.y += (p.y - q.y) * weight
        q.z += (p.z - q.z) * weight
        q.vx += (p.vx - q.vx) * weight
        q.vy += (p.vy - q.vy) * weight
        q.vz += (p.vz - q.vz) * weight
        q.kernel += (p.kernel - q.kernel) * weight
        q.bead += (p.bead - q.bead) * weight
        grouped.push([p, q])
      }
      bin.length = 0
      for (const q of samples.values()) bin.push(q)
    }
    for (const p of bin) {
      p.ax = p.ay = p.az = 0
      p.density = POLY6 * p.volume / p.kernel ** 3
      p.film = FILM_KERNEL * p.volume
    }
  }
  const connect = (p: Parcel, q: Parcel) => {
    const x = p.x - q.x, y = p.y - q.y, z = p.z - q.z
    const r2 = x * x + y * y + z * z
    if (r2 >= H * H || geometry.blocked(p, q)) return
    const h = (p.kernel + q.kernel) / 2
    if (r2 < h * h) {
      const w = POLY6 * (1 - r2 / (h * h)) ** 3 / h ** 3
      p.density += q.volume * w
      q.density += p.volume * w
    }
    if (p.grounded && q.grounded) {
      // The bed carries the normal load. Hydrostatic head drives spreading
      // along the bed rather than turning shallow sheets into bouncing beads.
      const f = 1 - r2 / (H * H)
      p.film += q.volume * FILM_KERNEL * f * f
      q.film += p.volume * FILM_KERNEL * f * f
      const k = 4 * G * FILM_KERNEL * f / (H * H)
      p.ax += q.volume * k * x
      p.az += q.volume * k * z
      q.ax -= p.volume * k * x
      q.az -= p.volume * k * z
    }
    if (r2 < h * h) {
      links.push({ p, q, x, y, z, r: Math.sqrt(r2), h })
    }
  }
  for (const [id, bin] of bins) {
    for (let i = 0; i < bin.length; i++) for (let j = 0; j < i; j++) connect(bin[i], bin[j])
    for (const offset of adjacent) {
      const next = bins.get(id + offset)
      if (next) for (const p of bin) for (const q of next) connect(p, q)
    }
  }
  if (buoyancy?.active) buoyancy.support(bins, links)
  for (const link of links) {
    const { p, q, x, z, h } = link
    let { y, r } = link
    if (p.grounded && q.grounded) {
      if (Math.max(p.density, q.density) < 1) continue
      // A compressed layer can only expand away from a supporting floor.
      // Resolve the degenerate, coplanar normal using the available height.
      if (Math.abs(y) < h * .1) {
        y = (y < 0 ? -1 : 1) * h * .1
        r = Math.sqrt(x * x + y * y + z * z)
      }
    }
    if (r < 1e-8 || r >= h) continue
    // Weakly compressible pressure with a tensile cut-off. At the free
    // surface a short damped contact prevents isolated drops interpenetrating.
    const head = Math.max(0, p.density - 1) / p.density ** 2 + Math.max(0, q.density - 1) / q.density ** 2
    const k = 6 * POLY6 * 1.4 ** 2 * head * (1 - (r / h) ** 2) ** 2 / h ** 5
    const overlap = (p.bead + q.bead) - r
    const speed = ((p.vx - q.vx) * x + (p.vy - q.vy) * y + (p.vz - q.vz) * z) / r
    const repulse = overlap > 0 ? Math.max(0, 72 ** 2 * overlap - 36 * speed) : 0
    const a = k + repulse / ((p.volume + q.volume) * r * Math.max(1, p.density, q.density))
    p.ax += q.volume * a * x
    p.ay += q.volume * a * y
    p.az += q.volume * a * z
    q.ax -= p.volume * a * x
    q.ay -= p.volume * a * y
    q.az -= p.volume * a * z
    // Dissipate parcel-scale jitter in packed water. Normalizing the
    // symmetric kernel by the larger density bounds velocity relaxation
    // independently of the number of neighbours, retaining linear momentum.
    const density = Math.max(p.density, q.density)
    if (density > .65) {
      const rate = 40 * Math.min(1, (density - .65) / .35)
      const weight = rate * POLY6 * (1 - (r / h) ** 2) ** 3 / (density * h ** 3)
      const u = (q.vx - p.vx) * weight, v = (q.vy - p.vy) * weight, w = (q.vz - p.vz) * weight
      p.ax += q.volume * u
      p.ay += q.volume * v
      p.az += q.volume * w
      q.ax -= p.volume * u
      q.ay -= p.volume * v
      q.az -= p.volume * w
    }
  }
  for (const [p, q] of grouped) {
    p.supported = q.supported
    p.ax = q.ax
    p.ay = q.ay
    p.az = q.az
    p.density = q.density
    p.film = q.film
  }
}

const energy=(p:Parcel)=>.5*p.volume*RHO*(p.vx*p.vx+p.vy*p.vy+p.vz*p.vz)
export class WaterFlow {
  airWorkJ=0
  lostJ=0
  private pools = new Map<string, Pool>()
  private geometry: WaterGeometry

  constructor(private readonly field?: FieldOptions) { this.geometry = new WaterGeometry(field) }

  private release(sample: WaterSample, volume: number, count:number): Pool {
    const { x, y, z } = sample.position
    const parcels: Parcel[] = []
    const bed = groundHeight(this.field, x, z)
    const planar = y < bed + Math.cbrt(volume)
    // Twelve symmetric offsets around the centre preserve the launch
    // position. In air they sample a cuboctahedron, on a bed two rings.
    for (let i = 0; i < count; i++) {
      const p = new Parcel(x, y, z, i)
      p.resize(volume)
      if (planar) {
        const angle = (i + (i > 6 ? .5 : 0)) * Math.PI / 3
        const offset = i ? (i <= 6 ? .04 : .082) : 0
        this.geometry.move(p, offset * Math.cos(angle), -1e-6, offset * Math.sin(angle))
      } else {
        const a = p.bead * 1.45, sign = i - 1
        const dx = i && i <= 8 ? (sign & 1 ? a : -a) : 0
        const dy = i > 4 ? (sign & 2 ? a : -a) : 0
        const dz = i && i <= 4 ? (sign & 2 ? a : -a) : i > 8 ? (sign & 1 ? a : -a) : 0
        this.geometry.move(p, dx, dy, dz)
      }
      parcels.push(p)
    }
    return { parcels, vx: 0, vy: 0, vz: 0 }
  }

  step(samples: readonly WaterSample[], chambers: readonly ChamberFrame[] = [],
    obstacles?: readonly WaterBarrier[], wind?: (p: Vec3) => Vec3, buoyancy?: Buoyancy): WaterCell[] {
    this.airWorkJ=this.lostJ=0
    if (!samples.length) { this.pools.clear(); return [] }
    this.geometry.rebuild(chambers, obstacles)
    const live = new Map<string, Pool>()
    const sources = new Map<Pool, { sample: WaterSample; prior: Map<number, WaterCell>; deltaJ: number }>()
    const points: Parcel[] = []
    for (const sample of samples) {
      const id = sample.source.generation + '/' + sample.source.id
      if (!(sample.kg > 0) || live.has(id)) continue
      // A small jet packet is already a spatial sample of a stream.
      // Avoid spawning thirteen overlapping children for every wet port.
      const count=this.pools.get(id)?.parcels.length || (sample.jet && sample.kg<.12 ? 1 : COUNT)
      const volume = sample.kg / (RHO * count)
      const pool = this.pools.get(id) ?? this.release(sample, volume, count)
      live.set(id, pool)
      const prior = new Map<number, WaterCell>()
      let tracked = 0
      for (const c of sample.previous ?? []) {
        if (c.parcelId === undefined || c.source.id !== sample.source.id ||
          c.source.generation !== sample.source.generation) continue
        prior.set(c.parcelId, c)
        tracked += c.heatJ ?? liquidHeat(c.kg, c.temperatureC)
      }
      // Never redistribute the mass or enthalpy of an evaporated parcel.
      // Preserve any whole-body work done after the thermal pass.
      const deltaJ = prior.size && sample.heatJ !== undefined ? sample.heatJ - tracked : 0
      sources.set(pool, { sample, prior, deltaJ })
      if (prior.size) pool.parcels = pool.parcels.filter(p => (prior.get(p.parcelId)?.kg ?? 0) > 0)
      for (const p of pool.parcels) {
        const remaining = prior.get(p.parcelId)
        const size = remaining ? remaining.kg / RHO : volume
        if (size !== p.volume) p.resize(size)
        p.gravityDrive = sample.gravityDrive
        p.vx += sample.velocity.x - pool.vx
        p.vy += sample.velocity.y - pool.vy
        p.vz += sample.velocity.z - pool.vz
        points.push(p)
      }
    }
    this.pools = live
    const substeps = points.every(p => p.grounded && p.vy <= 0) ? 1 : 3
    const dt = DT / substeps, drag = Math.exp(-1.65 * dt)
    for (let i = 0; i < substeps; i++) {
      pressure(points, this.geometry, buoyancy)
      for (const p of points) {
        p.reshape()
        const startY = p.vy
        const drive = p.gravityDrive
        p.vx += (p.ax + (drive?.x ?? 0)) * dt
        p.vy += (p.ay - G + (drive?.y ?? 0)) * dt
        p.vz += (p.az + (drive?.z ?? 0)) * dt
        const before=energy(p)
        if (p.grounded) {
          p.vx *= drag
          p.vz *= drag
          this.lostJ+=before-energy(p)
        } else if (wind) {
          const u = wind(vec3(p.x, p.y, p.z))
          const x = p.vx - u.x, y = p.vy - u.y, z = p.vz - u.z
          const rate = .5 * 1.225 * .47 * Math.PI * p.radius ** 2 * Math.hypot(x, y, z) / (p.volume * RHO)
          const factor = rate * dt / (1 + rate * dt)
          p.vx -= factor * x
          p.vy -= factor * y
          p.vz -= factor * z
          this.airWorkJ+=energy(p)-before
        }
        const scale = Math.max(1, Math.hypot(p.vx, p.vy, p.vz) / 48)
        p.vx /= scale
        p.vy /= scale
        p.vz /= scale
        const dy = p.grounded ? p.vy * dt : (startY + p.vy) * .5 * dt
        const incident=energy(p),expected=p.y+dy
        this.geometry.move(p, p.vx * dt, dy, p.vz * dt)
        // Account for normal momentum stopped by a solid. Projection
        // back onto the surface recovers the overshot potential energy.
        this.lostJ+=Math.max(0,incident-energy(p)+G*p.volume*RHO*(expected-p.y))
      }
      buoyancy?.solve(points, this.geometry, dt, (i + 1) / substeps)
    }
    const cells: WaterCell[] = []
    for (const [pool, { sample, prior, deltaJ }] of sources) {
      pool.vx = pool.vy = pool.vz = 0
      for (const p of pool.parcels) {
        const previous = prior.get(p.parcelId)
        const kg = previous?.kg ?? sample.kg / pool.parcels.length
        const fraction = kg / sample.kg
        pool.vx += p.vx * fraction
        pool.vy += p.vy * fraction
        pool.vz += p.vz * fraction
        const heatJ = previous ? (previous.heatJ ?? liquidHeat(kg, previous.temperatureC)) + fraction * deltaJ
          : (sample.heatJ ?? liquidHeat(sample.kg, sample.temperatureC)) * fraction
        const c: WaterCell = {
          source: sample.source, parcelId: p.parcelId, kg, heatJ, temperatureC: sample.temperatureC,
          boilingC: previous?.boilingC ?? sample.boilingC ?? 100, meltFraction: previous?.meltFraction ?? 1,
          position: vec3(p.x, p.y, p.z), velocity: vec3(p.vx, p.vy, p.vz),
          depth: p.depth, radius: p.radius, grounded: p.grounded, densityKgM3: RHO * p.density,
        }
        if (previous || sample.heatJ !== undefined) refreshWater(c)
        cells.push(c)
      }
    }
    return cells
  }
}
