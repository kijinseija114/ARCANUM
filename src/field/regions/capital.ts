import { type Masonry, type Point } from '../village/geometry'
import type { Obstacle } from '../village/map'
import { dice } from '../village/paint'
import { type Glaze, lantern, palace, roof, sunSeal } from './palace'
import { residences } from './residences'
import { combine, type RegionModel } from './types'
import { exits, regionEdge } from '../atlas/routes'
import { court } from './imperial/court'
import { garden } from './imperial/garden'
import { market,marketFrames } from './imperial/market'
import { living,planterTree } from './living'
import { waterside } from './imperial/water'

const gold = 0xffc658, jade = 0x205064, dark = 0x29243d, scarlet = 0xd9382d
const stone = 0xc9b9a9
// Keep an aisle beside the crossing radius so travellers who walk along
// either gatepost can turn back into town without touching the waystone.
const gates = exits('capital').map(({ x, z }) => ({ x: x && x - .48, z: z && z + .48, yaw: x ? Math.PI/2 : Math.PI }))
const span = 4.19
const post = (x: number, z: number, r: number, height: number): Obstacle => ({ x, z, halfX: r, halfZ: r, height })
const piers = gates.flatMap(g => [-span, span].map(dx =>
  post(g.x + dx * Math.cos(g.yaw), g.z - dx * Math.sin(g.yaw), .54, 6.87)))

function gateway(m: Masonry, g: typeof gates[number]) {
  m.frame(g.x, 0, g.z, g.yaw)
  for (const s of [-1, 1]) {
    const x = s * span
    m.box(x, .23, 0, 1.08, .46, 1.08, stone)
    m.box(x, .62, 0, .79, .33, .79, jade)
    m.beam([x, .76, 0], [x, 5.42, 0], .306, .235, scarlet, 10)
    for (const y of [.83, 3.65, 4.75]) m.beam([x, y, 0], [x, y + .135, 0], .334, .334, gold, 10)
    for (const t of [-1, 1]) {
      m.beam([x, 3.47, 0], [x + t * 1.13, 4.65, 0], .108, .166, jade, 6)
      m.box(x + t, 4.74, 0, .53, .3, .82, scarlet)
      m.box(x + t, 4.91, 0, .75, .1, 1.26, 0x55a58e)
    }
    lantern(m, x * .71, 3.89, .08, .342)
  }
  m.box(0, 4.64, 0, 10.7, .42, .53, scarlet)
  m.box(0, 4.87, 0, 10.84, .075, .58, gold)
  m.box(0, 5.12, 0, 10.55, .44, 1.24, jade)
  m.box(0, 4.86, .71, 3.09, 1.06, .25, gold)
  m.panel(0, 4.44, .86, 2.94, .86, dark, undefined, jade)
  for (let i = -1; i <= 1; i++) sunSeal(m, i * .81, 4.87, .882, i ? .238 : .42)
  roof(m, 5.62, 11.78, 3.18, 1.11, 'amber')
}

const lamps = [-1, 1].flatMap(s => [
  post(s * 5.22, 3.96, .34, 3.86), post(s * 5.39, 11.8, .34, 3.86),
  post(s * 5.39, 17.34, .34, 3.86), post(s * 15.96, -3.68, .34, 3.86),
  post(s*5.49, 27.58,.34,3.86), post(s*5.39,35.34,.34,3.86),
  post(s*22.36,3.61,.34,3.86), post(s*32.34,-3.64,.34,3.86),
  post(s*5.76,-27.74,.34,3.86), post(s*18.54,-23.64,.34,3.86),
])

function lampStand(m: Masonry, site: Obstacle) {
  m.frame(site.x, 0, site.z)
  m.glow(0,3.03,0,1.68,0xffb34b,3.25)
  m.box(0, .175, 0, .68, .35, .68, stone)
  m.box(0, .059, 0, .705, .115, .705, 0x847584)
  m.box(0, .4, 0, .5, .16, .5, dark)
  m.beam([0, .46, 0], [0, 2.57, 0], .129, .084, 0x8d2d2f, 7)
  for (const y of [.53, 2.38]) m.box(0, y, 0, .24, .13, .24, gold)
  m.box(0, 2.57, 0, .61, .14, .61, dark)
  m.beam([0, 2.39, 0], [0, 2.52, 0], .128, .345, dark, 8, jade)
  for (const s of [-1, 1]) {
    for (const t of [-1, 1]) m.box(s * .217, 3.02, t * .217, .061, .78, .061, jade)
  }
  m.beam([0, 2.64, 0], [0, 3.09, 0], .29, .29, 0xff842a, 8, 0xfff6a7, false)
  m.beam([0, 3.09, 0], [0, 3.41, 0], .29, .29, 0xfff6a7, 8, 0xff972a, false)
  for (const y of [2.72, 3.32]) m.beam([0, y, 0], [0, y + .018, 0], .3, .3, 0x94402d, 8)
  sunSeal(m, 0, 3.035, .301, .139, 0xae4224)
  m.box(0, 3.43, 0, .74, .128, .74, jade)
  m.box(0, 3.48, 0, .754, .024, .754, gold)
  m.beam([0, 3.495, 0], [0, 3.76, 0], .5, .092, 0x447788, 4, 0x94c59c)
  m.beam([0, 3.76, 0], [0, 3.96, 0], .109, .008, gold)
}

const banners = [-1, 1].map(s => post(s * 5.11, -4.37, .37, 5.38))
const censers = [-1, 1].map(s => post(s * 4.58, -9.19, .617, 1.86))

function standard(m: Masonry, site: Obstacle) {
  m.frame(site.x, 0, site.z)
  const s = -Math.sign(site.x)
  m.box(0, .181, 0, .74, .362, .74, stone)
  m.box(0, .51, 0, .46, .32, .46, jade)
  m.beam([0, .65, 0], [0, 5.05, 0], .104, .072, scarlet, 7, 0x80232b)
  m.beam([0, 4.89, 0], [0, 5.42, 0], .151, .01, gold, 6, 0xffefab)
  m.box(s * .568, 4.72, 0, 1.61, .109, .129, gold)
  m.box(s * 1.35, 4.72, 0, .154, .156, .18, jade)
  const tail = (u: number, v: number, h = 0): Point => [s * u, v, h]
  for (const i of [-1, 1]) {
    const edge = .75 + .508 * i
    m.quad(tail(.75, 2.34), tail(edge, 2.73), tail(edge, 4.661), tail(.75, 4.661),
      0x711a38, undefined, i > 0 ? 0xe12e2d : 0xc71f33)
    m.quad(tail(.75, 2.44, .01), tail(edge, 2.83, .01),
      tail(edge, 2.88, .01), tail(.75, 2.49, .01), gold)
    m.panel(s * (.75 + i * .465), 2.72, .013, .033, 1.95, gold)
  }
  sunSeal(m, s * .75, 3.65, .018, .435)
  m.panel(s * .75, 4.46, .02, .96, .062, gold)
  m.beam(tail(.75, 2.1), tail(.75, 2.38), .048, .022, gold)
}

function incense(m: Masonry, site: Obstacle) {
  m.frame(site.x, 0, site.z)
  m.box(0, .15, 0, 1.22, .3, 1.22, stone)
  m.box(0, .34, 0, 1.07, .12, 1.07, jade)
  for (const s of [-1, 1]) {
    for (const t of [-1, 1]) {
      m.beam([s * .35, .4, .35 * t], [s * .23, .77, .23 * t], .079, .115, gold, 6, jade)
    }
    m.beam([s * .52, 1, 0], [s * .84, 1.24, 0], .056, .083, gold)
    m.beam([s * .84, 1.24, 0], [s * .67, 1.46, 0], .083, .021, gold)
  }
  m.beam([0, .653, 0], [0, .96, 0], .39, .642, dark, 12, 0x4e8c81)
  m.beam([0, .96, 0], [0, 1.22, 0], .642, .53, 0x4e8c81, 12, jade)
  m.beam([0, 1.21, 0], [0, 1.285, 0], .62, .62, gold, 12)
  m.beam([0, 1.28, 0], [0, 1.48, 0], .588, .244, jade, 12, 0x68a392)
  m.beam([0, 1.47, 0], [0, 1.86, 0], .235, .01, gold, 8, 0xffe58b)
}

// Leave space for the rigid planter, trunk and woody core even if
// leaves overhang an eave. A loosened tree must not begin inside a wall.
const maples = [
  post(-6.18, -6.95, .76, 5.9), post(6.12, -7.03, .76, 5.55),
  post(6.54, 9.17, .828, 4.87), post(-6.89, 10.14, .828, 5.39),
  post(22.27,-3.79,.79,5.16), post(-22.74,-3.91,.79,5.57),
  post(8.65,-27.92,.91,6.5), post(-8.65,-27.92,.91,6.5),
  post(32.37,-26.84,.91,6.1), post(-32.37,-26.84,.91,6.1),
  post(6.82,35.42,.78,5.74), post(-6.82,35.42,.78,5.43),
]
const cypresses = [
  post(15.89, 3.68, .728, 4.88), post(-15.83, 3.96, .698, 4.99),
  post(25.38, 13.06,.7,5.21), post(-25.22,25.88,.753,5.19),
  post(12.62, 34.97,.7,4.87), post(-12.62, 35.17,.7,5.22),
  ...[-1,1].flatMap(s => [
    post(s*32.95,-17.56,.76,5.24),post(s*32.95,-21.97,.76,5.87),
    post(s*23.64,-28.37,.76,5.34),post(s*31.28,-36.4,.76,5.73),
    post(s*11.08,-37.68,.72,5.65),post(s*37.76,-28.77,.76,5.51),
  ]),
]
const foliage = [
  [0x713042, 0xd83a28, 0xff9951], [0x9b4830, 0xf48c23, 0xffdf65],
  [0x20404d, 0x32766b, 0xacc969], [0x782d4d, 0xe7514b, 0xffad74],
]

function planter(m: Masonry, site: Obstacle) {
  m.frame(site.x, 0, site.z)
  const width = site.halfX * 2
  m.box(0, .18, 0, width - .08, .36, width - .08, stone)
  m.box(0, .37, 0, width, .105, width, 0x948489)
  m.box(0, .42, 0, width - .17, .055, width - .17, 0x354946)
}

// Keep the crown inside the planter on the two narrower side lanes.
function cypress(m: Masonry, site: Obstacle, index:number) {
  const key='pine'+index
  m.bind(key+'-bed')
  planter(m, site)
  const h = site.height
  m.bind(key)
  m.beam([0,.43,0],[0,1.36,0],.157,.134,0x4c2c38,8)
  m.bind(key+'-leaves')
  m.beam([0,1.36,0],[0,h*.9,0],.134,.056,0x4c2c38,8)
  for (let i = 0; i < 5; i++) {
    const y = 1.49 + i * (h - 1.49) / 5, r = .777 - .091 * i
    const offset = Math.sin(i * 1.31) * .144
    m.beam([offset, y - .19, 0], [offset, y, 0], r * .36, r, 0x142e3e, 8, 0x244e49)
    m.beam([offset, y, 0], [offset, Math.min(h, y + 1.26), 0], r, .012, 0x23534d, 8, 0x83ac6d)
  }
}

function maple(m: Masonry, site: Obstacle, index: number) {
  const rand = dice(871 + index * 139), [shade, mid, light] = foliage[index % foliage.length]
  const texture = dice(47 + 2 * index)
  const key='maple'+index
  m.bind(key+'-bed')
  planter(m, site)
  m.bind(key)
  const h = site.height, bend = Math.sign(site.x)
  const fork: Point = [.12 * bend, h * .385, -.13]
  m.beam([0, .45, 0], fork, .231, .173, 0x482836, 7, 0x703338)
  m.bind(key+'-leaves')
  m.beam(fork, [-.14 * bend, .87 * h, .2], .172, .078, 0x552933, 7)
  // Overlapping, irregular fans make the canopy read as tiers of foliage
  // from street level and from the high spell camera.
  function fan(x: number, y: number, z: number, r: number) {
    const n = m.low ? 7 : 10
    const nodes: Point[] = []
    for (let i = 0; i < n; i++) {
      const a = i * 2 * Math.PI / n, q = r * (.83 + texture() * .34)
      nodes.push([x + Math.sin(a) * q, y + r * (.34 * texture() - .17), z + Math.cos(a) * q])
    }
    const under = (p: Point): Point => [x + (p[0] - x) * .21, y - .44 * r, z + (p[2] - z) * .21]
    const crown = (p: Point): Point => [x + (p[0] - x) * .63, y + .43 * r, z + (p[2] - z) * .63]
    for (let i = 0; i < n; i++) {
      const a = nodes[i], b = nodes[(i + 1) % n]
      m.quad(under(a), under(b), b, a, shade, undefined, mid)
      m.quad(a, b, crown(b), crown(a), i % 3 ? mid : shade, undefined, light)
      const t: Point = [x + (a[0] - x) * .31, y + .54 * r, z + (a[2] - z) * .31]
      m.quad(crown(a), crown(b), [x, y + .62 * r, z], t, light, undefined, mid)
      for (let k = 0; k < (m.low ? 4 : 12); k++) {
        const u = texture(), v = texture() * .56 - .22, size = .067 + texture() * .075
        const px = a[0] * u + b[0] * (1 - u), pz = a[2] * u + b[2] * (1 - u)
        const py = a[1] + v * r, dx = Math.sin(k * 2.4) * size, dz = Math.cos(k * 2.4) * size
        m.quad([px + dz, py - size, pz - dx], [px + dx, py, pz + dz], [px - dz, py + size, pz + dx],
          [px - dx, py, pz - dz], v < 0 ? shade : mid, undefined, v < 0 ? mid : light)
      }
    }
  }
  for (let i = 0; i < (m.low ? 6 : 9); i++) {
    const a = 2.39 * i, r = h * (.255 - i * .022)
    const x = r * Math.cos(a), z = r * Math.sin(a), y = h * (.53 + .046 * i)
    const elbow: Point = [x * .54, y * .78, z * .46]
    m.beam(fork, elbow, .121, .084, 0x462331, 5)
    m.beam(elbow, [x, y, z], .088, .042, 0x69313c, 5)
    fan(x, y, z, h * (.169 + .075 * rand()))
  }
  for (let i = 0; i < 9; i++) {
    const a = i * .6981, x = .519 * Math.sin(a), z = .519 * Math.cos(a)
    m.beam([x, .44, z], [x, .68 + .18 * rand(), z], .259, .012, 0x1f5348, 6, 0x90ac58)
  }
  for (let i = 0; i < 23; i++) {
    const a = i * 2.4, r = 1.18 + rand() * 1.72
    const x = Math.cos(a) * r, z = Math.sin(a) * r, y = .016
    m.quad([x, y, z], [x + .071, y, z + .033], [x + .1, y + .01, z + .107],
      [x + .007, y, z + .071], i % 2 ? light : mid)
  }
}

// Beyond the walkable blocks, two concentric rows step up the hillsides.
// Preserve clear views through both gates and behind the central crest.
function skyline(m: Masonry) {
  const rand = dice(296)
  const district: Glaze[] = ['dusk', 'kingfisher', 'slate']
  for (let side = 0; side < 4; side++) {
    const yaw = Math.PI / 2 * side
    for (let row = 0; row < 2; row++) {
      for (let i = -5 - row; i <= 5 + row; i++) {
        const across = i * 7.9 + row * 2.4
        if (!i && side !== 3) continue
        const away = regionEdge('capital')+5 + row * 9 + rand() * 1.8
        const x = Math.cos(yaw) * across - Math.sin(yaw) * away
        const z = -Math.sin(yaw) * across - Math.cos(yaw) * away
        m.frame(x, 0, z, yaw)
        const pagoda = !row && Math.abs(i) === 2
        const h = 5.78 + 3.22 * rand() + row * 2.67 - (pagoda ? .93 : 0)
        const glaze = side === 0 || pagoda ? 'amber' : district[Math.floor(3 * rand())]
        for (let j = 0; j < (pagoda ? 3 : 1); j++) {
          const y = h + j * 2.57, width = 7.84 - j * 1.14
          const bottom = j ? y - 2.45 : 0
          m.box(0, (y + bottom) / 2, 0, width - 1.6, y - bottom, width - 2.03, pagoda ? 0xa83c38 : 0xae7770)
          m.box(0, y - .34, 0, width - .65, .36, width - .93, jade)
          if (!row && !j) {
            m.box(0, .42, 0, width - 1.37, .84, width - 1.78, 0x807688)
            m.box(0, 2.86, 0, width - .83, .25, width - 1.27, jade)
            for (let k = -2; k <= 2; k++) {
              m.panel(k * 1.17, .89, width / 2 - .98, .82, 1.58, 0xbc735d, undefined, 0x5b3641)
              m.panel(k * 1.17, 1.48, width / 2 - .96, .7, .82, 0xffce8a, undefined, 0xca764f)
            }
          }
          for (let k = -2; k <= 2; k++) {
            m.panel(k * (width - 1.8) * .19, y - 1.75, width / 2 - .99,
              (width - 1.87) * .146, 1.16, 0xf9b067, undefined, 0xb55a4e)
          }
          roof(m, y, width, width - .4, 1.57, glaze, true)
          if (j === 2) m.beam([0, y + 1.43, 0], [0, y + 2.93, 0], .19, .01, gold)
        }
      }
    }
  }
}

const avenues: RegionModel = {
  overhangs: [
    ...gates.map(g => ({
      ...g, halfX: 5.84, halfZ: 1.63, base: 4.24, height: 7.13,
    })),
    // Foliage can extend far beyond a planter. Keep the space below open.
    ...maples.flatMap(({x,z,height:h}) => [
      {x,z,living:true,halfX:h*.403,halfZ:h*.22,base:h*.422,height:h*.54},
      {x,z,living:true,halfX:h*.514,halfZ:h*.467,base:h*.509,height:h*1.07},
    ]),
    ...banners.map(b => ({
      x:b.x-Math.sign(b.x)*.76,z:b.z,halfX:.8,halfZ:.09,base:2.16,height:4.93,
    })),
  ],
  obstacles: [...piers, ...lamps, ...banners, ...censers, ...maples.map(living), ...cypresses.map(living)],
  build(m: Masonry) {
    for (const gate of gates) gateway(m, gate)
    for (const site of lamps) lampStand(m, site)
    for (const site of banners) standard(m, site)
    for (const site of censers) incense(m, site)
    maples.forEach((site, i) => maple(m, site, i))
    cypresses.forEach((site,i)=>cypress(m,site,i))
    m.bind()
    m.frame()
  },
}

export const capital: RegionModel = {
  ...combine([palace, court, garden, ...residences, market, waterside, avenues, { obstacles: [], build: skyline }]),
  walkHeight: palace.walkHeight,
  outdoors:{radius:41,members:[
    ...marketFrames,
    ...maples.flatMap((p,i)=>planterTree('maple'+i,p,.45,p.height*.385,.265,p.height*.324)),
    ...cypresses.flatMap((p,i)=>planterTree('pine'+i,p,.45,1.36,.18,.71)),
  ]},
}
