import { tint, type Ink, type Masonry, type Point } from '../village/geometry'
import { dice, tau } from '../village/paint'
import { arch, blossoms, halo, pennant, plot, star, turn, type Plot } from './sacredKit'
import { fonts } from './shore'
import type { RegionModel } from './types'
import { living,member,planterTree,walls } from './living'

const marble = 0xfff9ea, snow = 0xfffefa, shade = 0xb2bdcf, rim = 0x899bb6, recess = 0x475375
const bronze = 0xd29545, gold = 0xffcf6c, light = tint(0xffda7b, 2.15), turquoise = 0x298594, jade = 0x63d5cd
const sides = [-1, 1]
const nave = plot(0, -18.59, 4.94, 3.52, 11.28)
const bells = [
  plot(-6.41, -17.26, 1.53, 1.53, 10.64), plot(6.41, -17.26, 1.53, 1.53, 10.64),
  plot(18.7, -5.35, 1.74, 1.74, 9.88, -1.57), plot(-17.86, 16.36, 1.74, 1.74, 10.98, 2.46),
]
const galleries = [
  plot(-11.67, -7.58, 3.9, 2.14, 7.71, 1.13), plot(11.67, -7.58, 3.9, 2.14, 7.71, -1.13),
  plot(-18.47, -12.65, 4.85, 2.26, 7.98, 1.31), plot(18.39, 6.04, 4.86, 2.22, 7.71, -1.73),
  plot(11.78, 15.47, 4.63, 2.37, 8.69, -2.62), plot(-12.81, 8.95, 4.04, 2.19, 7.71, 2.15),
  plot(-5.88, 18.88, 4.9, 2.02, 7.84, 3.04), plot(15.79, -17.45, 4.44, 2.18, 7.74, -.34),
]
const basins=fonts.map(({x,z,yaw})=>plot(x,z,1.39,1.39,3.16,yaw))
const bowls=basins.flatMap(p=>[
  {...p,height:.282},
  plot(p.x,p.z,.34,.34,p.height),
  ...Array.from({length:16},(_,i)=>{
    const a=i*tau/16
    return plot(p.x+1.31*Math.sin(a),p.z+1.31*Math.cos(a),.261,.077,.49,a)
  }),
])
const cypresses = [
  [-4.46, -10.5, 4.57], [4.46, -10.5, 4.57], [-8.45, -12.82, 5.18], [8.45, -12.82, 5.18],
  [-9.92, 4.96, 5.1], [10.42, 3.53, 5.47], [-5.79, 4.41, 4.13], [6, 5.6, 4.26],
  [-17.44, -4.43, 5.72], [-19.73, 7.44, 4.77], [18.18, -11.39, 4.77], [18.37, 13.61, 5.56],
  [-3.44, 11.92, 4.71], [-12.98, 15.37, 5.27], [6.88, 20.74, 4.73], [14.33, -1.96, 4.28],
].map(([x, z, h]) => plot(x, z, .76, .76, h))
const standards = [
  [-3.94, -6.13], [3.94, -6.13], [-6.36, -12.53], [6.36, -12.53],
  [-9.66, -3.64], [-15.38, 3.86], [-20.15, -3.76], [10.17, 8.15],
  [16.85, -9.26], [-8.15, 12.04], [5.23, 18.8], [-15.15, -10.76],
].map(([x, z]) => plot(x, z, .29, .29, 3.98, Math.atan2(-x, -z)))

function column(m: Masonry, x: number, z: number, base: number, h: number, r: number) {
  const head = base + h
  turn(m, x, z, m.low ? 6 : 12, base, r * 1.38, [
    [base + .13, r * 1.38, shade], [base + .23, r * 1.17, marble], [base + .31, r * 1.17, gold],
    [base + .36, r, shade], [head - .35, r * .8, 0xdadcef, snow], [head - .27, r, bronze, gold],
    [head - .09, r * 1.41, shade, snow], [head, r * 1.41, marble],
  ])
  m.box(x, head, z, 2.94 * r, .106, 2.94 * r, snow)
}

// Carved archivolt. As well as a decorated face there is a continuous
// soffit, visible when walking beside the cloisters or looking up at a bell.
function arcade(m: Masonry, x: number, y: number, z: number, r: number, depth: number) {
  const count = m.low ? 8 : 16
  const at = (i: number, d: number, v: number): Point => {
    const a = Math.PI * i / count
    return [x + d * Math.cos(a), y + d * Math.sin(a), v]
  }
  const top = (i: number): Point => [at(i, r + .09, z)[0], y + r + .154, z]
  for (let i = 0; i < count; i++) {
    const a = at(i, r, z), b = at(i + 1, r, z)
    const c = at(i + 1, r + .09, z), d = at(i, r + .09, z)
    m.quad(a, b, c, d, i % 2 ? gold : bronze, undefined, gold)
    m.quad(d, c, top(i + 1), top(i), marble, undefined, shade)
    m.quad(at(i, r, z - depth), at(i + 1, r, z - depth), b, a, rim, undefined, shade)
  }
  m.box(x, y + r + .066, z, .16, .33, .166, snow)
}

function dome(m: Masonry, x: number, z: number, y: number, r: number, h: number, tile: Ink) {
  const sides = m.low ? 12 : 24, steps = m.low ? 5 : 9
  turn(m, x, z, sides, y - .16, r, [
    [y, r * 1.07, shade, marble], [y + .083, r * 1.07, gold], [y + .083, r, bronze],
  ])
  const at = (a: number, t: number): Point => {
    const u = t * Math.PI / 2, d = r * Math.cos(u)
    return [x + d * Math.sin(a), y + .083 + h * Math.sin(u), z + d * Math.cos(a)]
  }
  for (let i = 0; i < sides; i++) {
    const a = i * tau / sides, b = (i + 1) * tau / sides
    for (let j = 0; j < steps; j++) {
      const t = j / steps, u = (j + 1) / steps
      const p = at(a, t), q = at(a, u)
      m.quad(p, at(b, t), at(b, u), q, tint(tile, .67 + .54 * t), undefined, tint(tile, .67 + .54 * u), true)
      if (i % (m.low ? 2 : 3) === 0) m.beam(p, q, .034 * r, .034 * r, gold, 4)
    }
  }
  const crown = y + h
  turn(m, x, z, 8, crown - .03, .2 * r, [[crown + .14, .19 * r, gold], [crown + .27, .08 * r, bronze],
    [crown + .34, .095 * r, gold], [crown + .77, .008, gold]])
}

function stainedGlass(m: Masonry, x: number, y: number, z: number, w: number, h: number) {
  m.glow(x,y+h*.51,z+.1,Math.min(w*1.26,1.7),0x7fffea)
  arch(m, x, y, z, w, h, shade, rim)
  arch(m, x, y + .084, z + .017, w * .82, h - .195, turquoise, recess)
  const f = z + .031
  for (const s of sides) m.panel(x + s * w * .18, y + .16, f, w * .286, h - .62 * w, jade, undefined, 0x4892c7)
  for (const t of [.37, .62]) m.panel(x, y + h * t, f + .009, w * .79, .041, bronze)
  star(m, x, y + h * .51, f + .014, .266 * w, .43 * w, light)
  m.box(x, y, z, w + .23, .112, .16, marble)
}

// The glass is made from two rings of tapered petals. Deliberately leave
// strips of the dark roundel visible between petals as lead came.
function rose(m: Masonry, y: number, z: number, r: number) {
  m.glow(0,y,z+.2,r*1.96,0xffd978)
  halo(m, 0, y, z, r, r, recess, 48)
  halo(m, 0, y, z + .015, r, .11, rim, 48)
  halo(m, 0, y, z + .032, r - .08, .086, gold, 48)
  const at = (a: number, d: number, f = .051): Point =>
    [r * d * Math.sin(a), y + r * d * Math.cos(a), z + f]
  for (let i = 0; i < 16; i++) {
    const a = i * tau / 16, u = a + tau / 32
    m.quad(at(a, .19), at(a + .175, .58), at(a, .829), at(a - .175, .58),
      i % 2 ? jade : 0x5a9fe9, undefined, i % 2 ? 0x9cffff : 0x87e6fa)
    m.quad(at(u, .65), at(u + .14, .797), at(u, .89), at(u - .14, .797), gold, undefined, light)
    m.quad(at(a, .16, .076), at(a + .09, .34, .076), at(a, .53, .076), at(a - .09, .34, .076),
      i % 2 ? light : gold)
    m.beam(at(a, .963, .114), at(a, i % 2 ? 1.066 : 1.13, .114), .064, .012, gold)
  }
  halo(m, 0, y, z + .095, r * .251, .085, gold)
  halo(m, 0, y, z + .105, r * .207, r * .207, 0xffba46)
  star(m, 0, y, z + .12, r * .167, r * .21, light)
}

function wings(m: Masonry, y: number, z: number, scale: number) {
  for (const s of sides) for (let i = 0; i < 6; i++) {
    const t = i / 5
    const at = (x: number, h: number, f = 0): Point => [s * scale * x, y + scale * h, z + scale * (f - .045 * i)]
    const root = at(.06, .025), tip = at(1.09 + .23 * t, .74 + t * 1.17)
    const a = at(.52, .1 + .45 * t, .15), b = at(.66 + .3 * t, .68 + t * .75, .17)
    m.quad(root, a, tip, b, shade, undefined, snow)
    m.beam(a, tip, .026 * scale, .012 * scale, gold, 4)
  }
}

function doors(m: Masonry, z: number) {
  arch(m, 0, .08, z, 3.42, 4.14, rim, marble)
  arch(m, 0, .09, z + .026, 3.01, 3.84, bronze, gold)
  arch(m, 0, .1, z + .048, 2.73, 3.67, recess, 0x202750)
  arch(m, 0, .11, z + .064, 2.47, 3.38, 0x21385b, turquoise)
  for (const s of sides) {
    const x = .62 * s
    m.panel(x, .28, z + .08, .937, 2.08, bronze, undefined, gold)
    m.panel(x, .35, z + .091, .81, 1.94, recess, undefined, 0x386b8e)
    star(m, x, 1.31, z + .1, .28, .84, gold)
    column(m, s * 1.63, z + .1, 0, 2.58, .175)
  }
  m.panel(0, .1, z + .085, .06, 3.37, gold)
  halo(m, 0, 2.87, z + .098, .41, .055, gold)
  star(m, 0, 2.87, z + .105, .59, .48, light)
  m.box(0, .12, z + .09, 3.83, .24, .57, marble)
}

function cathedral(m: Masonry) {
  const { x, z } = nave, d = nave.halfZ - .35
  m.frame(x, 0, z)
  m.box(0, 3.28, 0, 9.19, 6.56, d * 2, marble)
  m.box(0, 6.49, 0, 9.86, .26, d * 2 + .19, shade)
  m.box(0, 6.63, 0, 9.91, .089, d * 2 + .22, gold)
  m.box(0, .25, 0, 9.68, .5, d * 2 + .28, shade)
  turn(m, 0, -.36, 16, 6.63, 3.21, [[7.49, 3.21, rim, marble]])
  dome(m, 0, -.36, 7.49, 3.25, 2.92, 0xe2f9f9)
  for (const front of [true, false]) {
    m.frame(x, 0, z, front ? 0 : Math.PI)
    const f = d + .17
    m.panel(0, .38, d + .008, 9.17, 5.99, shade, undefined, snow)
    for (const s of sides) {
      const edge = (t: number): Point =>
        [s * (4.56 - t * 4.56), 6.37 + 2.56 * (1 - (1 - t) ** 2), f + .19]
      for (let j = 0; j < 8; j++) {
        const a = edge(j / 8), b = edge((j + 1) / 8)
        m.quad([a[0], 6.24, f], [b[0], 6.24, f], [b[0], b[1], f], [a[0], a[1], f], snow, undefined, shade)
        m.quad([a[0], a[1], f - 1.17], [b[0], b[1], f - 1.17], b, a, 0xd2e9f1, undefined, marble)
        m.beam(a, b, .101, .101, gold, 5)
        m.beam([a[0], a[1] - .21, a[2]], [b[0], b[1] - .21, b[2]], .133, .133, marble)
      }
      column(m, s * 4.51, d, .24, 6.34, .29)
      column(m, s * 2.23, d, .24, 6.88, .225)
      stainedGlass(m, s * 3.37, .79, d + .034, 1.54, 4.96)
      pennant(m, s * 3.37, 6.48, f + .18, 1.11, 3.95, turquoise, gold, true)
    }
    rose(m, 6.24, f + .065, 1.87)
    doors(m, d + .027)
    halo(m, 0, 9.12, f + .28, .56, .077, gold)
    star(m, 0, 9.12, f + .32, .46, .98, bronze)
  }
}

function belfry(m: Masonry, p: Plot) {
  const { x, z, yaw, halfX: r } = p, b = p.height - 5.25, w = r - .27
  m.frame(x, 0, z, yaw)
  m.box(0, b / 2, 0, w * 2, b, w * 2, snow)
  for (const [y, h, d, c] of [
    [.22, .44, .25, shade], [.51, .11, .21, marble], [b - .34, .21, .14, gold],
    [b - .12, .26, .25, marble], [b + 2.93, .26, .26, marble], [b + 3.09, .087, .27, gold],
  ]) m.box(0, y, 0, (w + d) * 2, h, (w + d) * 2, c)
  dome(m, 0, 0, b + 3.15, r * .88, 1.28, 0xbce0ef)
  // The bell is hollow, with a dark inner lip and a visible clapper.
  turn(m, 0, 0, 12, b + .79, .54, [
    [b + .79, .71, recess], [b + .92, .71, gold], [b + 1.08, .53, bronze],
    [b + 1.81, .39, 0xbb7635, gold], [b + 2.01, .2, gold], [b + 2.05, .091, bronze], [b + 2.94, .091, bronze],
  ])
  turn(m, 0, 0, 8, b + .43, .015, [[b + .57, .157, bronze], [b + .73, .077, gold], [b + 1.01, .067, bronze]])
  for (let j = 0; j < 4; j++) {
    m.frame(x, 0, z, yaw + j * tau / 4)
    column(m, w - .14, w - .14, b, 1.87, .19)
    arcade(m, 0, b + 1.85, w + .03, w - .27, .4)
    m.box(w, b * .48, w, .25, b * .96, .25, marble)
    stainedGlass(m, 0, 1.17, w + .016, 1.55, b - 1.97)
    turn(m, w, w, 6, b + 3.13, .185, [[b + 3.4, .17, marble], [b + 4.12, .009, gold]])
  }
}

function cloister(m: Masonry, p: Plot, i: number) {
  const { x, z, yaw, height } = p
  const w = p.halfX - .25, d = p.halfZ - .28, top = height - 2.45
  m.frame(x, 0, z, yaw)
  const key='cloister'+i
  m.bind(key+'-base')
  m.box(0, .236, 0, 2 * w + .42, .472, 2 * d + .26, shade)
  m.bind(key+'-roof')
  m.box(0, top, 0, 2 * w + .42, .38, 2 * d + .42, marble)
  m.box(0, top + .22, 0, 2 * w + .5, .09, 2 * d + .46, gold)
  // Split the courses at each corner, leaving a real opening when
  // one side collapses.
  const course=(face:number,a:number,b:number)=>{
    m.bind(key+'-'+face)
    m.box(0,3.172,b,2*a+.43,.544,.42,marble)
    m.box(0,3.495,b,2*a+.47,.1,.455,gold)
  }
  course(0,w,d)
  const bays = w >= 4 ? 5 : 4, pitch = 2 * w / bays
  m.panel(0, .39, d - .54, 2 * w, top - .47, 0xb6bfd8, undefined, rim)
  m.panel(0, 3.44, d, 2 * w, top - 3.52, shade, undefined, snow)
  for (let j = 0; j <= bays; j++) {
    const x = w - j * pitch
    column(m, x, d, .47, 1.5, .181)
    if (j === bays) break
    const u = x - pitch / 2
    arcade(m, u, 1.97, d + .16, pitch / 2 - .091, .71)
    stainedGlass(m, u, .72, d - .515, 1.04, 1.97)
    stainedGlass(m, u, 3.71, d + .02, 1.03, top - 4.11)
    if (j === 0 || j === bays - 1) pennant(m, u, top - .17, d + .24, .77, top - 2.61,
      i % 3 === 1 ? 0x477ab1 : turquoise, gold, true)
  }
  for (let j = 1; j < 4; j++) {
    m.frame(x, 0, z, yaw + j * tau / 4)
    const a = j === 2 ? w : d, b = j === 2 ? d : w, n = j === 2 ? 4 : 2
    course(j,a,b)
    m.panel(0, .44, b + .004, a * 2, top - .47, shade, undefined, marble)
    for (const s of sides) m.box(a * s, top * .5, b, .228, top, .22, snow)
    for (let k = 0; k < n; k++) {
      const u = a * ((k + .5) * 2 / n - 1)
      stainedGlass(m, u, .89, b + .025, a * 1.24 / n, 2.17)
      arch(m, u, 3.77, b + .02, 1, top - 4.13, turquoise, recess)
    }
  }
  m.frame(x, 0, z, yaw)
  m.bind(key+'-roof')
  dome(m, 0, 0, top + .32, d * .93, 1.36, i % 3 === 2 ? 0x91c4d6 : 0xe0f1ff)
  for (const s of sides) {
    const u = (w + d) * s * .5
    m.box(u, top + .52, 0, w - d - .18, .71, 2 * d - .62, marble)
    m.box(u, top + .93, 0, w - d + .045, .1, 2 * d - .44, shade)
    m.panel(u, top + .31, d - .301, .37, .47, jade, undefined, turquoise)
  }
}

function fountain(m: Masonry, p: Plot) {
  m.frame(p.x, 0, p.z, p.yaw)
  m.glow(0,1.43,0,2.34,0x73efff,4.32)
  const n = m.low ? 16 : 24
  turn(m, 0, 0, n, 0, 1.39, [
    [.13, 1.39, shade], [.23, 1.3, marble], [.43, 1.37, shade, snow], [.49, 1.38, gold],
    [.49, 1.23, marble], [.282, 1.22, rim], [.282, .35, 0x426183, turquoise],
    [.45, .42, shade], [.58, .42, marble], [.93, .22, shade, snow], [1.12, .28, gold],
    [1.3, .75, rim, marble], [1.42, .77, gold], [1.42, .73, snow], [1.39, .17, jade, 0x57b9d8],
    [1.68, .117, shade, marble], [1.78, .22, gold], [1.82, 0, light],
  ])
  // Slender gilded ribs leave the annular pool open to view. There is
  // no painted sheet of water left above a frozen or evaporated basin.
  for(let i=0;i<7;i++) {
    const a=tau*i/7
    const point=(t:number):Point=>[(.59+t*.48)*Math.sin(a),1.395+.83*t-1.91*t*t,(.59+t*.48)*Math.cos(a)]
    for(let j=0;j<9;j++) m.beam(point(j/9),point((j+1)/9),.012,.012,bronze,5,gold)
    const [x,y,z]=point(.89)
    m.beam([x,y-.06,z],[x,y+.032,z],.017,.056,turquoise,6,jade)
  }
  wings(m, 1.75, 0, .68)
  halo(m, 0, 2.41, .07, .334, .061, bronze, 20)
  star(m, 0, 2.41, .09, .207, .49, gold)
}

function garden(m: Masonry, p: Plot, i: number) {
  m.frame(p.x, 0, p.z)
  const h = p.height, rand = dice(i + 4329)
  const key='cypress'+i
  m.bind(key+'-bed')
  turn(m, 0, 0, 10, 0, .77, [[.16, .704, shade], [.39, .78, marble], [.45, .79, gold], [.45, .18, shade]])
  m.bind(key)
  blossoms(m, 0, .426, 0, .78, 0x569672, i % 3 ? 0xfffdf5 : 0xff96a1, 54 + i)
  turn(m, 0, 0, 8, .4, .175, [[1.03, .15, 0x825547]])
  m.bind(key+'-leaves')
  turn(m, 0, 0, 8, 1.03, .15, [
    [h * .37, .54, 0x1e534e], [h * .58, .53, 0x28715c],
    [h * .82, .38, 0x257569, 0x509d75], [h, .008, 0x35916d, 0xafcc87],
  ])
  const n = m.low ? 19 : 43
  for (let j = 0; j < n; j++) {
    const a = j * 2.4, t = j / n, d = .39 * (1 - t ** 3)
    const x = Math.cos(a) * d, z = Math.sin(a) * d
    const y = .99 + (h - 1.66) * t
    const c = tint(i % 2 ? 0x378363 : 0x26796c, .57 + rand() * .74)
    const w = .22 + .15 * rand() - .13 * t
    turn(m, x, z, m.low ? 4 : 5, y, .018, [
      [y + .26, w, 0x235554, c], [y + .61 + .35 * rand(), .006, c, tint(0x8cbc70, .74 + .46 * t)],
    ])
  }
}

function standard(m: Masonry, p: Plot, i: number) {
  m.frame(p.x, 0, p.z, p.yaw)
  turn(m, 0, 0, 8, 0, .287, [
    [.16, .287, shade], [.38, .236, marble], [.47, .24, gold], [.68, .147, shade],
    [3.21, .098, marble], [3.33, .199, gold], [3.44, 0, bronze],
  ])
  halo(m, 0, 3.57, 0, .31, .053, bronze, 18)
  star(m, 0, 3.57, .02, .24, .41, light)
  const side = p.x > 0 ? -1 : 1
  pennant(m, .575 * side, 3.29, .015, .86, 1.34, i % 3 === 2 ? 0x4376ad : turquoise, gold, true)
}

function city(m: Masonry) {
  const rand = dice(698)
  for (let i = 0; i < 4; i++) {
    const a = i * tau / 4
    for (let j = -5; j < 6; j++) {
      if (i === 3 && !j || i === 2 && Math.abs(j) < 2) continue
      const u = j * 6.08, d = 27 + rand() * 9, h = 3 + rand() * 4.51 + (j % 4 ? 0 : 2.04)
      const x = Math.cos(a) * u + Math.sin(a) * d, z = Math.cos(a) * d - Math.sin(a) * u
      m.frame(x, 0, z, a + Math.PI)
      m.box(0, h / 2 - .32, 0, 6.1, h + .64, 5.14, 0xe5eef9)
      m.box(0, h, 0, 6.46, .34, 5.46, snow)
      for (const j of [-1, 0, 1]) arch(m, j * 1.62, h - 3.14, 2.58, .88, 2.26, 0x7fbacf, recess)
      const r = 1.68 + rand() * .94
      turn(m, 0, 0, 10, h, r, [
        [h + .72, r, rim, snow], [h + .84, r * 1.05, gold], [h + r, r * .83, 0x97cddb, marble],
        [h + r * 1.34, r * .44, marble], [h + r * 1.41, .16, snow], [h + r * 1.89, 0, gold],
      ])
    }
  }
}

export const sanctum: RegionModel = {
  obstacles: [nave, ...bells, ...galleries.map(living), ...bowls, ...cypresses.map(living), ...standards],
  outdoors:{radius:23,members:[
    ...cypresses.flatMap((p,i)=>planterTree('cypress'+i,p,.45,1.03,.18,.59)),
    ...galleries.flatMap((p,i)=>[
      member('cloister'+i+'-base','masonry',{...p,height:.472}),
      ...walls('cloister'+i,{...p,height:p.height-.472},p.halfX-.25,p.halfZ-.28,p.height-2.922,.472)
        .map(s=>({...s,kind:'masonry' as const})),
    ]),
  ]},
  build(m) {
    cathedral(m)
    bells.forEach(p => belfry(m, p))
    galleries.forEach((p, i) => cloister(m, p, i))
    m.bind()
    basins.forEach(p => fountain(m, p))
    cypresses.forEach((p, i) => garden(m, p, i))
    m.bind()
    standards.forEach((p, i) => standard(m, p, i))
    city(m)
    m.frame()
  },
}
