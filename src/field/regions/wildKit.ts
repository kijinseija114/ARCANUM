import type { Ink, Masonry, Point } from '../village/geometry'
import type { Obstacle } from '../village/map'
import { dice, tau } from '../village/paint'

export function site(x: number, z: number, halfX: number, halfZ: number, height: number, yaw = 0): Obstacle {
  return { x, z, halfX, halfZ, height, yaw }
}

// Angles run from +Z towards +X, so adjoining sections share both their
// vertices and outward winding. Keep profiles local to the current frame.
export function ring(n: number, sample: (angle: number, index: number) => Point) {
  return Array.from({ length: n }, (_, i) => sample(tau * i / n, i))
}

export function band(m: Masonry, lower: Point[], upper: Point[], base: Ink, top = base, lit = true) {
  for (let i = 0; i < lower.length; i++) {
    const j = (i + 1) % lower.length
    m.quad(lower[i], lower[j], upper[j], upper[i], base, undefined, top, lit)
  }
}

export function cap(m: Masonry, rim: Point[], tip: Point, ink: Ink, lit = true) {
  // Each quad fans out from the tip into two neighbouring facets.
  const n = rim.length
  for (let i = 0; i < n; i += 2) {
    m.quad(tip, rim[i], rim[(i + 1) % n], rim[Math.min(i + 2, n) % n], ink, undefined, ink, lit)
  }
}

// One inventory for overlapping clumps. A bare part of a cell has no
// implied grass. Both geometry qualities use exactly the same roots.
export function scrubBeds(spots:readonly {x:number;z:number;h:number;brush:boolean}[],waterRatio:number){
  const patches=new Map<string,import('../../contracts/outdoors').FuelBed>()
  for(const {x,z,h,brush} of spots){
    if(Math.max(Math.abs(x),Math.abs(z))>=23)continue
    const u=Math.floor(x),v=Math.floor(z),key=u+','+v,r=Math.max(.185,h*.54)
    const b=patches.get(key)??{x0:u+1,x1:u,z0:v+1,z1:v,kind:'grass' as const,waterRatio}
    b.x0=Math.max(u,Math.min(b.x0,x-r))
    b.x1=Math.min(u+1,Math.max(b.x1,x+r))
    b.z0=Math.max(v,Math.min(b.z0,z-r))
    b.z1=Math.min(v+1,Math.max(b.z1,z+r))
    b.height=Math.max(b.height??0,h)
    if(brush)b.kind='brush'
    patches.set(key,b)
  }
  return [...patches.values()]
}

export type Palette = readonly [Ink, Ink, Ink]

// A broken silhouette for everything from mossy cobbles to blocks of ice.
// The base sinks beneath the terrain, hiding seams on sloping ground.
export function boulder(m: Masonry, [x, y, z]: Point, [w, h, d]: Point,
  [shade, mid, light]: Palette, seed: number, sides = 6) {
  const rand = dice(seed)
  const turn = tau * rand(), dx = .4 * rand() - .2, dz = .4 * rand() - .2
  const lower = ring(sides, t => [x + w * Math.sin(t + turn), y - h * .47, z + d * Math.cos(t + turn)])
  const ledge = ring(sides, t => {
    const r = .56 + rand() * .35
    return [x + w * (Math.sin(t + turn) * r + dx), y + h * (.43 + rand() * .43),
      z + d * (Math.cos(t + turn) * r + dz)]
  })
  band(m, lower, ledge, shade, mid)
  cap(m, ledge, [x + dx * w, y + h, z + dz * d], light)
}

// Blades sweep outward from a compact root. One kink in the profile keeps
// them legible from above as well as from the chase camera.
export function tuft(m: Masonry, rand: () => number, [x, y, z]: Point, height: number,
  shade: Ink, light: Ink, count: number, wind = 0) {
  const turn = rand() * tau
  for (let i = 0; i < count; i++) {
    const t = turn + tau * i / count, c = Math.cos(t), s = Math.sin(t)
    const h = (.43 + .6 * rand()) * height, w = (.09 + .06 * rand()) * height
    const r = height * rand() * .36, reach = r + height * (.19 + .57 * rand())
    const a = x + r * c, b = z + r * s, u = x + reach * c + wind * h, v = z + reach * s
    m.quad([a - s * w, y - .07, b + c * w], [a + s * w, y - .07, b - c * w],
      [u, y + h, v], [a * .64 + u * .36 - s * w, y + h * .65, b * .64 + v * .36 + c * w],
      shade, undefined, light)
  }
}
