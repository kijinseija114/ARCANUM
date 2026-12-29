import {outdoorRadius} from '../atlas/routes'
import { type Masonry, type Point, tint } from '../village/geometry'
import type { Obstacle } from '../village/map'
import { dice, tau } from '../village/paint'
import type { RegionModel } from './types'
import { living,member } from './living'

const sides = [-1, 1]
const oak = 0x9d5640, bark = 0x4d2e37, iron = 0x242334, copper = 0xd57d42, gold = 0xffb45b
const entrance = { x: 10, z: -17.85 }
const crane = { x: -10.7, z: -13.35, halfX: 2.64, halfZ: 2.26, height: 8.14, yaw: .09 }
const suspension = { reach: 6.55, height: 7.56, length: 3.92 }
const kiln = { x: -12.3, z: 14.6, halfX: 2.22, halfZ: 2.22, height: 6.4, yaw: 2.4 }
const cartStops = [-3.7, 12.4]
const crates = [
  [-6.04, -14.7, .21], [-15.5, -9.6, -.64], [14.63, -13.72, .29], [16.27, 4.72, -.72],
  [-13.1, 9.6, .72], [-8, 17, -.49], [4.8, 16.1, .12],
] as const
const veins = [
  [-8.47, -4.25, 1.28, 3.35], [-5.45, -18.37, 1.31, 2.32], [5.54, -13.51, 1.15, 2.96],
  [15.88, -8.7, 1.56, 4.2], [6.74, 4.86, 1.14, 2.04], [-8.52, 6.7, 1.43, 2.65],
  [-14.47, .59, 1.37, 4.21], [17.4, 11.7, 1.43, 3.78], [-5.6, 13.8, 1.25, 2.62],
  [4.12, 20.4, 1.03, 2.57], [-17.8, 12.1, 1.68, 4.82],
] as const
const cliffs = [
  [-17.9, -19.7, 4.52, 3.5, 9.42], [-10.48, -21, 3.85, 2.58, 6.66], [-5.85, -21.8, 2.35, 1.95, 5.48],
  [-20.4, -12.1, 3.02, 4.66, 7.71], [-19.3, -4.1, 3.52, 3.53, 4.9], [-20.8, 2.03, 2.72, 3.22, 8.18],
  [-19.66, 8.45, 2.63, 3.53, 4.03], [-20.61, 17.03, 3.27, 5.91, 9.16], [-13.25, 21.37, 4.45, 2.27, 5.1],
  [-5.26, 21.44, 3.93, 1.96, 3.09], [8.41, 21.83, 3.73, 2.07, 6.13], [17.6, 20.97, 4.16, 2.29, 7.85],
  [20.7, 14.62, 2.28, 5.85, 7.27], [20.49, 6.08, 2.17, 3.74, 5.34], [19.88, -2.23, 2.42, 4.55, 8.86],
  [20.73, -12.45, 2.81, 4.64, 6.85], [17.36, -20.6, 4.38, 3.58, 8.36], [5.46, -20.6, 1.84, 3.54, 6.82],
  [21.74, 21.61, 1.34, 2.05, 4.36],
] as const

// All the railway furniture follows the same easing curve, including the
// sleepers, cart axles and their oriented collision boxes.
function rail(z: number) {
  const u = Math.max(0, Math.min(1, (z + 16) / 13))
  const v = Math.max(0, Math.min(1, (z + 3) / 19))
  return {
    x: entrance.x - 3.25 * u * u * (3 - 2 * u) + 7 * v * v * (3 - 2 * v), z,
    yaw: Math.atan(-1.5 * u * (1 - u) + 42 / 19 * v * (1 - v)),
  }
}

function lamp(m: Masonry, x: number, y: number, z: number, k = 1) {
  m.glow(x,y,z,1.27*k,0xff9836,y < 4 ? 2.8 : 0)
  const ring = (h: number, a: number, next: number, b: number, color: number, top = color) =>
    m.beam([x, y + k * h, z], [x, y + k * next, z], k * a, k * b, color, 6, top, false)
  ring(-.37, .012, -.23, .23, iron, copper)
  ring(-.23, .19, .11, .21, 0xfc651d, 0xfffeb2)
  ring(.11, .21, .26, .13, 0xfffeb2, 0xff9c34)
  ring(.26, .26, .39, .056, iron, copper)
  for (const s of sides) {
    m.beam([x + s * .21 * k, y - .24 * k, z], [x + s * .21 * k, y + .29 * k, z], .021 * k, .021 * k, iron, 4)
  }
}

// Every rock has a skewed crown and a chipped ledge. Adjacent rings share
// vertices, so cracks in the silhouettes never expose the hollow interior.
function basalt(m: Masonry, x: number, z: number, w: number, d: number, h: number, seed: number, y = 0) {
  const rng = dice(seed), n = h < 1.2 || m.low ? 8 : 12
  const lean = (rng() - .5) * .38, skew = (rng() - .5) * .36
  const rim = Array.from({ length: n }, (_, j) => {
    const angle = (j + rng() * .42) * tau / n
    const k = .86 + rng() * .28
    return { x: k * Math.sin(angle), z: k * Math.cos(angle), lift: rng() * .16 }
  })
  const band = (ratio: number, width: number, grit: number) => rim.map((p): Point => [
    x + w * (p.x * width + ratio * lean),
    y + h * (ratio + p.lift * grit + p.x * .106 * ratio),
    z + d * (p.z * width + ratio * skew),
  ])
  const strata = [
    band(-.024, .99, 0), band(.28, 1, .83), band(.36, .89, .82),
    band(.69, .77, 1), band(.88, .49, .69), band(.96, .013, 0),
  ]
  const colors = [0x252337, 0x474156, 0x81667e, 0x4a475f, 0x77728a, 0x938c95]
  for (let i = 0; i < strata.length - 1; i++) {
    const lo = strata[i], hi = strata[i + 1]
    for (let j = 0; j < n; j++) {
      const next = (j + 1) % n, light = .69 + .6 * rng()
      m.quad(lo[j], lo[next], hi[next], hi[j],
        tint(colors[i], light), undefined, tint(colors[i + 1], light), true)
    }
  }
  const top = strata.at(-1)!
  for (let i = 0; i < n; i += 2) {
    m.quad([x + lean * w, y + h * .967, z + skew * d], top[i], top[i + 1], top[(i + 2) % n], 0x938c95)
    if (y > 0) m.quad([x, y, z], strata[0][i], strata[0][i + 1], strata[0][(i + 2) % n], 0x252337)
  }
}

function quartz(m: Masonry, x: number, y: number, z: number, r: number, h: number, dx: number, dz: number, violet: boolean) {
  const point = (i: number, level: number, radius: number): Point => {
    const a = i * tau / 6 + .28
    return [x + dx * level + r * radius * Math.cos(a), y + h * level, z + dz * level + r * radius * Math.sin(a)]
  }
  const base = violet ? 0x412768 : 0x144673, mid = violet ? 0xad68ff : 0x13d5ee
  const cap = violet ? 0xf6c7ff : 0x8cfff6
  for (let i = 0; i < 6; i++) {
    const value = [1.41, .72, 1.11, .49, .93, .71][i]
    const a = point(i, .15, 1), b = point(i + 1, .15, 1)
    const c = point(i + 1, .74, .86), d = point(i, .74, .86)
    m.quad(point(i, 0, .53), point(i + 1, 0, .53), b, a, 0x202040, undefined, tint(base, value))
    m.quad(a, b, c, d, tint(base, value), undefined, tint(mid, value))
    m.quad(d, c, point(i + 1, 1, .012), point(i, 1, .012), tint(cap, value), undefined, 0xfaffff)
    if (i % 3 === 1 && r > .19) {
      m.quad(point(i, .32, .976), point(i + .06, .34, .983), point(i + .083, .74, .92), point(i, .74, .89),
        mid, undefined, 0xe6ffff)
    }
  }
}

function geode(m: Masonry, x: number, y: number, z: number, r: number, h: number, seed: number) {
  m.glow(x,y+h*.55,z,Math.min(r*1.92,2.8),seed % 5 === 0 ? 0xbc7bff : 0x4ad4ff,y < .2 ? 2.95 : 0)
  const rng = dice(seed)
  basalt(m, x, z, r, r * .94, h * .19, seed, y)
  quartz(m, x, y + h * .08, z, r * .33, h, r * .19, -r * .18, seed % 5 === 0)
  for (let i = 0; i < (m.low ? 6 : 9); i++) {
    const a = i * 2.4 + seed, u = Math.cos(a), v = Math.sin(a)
    const k = (.42 + rng() * .44) * (i < 4 ? 1 : .52)
    const lean = r * (.22 + rng() * .64)
    quartz(m, x + u * r * .36, y + h * .036, z + v * r * .36, r * .29 * k, h * k, u * lean, v * lean, i % 3 === 1)
  }
}

function ravine(m: Masonry) {
  m.frame()
  cliffs.forEach(([x, z, w, d, h], i) => {
    basalt(m, x, z, w, d, h, 2537 + i * 17873)
    if (i % 3 === 0) geode(m, x, h * .79, z, 1.22, 2.47, i + 75)
  })
  veins.forEach(([x, z, r, h], i) => geode(m, x, 0, z, r, h, i + 29))
  const random = dice(643)
  for (const side of sides) {
    for (let i = 0; i < 32; i++) {
      const a = -35 + 70 * i / 32, b = side * (27 + random() * 8)
      const x = i % 2 ? a : b, z = i % 2 ? b : a
      if (z < 0 && Math.abs(x) < 9) continue
      const w = 3 + 3.1 * random(), d = 4 + 2.02 * random(), h = 7 + 13 * random()
      basalt(m, x, z, w, d, h, 91649 * i + side)
      if (i % 6 === 0) geode(m, x, h * .78, z, 1.8, 5.1, i + 27)
    }
  }
}

function spoil(m: Masonry) {
  m.frame()
  const random = dice(89151)
  const chip = (x: number, z: number, r: number, ore = false) => {
    const color = ore ? 0x468897 : random() < .6 ? 0x685467 : 0x55475d
    const top = ore ? 0x90dfde : random() < .5 ? 0xa48a82 : 0x897e90
    m.beam([x, .003, z], [x, r * (.57 + random() * .42), z], r, .009, color, 5, top)
  }
  for (let i = 0; i < (m.low ? 490 : 1150); i++) {
    const p = rail(-17.5 + random() * 34.67)
    const offset = i % 3 ? (.88 + random() * .59) * (i % 2 ? 1 : -1) : random() - .5
    chip(p.x + offset * Math.cos(p.yaw), p.z - offset * Math.sin(p.yaw), .041 + random() * .107)
  }
  for (const [x, z, r] of veins) {
    for (let i = 0; i < (m.low ? 39 : 84); i++) {
      const a = random() * tau, d = r * (.68 + random() ** 2 * 1.34)
      const u = x + Math.sin(a) * d, v = z + Math.cos(a) * d
      if (Math.abs(u) < 2.94 || Math.hypot(u, v) < 5.37) continue
      const size = .06 + .208 * random() * r / d
      if (i % 9) chip(u, v, size, i % 4 === 0)
      else quartz(m, u, .004, v, size * .43, size * 1.32, size * .79, size * .24, i % 2 === 0)
    }
  }
  for (const [x, z, w, d] of cliffs) {
    for (let i = 0; i < (m.low ? 24 : 68); i++) {
      const a = random() * tau, k = 1 + .5 * random()
      const u = x + Math.sin(a) * k * w, v = z + Math.cos(a) * k * d
      if (Math.abs(u) < 2.96 || Math.max(Math.abs(u), Math.abs(v)) > 22) continue
      chip(u, v, .12 + .21 * random())
    }
  }
}

// The rock lining stays in place. Each timber bent is free to fail
// independently, including the ones tucked inside the tunnel.
const bents=Array.from({length:4},(_,i)=>{
  const x=entrance.x,z=entrance.z-i*2.27,key='bent'+i
  return [
    ...sides.map(s=>member(key+'-'+s,'post',{x:x+2.56*s,z,halfX:.214,halfZ:.24,height:3.42})),
    member(key+'-arch','roof',{x,z,halfX:2.62,halfZ:.21,height:1.73},3.42),
  ]
}).flat()

function adit(m: Masonry) {
  m.frame(entrance.x, 0, entrance.z)
  const rise = 2.49, radius = 2.56, segments = 12, depth = 7.16
  const arch = (i: number, r: number, z: number): Point => {
    const a = Math.PI * i / segments
    return [r * Math.cos(a), rise + r * Math.sin(a), z]
  }
  // A real recess instead of a black facade. Each new bent is a little
  // darker, and the rails continue past the last pair into shadow.
  m.panel(0, -.04, -depth, 6.51, 5.89, 0x09091c, undefined, 0x191831)
  m.quad([-radius, .012, 0], [radius, .012, 0], [radius, .012, -depth], [-radius, .012, -depth], 0x433543, undefined, 0x0d0a19)
  for (let k = 0; k < 4; k++) {
    const z = -k * 2.27, shade = .97 * Math.pow(.53, k)
    for (const s of sides) {
      const x = s * radius
      m.bind('bent'+k+'-'+s)
      m.box(x, rise * .51, z, .43, rise * 1.02, .49, tint(oak, shade))
      for (const y of [.29, 2.14]) m.box(x, y, z, .49, .24, .53, tint(iron, shade))
      m.beam([x, 1.57, z], [x * .69, 3.75, z], .13, .145, tint(oak, shade), 5)
      m.bind()
      if (k !== 0) continue
      m.quad([x, 0, 0], [x, 0, -depth], [x, rise, -depth], [x, rise, 0], 0x171629, undefined, 0x333047)
      m.box(x * 1.24, rise * .5, -.31, .99, rise, .72, 0x615062)
      m.box(x * 1.23, .33, .1, 1.24, .67, 1.1, 0x43394b)
      m.box(x * 1.23, .7, .1, 1.26, .16, 1.15, copper)
      m.box(x * 1.23, 1.67, .23, .55, 1.9, .42, bark)
      m.box(x * 1.23, 2.71, .42, .72, .19, 1.08, iron)
      m.beam([x * 1.23, 2.74, .91], [x * 1.23, 2.29, .91], .031, .031, copper)
      lamp(m, x * 1.23, 1.93, .91, 1.24)
    }
    for (let i = 0; i < segments; i++) {
      m.bind('bent'+k+'-arch')
      m.beam(arch(i, radius - .11, z), arch(i + 1, radius - .11, z), .223, .223, tint(oak, shade), 6)
      m.bind()
      if (k !== 0) continue
      m.quad(arch(i, radius, 0), arch(i + 1, radius, 0), arch(i + 1, radius, -depth), arch(i, radius, -depth),
        i % 2 ? 0x483c49 : 0x423447, undefined, 0x121021)
      const a = arch(i, radius, .06), b = arch(i + 1, radius, .06)
      const c = arch(i + 1, 3.62, .18), d = arch(i, 3.62, .18)
      m.quad(a, b, c, d, 0x2a2432, undefined, 0x816774)
      m.quad(arch(i + .031, 2.7, .28), arch(i + .969, 2.7, .28), arch(i + .969, 3.59, .24), arch(i + .031, 3.59, .24),
        i % 2 ? 0x5b4857 : 0x6f5865, undefined, 0xb98c73)
      m.beam(arch(i, 2.68, .31), arch(i + 1, 2.68, .31), .076, .076, copper, 5)
      m.beam(arch(i, 3.61, .31), arch(i + 1, 3.61, .31), .12, .12, bark, 5)
      const [u, v] = arch(i + .5, 3.18, 0)
      m.box(u, v, .29, .122, .122, .135, gold)
    }
  }
  const random = dice(34321)
  const crest = Array.from({ length: segments + 1 }, (_, i) => arch(i, 4.34 + 1.33 * random(), -1.82 - random()))
  for (let i = 0; i < segments; i++) {
    const a = crest[i], b = crest[i + 1]
    const edge = (j: number): Point => [5.41 * (1 - 2 * j / segments), 4.61 + 2.14 * Math.sin(j * Math.PI / segments), -7]
    m.quad(arch(i, 3.58, .16), arch(i + 1, 3.58, .16), b, a,
      0x282235, undefined, i % 2 ? 0x736079 : 0x958394)
    m.quad(a, b, edge(i + 1), edge(i), 0x7c748d, undefined, 0x52465e)
  }
  m.box(0, 5.67, .37, 1.44, .68, .22, bark)
  for (const s of sides) {
    m.beam([0, 6.65, .57], [s * .74, 5.7, .57], .079, .079, gold, 5)
    m.beam([0, 4.78, .57], [s * .74, 5.7, .57], .079, .079, copper, 5)
  }
  quartz(m, 0, 5.02, .61, .38, 1.33, 0, 0, false)
  geode(m, -.68, 6.22, -2.91, 1.62, 3.53, 103)
  for (const s of sides) geode(m, s * 2.29, 0, -5.38, .64, 1.55, s * 38)
}

function wheel(m: Masonry, x: number, y: number, z: number, r: number, face: 'x' | 'z', timber = false) {
  const n = r > .64 ? 20 : 10
  const at = (i: number, k: number, offset = 0): Point => {
    const u = k * r * Math.cos(i * tau / n), v = k * r * Math.sin(i * tau / n)
    return face === 'x' ? [x + offset, y + v, z + u] : [x + u, y + v, z + offset]
  }
  const w = .052 + r * .051
  const rim = timber ? oak : iron
  for (let i = 0; i < n; i++) {
    m.quad(at(i, 1, w), at(i + 1, 1, w), at(i + 1, 1, -w), at(i, 1, -w), rim, undefined, 0x705264)
    for (const side of sides) m.quad(at(i, 1, w * side), at(i + 1, 1, w * side),
      at(i + 1, .78, w * side), at(i, .78, w * side), timber ? gold : 0x7d7585, undefined, rim)
    m.quad(at(i, .78, w), at(i + 1, .78, w), at(i + 1, .78, -w), at(i, .78, -w), rim)
    if (i % 2 === 0) {
      m.beam(at(0, 0), at(i, .92), r * .078, r * .052, timber ? oak : iron, 5)
      if (timber) m.beam(at(i, .88, w), at(i, .88, w + .058), .057, .048, iron, 6)
    }
  }
  m.beam(at(0, 0, -w * 1.54), at(0, 0, w * 1.54), r * .21, r * .21, iron, 8)
  for (const s of sides) m.beam(at(0, 0, s * w * 1.54), at(0, 0, s * w * 1.74), r * .21, .008, copper, 8)
}

function wagon(m: Masonry, seed: number) {
  m.box(0, .8, 0, 1.68, .28, 2.42, iron)
  for (const s of sides) {
    const z = s * .76
    m.beam([-.93, .485, z], [.93, .485, z], .11, .11, iron)
    for (const t of sides) {
      wheel(m, .69 * t, .485, z, .328, 'x')
      m.beam([.74 * t, .91, .98 * s], [.95 * t, 1.83, 1.23 * s], .091, .093, iron, 4)
      m.beam([.74 * t, .91, .32 * s], [.95 * t, 1.83, .42 * s], .067, .08, copper, 4)
    }
    m.quad([-.74, .91, .98 * s], [.74, .91, .98 * s], [.95, 1.83, 1.23 * s], [-.95, 1.83, 1.23 * s], 0x393044, undefined, 0x805565)
    m.quad([.74 * s, .91, -.98], [.74 * s, .91, .98], [.95 * s, 1.83, 1.23], [.95 * s, 1.83, -1.23], 0x413342, undefined, 0x99705a)
    m.box(.95 * s, 1.83, 0, .11, .146, 2.52, iron)
    m.box(0, 1.83, 1.23 * s, 1.99, .146, .11, iron)
    for (const y of [.99, 1.59]) m.box(0, y, (1.01 + (y - .91) * .27) * s, 1.64, .079, .089, copper)
  }
  geode(m, 0, 1.49, 0, .87, 1.12, seed)
  m.box(0, 1.51, 0, 1.69, .21, 2.16, iron)
}

function railway(m: Masonry) {
  const random = dice(873)
  const track = (z: number, offset: number, y: number): Point => {
    const p = rail(z)
    return [p.x + offset * Math.cos(p.yaw), y, p.z - offset * Math.sin(p.yaw)]
  }
  for (let z = -24.5; z < 17.5; z += .625) {
    const p = rail(z)
    m.frame(p.x, 0, p.z, p.yaw)
    m.box(0, .052, 0, 1.96 + random() * .22, .107, .225, random() < .5 ? bark : 0x814432)
    if (!m.low) for (const s of sides) m.box(s * .81, .125, 0, .081, .062, .089, iron)
    m.frame()
    for (const s of sides) {
      const x = s * .69, next = z + .625
      for (const t of sides) {
        const u = x + t * .047
        m.quad(track(z, u, .096), track(next, u, .096), track(next, u, .18), track(z, u, .18), iron, undefined, 0x77636c)
      }
      m.quad(track(z, x - .056, .181), track(next, x - .056, .181), track(next, x + .056, .181), track(z, x + .056, .181),
        0x837682, undefined, 0xcfb9aa)
    }
  }
  cartStops.forEach((z, i) => {
    m.bind('cart'+i)
    const p = rail(z)
    m.frame(p.x, 0, p.z, p.yaw)
    wagon(m, i + 54)
  })
  m.bind('buffer')
  const stop = rail(17.14)
  m.frame(stop.x, 0, stop.z)
  m.box(0, .78, 0, 2.34, .35, .29, oak)
  for (const s of sides) {
    m.box(.69 * s, .48, 0, .28, .96, .31, iron)
    m.beam([.69 * s, .04, .65], [.69 * s, .94, 0], .14, .14, bark, 4)
  }
}

function derrick(m: Masonry) {
  m.frame(crane.x, 0, crane.z, crane.yaw)
  m.box(0, .37, 0, 5.21, .74, 4.39, 0x554356)
  m.box(0, .81, 0, 5.42, .22, 4.57, bark)
  for (let i = -7; i <= 7; i++) m.box(i * .36, .96, 0, .337, .14, 4.49, i % 3 ? oak : 0xad6750)
  for (const side of sides) {
    const z = 1.29 * side
    // Tapered trestle with tension braces between the two decks.
    for (const s of sides) {
      m.beam([s * 2.06, 1.02, z], [s * .48, 7.79, z * .49], .323, .22, oak, 5, 0xcb7750)
      m.box(s * 2.06, 1.22, z, .68, .52, .66, iron)
      m.box(s * 2.06, 1.48, z, .7, .076, .68, copper)
      m.box(s * 2.06, .39, z * 1.72, .58, .72, .17, iron)
      for (const y of [.18, .62]) m.box(s * 2.06, y, z * 1.78, .089, .089, .059, gold)
      m.beam([s * 1.96, 1.38, z], [-s * 1.29, 4.53, .91 * side], .143, .129, bark, 4)
      m.beam([s * 1.29, 4.53, .91 * side], [-s * .54, 7.28, .69 * side], .117, .131, bark, 4)
      m.beam([s * 1.84, 2.13, 1.18 * side], [s * 1.36, 4.33, -.9 * side], .137, .148, oak, 4)
    }
    m.box(0, 4.53, .92 * side, 3.58, .34, .39, oak)
    m.box(0, 7.49, .76 * side, 1.98, .35, .49, bark)
    m.box(0, 7.73, .76 * side, 1.97, .088, .52, copper)
    // Triangulate the jib between two sloping chords.
    const joint = (i: number, upper: number): Point => [
      .55 + i * .92, 4.24 + i * .52 + upper * (.95 - i * .071), side * .49,
    ]
    for (let i = 0; i < 6; i++) {
      m.beam(joint(i, 0), joint(i + 1, 0), .161, .161, bark, 5)
      m.beam(joint(i, 1), joint(i + 1, 1), .127, .127, oak, 5)
      m.beam(joint(i, i % 2), joint(i + 1, 1 - i % 2), .091, .086, copper, 4)
      m.beam(joint(i, 0), joint(i, 1), .064, .061, iron, 4)
    }
    m.beam([0, 8.14, side * .42], joint(5, 1), .041, .041, iron)
    m.beam([-2.42, 3.55, side * .68], [0, 8.16, side * .42], .041, .041, iron)
    m.box(-2.17, 3.29, side * .66, .98, .89, .91, iron)
    m.box(-2.17, 3.38, side * .66, 1.06, .16, .97, copper)
  }
  m.beam([0, 2.86, -1.55], [0, 2.86, 2.17], .37, .34, bark, 10)
  for (let i = -11; i <= 11; i++) {
    m.beam([0, 2.86, .094 * i], [0, 2.86, .094 * i + .079], .55, .56, oak, 10, gold)
  }
  wheel(m, 0, 2.86, 1.76, 1.58, 'z', true)
  wheel(m, 0, 7.88, 0, .64, 'z', true)
  wheel(m, 6.07, 7.55, 0, .49, 'z', true)
  m.beam([-.37, 2.84, 0], [-.64, 7.91, 0], .063, .063, iron)
  m.beam([0, 8.51, 0], [6.07, 8.039, 0], .052, .052, iron)
  for (const s of sides) lamp(m, s * 2.13, 1.96, 1.71)
}

function basket(m: Masonry) {
  const h = -suspension.length
  m.beam([0, 0, 0], [0, h + 1.32, 0], .046, .046, iron)
  for (const s of sides) for (const t of sides) {
    m.beam([0, h + 1.37, 0], [s * .59, h + .4, t * .55], .033, .033, copper, 5)
  }
  m.beam([0, h - .4, 0], [0, h + .42, 0], .62, .85, bark, 8, oak)
  m.beam([0, h - .47, 0], [0, h - .3, 0], .62, .68, iron, 8)
  m.beam([0, h - .48, 0], [0, h - .47, 0], .009, .62, bark, 8)
  m.beam([0, h + .32, 0], [0, h + .45, 0], .86, .86, copper, 8)
  geode(m, 0, h + .19, 0, .76, .79, 16)
}

// The cable follows one parabola between the two southern cliff faces.
// The hangers meet vertices on that same line even if the sag changes.
function ropeway(m: Masonry) {
  m.frame()
  const start = -13.25, end = 17.6, z = 21.14
  const point = (i: number, side: number): Point => [
    start + (end - start) * i / 24, 7.91 + 2.37 * (i / 12 - 1) ** 2, z + side * .49,
  ]
  for (const x of [start, end]) {
    for (const s of sides) {
      for (const t of sides) {
        m.beam([x + t * 1.11, 3, z + s * .67], [x + t * .38, 10.23, z + s * .49], .25, .19, oak, 5)
        m.beam([x + t * .82, 6, z + s * .59], [x - t * .38, 9.86, z + s * .49], .113, .118, bark, 5)
      }
      wheel(m, x, 9.79, z + s * .49, .49, 'z', true)
    }
    m.box(x, 9.37, z, 2.11, .26, 1.66, copper)
    m.box(x, 7.63, z, 2.54, .24, 1.75, bark)
    lamp(m, x, 8.18, z - .86, 1.21)
  }
  for (const s of sides) {
    for (let i = 0; i < 24; i++) m.beam(point(i, s), point(i + 1, s), .041, .041, iron)
  }
  for (const i of [6, 17]) {
    const [x, y] = point(i, 0)
    for (const s of sides) {
      m.box(x, y, z + s * .49, .43, .17, .14, copper)
      for (const t of sides) m.beam(point(i, s), [x + t * .81, y - 1.43, z + s * .56], .048, .048, iron)
    }
    m.box(x, y - 1.86, z, 1.67, .87, 1.19, oak)
    for (const h of [1.43, 2.28]) m.box(x, y - h, z, 1.78, .13, 1.28, iron)
    for (const s of sides) m.box(x + s * .58, y - 1.86, z, .12, .99, 1.24, copper)
    geode(m, x, y - 1.46, z, .61, .83, i)
  }
}

function foundry(m: Masonry) {
  m.frame(kiln.x, 0, kiln.z, kiln.yaw)
  const band = (y: number, a: number, top: number, b: number, color: number, end = color) =>
    m.beam([0, y, 0], [0, top, 0], a, b, color, 10, end)
  band(0, 2.26, .53, 2.26, 0x342737, 0x694651)
  band(.5, 2.18, 2.54, 2.18, 0xa85e46, 0x67414c)
  band(2.53, 2.29, 2.78, 2.29, iron, copper)
  band(2.77, 2.19, 3.81, 1.22, 0x945044, 0x493143)
  band(3.8, 1.31, 4.03, 1.25, iron)
  band(4.02, 1.16, 6.14, .81, 0xb45034, 0x513c4a)
  band(6.13, .94, 6.4, .94, iron, copper)
  band(6.09, .81, 6.14, .012, 0xfe4a12, 0xffcf54)
  for (let i = 0; i < 10; i++) {
    m.frame(kiln.x, 0, kiln.z, kiln.yaw + i * tau / 10)
    m.box(.65, 1.54, 2.07, .126, 2, .14, iron)
    m.beam([.65, 2.75, 2.08], [.36, 3.81, 1.15], .068, .075, copper, 4)
    if (i % 2) continue
    m.panel(0, .64, 2.094, .98, 1.55, iron)
    m.panel(0, .74, 2.106, .77, 1.27, 0xffe976, undefined, 0xb52c19)
    m.glow(0,1.33,2.18,2.1,0xff6b22,3.57)
    for (let j = -1; j <= 1; j++) m.box(j * .23, 1.39, 2.14, .056, 1.36, .046, bark)
    m.box(0, .66, 2.12, 1.1, .16, .28, iron)
    m.box(0, 2.19, 2.12, 1.21, .19, .33, copper)
  }
}

function supplies(m: Masonry) {
  crates.forEach(([x, z, yaw], i) => {
    for (const s of sides) {
      m.bind('supply'+i+'-'+s)
      m.frame(x, 0, z, yaw)
      const [u, , v] = m.point(s * .64, 0, 0)
      m.box(s * .64, .56, 0, 1.14, 1.12, 1.14, 0x8b4834)
      for (let k = 0; k < 4; k++) {
        m.frame(u, 0, v, yaw + k * Math.PI / 2)
        for (const y of [.12, 1]) m.box(0, y, .59, 1.19, .14, .075, copper)
        m.box(-.509, .56, .6, .124, 1.126, .077, iron)
        m.beam([-.49, .14, .58], [.49, .95, .58], .093, .092, oak, 4)
      }
    }
    m.frame(x, 0, z, yaw)
    m.bind('supply'+i+'-1')
    if (i % 3 !== 0) geode(m, .57, 1.08, 0, .54, .76, 714 + i)
    m.bind('supply'+i+'--1')
    if (i % 3 === 2) {
      m.beam([-.61, 1.12, 0], [-.61, 1.18, 0], .412, .42, iron, 9)
      m.beam([-.61, 1.18, 0], [-.61, 1.78, 0], .39, .38, oak, 9, copper)
      m.beam([-.61, 1.78, 0], [-.61, 1.82, 0], .42, .01, iron, 9)
    } else {
      m.box(-.64, 1.17, 0, .4, .09, .4, iron)
      lamp(m, -.64, 1.52, 0)
    }
  })
}

const buffer={...rail(17.36),halfX:1.17,halfZ:.42,height:.98}
const carts=cartStops.map(z=>({...rail(z),halfX:.95,halfZ:1.23,height:2.62}))
export const mine: RegionModel = {
  outdoors:{radius:outdoorRadius('mine'),members:[
    ...bents,member('buffer','rail',buffer),
    ...carts.map((p,i)=>member('cart'+i,'rail',p)),
    ...crates.flatMap(([x,z,yaw],i)=>sides.map(s=>member('supply'+i+'-'+s,'rail',{
      x:x+.64*s*Math.cos(yaw),z:z-.64*s*Math.sin(yaw),yaw,halfX:.59,halfZ:.599,height:1.12,
    }))),
  ]},
  overhangs: [{ x: entrance.x, z: entrance.z - 3.5, halfX: 3, halfZ: 3.8, base: 4.04, height: 7 }],
  moving: [{
    pivot: {
      x: crane.x + suspension.reach * Math.cos(crane.yaw), y: suspension.height,
      z: crane.z - suspension.reach * Math.sin(crane.yaw), yaw: crane.yaw,
    },
    build: basket,
    animate(mesh, seconds) {
      mesh.rotation.z = .065 * Math.sin(seconds * Math.sqrt(9.81 / suspension.length))
    },
  }],
  obstacles: [
    crane, kiln,
    ...sides.map(s => ({ x: entrance.x + 3.32 * s, z: entrance.z - 2.1, halfX: .53, halfZ: 2.48, height: 5.69 })),
    ...cliffs.map(([x, z, w, d, height]) => ({ x, z, halfX: w * .88, halfZ: d * .88, height })),
    ...veins.map(([x, z, r, height]) => ({ x, z, halfX: r * .83, halfZ: r * .83, height })),
    ...carts.map(living),living(buffer),
    ...crates.map(([x, z, yaw]) => living({ x, z, yaw, halfX: 1.22, halfZ: .62, height: 1.84 })),
  ] satisfies Obstacle[],
  build(m) {
    ravine(m)
    spoil(m)
    adit(m)
    railway(m)
    m.bind()
    derrick(m)
    ropeway(m)
    foundry(m)
    supplies(m)
    m.bind()
    m.frame()
  },
}
