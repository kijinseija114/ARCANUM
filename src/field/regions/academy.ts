import { tint, type Ink, type Masonry, type Point } from '../village/geometry'
import { dice, tau } from '../village/paint'
import { arch, blossoms, halo, pennant, plot, star, turn, type Plot } from './sacredKit'
import type { RegionModel } from './types'
import { living,member,planterTree,walls } from './living'

const ink = 0x292447, slate = 0x48436f, blue = 0x3556a0, violet = 0x654892
const ash = 0x8b8bc1, pearl = 0xd3cbef, brass = 0xda904e, gold = 0xffdc8b
// Preserve a few bright highlights through the field's night tint.
const ice = tint(0x69e8ff, 1.77), amber = tint(0xffd879, 1.71)
const sides = [-1, 1]

// All local +Z facades face into the quadrangle or one of the side courts.
const orrery = plot(0, -18.55, 4.48, 3.21, 10.85)
const spires = [
  plot(-6.22, -17.62, 1.98, 1.98, 12.08), plot(6.22, -17.62, 1.98, 1.98, 10.47),
  plot(-12.7, -14.12, 2.22, 2.22, 14.6, .8), plot(18.42, -13.79, 2.44, 2.44, 13.3, -.76),
  plot(-18.74, .11, 2.29, 2.29, 10.7, 1.56), plot(18.25, 14.1, 2.48, 2.48, 11.8, -2.2),
  plot(-6.17, 18.92, 1.98, 1.98, 10.9, 2.93), plot(6.17, 18.92, 1.98, 1.98, 9.8, -2.93),
]
const colleges = [
  plot(-11.14, -2.68, 3.46, 2.27, 7.62, 1.22), plot(11.57, -7.06, 3.15, 2.07, 8.07, -.98),
  plot(-19.05, -9.46, 3.92, 2.21, 7.11, 1.39), plot(14.23, 7.43, 3.74, 2.13, 7.64, -1.83),
  plot(-13.35, 13.28, 3.92, 2.4, 8.12, 2.52), plot(12.92, -19.85, 3.48, 1.76, 6.85, -.11),
]
const codices = [
  plot(-6.89, -.39, 1.04, .72, 3, .73), plot(6.03, 4.29, 1.04, .72, 3, -.87),
  plot(-8.08, -10.01, 1.04, .72, 3, .23), plot(-8.04, 10.73, 1.04, .72, 3, 2.17),
]
const trees = [
  [-5.7, -7.09, 4.3], [7.96, -11.9, 5.58], [6.57, -4.21, 4.07], [-9.5, 5.64, 5.68],
  [-3.72, 13.84, 4.27], [9.87, 13.78, 5.91], [19.04, -5.08, 5.26], [-18.47, 9.33, 5.77],
  [-10.21, -18.7, 5.81], [17.39, 19.43, 4.45], [-17.67, 18.43, 5.91],
].map(([x, z, h]) => plot(x, z, .8, .8, h))
const scopes = [plot(-13.53, 4.94, .86, 1.06, 2.76, -1.03), plot(13.07, 13.24, .86, 1.06, 2.76, .68)]
const lamps = [
  [-5.15, 4.53], [3.68, 4.84], [-3.65, -7.18], [3.71, -5.63], [-3.35, -13.3], [3.35, -13.3],
  [10.59, 3.36], [15.85, -3.41], [19.22, 3.33], [-3.5, 9.26], [3.56, 12.88], [3.5, 15.9],
  [-14.42, -5.02], [-8.3, -11.87], [-18.38, 14.7], [12.57, -13.5], [18.74, 8.59],
].map(([x, z]) => plot(x, z, .28, .28, 3.3, Math.atan2(-x, -z)))

function windowBay(m: Masonry, x: number, y: number, z: number, w: number, h: number, warm: boolean) {
  m.glow(x,y+h*.49,z+.07,Math.min(w*1.15,1.7),warm ? 0xffae57 : 0x76c6ff)
  arch(m, x, y, z, w, h, ink, slate, true)
  arch(m, x, y + .09, z + .019, w * .78, h - .27,
    warm ? 0xff954c : 0x657aee, warm ? amber : ice, true)
  const bar = warm ? 0x945260 : 0x394276
  m.panel(x, y + .09, z + .038, .053, h - .25, bar)
  for (const v of [.27, .59]) m.panel(x, y + h * v, z + .04, w * .83, .047, bar)
  m.panel(x, y, z + .055, w * 1.07, .085, brass, undefined, gold)
  if (!m.low || h > 2.16) {
    for (const s of sides) m.panel(x + s * w * .414, y + .05, z + .035, .027, h - .79 * w, ash)
    star(m, x, y + h * .59, z + .058, w * .128, w * .21, warm ? gold : ice)
  }
}

function gate(m: Masonry, z: number, scale: number) {
  const k = scale
  arch(m, 0, .05, z, k * 3.24, k * 4.45, ink, pearl, true)
  arch(m, 0, .11, z + .024, k * 2.94, k * 4.02, brass, gold, true)
  arch(m, 0, .11, z + .043, k * 2.71, k * 3.84, ink, 0x272451, true)
  arch(m, 0, .14, z + .062, k * 2.31, k * 3.39, 0x33204c, violet, true)
  for (const s of sides) {
    const x = s * k * .55
    windowBay(m, x, k, z + .09, .83 * k, 1.66 * k, true)
    m.panel(x, .2 * k, z + .072, .84 * k, .64 * k, ink, undefined, slate)
    m.box(s * k * 1.46, .95 * k, z + .077, .18, 1.9 * k, .17, ash)
    star(m, s * k * .155, .91 * k, z + .15, .084, .16, gold)
  }
  m.panel(0, .05, z + .083, .068, 3.36 * k, brass)
  halo(m, 0, k * 2.87, z + .104, .31 * k, .034, gold, 16)
  star(m, 0, k * 2.87, z + .11, .21 * k, .4 * k, ice)
  m.box(0, .095, z + .052, k * 3.52, .19, .39, pearl)
}

// One copper-lined mansard sweeps around the four faces, with ridges and
// bands following its change of slope. The top can carry an instrument.
function college(m: Masonry, p: Plot, index: number) {
  const { x, z, height, yaw } = p, observatory = p === orrery
  const eave = observatory ? 4.97 : height - 2.35
  const key='college'+(index-1)
  const bind=(part:string)=>m.bind(observatory?undefined:key+'-'+part)
  const roof = index % 3 === 1 ? violet : blue
  const w = p.halfX - .21, d = p.halfZ - .21
  m.frame(x, 0, z, yaw)
  for (const [y, h, o, c] of [
    [.25, .5, .2, slate], [.5, .11, .19, ash], [eave - .19, .23, .22, slate],
    [eave, .16, .43, ink], [eave + .083, .07, .46, gold],
  ]) {
    bind(y<=.5?'base':'roof')
    m.box(0, y, 0, 2 * (w + o), h, 2 * (d + o), c)
  }
  const h = observatory ? .9 : 2
  m.box(0, eave + h, 0, 2 * w - 1.74, .23, 2 * d - 1.74, slate)
  for (let j = 0; j < 4; j++) {
    const a = j % 2 ? d : w, b = j % 2 ? w : d
    bind(String(j))
    const front = j === 0, side = j % 2 === 1
    m.frame(x, 0, z, yaw + j * Math.PI / 2)
    const light = .85 + .19 * Math.cos(yaw + j * Math.PI / 2 + 1)
    m.panel(0, .45, b, a * 2, eave - .45, tint(0x615985, light), undefined, tint(0xb8b6dc, light))
    m.panel(0, eave - .88, b + .005, a * 2, .61, tint(0xb0add3, light), undefined, slate)
    for (const s of sides) {
      m.box(s * a, eave * .5, b, .25, eave, .25, slate)
      m.box(s * a, 1.72, b, .19, 2.31, .31, ash)
      m.box(s * a, 2.92, b, .28, .115, .36, brass)
    }
    if (front) {
      gate(m, b + .018, observatory ? 1 : .91)
      for (const s of sides) {
        const u = (a + 1.44) * .5
        windowBay(m, s * u, .89, b + .023, (a - 1.61) * .67, eave - 1.61, !index || s > 0)
        m.box(s * u, .86, b + .085, a - 1.56, .14, .23, slate)
        m.box(s * u, .937, b + .085, a - 1.56, .045, .245, gold)
        const top = eave - .36
        m.beam([s * .14, top - .89, b + .051], [s * 1.04, top, b + .051], .037, .037, brass)
        m.beam([s * 1.04, top, b + .051], [s * (a - .11), top, b + .051], .037, .037, brass)
        if (!observatory) {
          halo(m, s * 1.42, 3.72, b + .08, .29, .033, gold, 16)
          star(m, s * 1.42, 3.72, b + .1, .19, .38, ice)
        }
        if (observatory) pennant(m, s * 1.9, 4.47, b + .18, .73, 3.42, violet, gold, false)
      }
    } else {
      const n = side ? 2 : 4
      for (let i = 0; i < n; i++) {
        const u = ((i + .5) * 2 / n - 1) * a
        for (let k = 0; k < 2; k++) windowBay(m, u, .78 + k * (eave - .84) / 2, b + .018,
          a * 1.25 / n, (eave - 1.97) / 2, (i + index + k) % 3 !== 1)
      }
      m.box(0, (eave + .33) * .5, b, 2 * a + .21, .125, .35, slate)
    }
    bind('roof')
    const at = (t: number, f: number): Point => {
      const r = .46 - 1.4 * t ** .76
      return [f * (a + r), eave + .12 + (h - .12) * t, b + r]
    }
    const count = m.low ? 5 : 8
    for (let i = 0; i < count; i++) {
      const t = i / count, v = (i + 1) / count
      m.quad(at(t, -1), at(t, 1), at(v, 1), at(v, -1), tint(roof, .64), undefined, tint(roof, 1.35), true)
      m.beam(at(t, -1), at(v, -1), .052, .052, brass, 4)
    }
    for (const s of sides) {
      const [u, y, v] = at(1, s)
      m.beam([u, y, v], [u, y + .73, v], .122, .006, gold, 5)
    }
    if (side || observatory) continue
    // Small skylights break up the long slate faces.
    for (const s of sides) {
      const u = a * s * .55
      m.box(u, eave + .58, b - .26, 1.04, .95, .95, slate)
      arch(m, u, eave + .1, b + .23, 1.05, 1.54, ink, ash, true)
      windowBay(m, u, eave + .24, b + .255, .8, 1.13, true)
    }
  }
}

function tower(m: Masonry, p: Plot, index: number) {
  const { x, z, height: h, halfX: r, yaw } = p
  const e = h * .644, tile = index % 3 === 0 ? violet : blue
  m.frame(x, 0, z, yaw)
  turn(m, 0, 0, 8, 0, r, [
    [.51, r, slate, ash], [.62, r * .91, pearl], [2.85, r * .91, 0x625b88, ash],
    [2.98, r * 1.03, ink], [3.08, r * 1.03, brass], [3.23, r * .91, blue],
    [e - .39, r * .91, slate, 0xb5b0d7], [e - .16, r * 1.02, ink, ash],
    [e, r * 1.21, ink], [e + .12, r * 1.21, gold],
  ])
  const at = (t: number, a: number): Point => {
    const d = r * (1.19 * (1 - t) ** 1.63 + .026)
    return [d * Math.sin(a), e + .12 + t * (h - e - .75), d * Math.cos(a)]
  }
  for (let i = 0; i < 8; i++) {
    const a = (i - .5) * tau / 8, b = a + tau / 8
    const n = m.low ? 7 : 11
    for (let j = 0; j < n; j++) {
      const t = j / n, u = (j + 1) / n
      m.quad(at(t, a), at(t, b), at(u, b), at(u, a), tint(tile, .73), undefined, tint(tile, 1.55), true)
      if (j < n - 1) m.beam(at(t, a), at(u, a), .035, .034, brass, 3)
    }
    m.beam(at(.54, a), at(.54, b), .05, .05, gold)
    if (i % 2 === 0) {
      const [u, y, v] = at(0, a)
      m.beam([u, y + .46, v], [u, y - .7, v], .007, .036, brass)
      turn(m, u, v, 5, y - 1.05, .008, [[y - .7, .115, 0x839dfa, ice], [y - .55, .008, ice]], false)
    }
  }
  turn(m, 0, 0, 8, h - .9, .155, [[h - .65, .14, brass], [h - .47, .22, gold], [h, .008, gold]])
  for (let i = 0; i < 8; i++) {
    m.frame(x, 0, z, yaw + i * tau / 8)
    const d = r * .91 * Math.cos(Math.PI / 8) + .016
    windowBay(m, 0, .94, d, r * .434, 1.67, i % 2 === 0)
    windowBay(m, 0, 3.48, d, r * .48, e - 4.18, (index + i) % 3 !== 2)
    m.box(r * .347, e / 2, d, .132, e, .147, pearl)
    if ((i + 1) % 4 === 0) pennant(m, 0, 3.27, d + .135, .75, 2.29, violet, gold, false)
  }
}

const axis = { x: orrery.x, y: 8.42, z: orrery.z }
const bookHeight = 1.92
type Assembly = NonNullable<RegionModel['moving']>[number]

function planetarium(m: Masonry) {
  m.frame(orrery.x, 0, orrery.z)
  turn(m, 0, 0, 16, 5.79, 2.22, [
    [6.08, 2.22, ink], [6.2, 1.81, gold], [6.46, 1.1, blue, ash], [6.46, 0, ink],
  ])
  star(m, 0, axis.y, .76, .48, .82, tint(0xfff5c8, 2.15))
  m.frame(orrery.x, 0, orrery.z + orrery.halfZ)
  halo(m, 0, 4.66, .31, .62, .09, brass)
  halo(m, 0, 4.66, .34, .52, .031, gold)
  star(m, 0, 4.66, .38, .39, .67, ice)
}

// Each planetary marker is part of its inclined ring, so it stays on the
// orbit as the nested mechanism turns about two different axes.
function orbit(m: Masonry, r: number, tilt: number, roll: number, thickness: number, c: Ink) {
  const at = (t: number, d = r): Point => {
    const x = d * Math.cos(t), y = d * Math.sin(t) * Math.cos(tilt)
    return [x * Math.cos(roll) - y * Math.sin(roll),
      x * Math.sin(roll) + y * Math.cos(roll), d * Math.sin(t) * Math.sin(tilt)]
  }
  const n = m.low ? 36 : 60
  for (let j = 0; j < n; j++) {
    const a = tau * j / n, b = tau * (j + 1) / n
    m.beam(at(a), at(b), thickness, thickness, c, 5, c, false)
    if (!roll && j % 3 === 0) m.beam(at(a, r - .21), at(a, r + .15), .04, .035, gold)
  }
  const [u, y, v] = at(roll * 3 + 2.36)
  turn(m, u, v, 8, y - .24, .012, [
    [y - .13, .185, violet, ash], [y, .226, gold], [y + .2, .14, gold], [y + .24, 0, pearl],
  ])
}

function lectern(m: Masonry, p: Plot) {
  m.frame(p.x, 0, p.z, p.yaw)
  turn(m, 0, 0, 8, 0, .74, [
    [.17, .74, slate], [.26, .62, ash], [.32, .63, brass], [.68, .35, slate, violet],
    [.75, .37, gold], [1.05, .72, slate], [1.13, .74, brass], [1.19, 0, ink],
  ])
}

// Both leaves are curved from spine to fore edge. Ink follows the same
// surface, so the calligraphy stays on the page from any camera angle.
function codex(m: Masonry, i: number) {
  for (const s of sides) {
    const page = (t: number, v: number, lift = 0): Point => [
      s * (.01 + t * .895), -.45 + v * .68 + t * .18 + .119 * Math.sin(t * Math.PI) + lift,
      .5 - v * .96 + lift,
    ]
    for (let k = 0; k < 5; k++) {
      const a = k / 5, b = (k + 1) / 5
      m.quad(page(a, 0), page(b, 0), page(b, 1), page(a, 1), 0xffd995, undefined, 0xffffe2)
      m.quad(page(a, 0, -.108), page(b, 0, -.108), page(b, 0), page(a, 0), brass, undefined, 0xffeab9)
      m.quad(page(a, 1, -.108), page(b, 1, -.108), page(b, 1), page(a, 1), gold, undefined, pearl)
    }
    m.quad(page(1, 0, -.108), page(1, 1, -.108), page(1, 1), page(1, 0), brass, undefined, gold)
    m.quad(page(0, -.06, -.12), page(1.064, -.06, -.12), page(1.064, 1.06, -.12),
      page(0, 1.06, -.12), violet, undefined, ink)
    for (const v of [0, 1]) m.beam(page(0, v, -.12), page(1.06, v, -.12), .035, .034, gold)
    for (let k = 1; k <= 7; k++) {
      const v = .11 + .1 * k
      for (let j = 0; j < 4 - (k % 3 === 0 ? 1 : 0); j++) {
        const t = .12 + j * .19
        m.beam(page(t, v, .012), page(t + .16, v, .012), .011, .011, k === 7 ? brass : slate, 3)
      }
    }
  }
  m.beam([0, -.52, .52], [0, .2, -.51], .074, .074, brass)
  halo(m, 0, .71, .06, .29, .024, gold)
  star(m, 0, .71, .063, .17, .36, i % 2 ? ice : gold)
}

function telescope(m: Masonry, p: Plot) {
  m.frame(p.x, 0, p.z, p.yaw)
  for (let i = 0; i < 3; i++) {
    const a = tau * i / 3
    m.beam([.81 * Math.cos(a), 0, .81 * Math.sin(a)], [0, 1.49, 0], .058, .117, 0x865269, 6)
  }
  turn(m, 0, 0, 8, 1.23, .26, [[1.44, .35, brass], [1.47, .35, gold], [1.8, .2, slate]])
  const at = (t: number): Point => [0, 1.77 + t * .59, t]
  for (const [a, b, r] of [[-1.1, -.52, .15], [-.52, .06, .22], [.06, 1.2, .29]]) {
    m.beam(at(a), at(b), r, r, blue, 12)
    for (const u of [a, b - .1]) m.beam(at(u), at(u + .1), r + .038, r + .038, brass, 12, gold)
  }
  m.beam(at(1.2), at(1.23), .29, 0, 0x4287cf, 12, ice, false)
  m.beam(at(-1.1), at(-1.12), .15, 0, ink, 8)
}

function wisteria(m: Masonry, p: Plot, i: number) {
  const rand = dice(1904 + i), h = p.height
  m.frame(p.x, 0, p.z, p.yaw)
  const key='vine'+i
  m.bind(key+'-bed')
  turn(m, 0, 0, 10, 0, .83, [[.245, .83, slate], [.295, .86, brass], [.335, .86, pearl], [.335, 0, ink]])
  m.bind(key)
  blossoms(m, 0, .33, 0, .79, 0x429895, 0xe3a3ff, 367 + i)
  const fork: Point = [.22, h * .39, .07]
  m.beam([0, .25, 0], fork, .39, .217, 0x463457, 8, 0x654669)
  m.bind(key+'-leaves')
  const leaf = i % 3 === 2 ? 0x514caa : 0x743f9e, tip = i % 3 === 2 ? 0x85c5ff : 0xe094ff
  const n = m.low ? 10 : 14
  for (let j = 0; j < n; j++) {
    const a = j * 2.4, d = Math.sqrt(j / n) * h * .27
    const x = d * Math.cos(a), z = d * Math.sin(a), y = h * (.88 - j / n * .21 + .05 * rand())
    const radius = h * (.135 + .083 * rand())
    m.beam(fork, [x, y, z], .114, .045, ink, 5, 0x715686)
    turn(m, x, z, m.low ? 6 : 8, y - radius * .61, .11, [
      [y - .22 * radius, radius, 0x383068, leaf], [y + .29 * radius, radius * .92, leaf, tip],
      [y + .62 * radius, radius * .61, tip], [y + .73 * radius, 0, tip, pearl],
    ])
    for (let k = 0; k < (m.low ? 3 : 6); k++) {
      const u = x + radius * .82 * Math.cos(a + k * 2.4), v = z + radius * .82 * Math.sin(a + k * 2.4)
      const t = y + radius * (.15 + rand() * .24), r = radius * (.19 + rand() * .17)
      turn(m, u, v, 4, t - .18, .026, [
        [t, r, leaf, tip], [t + r * .61, .014, tip, tint(tip, 1.36)],
      ])
    }
    for (let k = 0; k < (m.low ? 6 : 13); k++) {
      const u = x + radius * .82 * Math.cos(a + k * 2.4), v = z + radius * .82 * Math.sin(a + k * 2.4)
      const end = Math.max(2.13, y - radius * (.45 + rand() * 1.22))
      m.beam([u, y + .08, v], [u, end, v], .136, .018, leaf, 4, tip)
      if ((k + j) % 4 === 0) m.beam([u, end, v], [u, end - .18, v], .058, .01, ice, 4, gold, false)
    }
  }
}

function beacon(m: Masonry, p: Plot) {
  m.frame(p.x, 0, p.z, p.yaw)
  m.glow(0,2.71,0,1.68,0x57dbff,2.95)
  turn(m, 0, 0, 6, 0, .28, [
    [.24, .28, slate], [.41, .155, ash], [.5, .15, brass], [1.91, .09, ink, violet],
    [2.11, .31, brass], [2.22, .32, gold], [2.22, 0, slate],
  ])
  turn(m, 0, 0, 6, 2.27, .012, [[2.69, .216, 0x57baff, ice], [3.18, .003, ice, 0xf2ffff]], false)
  halo(m, 0, 2.65, 0, .412, .041, gold, 18)
}

function skyline(m: Masonry) {
  const rand = dice(537)
  for (let i = 0; i < 43; i++) {
    const a = tau * (i + .38) / 43
    if (Math.cos(a) < -.952 || Math.sin(a) > .98 || Math.cos(a) > .983) continue
    const d = (27 + 9 * rand()) / Math.max(Math.abs(Math.sin(a)), Math.abs(Math.cos(a)))
    const x = Math.sin(a) * d, z = Math.cos(a) * d
    const h = 4 + rand() * 10, r = 1.4 + rand() * 1.61
    m.frame(x, 0, z, a + Math.PI)
    turn(m, 0, 0, 8, -.3, r, [
      [h, r, ink, ash], [h + .18, r * 1.29, slate], [h + .34, r * 1.29, brass],
      [h + r * .78, r * .64, blue], [h + r * 2.11, .16, violet, blue], [h + r * 2.54, 0, gold],
    ])
    for (const s of [-1, 0, 1]) {
      m.frame(x, 0, z, a + Math.PI + s * tau / 8)
      m.panel(0, h - 2.36, r * .926, r * .27, 1.59, brass, undefined, gold)
    }
  }
}

export const academy: RegionModel = {
  obstacles: [orrery, ...spires, ...colleges.map(living), ...codices, ...trees.map(living), ...scopes, ...lamps],
  outdoors:{radius:23,members:[
    ...trees.flatMap((p,i)=>planterTree('vine'+i,p,.33,.39*p.height,.31,.295*p.height)),
    ...colleges.flatMap((p,i)=>[
      member('college'+i+'-base','masonry',{...p,height:.5}),
      ...walls('college'+i,{...p,height:p.height-.5},p.halfX-.21,p.halfZ-.21,p.height-2.85,.5),
    ]),
  ]},
  moving: [
    {
      pivot: axis,
      build(m) { orbit(m, 2.13, .12, 0, .086, gold) },
      animate(mesh, t) { mesh.rotation.z = t * .102 },
    },
    {
      pivot: axis,
      build(m) {
        orbit(m, 2.32, 1.18, .49, .081, brass)
        orbit(m, 1.71, .93, -.87, .068, gold)
        orbit(m, 1.41, 1.3, .99, .03, ice)
      },
      animate(mesh, t) { mesh.rotation.y = -t * .177 },
    },
    {
      pivot: axis,
      build(m) {
        turn(m, 0, 0, 10, -1.27, .007, [
          [-.26, .71, 0x7064ed, 0x3cb4ff], [.29, .71, 0x36ddff, ice], [1.26, .012, ice, 0xffffff],
        ])
      },
      animate(mesh, t) { mesh.rotation.y = t * .344 },
    },
    ...codices.map<Assembly>(({ x, z, yaw }, i) => ({
      pivot: { x, y: bookHeight, z, yaw },
      build(m) { codex(m, i) },
      animate(mesh, t) {
        mesh.position.y = .078 * Math.sin((1.05 + i * .087) * t) * (i % 2 ? -1 : 1)
        mesh.rotation.z = .026 * Math.sin((.69 + i * .051) * t)
      },
    })),
  ],
  build(m) {
    college(m, orrery, 0)
    planetarium(m)
    spires.forEach((p, i) => tower(m, p, i))
    colleges.forEach((p, i) => college(m, p, i + 1))
    trees.forEach((p, i) => wisteria(m, p, i))
    m.bind()
    codices.forEach(p => lectern(m, p))
    scopes.forEach(p => telescope(m, p))
    lamps.forEach(p => beacon(m, p))
    skyline(m)
    m.frame()
    m.glow(axis.x,axis.y,axis.z,3.9,0x56bdff)
  },
}
