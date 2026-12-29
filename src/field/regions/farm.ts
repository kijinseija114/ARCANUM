import { vec3 } from '../../contracts/values'
import { coverKey, windExposure } from '../../contracts/outdoors'
import { type Masonry, type Point, tint } from '../village/geometry'
import type { Obstacle } from '../village/map'
import { dice, tau } from '../village/paint'
import type { RegionModel } from './types'
import {farmWell as well,wellPosts,wellStones} from './shore'
import {groundHeight} from './height'
import {living,member,tree,walls} from './living'
import {WindRotor} from '../village/breeze'

const timber = 0x593344, cedar = 0xa45e43, brass = 0xffbc58, jade = 0x327072
const signs = [-1, 1]
const mill = { x: -9.6, z: -18.25, halfX: 2.13, halfZ: 2.13, height: 10.3, yaw: .26 }
const axle = { height: 6.46, reach: 2.96 }
const stone=member('mill-base','masonry',{...mill,height:3.68})
const loft=member('mill-loft','wall',{...mill,halfX:1.65,halfZ:1.65,height:2.78},3.68)
const millHead=member('mill-cap','roof',{...mill,halfX:1.74,halfZ:1.74,height:mill.height-axle.height},axle.height)
const cottages = [
  { x: 9.4, z: -16.6, halfX: 3.14, halfZ: 2.69, height: 6.72, yaw: -.72 },
  { x: -14, z: 15.8, halfX: 2.63, halfZ: 2.34, height: 5.8, yaw: 2.61 },
]
const scarecrow = { x: -6.5, z: -6.6, halfX: .19, halfZ: .19, height: 2.56, yaw: .35 }
const stacks = [[4.58, -13.05, -.27], [-14.7, -15.3, .56], [13.85, 17, -.52], [-10, 19.5, .26]] as const
const orchard = [
  [-18.9, -18.7, 6.6], [-20.4, -12.2, 5.4], [-20.7, .7, 6], [-19.7, 10.8, 5.5],
  [-5.2, -19.3, 4.6], [15.7, -14.2, 5.9], [19, -19.6, 7.1], [20.9, -8.8, 5.2],
  [20.1, 1.4, 6.9], [19.3, 15.7, 5], [17, 18.8, 6.1], [8.7, 19.7, 5.6], [-18.6, 19.4, 5.8],
] as const

// Crop bounds double as the fence plan. Short runs leave the ends of every
// furrow open, so the player can cut across the fields or take the lanes.
const plots = [
  [-18.8, -5.6, -9.6, .25], [5.6, 18.8, -9.6, .25],
  [-18.6, -5.4, 2.3, 9.7], [5.4, 18.6, 2.3, 9.7],
  [-8.3, -3.8, 14.2, 21.2], [3.8, 7.1, 14.2, 21.2],
] as const
const fences: Obstacle[] = plots.flatMap(([left, right, back, front], i) => {
  const inward = left < 0 ? 1 : -1
  const x = (left < 0 ? right : left) + inward * .5
  const z = i < 2 ? back + 3 : front - 3
  // The long run owns the corner post. End the return rail at its face
  // so a broken fence has no buried overlap to kick the two pieces apart.
  const span=(right-left)*.31
  return [
    { x, z, halfX: 3.08, halfZ: .09, height: 1.14, yaw: Math.PI / 2 },
    { x: x - inward * (span+.085), z: i < 2 ? back : front,
      halfX: span-.005, halfZ: .09, height: 1.14, yaw: 0 },
  ]
})

function roundel(m: Masonry, x: number, y: number, z: number, radius: number, ink: number, core: number) {
  const at = (i: number, k: number): Point => [
    x + radius * k * Math.cos(tau * i / 16), y + radius * k * Math.sin(tau * i / 16), z + (1 - k) * .08,
  ]
  for (let i = 0; i < 16; i++) {
    m.quad(at(i, 1), at(i + 1, 1), at(i + 1, .79), at(i, .79), ink, undefined, brass)
    m.quad(at(i, .79), at(i + 1, .79), at(i + 1, .01), at(i, .01), core, undefined, 0xfff4b5)
  }
}

function windmill(m: Masonry) {
  m.frame(mill.x, 0, mill.z, mill.yaw)
  const ring = (y: number, r: number, h: number, end: number, ink: number, top = ink) =>
    m.beam([0, y, 0], [0, y + h, 0], r, end, ink, 10, top)
  m.bind(stone.key)
  ring(0, 2.23, .88, 2.14, 0x59424b, 0xad7761)
  ring(.87, 2.18, .13, 2.15, 0xe8ac75)
  ring(.99, 2.1, 2.69, 1.765, 0xd59369, 0xeab78d)
  ring(2.52, 1.955, .13, 1.93, cedar)
  m.bind(loft.key)
  ring(3.68, 1.765, 2.78, 1.42, 0xeab78d, 0xffebbf)
  m.bind(millHead.key)
  ring(6.46, 1.5, .32, 1.72, timber, cedar)
  ring(6.77, 1.73, .13, 1.79, brass)
  ring(6.89, 1.97, .2, 1.72, 0x1b3848, jade)
  ring(7.08, 1.73, 1.04, 1.15, jade, 0x5caba0)
  ring(8.11, 1.18, .09, 1.13, brass)
  ring(8.19, 1.15, .87, .15, 0x316173, 0x83bbaa)
  ring(9.05, .2, .52, .04, brass)
  m.beam([0, 9.3, 0], [0, 10.16, 0], .04, .03, timber)
  m.quad([0, 9.48, 0], [-.77, 9.32, .15], [-.81, 9.69, .15], [0, 9.95, 0], 0xd34240, undefined, 0xff8757)
  m.quad([-.77, 9.32, .15], [-1.58, 9.38, -.16], [-1.27, 9.53, -.08], [-.81, 9.69, .15], 0x9f333e)
  m.quad([-.81, 9.69, .15], [-1.27, 9.53, -.08], [-1.72, 9.73, -.14], [-1.06, 9.68, 0], 0xf05c42)

  // The gallery follows the ten facets of the tapered tower. The windows
  // lean with the plaster so their lower edges do not sink into the wall.
  m.bind(loft.key)
  ring(3.68, 1.74, .21, 2.56, timber, cedar)
  ring(3.88, 2.56, .08, 2.56, brass)
  for (let i = 0; i < 10; i++) {
    m.bind(loft.key)
    m.frame(mill.x, 0, mill.z, mill.yaw + i * tau / 10)
    for (const side of signs) {
      m.beam([side * .75, 3.95, 2.3], [side * .75, 4.64, 2.3], .055, .048, timber, 4)
      m.beam([side * .41, 3.02, 1.64], [side * .63, 3.83, 2.25], .074, .102, cedar, 4)
    }
    for (const h of [4.16, 4.61]) m.box(0, h, 2.3, 1.58, .075, .07, h > 4.5 ? cedar : timber)
    if (i % 2 !== 0) continue
    for (const y of [.1, 4.79]) {
      m.bind(y<1?stone.key:loft.key)
      const door = i === 0 && y < 1
      const base = door ? y : Math.max(1.34, y), h = door ? 2.18 : 1.09, w = door ? .56 : .305
      const z = (v: number) => (2.225 - .124 * v) * .951 + (door ? .07 : .03)
      if (!door) m.glow(0,base+h*.5,z(base+h*.5)+.08,1.13,0xffae51)
      const at = (x: number, u: number, d = 0): Point => [x, base + u, z(base + u) + d]
      m.quad(at(-w, 0), at(w, 0), at(w, h), at(-w, h), timber)
      m.quad(at(-w * .72, .1, .02), at(w * .72, .1, .02), at(w * .72, h - .1, .02), at(-w * .72, h - .1, .02),
        door ? 0x2b464b : 0xf59043, undefined, door ? jade : 0xfff4ba)
      m.beam(at(0, .05, .04), at(0, h, .04), .032, .032, brass, 4)
      m.beam(at(-w, h * .62, .04), at(w, h * .62, .04), .041, .041, cedar, 4)
      m.box(0, base, z(base), w * 2.42, .11, .28, cedar)
      if (door) roundel(m, 0, 1.68, 2.07, .25, timber, 0xff7727)
    }
  }

  m.frame(mill.x, 0, mill.z, mill.yaw)
  m.bind(millHead.key)
  m.beam([0, axle.height, 1.15], [0, axle.height, axle.reach + .15], .34, .24, timber, 10)
  m.bind()
}

// Keep the bowed canvas in front of the balcony through a full revolution.
// The spars, open lattice and fabric turn together around the axle.
function sails(m: Masonry) {
  for (let i = 0; i < 4; i++) {
    const angle = .62 + i * tau / 4, c = Math.cos(angle), s = Math.sin(angle)
    const at = (u: number, v: number, d = 0): Point => [
      .91 * (u * c - v * s), .91 * (u * s + v * c), -v * .18 + d,
    ]
    m.beam(at(0, 0), at(4.11, 0), .129, .064, timber, 6)
    m.beam(at(.77, .44), at(4.03, 1.07), .039, .048, cedar, 4)
    m.beam(at(.68, -.23), at(4.03, -.35), .03, .03, cedar, 4)
    for (let k = 0; k <= 8; k++) {
      const u = .77 + k * .407, w = .44 + k * .079
      m.beam(at(u, -.231 - k * .015), at(u, w + .05), .031, .031, k % 4 ? cedar : timber, 4)
      if (k === 8) break
      for (let j = 0; j < 2; j++) {
        const p = (a: number, b: number) => at(u + .407 * a, (w + .079 * a) * b, b === .5 ? -.121 : -.012)
        const color = k === 7 ? 0xdf4b3d : k === 5 ? 0xf8a246 : 0xffe6a7
        m.quad(p(0, j / 2), p(1, j / 2), p(1, (j + 1) / 2), p(0, (j + 1) / 2),
          tint(color, j ? .98 : .75), undefined, tint(color, j ? 1.19 : .98))
      }
    }
  }
  roundel(m, 0, 0, .19, .46, timber, 0xf38328)
}

function cottage(m: Masonry, site: typeof cottages[number], roof: number) {
  const { x, z, yaw, height } = site
  const w = site.halfX - .17, d = site.halfZ - .17, eave = height * .53
  const roofAt = (u: number) => height - (height - eave + .25) * (1.25 * u - .25 * u * u)
  const random = dice(Math.floor(210 + x * 147))
  m.frame(x, 0, z, yaw)
  const key='cottage'+cottages.indexOf(site)
  m.box(0, .021, 0, w * 2 + .21, .055, d * 2 + .21, 0x926157)
  m.bind(key+'-roof')
  m.box(0, eave - .18, 0, w * 2 + .37, .21, d * 2 + .37, timber)
  m.box(w * .57, height - 1.15, -d * .61, .65, 2.65, .69, 0xc67a57)
  m.box(w * .57, height + .16, -d * .61, .81, .23, .81, timber)
  for (const side of signs) {
    const edge = (u: number, v: number, offset = 0): Point => [
      side * (w + .59) * u, roofAt(u) + offset, (d + .56) * v,
    ]
    // Offset the shingle joints on alternating courses. A raised lower
    // lip casts a dark line across the next row without a texture atlas.
    for (let j = 0; j < 11; j++) {
      const u = j / 11, next = (j + 1) / 11, n = m.low ? 7 : 14
      for (let k = 0; k < n + (j % 2); k++) {
        const a = Math.max(-1, 2 * (k - .5 * (j % 2)) / n - 1)
        const b = Math.min(1, 2 * (k + 1 - .5 * (j % 2)) / n - 1)
        const color = tint(roof, (.76 + random() * .36) * (side < 0 ? 1.25 : .78))
        m.quad(edge(next, a, .05), edge(next, b, .05), edge(u, b), edge(u, a), color, undefined, tint(color, .66))
        m.quad(edge(next, a), edge(next, b), edge(next, b, .05), edge(next, a, .05), timber, undefined, color)
      }
      for (const s of signs) {
        m.beam(edge(u, s, -.065), edge(next, s, -.065), .138, .138, timber, 6)
        m.beam(edge(u, s, .061), edge(next, s, .061), .067, .067, 0xffb169, 4)
      }
    }
    m.beam(edge(1, -1), edge(1, 1), .131, .131, cedar, 6)
    m.beam(edge(0, side), [0, height + .56, (d + .78) * side], .151, .017, brass, 6)
  }
  m.beam([0, height, -d - .58], [0, height, d + .58], .176, .176, timber, 7)
  for (let face = 0; face < 4; face++) {
    m.bind(key+'-'+face)
    m.frame(x, 0, z, yaw + face * Math.PI / 2)
    const gable = face % 2 === 0, a = gable ? w : d, b = gable ? d : w
    const wallTop = gable ? eave - .17 : roofAt(w / (w + .59))
    m.box(0,.205,b,2*a,.414,.18,0x926157)
    m.panel(0, .39, b, a * 2, wallTop - .39, 0xb57757, undefined, 0xffddb1)
    m.box(0, .49, b, a * 2, .12, .15, timber)
    m.box(a, eave / 2, b, .21, eave, .21, cedar)
    if (gable) {
      for (const s of signs) {
        // Keep the gable tucked under the curved tiles at every course.
        const edge = w / (w + .59)
        for (let i = 0; i < 11 * edge; i++) {
          const l = i / 11, r = Math.min(edge, (i + 1) / 11)
          const u = l * s * (w + .59), v = r * s * (w + .59)
          m.quad([u, wallTop, b], [v, wallTop, b], [v, roofAt(r), b], [u, roofAt(l), b], 0xffdda5, undefined, 0xac6b52)
        }
        m.beam([s * .83, eave - .22, b], [s * 1.44, eave + .99, b], .113, .113, cedar, 4)
        m.box(s * .81, eave * .5, b + .04, .159, eave, .16, timber)
      }
      roundel(m, 0, eave + .88, b + .06, .67, timber, 0xfa8339)
      for (const s of signs) m.beam([.44, eave + .88 + s * .44, b + .16], [-.44, eave + .88 - s * .44, b + .16], .039, .039, cedar, 4)
    }
    for (const s of signs) {
      const u = a * .61 * s
      m.panel(u, .99, b + .02, 1.04, 1.38, timber)
      m.panel(u, 1.1, b + .03, .83, 1.16, 0xe97b3b, undefined, 0xfff5bb)
      m.glow(u,1.68,b+.1,1.4,0xff9b40,2.1)
      m.box(u, 1.69, b + .065, .061, 1.33, .054, cedar)
      m.box(u, 1.75, b + .07, .96, .072, .065, cedar)
      m.box(u, 1.03, b + .14, 1.16, .12, .38, timber)
      for (const t of signs) {
        m.box(u + .62 * t, 1.69, b + .08, .24, 1.32, .133, jade)
        m.beam([u + .51 * t, 1.14, b + .15], [u + .73 * t, 2.18, b + .15], .037, .037, brass, 4)
      }
      if (face !== 0) continue
      m.box(u, 1.15, b + .26, 1.02, .23, .29, cedar)
      for (let k = -3; k <= 3; k++) {
        const p: Point = [u + k * .139, 1.24 + random() * .139, b + .28]
        m.beam([p[0], 1.18, b + .27], p, .06, .109, 0x437952)
        m.beam(p, [p[0], p[1] + .074, p[2]], .096, .044, k % 2 ? 0xff6860 : 0xffdc72)
      }
    }
    if (face !== 0) continue
    m.panel(0, .21, b + .03, 1.45, 2.28, timber)
    for (let i = -2; i <= 2; i++) m.panel(i * .242, .22, b + .06, .232, 2.11, 0x163d4d, undefined, jade)
    m.box(0, .11, b + .19, 1.68, .22, .43, 0xa98775)
    roundel(m, 0, 1.76, b + .089, .39, cedar, 0xe7773b)
    m.box(.43, 1.04, b + .139, .107, .125, .11, brass)
    for (const s of signs) m.beam([s * .81, 1.94, b], [s * .81, 2.68, b + .8], .068, .068, cedar, 4)
    for (let i = -4; i <= 4; i++) {
      const l = (i - .5) * .247, r = l + .247
      const color = i % 2 ? 0xffe1a6 : jade
      m.quad([l, 2.65, b + .94], [r, 2.65, b + .94], [r, 2.98, b], [l, 2.98, b], color)
      m.quad([l + .035, 2.46, b + .94], [r - .035, 2.46, b + .94], [r, 2.65, b + .94], [l, 2.65, b + .94], color)
    }
  }
  m.bind()
}

function farmyard(m: Masonry) {
  wellStones.forEach(({x,z,yaw},i)=>{
    m.frame(x,0,z,yaw)
    m.box(0, .48, 0, .55, .96, .32, i % 3 ? 0x9b7770 : 0x82676a)
    m.box(0, .94, 0, .59, .18, .41, 0xd6ac82)
  })
  m.frame(well.x, 0, well.z, well.yaw)
  for (const s of signs) {
    m.box(s, 1.52, 0, .19, 3.04, .19, timber)
    m.beam([s, 2.42, 0], [0, 3.61, 0], .091, .091, cedar, 4)
    m.quad([s * 1.59, 2.86, 1.35], [s * 1.59, 2.86, -1.35], [0, 3.71, -1.35], [0, 3.71, 1.35], jade, undefined, 0x75b19e)
    for (const t of signs) m.beam([s * 1.59, 2.86, t * 1.35], [0, 3.71, t * 1.35], .084, .084, cedar, 4)
  }
  m.beam([-1.29, 2.13, 0], [1.29, 2.13, 0], .121, .121, cedar, 8)
  m.beam([0, 2.13, 0], [0, .64, 0], .027, .027, brass)
  m.beam([0, .6, 0], [0, 1.04, 0], .21, .27, timber, 9, cedar)
  for (const [i,[x, z, yaw]] of stacks.entries()) {
    m.bind('stack'+i)
    m.frame(x, 0, z, yaw)
    for (let j = -1; j <= 1; j++) {
      const a = j * .67, b = j === 0 ? 1.77 : .62
      m.beam([a, b, -.68], [a, b, .68], .66, .66, 0xde8e29, 14, 0xffcd57)
      for (const s of signs) {
        m.beam([a, b, s * .32], [a, b, s * .38], .67, .67, 0x93503a, 14)
        for (let k = 0; k < 5; k++) {
          const r = .66 - k * .132, d = .68 + k * .011
          m.beam([a, b, s * d], [a, b, s * (d + .011)], r, r - .131, 0xf8b941, 14, 0xbc6b20, false)
        }
      }
    }
  }
  m.bind('watch')
  m.frame(scarecrow.x, 0, scarecrow.z, scarecrow.yaw)
  m.beam([0, 0, 0], [0, 2.2, 0], .097, .063, cedar)
  m.beam([0, .95, 0], [0, 1.72, 0], .41, .25, 0x225768, 8, 0x57ae9e)
  m.beam([0, 1.71, 0], [0, 1.94, 0], .19, .31, 0xc27837, 9, 0xffcd73)
  m.beam([0, 1.94, 0], [0, 2.14, 0], .31, .27, 0xffcd73, 9)
  m.beam([0, 2.12, 0], [0, 2.22, 0], .57, .34, 0x8b462e, 10, 0xffbd4f)
  m.beam([0, 2.21, 0], [.09, 2.53, 0], .33, .21, 0xad5137, 9, 0xffd26d)
  m.beam([0, 1.61, 0], [0, 1.76, 0], .31, .27, 0xba273c, 8, 0xff5f3e)
  m.quad([0, 1.63, .16], [.69, 1.32, .26], [.91, 1.44, .22], [0, 1.74, .16], 0xd13438, undefined, 0xff7945)
  for (const s of signs) {
    m.box(.114 * s, 1.98, .288, .056, .067, .046, timber)
    m.beam([0, 1.55, 0], [.95 * s, 1.68, 0], .063, .061, cedar)
    m.beam([.11 * s, 1.55, 0], [.68 * s, 1.64, 0], .189, .124, jade, 6, 0x79be9f)
  }
}

function wheat(m: Masonry) {
  m.bind()
  const random = dice(749)
  const planted=new Set<string>()
  function earAt(x:number,root:number,z:number){
    m.frame(0,heightAt(root,z))
    const key=coverKey(root,z)
    planted.add(key)
    m.bind(key)
    const wave = Math.cos(x * .82 + Math.sin(z * .94) * .9 + z * .64)
    const h = .77 + .23 * random() + .097 * wave
    // Scatter around an upright rest pose. The shared outdoor field
    // supplies the prevailing lean, including a reversal under a gust.
    const bend = .042 * wave + (random() - .5) * .112
    const angle = random() * Math.PI, dx = Math.cos(angle) * .16, dz = Math.sin(angle) * .16
    const leaf = random() < .29 ? 0xb3a731 : 0xe7a138
    const grain = tint(random() < .49 ? 0xffcd45 : 0xffdf76, 1 + wave * .21)
    const ear = root + bend, tip = ear + bend * .52
    m.quad([root - .11, .04, z], [root + .09, .04, z], [ear + .024, h, z], [ear - .027, h, z], 0x80632a, undefined, leaf)
    m.quad([root - dx, .06, z - dz], [root + dx, .06, z + dz],
      [ear + dx * 1.28, h * .89, z + dz], [ear + dx, h * .69, z + dz * .77], 0x7f6a27, undefined, leaf)
    m.quad([ear - .055, h * .88, z], [ear + .045, h * .89, z], [tip + .017, h + .173, z + dz * .48],
      [tip - .027, h + .143, z + dz * .51], leaf, undefined, grain)
    m.quad([ear, h * .86, z - .06], [ear, h * .92, z + .048],
      [tip, h + .19, z + dz * .51 + .011], [tip, h + .156, z + dz * .51 - .018], grain, undefined, 0xffef97)
    if (!m.low) {
      m.quad([root - .08, .09, z], [root + .09, .09, z], [ear - .19, h * .85, z + .23], [ear - .28, h * .76, z + .21],
        0x6a6725, undefined, leaf)
      m.quad([ear - .057, h * .94, z], [ear + .057, h * .99, z], [tip + .079, h + .13, z + dz * .5],
        [tip + .061, h + .123, z + dz * .48], grain, undefined, 0xffefb1)
    }
  }
  m.frame()
  for (const [left, right, back, front] of plots) {
    const rows = Math.round((right - left) / (m.low ? .45 : .35))
    const width = (right - left) / rows
    for (let j = 0; j < rows; j++) {
      m.frame()
      m.bind()
      const x = left + width * (j + .5)
      for (const s of signs) {
        const u = x + width * .5 * s
        const ridge=(x:number,z:number,y:number):Point=>[x,heightAt(x,z)+y,z]
        // Align colour boundaries with the actual plant/soil cells. Keep
        // the ridge rooted even when the stalks have burned to stubble.
        for(let z:number=back;z<front;){
          const end=Math.min(front,Math.floor(z)+1)
          m.bind('furrow'+coverKey(x,z))
          m.quad(ridge(u,z,.014),ridge(u,end,.014),ridge(x,end,.092),ridge(x,z,.092),0x875038,undefined,0xcc8540)
          z=end
        }
      }
      for (let z = back + random() * .25; z < front; z += (m.low ? .32 : .256) * (.81 + .38 * random())) {
        // Neighbouring ears bend together, but the heads catch the light
        // individually. The stems fade into a cooler olive at soil level.
        const root = x + width * (random() - .5) * .7
        earAt(x,root,z)
      }
    }
  }
  // A few narrow geometric slivers fall between the irregular rows,
  // particularly at the lower LOD. Keep those edges visible as well.
  for(const [left,right,back,front] of plots){
    for(let x=Math.floor(left);x<right;x++)for(let z=Math.floor(back);z<front;z++){
      if(planted.has(coverKey(x,z)))continue
      const root=.5*(Math.max(left,x)+Math.min(right,x+1))
      earAt(root,root,.5*(Math.max(back,z)+Math.min(front,z+1)))
    }
  }
  for (const [i,{x,z,yaw,halfX}] of fences.entries()) {
    m.bind('rail'+i)
    m.frame(x,heightAt(x,z),z,yaw)
    const n = Math.ceil(halfX / 1.1)
    for (let i = 0; i < n; i++) {
      const u = -halfX + i * halfX * 2 / n + .08
      const next = -halfX + (i + 1) * halfX * 2 / n - .08
      for (const y of [.46, .87]) m.box((u + next) / 2, y, 0, next - u + .18, .118, .092, 0xdb955a)
      if (i % 2 === 0) m.beam([u, .45, 0], [next, .87, 0], .064, .064, cedar, 4)
    }
    for (let i = 0; i <= n; i++) {
      if (yaw === 0 && i === (x < 0 ? n : 0)) continue
      const u = (halfX - .08) * (2 * i / n - 1)
      m.box(u, .54, 0, .17, 1.08, .17, cedar)
      m.box(u, 1.04, 0, .19, .08, .19, 0xfac476)
    }
  }
}

function hedgerows(m: Masonry) {
  const random = dice(3621), leaves = dice(832), fruit = dice(285)
  m.frame()
  for (const [i,[x,z,h]] of orchard.entries()) {
    m.bind('fruit'+i)
    m.frame(0,heightAt(x,z))
    const fork: Point = [x + .14, h * .38, z]
    m.beam([x, 0, z], fork, .34, .171, timber, 7, cedar)
    m.bind('fruit'+i+'-leaves')
    for (let j = 0; j < 8; j++) {
      const a = j * 2.4 + x, k = j / 8, r = h * (.185 - k * .06 + random() * .077)
      const u = x + (1 - k) * h * .29 * Math.sin(a), v = z + (1 - k) * h * .29 * Math.cos(a)
      const y = h * (.56 + k * .32 + random() * .06)
      const color = j % 3 ? 0x81a548 : 0xacb843
      m.beam(fork, [u, y, v], .129, .041, timber, 5)
      m.beam([u, y - r * .75, v], [u, y, v], r * .55, r, 0x275046, 7, 0x497448)
      m.beam([u, y, v], [u, y + r * .48, v], r, r * .75, 0x497448, 7, color)
      m.beam([u, y + r * .48, v], [u, y + r * .72, v], r * .75, .008, color, 7, 0xf8ce56)
      for (let f = 0; f < (m.low ? 7 : 17); f++) {
        const angle = leaves() * tau, c = Math.cos(angle), s = Math.sin(angle)
        const p = (d: number, h: number, k: number): Point => [
          u + r * (d * c - k * s), y + r * h, v + r * (d * s + k * c),
        ]
        const rise = .18 + leaves() * .36
        m.quad(p(.67, rise - .12, 0), p(.88, rise - .07, .089), p(1.03, rise + .06, .028),
          p(.89, rise + .01, -.072), 0x3c6c41, undefined, f % 3 ? 0xacca49 : 0xe1cd58)
      }
      if (!m.low && j < 5) {
        for (let f = 0; f < 6; f++) {
          const b = fruit() * tau, bx = u + r * .82 * Math.cos(b), bz = v + r * .82 * Math.sin(b)
          const a = y - r * (.26 + fruit() * .11)
          m.beam([bx, a - .1, bz], [bx, a, bz], .012, .1, 0x8e213d, 5, 0xe83932)
          m.beam([bx, a, bz], [bx, a + .12, bz], .1, .048, 0xe83932, 5, 0xffac53)
        }
      }
    }
  }
  m.bind()
  m.frame()
  // Keep the approach to the eastern village gate and the northern road
  // free of foliage, including the lines of poplars beyond the walkable area.
  for (const s of signs) {
    m.bind()
    m.frame()
    const poplar = dice(1369 + s)
    for (let i = 0; i < 43; i++) {
      const depth = s * (25 + poplar() * 12), width = poplar() * 71 - 35
      const x = i % 2 ? width : depth, z = i % 2 ? depth : width
      if ((z < 0 && Math.abs(x) < 5.6) || (x > 0 && Math.abs(z - 11.5) < 4.6)) continue
      const h = 3 + poplar() * 7, r = .82 + poplar() * 1.32
      m.beam([x, 0, z], [x, h * .38, z], r * .52, r, 0x234952, 6, 0x487958)
      m.beam([x, h * .38, z], [x, h, z], r, .05, 0x487958, 6, i % 3 ? 0x8ca448 : 0xd49a38)
    }
    for (let i = 0; i < (m.low ? 94 : 187); i++) {
      const sample=random()
      const z = i<20 ? i-10+.14+.72*sample : sample*20-10
      const x = (s>0?4.48+random()*.5:4.12+random()*.84)*s
      m.bind(coverKey(x,z))
      m.frame(0,heightAt(x,z))
      const h = .21 + random() * .34
      for (let j = 0; j < 4; j++) {
        const a = j * 2.4, u = x + h * .41 * Math.sin(a), v = z + h * .41 * Math.cos(a)
        m.quad([x - .052, 0, z], [x + .052, 0, z], [u + .012, h * .78, v], [u - .018, h * .76, v], 0x3d6541, undefined, 0xb3c53f)
      }
      m.beam([x, .05, z], [x, h, z], .012, .011, 0x699241, 3)
      m.beam([x, h - .062, z], [x, h + .04, z], .033, .098, i % 3 ? 0xe14335 : 0x897acc, 5, i % 3 ? 0xff8963 : 0xc9b8ff)
    }
  }
}

const heightAt=(x:number,z:number)=>groundHeight('farm',x,z)
const piles=stacks.map(([x,z,yaw])=>({x,z,yaw,halfX:1.32,halfZ:.72,height:2.36}))
const rotors=new WeakMap<object,WindRotor>()
export const farm: RegionModel = {
  walkHeight:heightAt,
  outdoors:{
    radius:23,soil:'loam',
    beds:[
      ...plots.map(([x0,x1,z0,z1])=>({kind:'wheat' as const,x0,x1,z0,z1})),
      {kind:'grass',x0:-5,x1:-4.1,z0:-10,z1:10},
      {kind:'grass',x0:4.45,x1:5,z0:-10,z1:10},
    ],
    members:[
      stone,loft,millHead,
      ...cottages.flatMap((s,i)=>walls('cottage'+i,s,s.halfX-.17,s.halfZ-.17,s.height*.53)),
      ...orchard.flatMap(([x,z,h],i)=>tree('fruit'+i,x,z,h,heightAt(x,z),.278)),
      ...fences.map((f,i)=>({...member('rail'+i,'rail',f,heightAt(f.x,f.z)),clearance:.46-.118/2})),
      ...piles.map((p,i)=>member('stack'+i,'straw',p)),
      member('watch','post',scarecrow),
    ],
  },
  moving: [{
    pivot: {
      x: mill.x + axle.reach * Math.sin(mill.yaw), y: axle.height,
      z: mill.z + axle.reach * Math.cos(mill.yaw), yaw: mill.yaw,
    },
    build: sails,
    animate(mesh,seconds,frame) {
      let rotor=rotors.get(mesh)
      if(!rotor){rotor=new WindRotor();rotors.set(mesh,rotor)}
      const shaft=mesh.parent!,field=frame?.outdoors
      const cap=field?.members.find(p=>p.key===millHead.key)
      if(cap?.detached){
        shaft.quaternion.copy(cap.rotation)
        shaft.position.set(0,-millHead.half.y,axle.reach).applyQuaternion(shaft.quaternion).add(cap.center)
      }else{
        shaft.rotation.set(0,mill.yaw,0)
        shaft.position.set(mill.x+axle.reach*Math.sin(mill.yaw),axle.height,mill.z+axle.reach*Math.cos(mill.yaw))
      }
      mesh.visible=!cap?.broken
      const p=shaft.position
      const column=field?.air.find(c=>Math.floor(c.x)===Math.floor(p.x)&&Math.floor(c.z)===Math.floor(p.z))
      const v=frame?.wind,k=Math.max(0,Math.min(1,(9-p.y)/6))
      const ratio=windExposure(field,p.x,p.z,p.y)
      const local=v?vec3(v.x*ratio+(column?.gustX??0)*k,v.y,v.z*ratio+(column?.gustZ??0)*k):v
      if(!cap?.detached||p.y>3.95)mesh.rotation.z=rotor.update(seconds,mill.yaw,cap?.detached?undefined:local)
      const char=cap?.fuelFraction??1
      const canvas=mesh.material as import('three').MeshBasicMaterial
      canvas.color.setRGB(.12+.88*char,.065+.935*char,.08+.92*char)
    },
  }],
  obstacles: [
    living(mill),...wellStones,...wellPosts,...[...cottages,scarecrow,...fences,...piles].map(living),
    ...orchard.map(([x,z,height])=>living({x,z,height,halfX:.34,halfZ:.34})),
  ],
  overhangs:[{x:well.x,z:well.z,yaw:well.yaw,halfX:1.58,halfZ:1.35,base:2.86,height:3.78}],
  build(m) {
    windmill(m)
    cottages.forEach((site, i) => cottage(m, site, i ? 0x36868a : 0xcb4c37))
    farmyard(m)
    wheat(m)
    hedgerows(m)
    m.frame()
  },
}
