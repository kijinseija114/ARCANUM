import { type Masonry, type Point, tint } from '../village/geometry'
import type { Obstacle } from '../village/map'
import type { RegionModel } from './types'

const jade = 0x245365, ink = 0x24273f, red = 0xd74432, gold = 0xffc358
const marble = 0xf4e1c4, granite = 0xa39aa1

// Roofs share the same curved hip line. Tile, fascia and ridge glazes change
// with the building's place in the city hierarchy.
const glazes = {
  amber: [0xe28032, 0xffc150, 0xffe69a, 0x9a4025],
  kingfisher: [0x245166, 0x5eaeac, 0xb5e2c9, 0x193248],
  slate: [0x364463, 0x798ab2, 0xb6bdda, 0x252840],
  dusk: [0x493658, 0x977190, 0xe0b399, 0x33243c],
}
export type Glaze = keyof typeof glazes

export function roof(m: Masonry, y: number, width: number, depth: number, rise: number,
  glaze: Glaze, distant = false) {
  const [tile, light, edge, dark] = glazes[glaze]
  const royal = glaze === 'amber', ornate = royal && !distant
  const w = width / 2, d = depth / 2, ridge = Math.max(.14, w - d * .86)
  const tip = Math.min(d * .27, rise * .58), lip = Math.min(.22, .14 * rise)
  const bands = distant ? 2 : m.low ? 3 : 5
  for (const side of [false, true]) {
    const spacing = royal ? (m.low ? .53 : .34) : (m.low ? .68 : .41)
    const count = distant ? 4 : 2 * Math.ceil((side ? d : w) / spacing)
    for (const sign of [-1, 1]) {
      // u runs along an eave, t climbs inwards to the ridge. Both faces use
      // the very same corner samples, even when their tile counts differ.
      function at(u: number, t: number): Point {
        const x = w * (1 - t) + ridge * t, z = d * (1 - t) + .035 * t
        const curve = tip * u ** 6 * (1 - t) ** 2
        return [x * (side ? sign : u), y + rise * t * (.31 + .69 * t) + curve, z * (side ? u : sign)]
      }
      for (let i = 0; i < count; i++) {
        const u = 2 * i / count - 1, v = 2 * (i + 1) / count - 1
        const a = at(u, 0), b = at(v, 0)
        const c: Point = [b[0], b[1] - lip, b[2]], e: Point = [a[0], a[1] - lip, a[2]]
        const soffit = (p: Point): Point => [.77 * p[0], y - lip - .08, .77 * p[2]]
        m.quad(e, c, b, a, dark, undefined, edge)
        if (!distant) m.quad(e, c, soffit(c), soffit(e), jade, undefined, ink)
        const shade = (side ? (sign < 0 ? .9 : .61) : 1) * (i % 2 ? 1 : .88)
        for (let j = 0; j < bands; j++) {
          const t = j / bands, top = (j + 1) / bands
          const p = at(u, t), q = at(v, t), r = at(v, top), s = at(u, top)
          m.quad(p, q, r, s, tint(tile, shade * (.85 + t)), undefined, tint(light, shade))
          if (!distant && !m.low) {
            // A glazed roll on each seam catches a narrow band of sunlight.
            const roll = (b: Point, a: Point): Point =>
              [b[0] + .14 * (a[0] - b[0]), b[1] + .026, b[2] + .14 * (a[2] - b[2])]
            m.quad(p, roll(p, q), roll(s, r), s, light, undefined, edge)
          }
        }
      }
      if (!side && !distant) for (const end of [-1, 1]) {
        for (let j = 0; j < bands; j++) {
          m.beam(at(end, j / bands), at(end, (j + 1) / bands), lip * .56, lip * .48, edge, 5)
        }
        const [x, h, z] = at(end, 0)
        m.beam([x, h, z], [x + end * lip, h + lip * 1.95, z + sign * lip], lip * .67, .01, light, 5, edge)
      }
    }
  }
  if (!distant) m.box(0, y - lip - .12, 0, width * .77, .09, depth * .77, ink)
  m.box(0, y + rise, 0, ridge * 2 + lip, lip * 1.55, lip * 1.4, light)
  if (!distant) for (const sign of [-1, 1]) {
    const h = y + rise, x = sign * ridge
    m.beam([x - sign * lip * 2, h, 0], [x, h + lip, 0], lip * .73, lip * .99, edge)
    m.beam([x, h + lip, 0], [x + sign * lip, h + lip * (ornate ? 3.85 : 2.3), 0], lip, .016, light, 6, edge)
  }
}

// Repeated on the great doors, cresting and silk standards.
export function sunSeal(m: Masonry, x: number, y: number, z: number, radius: number, color = gold) {
  const point = (i: number, r: number): Point =>
    [x + Math.cos(i * Math.PI / 8) * r * radius, y + Math.sin(i * Math.PI / 8) * r * radius, z]
  for (let i = 0; i < 16; i++) {
    m.quad(point(i, .71), point(i + 1, .71), point(i + 1, .81), point(i, .81), color)
    if (i % 2 === 0) m.quad([x, y, z], point(i - 1, .27), point(i, i % 4 ? .62 : 1), point(i + 1, .27), color)
  }
}

export function lantern(m: Masonry, x: number, y: number, z: number, r: number) {
  m.glow(x,y,z, 5.2*r, 0xff792c)
  const axis = (v: number): Point => [x, y + v * r, z]
  const n = m.low ? 6 : 10
  m.beam(axis(-1.28), axis(-.78), r * .55, r, 0xbb2427, n, 0xff6832)
  m.beam(axis(-.78), axis(.78), r, r, 0xffb544, n, 0xff5730, false)
  m.beam(axis(.78), axis(1.28), r, r * .55, 0xff652c, n, 0x831f30)
  for (const s of [-1, 1]) m.box(x, y + s * 1.34 * r, z, r * 1.15, r * .23, r * 1.15, gold)
  m.beam(axis(-2.42), axis(-1.43), .17 * r, .095 * r, red, 5, gold)
}

export function lattice(m: Masonry, x: number, bottom: number, z: number, width: number, h: number,
  lit: boolean, frame: number) {
  if (lit) m.glow(x, bottom + h*.51, z+.07, Math.min(2.1,width*1.12), 0xff9b3d)
  m.panel(x, bottom, z, width, h, frame)
  m.panel(x, bottom + .075, z + .012, width - .14, h - .15, lit ? 0xffda87 : 0x77839b,
    undefined, lit ? 0xd86a37 : 0x2e304b)
  const n = Math.max(3, Math.floor(width / .26))
  for (let i = 1; i < n; i++) m.panel(x + width * (i / n - .5), bottom, z + .023, .035, h, frame)
  for (const f of [.18, .7, .82]) m.panel(x, bottom + h * f, z + .033, width, .042, frame)
}

const terrace: Obstacle = { x: 0, z: -18.6, halfX: 9.8, halfZ: 5.3, height: 10.45 }
const stair: Obstacle = { x: 0, z: terrace.z + terrace.halfZ + 2, halfX: 3.48, halfZ: 2, height: 1.66 }
const steps = 11, rise = 1.52
const doorway = terrace.z + 3.7
const front = terrace.z + terrace.halfZ
const hall = { ...terrace, z: terrace.z - (front - doorway)/2, halfZ: terrace.halfZ - (front - doorway)/2 }
const stairSides = [-1,1].flatMap(s => [
  { x: s * (stair.halfX - .16), z: stair.z, halfX: .14, halfZ: stair.halfZ, height: 1.52 },
  { x: s * 6.6, z: (front + doorway)/2, halfX: 3.2, halfZ: (front - doorway)/2, height: 2.4 },
  { x: s * 1.85, z: terrace.z + 4, halfX: .22, halfZ: .22, height: 2.82 },
])
// Both flights and the inlaid ramp meet the raised landing in front of the
// doors. A continuous walking surface keeps the chase camera steady.
function slopeY(z: number, centre: number) {
  const fraction = .5 - z / (2 * stair.halfZ)
  return rise * fraction + (.07 + centre * .14) * (1 - fraction) + .02 * fraction
}

function walkHeight(x: number, z: number) {
  if (Math.abs(x - stair.x) > stair.halfX || z > stair.z + stair.halfZ || z < doorway - .6) return 0
  if (z <= front) return rise + .02
  const centre = Math.min(1, Math.max(0, (1.1 - Math.abs(x - stair.x)) / .36))
  return slopeY(z - stair.z, centre)
}

export function balustrade(m: Masonry, x: number, y: number, z: number, length: number, count: number) {
  m.box(x, y + .31, z, length, .37, .11, granite)
  m.box(x, y + .51, z, length, .09, .17, marble)
  for (let i = 0; i <= count; i++) {
    const u = x + length * (i / count - .5)
    m.box(u, y + .34, z, .19, .68, .19, marble)
    m.box(u, y + .67, z, .24, .1, .24, marble)
    m.beam([u, y + .71, z], [u, y + .88, z], .125, .02, gold)
    if (i < count) {
      const v = u + length / (count * 2)
      m.panel(v, y + .174, z + .06, .65, .24, marble)
      m.panel(v, y + .211, z + .07, .548, .167, granite)
    }
  }
}

function foundation(m: Masonry) {
  const w = terrace.halfX * 2, d = terrace.halfZ * 2
  m.frame(terrace.x, 0, terrace.z)
  m.box(0, .77, 0, w - .25, 1.54, d - .25, granite)
  for (const y of [.13, 1.38]) m.box(0, y, 0, w, .26, d, marble)
  m.box(0, .85, 0, w - .09, .12, d - .09, marble)
  for (const s of [-1, 1]) {
    balustrade(m, 6.6 * s, 1.51, terrace.halfZ - .18, 6, 6)
    for (let i = 0; i < 6; i++) m.box((4.1 + i) * s, .75, terrace.halfZ - .1, .23, 1.08, .19, marble)
  }
  m.frame(stair.x, 0, stair.z)
  const n = steps, step = rise / n, from = stair.halfZ
  for (let i = 0; i < n; i++) {
    const z = from - 2 * from * (i + .5) / n
    const width = stair.halfX - .14 - .84
    for (const s of [-1,1]) {
      const x = s * (.84 + width / 2)
      m.box(x, step * (i + .5), -from * i / n, width, step, 2 * from * (1 - i / n), marble)
      m.box(x, step * (i + .86), z + from / n, width - .02, .028, .05, 0xffefda)
    }
  }
  // Carved central ramp flanked by two flights of steps.
  const slope = (x: number, z: number, h = 0): Point => [x, slopeY(z, 1) + h, z]
  m.quad(slope(-.84, from), slope(.84, from), slope(.84, -from), slope(-.84, -from), jade, undefined, ink)
  m.panel(0, 0, from + .029, 1.72, .2, granite)
  for (const s of [-1, 1]) {
    const edge = s * (stair.halfX - .14)
    m.quad([edge, 0, from], [edge, 0, -from], slope(edge, -from), slope(edge, from), granite)
    for (const x of [.86, stair.halfX - .16]) {
      m.beam(slope(x * s, from), slope(x * s, -from), .15, .15, marble, 8)
    }
    for (let i = 0; i < 3; i++) {
      const x = s * (stair.halfX - .16), z = from * (.94 - i)
      m.box(x, slope(x, z)[1] + .19, z, .28, .8, .28, marble)
      m.box(x, slope(x, z)[1] + .58, z, .35, .13, .35, marble)
      m.beam(slope(x, z, .635), slope(x, z, .85), .141, .018, gold)
    }
    m.beam(slope(s * 3.32, from, .44), slope(s * 3.32, -from, .44), .083, .083, marble)
  }
  for (let i = -1; i <= 1; i++) {
    const z = i * 1.26
    m.quad(slope(-.53, z, .01), slope(0, z + .54, .01), slope(.53, z, .01), slope(0, z - .54, .01), gold)
    m.quad(slope(-.39, z, .02), slope(0, z + .4, .02), slope(.39, z, .02), slope(0, z - .4, .02), jade)
    for (const s of [-1, 1]) {
      m.quad(slope(.682 * s, z - .22, .011), slope(.598 * s, z, .011),
        slope(.682 * s, z + .22, .011), slope(.756 * s, z, .011), gold)
      m.quad(slope(0, z, .029), slope(.045, z + .041 * s, .029), slope(0, z + .29 * s, .029),
        slope(-.045, z + .041 * s, .029), gold)
      m.quad(slope(0, z, .029), slope(.051 * s, z + .04, .029), slope(.29 * s, z, .029),
        slope(.051 * s, z - .04, .029), gold)
    }
  }
}

function throneHall(m: Masonry) {
  m.frame(terrace.x, 0, terrace.z)
  m.box(0, 3.3, 0, 15.9, 3.65, 7.2, 0xa42729)
  m.panel(0, 1.54, 3.62, 15.96, 3.24, 0x812532, undefined, 0x341e34)
  m.box(0, 4.47, 0, 16.7, .5, 8.55, jade)
  m.box(0, 4.26, 0, 16.78, .062, 8.63, gold)
  m.box(0, 4.65, 0, 16.84, .06, 8.69, 0x7dc3ac)
  for (const s of [-1, 1]) {
    m.panel(s * .84, 1.54, 3.665, 1.63, 2.65, 0xde3826, undefined, 0x781529)
    m.panel(s * 1.622, 1.55, 3.681, .034, 2.56, gold)
    for (const y of [1.609, 4.01]) m.panel(s * .84, y, 3.685, 1.59, .036, gold)
    for (let i = 0; i < 5; i++) {
      for (let j = 0; j < 7; j++) {
        const x = s * (.22 + i * .29), y = 1.8 + j * .344
        if (j > 1 && j < 5 && i < 2) continue
        m.panel(x, y, 3.69, .068, .068, gold)
      }
    }
    for (let i = 0; i < 3; i++) {
      const x = s * (2.85 + i * 2)
      lattice(m, x, 2.15, 3.66, 1.76, 1.92, true, 0x65222a)
      m.panel(x, 1.68, 3.66, 1.66, .37, 0xb2392a)
      for (const j of [-1, 1]) m.panel(x + j * .38, 1.74, 3.68, .67, .23, 0x74222e)
    }
    for (let i = 0; i < 4; i++) {
      const x = s * (1.85 + 2 * i), z = 4
      m.beam([x, 1.67, z], [x, 4.37, z], .191, .178, red, 10, 0x922339)
      for (const y of [1.68, 4.05]) {
        m.box(x, y, z, .52, .19, .52, y < 2 ? marble : jade)
        const ring = y < 2 ? y + .14 : y - .14
        m.beam([x, ring - .05, z], [x, ring + .05, z], .21, .22, gold, 8)
      }
      // Interlocking bracket arms extend from column to fascia.
      for (let k = 0; k < 3; k++) {
        m.box(x, 4.19 + .17 * k, z + .27, .59 + k * .37, .16, .56 + k * .27, [red, jade, 0x429387][k])
        m.panel(x, 4.16 + .17 * k, z + .56 + .135 * k, .56 + k * .37, .052, gold)
      }
      if (i % 2 === 1) lantern(m, x - s, 3.88, 4.52, .265)
    }
  }
  sunSeal(m, 0, 2.9, 3.73, .79)
  m.box(0, 4.34, 4.46, 2.82, .86, .18, gold)
  m.panel(0, 3.98, 4.56, 2.68, .72, ink, undefined, jade)
  for (let i = -1; i <= 1; i++) sunSeal(m, i * .74, 4.35, 4.57, i === 0 ? .36 : .232)
  roof(m, 5.08, 19.9, 10.55, 1.75, 'amber')

  m.box(0, 6.32, 0, 12.96, 1.98, 6.02, red)
  m.box(0, 6.91, 0, 13.44, .26, 6.46, jade)
  m.box(0, 7.02, 0, 13.46, .06, 6.48, gold)
  for (let i = -4; i <= 4; i++) {
    const x = i * 1.424
    lattice(m, x, 5.96, 3.045, 1.12, .83, true, 0x582639)
    m.box(x, 6.81, 3.33, .98, .18, .52, 0x419787)
    m.panel(x, 6.77, 3.6, .88, .045, gold)
    for (const s of [-1, 1]) m.box(x + s * .59, 6.43, 3.2, .12, .91, .21, red)
  }
  roof(m, 7.39, 16.84, 8.01, 2.04, 'amber')
  sunSeal(m, 0, 9.58, .035, .84, 0xffdc74)
}

export const palace: RegionModel = {
  walkHeight,
  overhangs: [
    { x: terrace.x, z: terrace.z + 4.16, halfX: 8.45, halfZ: .58, base: 3.87, height: 6.4 },
    { x: terrace.x, z: terrace.z + 4.47, halfX: 9.96, halfZ: .92, base: 4.96, height: 7.2 },
  ],
  doors: [{ x: terrace.x, z: doorway, yaw: 0, halfWidth: 1.48,
    id: 'hall', name: '承天殿', street: '王宫前朝', kind: 'throne' }],
  obstacles: [hall, ...stairSides],
  build(m: Masonry) {
    foundation(m)
    throneHall(m)
    m.frame()
  },
}
