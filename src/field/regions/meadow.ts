import {buildWeir,tarn,weir} from './headwaters'
import {coverKey} from '../../contracts/outdoors'
import {living,tree as canopy} from './living'
import { tint, type Masonry, type Point } from '../village/geometry'
import { dice, tau } from '../village/paint'
import { groundHeight } from './height'
import type { RegionModel } from './types'
import { band, boulder, cap, ring, site, tuft, type Palette } from './wildKit'

const soil = (x: number, z: number) => groundHeight('meadow', x, z)
const moss: Palette = [0x536675, 0x98a594, 0xb7ce68]
const foliage: Palette[] = [
  [0x21575a, 0x559c55, 0xbddd60], [0x28544f, 0x79b952, 0xebe36a],
  [0x214e54, 0x419462, 0x86c96a], [0xa3435b, 0xf48675, 0xffd294],
]

// A breeze bends every crown eastward. Keep the trees beside the approaches
// high-branched so that the player can pass underneath.
const trees = [
  [-11.62, -15.7, 9.15], [-14.9, -9.2, 5.6], [-9.75, -4.7, 5.35],
  [11.2, -5.5, 6.8], [17.5, -13.6, 7.8], [20.2, -17.9, 5.2],
  [7.2, 9.4, 6.7], [18.1, 6.8, 5.5], [10.1, 18.3, 6.1],
  [-15.8, 11, 7.7], [-8.3, 16.9, 6.5], [-18.9, -5.3, 5],
]
const stones = [
  site(-4.9, -13.5, .65, .55, 2.7, .25), site(-6.4, -14.3, .43, .56, 1.55, -.1),
  site(5.7, -10, .63, .45, 1.83, -.5), site(14.1, -16.8, .75, .61, 3.6, -.32),
  site(17.4, 13.7, .88, .57, 3.9, -1.7), site(16.9, 16.2, .69, .52, 2.9, -1.9),
  site(10.1, 6.4, .75, .45, 2.15, .49), site(-12.6, 5.9, .73, .48, 3.1, .34),
  site(-10.6, 6.7, .52, .63, 1.3), site(-17.3, -16.4, 1.2, .58, 2.6, 1),
]
const dial = { x: 8.8, z: -15.3, yaw: -.28, foot: 2.78 }

function crown(m: Masonry, [x, y, z]: Point, size: number, ink: Palette, seed: number, distant = false) {
  const rand = dice(seed)
  const n = distant ? 6 : m.low ? 6 : 8
  const profile = (r: number, h: number, shift: number) => ring(n, t => {
    const radius = r * (.81 + rand() * .35)
    return [x + size * (shift + Math.sin(t) * radius), y + size * (h + .19 * rand()),
      z + size * (Math.cos(t) * radius * .86)]
  })
  const belly = profile(1, -.22, 0), edge = profile(.77, .24, .13)
  cap(m, belly.slice().reverse(), [x, y - size * .61, z], ink[0], false)
  band(m, belly, edge, ink[0], ink[1], false)
  cap(m, edge, [x + size * .27, y + size * .61, z], ink[2])
  if (distant) return
  // Small flashes of sun on the edges of the clustered leaves.
  for (let i = 0; i < (m.low ? 7 : 18); i++) {
    const [u, v, w] = i % 3 ? edge[i % n] : belly[i % n]
    const a = u + size * (rand() - .46) * .38, b = v + size * (rand() - .54) * .27
    const s = size * (.04 + .14 * rand()), col = i % 3 ? ink[2] : ink[1]
    m.quad([u, v, w], [a + s, b - s * .5, w + s], [a + 2 * s, b + s * .29, w],
      [a + s, b + s * .64, w - s * .6], ink[1], undefined, col)
  }
}

function tree(m: Masonry, x: number, z: number, h: number, index: number) {
  m.bind('oak'+index)
  m.frame(x, soil(x, z), z, Math.sin(index * 73) * .75)
  const rand = dice(8278 + index), bark = 0x704846
  const fork: Point = [.025 * h, .36 * h, 0], heart: Point = [.16 * h, .65 * h, -.03 * h]
  m.beam([0, -.41, 0], fork, h * .084, h * .046, 0x473546, 8, bark)
  m.beam(fork, heart, h * .05, h * .029, bark, 7, 0xa06747)
  for (let i = 0; i < 7; i++) {
    const t = i * tau / 7
    m.beam([0, h * .12, 0], [h * .17 * Math.cos(t), -.12, h * .17 * Math.sin(t)],
      h * .049, .04, bark, 4, 0x443443)
  }
  m.bind('oak'+index+'-leaves')
  const count = index === 0 ? 13 : 9
  for (let i = 0; i < count; i++) {
    const p = i / (count - 1), t = i * 2.4 + rand() * .61, c = Math.cos(t), s = Math.sin(t)
    const r = h * (.32 - p * .24 + rand() * .09)
    const start = p < .5 ? fork : heart
    const end: Point = [h * (.11 + .16 * p) + c * r, h * (.61 + .29 * p), s * r]
    const bend: Point = [.53 * (start[0] + end[0]), end[1] - .11 * h, end[2] * .7]
    m.beam(start, bend, .037 * h, .023 * h, bark, 5, 0x865444)
    m.beam(bend, end, .024 * h, .009 * h, 0x865444, 4)
    const leaves = foliage[index === 3 || index === 10 ? 3 : p < .27 ? 2 : (index + i) % 2]
    const seed = index * 1653 + i * 57
    crown(m, end, h * (.19 + .05 * rand()), leaves, seed)
    const [u, v, w] = end
    crown(m, [u + c * h * .14, v - h * .04, w + s * h * .13], h * .116, leaves, seed + 1)
    if (!m.low) crown(m, [u + s * h * .14, v + h * .06, w - c * h * .1], h * .128, leaves, seed + 2)
    if (index === 0 && i < 6) {
      // Little brass bells with long, split ribbons on the wish tree.
      const b = v - 1.8 - rand() * 1.2
      m.beam(end, [u, b, w], .017, .017, 0xffc979, 3)
      m.beam([u, b - .24, w], [u, b, w], .16, .06, 0xffb846, 6, 0xffeca6)
      m.quad([u + .48, b - 1, w], [u + .69, b - .94, w], [u + .08, b - .2, w], [u - .09, b - .2, w],
        0xf05058, undefined, 0xffb35f)
    }
  }
}

// A broken stone astrolabe. Each voussoir has a recessed blue face and
// two bevels around the rim. Gaps in the circle open onto the hills.
function astrolabe(m: Masonry) {
  const { x, z, yaw, foot } = dial
  m.frame(x, soil(x, z), z, yaw)
  const centre = 4.2, n = 20, gold = 0xffc96a, jade = 0x39968b
  m.box(0, .09, 0, 3.72, .84, 1.15, 0x536b77)
  m.box(0, .55, 0, 3.91, .18, 1.18, 0x8a9d90)
  m.box(0, .7, 0, 3.32, .15, .88, 0x354d66)
  m.box(0, .77, 0, 3.17, .058, .92, gold)
  for (const side of [-1, 1]) {
    const u = side * foot
    boulder(m, [u, -.22, 0], [1.48, 2.38, 1.14], moss, 56 + side)
    m.box(u, 1.56, 0, 1.13, 1.77, 1.24, 0x697d80)
    m.box(u, 2.28, 0, 1.36, .21, 1.31, gold)
    m.box(u, 2.12, 0, 1.31, .14, 1.28, 0x324e60)
  }
  const rand = dice(789)
  for (let i = 0; i < n; i++) {
    if (i === 4 || i === 17) continue
    const shift = (i === 3 || i === 16) ? .26 : 0
    const t = i * tau / n, a = t - .151, b = t + .151
    const point = (angle: number, r: number, depth: number): Point =>
      [Math.sin(angle) * (r + shift), centre + Math.cos(angle) * (r + shift), depth]
    const outer = 3.54 + rand() * .14, stone = tint(0x97ada3, .75 + rand() * .39)
    const rim = (d: number, trim: number) =>
      [point(a, 2.78 + trim, d), point(b, 2.78 + trim, d), point(b, outer - trim, d), point(a, outer - trim, d)]
    const back = rim(-.42, 0), front = rim(.34, 0), bevel = rim(.44, .09)
    band(m, back, front, 0x495969, stone)
    band(m, front, bevel, stone, 0xdee5b5)
    m.quad(back[0], back[1], back[2], back[3], stone)
    m.quad(bevel[0], bevel[1], bevel[2], bevel[3], 0x3e6170, undefined, 0x698484)
    for (const r of [2.9, 3.36]) {
      m.quad(point(a, r, .46), point(b, r, .46), point(b, r + .048, .46), point(a, r + .048, .46), gold)
    }
    const k = i % 5 ? .065 : .12
    m.quad(point(t, 3.14 - 2.8 * k, .5), point(t - k, 3.14, .5), point(t, 3.14 + 2.8 * k, .5),
      point(t + k, 3.14, .5), i % 5 ? 0x8df7ce : gold, undefined, 0xffffc9)
    if (i !== 2 && i !== 15 && i !== 6) continue
    for (let j = 0; j < 6; j++) {
      const [u, v, w] = point(a + j * .052, outer, .49)
      const h = .6 + rand() * 1.68
      m.quad([u + .18, v - h, w], [u + .24, v - h + .13, w], [u + .13, v, w], [u - .09, v, w],
        0xb7d65a, undefined, 0x357e55)
    }
  }
  for (let i = 0; i < 8; i++) {
    const t = i * tau / 8, r = i % 2 ? 1.18 : 2.1
    const tip: Point = [Math.sin(t) * r, centre + Math.cos(t) * r, 0]
    m.beam([0, centre, 0], tip, .31, .018, gold, 4, 0xffed9d)
  }
  m.beam([0, centre, -.5], [0, centre, .5], .65, .65, 0x305365, 8)
  for (const f of [-1, 1]) m.beam([0, centre, f * .5], [0, centre, f * .99], .66, 0, jade, 8, 0xcffff1)
}

function hedges(m: Masonry) {
  const rand = dice(13205)
  for (let i = 0; i < (m.low ? 91 : 169); i++) {
    const t = i * 2.4, a = Math.sin(t), b = Math.cos(t)
    const r = (25.6 + 14 * rand()) / Math.max(Math.abs(a), Math.abs(b))
    const x = a * r, z = b * r
    if (Math.min(Math.abs(x), Math.abs(z)) < 4) continue
    const h = 1.7 + rand() * 4, y = soil(x, z)
    if(Math.max(Math.abs(x),Math.abs(z))<30)continue
    m.frame(x, y, z)
    if (i % 3 === 0) {
      m.beam([0, -.8, 0], [0, .57 * h, 0], .31 * h, .19 * h, 0x285355, 6, 0x478661)
      m.beam([0, .57 * h, 0], [h * .06, h * 1.36, 0], .19 * h, .01, 0x478661, 6, 0x91bc63)
    } else {
      m.beam([0, -1.1, 0], [0, h * .74, 0], h * .11, h * .046, 0x614354, 4)
      crown(m, [0, h * .68, 0], h * .69, foliage[i % 3], i, true)
      crown(m, [h * .32, h * .51, 0], h * .51, foliage[2], i + 15, true)
    }
  }
}

function balloon(m: Masonry, r: number, color: number) {
  m.frame()
  const amber = 0xffa335, blue = 0x1b627b, linen = 0xfff2b7, wood = 0x864034
  const ribs = 16
  const profile = [[-.98, .23], [-.87, .36], [-.26, .84], [-.18, .89], [0, .96],
    [.09, .97], [.46, .94], [.81, .76], [1.07, .38], [1.1, .25]]
  const panels = profile.map(([h, span]) =>
    ring(ribs, t => [Math.sin(t) * r * span, h * r, Math.cos(t) * r * span]))
  for (let j = 1; j < panels.length; j++) {
    const low = panels[j - 1], high = panels[j]
    for (let i = 0; i < ribs; i++) {
      const k = (i + 1) % ribs
      const col = j === 4 ? blue : [1, 3, 5, 9].includes(j) ? amber : i % 2 ? linen : color
      m.quad(low[i], low[k], high[k], high[i], col, undefined, col, true)
    }
  }
  cap(m, panels.at(-1)!, [0, 1.13 * r, 0], color)
  for (let i = 0; i < ribs; i += 2) {
    const t = (i + .5) * tau / ribs
    const at = (a: number, h: number, d: number): Point => [Math.sin(a) * r * d, h * r, Math.cos(a) * r * d]
    m.quad(at(t, -.28, .89), at(t - .115, -.1, .96), at(t, .08, 1), at(t + .115, -.1, .96), amber, undefined, linen)
    m.beam(at(t, -1.48, .21), at(t, -.24, .86), r * .012, r * .012, 0x735049, 4, amber)
  }
  m.beam([0, -1.7 * r, 0], [0, -1.44 * r, 0], r * .21, r * .26, wood, 8, amber)
  m.beam([0, -1.49 * r, 0], [0, -1.42 * r, 0], r * .27, r * .27, blue, 8)
  m.beam([0, -1.27 * r, 0], [0, -r, 0], r * .027, r * .12, amber, 6, linen)
  m.quad([0, -1.61 * r, 0], [r * .62, -1.81 * r, 0], [r * .65, -1.59 * r, 0], [0, -1.46 * r, 0],
    color, undefined, amber)
}

const petals = [0xfffbee, 0xffca24, 0xff4549, 0x8360ff, 0xff7db0]
function flowers(m: Masonry) {
  m.frame()
  const rand = dice(72631)
  const roots=new Set<string>()
  // Mass flowers into ribbons of related hues. The large-scale colour
  // patches stay visible even when individual petals project to subpixels.
  const verge = [[-3.8, 5.8], [3.9, 6.3], [-3.9, -5.1], [5.1, -3.4], [-4.4, 3.9], [4.2, 4.1]]
  for (let i = -verge.length; i < (m.low ? 221 : 371); i++) {
    const near = i < 0
    const [x, z] = near ? verge[-i - 1] : [rand() * 48 - 24, rand() * 48 - 24]
    const tint = Math.floor(rand() * petals.length)
    const count = near ? (m.low ? 54 : 89) : (m.low ? 13 : 15)
    for (let j = 0; j < count; j++) {
      const u = x + (rand() - .5) * (near ? 2.1 : 5.3), v = z + (rand() - .5) * 2.18
      if (Math.min(Math.abs(u), Math.abs(v)) < 3 || Math.hypot(u, v) < 5) continue
      if(u>=tarn.x0&&u<tarn.x1&&v>=tarn.z0&&v<tarn.z1+1)continue
      if(Math.max(Math.abs(u),Math.abs(v))>=23)continue
      const key=coverKey(u,v)
      roots.add(key)
      m.bind(key)
      const y = soil(u, v), h = .16 + .37 * rand()
      if (j % 3 !== 1) {
        tuft(m, rand, [u, y, v], h * 1.12, j % 2 ? 0x316d48 : 0x4d8243, j % 2 ? 0xb5d350 : 0xe7d954,
          m.low ? 5 : 6, .34)
        continue
      }
      const r = .06 + .079 * rand(), a = u + h * .36, b = y + h
      const col = petals[near ? (j * 3 + i + 10) % 5 : j === 1 ? 0 : tint]
      m.quad([u - .021, y - .05, v], [u + .021, y - .05, v], [a + .016, b, v], [a - .016, b, v],
        0x27674a, undefined, 0x97c040)
      if (near || !m.low) {
        m.quad([u + .18 * h, y + h * .5, v], [u - .16 * h, y + .45 * h, v + .07],
          [u - .49 * h, y + h * .69, v], [u - .11 * h, y + .64 * h, v - .03], 0x35834c, undefined, 0xa2cb4c)
      }
      const petal = (t: number, s: number): Point =>
        [a + r * s * Math.cos(t), b + r * s * (.31 + .57 * Math.sin(t)), v - r * s * .78 * Math.sin(t)]
      for (let k = 0; k < 5; k++) {
        const t = k * tau / 5 + x
        m.quad([a, b, v], petal(t - .66, .78), petal(t, 1.12), petal(t + .66, .78), col)
      }
      m.quad([a, b - .35 * r, v + .4 * r], [a + .38 * r, b + .19 * r, v + .23 * r],
        [a, b + .58 * r, v], [a - .38 * r, b + .19 * r, v + .23 * r], 0xf4872d, undefined, 0xffef70)
    }
  }
  // LOD may simplify an ear or a leaf but cannot leave a combustible
  // metre invisible. Fill only gaps between the original flower ribbons.
  const fill=dice(301)
  for(const b of verges)for(let z=b.z0;z<b.z1;z++)for(let x=b.x0;x<b.x1;x++){
    const key=coverKey(x,z)
    if(roots.has(key))continue
    m.bind(key)
    const u=x+.23+fill()*.54,v=z+.23+fill()*.54
    tuft(m,fill,[u,soil(u,v),v],.29+.18*fill(),0x32634d,0xc6da48,m.low?4:6,.23)
  }
}

const verges=[
  [-22,-3,-22,-3],[3,22,-22,-3],[3,22,3,22],
  [-22,-3,3,4],[-22,-15,4,13],[-7,-3,4,13],[-22,-3,13,22],
  [-22,-3,22,23],[3,22,22,23],
].map(([x0,x1,z0,z1])=>({kind:'grass' as const,x0,x1,z0,z1}))
export const meadow: RegionModel = {
  buildVerge(m,visible){
    trees.forEach(([x,z,h],i)=>{if(visible(x,z))tree(m,x,z,h,i)})
    m.frame()
    m.bind()
  },
  outdoors:{radius:23,soil:'loam',beds:verges,pools:[tarn],members:[...weir,...trees.flatMap(([x,z,h],i)=>canopy('oak'+i,x,z,h,soil(x,z),h*.071,.275,.442))]},
  obstacles: [
    ...weir.map(p=>living(site(p.center.x,p.center.z,p.half.x,p.half.z,p.center.y+p.half.y))),
    ...stones, ...trees.map(([x, z, h]) => living(site(x, z, h * .071, h * .071, h * .69))),
    ...[-1, 1].map(s => site(dial.x + s * Math.cos(dial.yaw) * dial.foot,
      dial.z - s * Math.sin(dial.yaw) * dial.foot, 1.02, .85, 6.85, dial.yaw)),
    site(dial.x, dial.z, 1.82, .55, 1.39, dial.yaw),
  ],
  moving: [
    [.24, 9.84, -31.3, 2.77, 0xf44033],
    [5.53, 12.8, -44, 1.77, 0x19c9ca],
    [-24.5, 11.7, -35.1, 2.11, 0x326adc],
    [32, 11.2, 12, 3.6, 0xe0355f],
    [-5, 10.3, 35, 3.03, 0x0cb8be],
  ].map(([x, y, z, radius, color], i) => ({
    pivot: { x, y, z },
    build(m) { balloon(m, radius, color) },
    animate(mesh, seconds) {
      // Vary the periods rather than the starting offsets so reduced
      // motion always restores the authored composition exactly.
      const breeze = Math.sin(seconds * (.119 + i * .009))
      mesh.position.x = breeze * radius * .32
      mesh.position.y = Math.sin(seconds * (.34 + i * .043)) * radius * .142
      mesh.position.z = breeze * radius * -.08
      mesh.rotation.z = Math.sin(seconds * (.247 + i * .015)) * .023
    },
  })),
  build(m) {
    hedges(m)
    buildWeir(m)
    trees.forEach(([x, z, h], i) => tree(m, x, z, h, i))
    m.bind()
    stones.forEach(({ x, z, halfX: w, halfZ: d, height: h, yaw }, i) => {
      m.frame(x, soil(x, z), z, yaw)
      boulder(m, [0, 0, 0], [w * 1.38, h, d * 1.31], moss, i * 637, 8)
      boulder(m, [-w * .8, 0, d], [w * .67, .39, d * .64], moss, i * 137)
    })
    astrolabe(m)
    flowers(m)
    m.bind()
    m.frame()
  },
}
