import { tint, type Masonry, type Point } from '../village/geometry'
import { dice, tau } from '../village/paint'
import { groundHeight } from './height'
import type { RegionModel } from './types'
import { band, boulder, cap, ring, site, tuft, type Palette } from './wildKit'

const soil = (x: number, z: number) => groundHeight('desert', x, z)
const sandstone: Palette = [0x974439, 0xc96639, 0xffbf64]
const lapis = 0x19517d, turquoise = 0x29c9bc, gold = 0xffc04d, ivory = 0xffdc94
const palms = [
  [-10.5, -12, 6.16, .3], [-12.1, -11.4, 4.72, 3.1], [-13.7, -8.8, 5.38, -1.4],
  [-6.6, -12.2, 4.93, 3], [-5, -11, 3.75, .4], [-13.6, -6.8, 3.96, -.5],
  [-16.1, -15.3, 5.11, .12], [-18.3, 8.6, 6.2, 0], [-16.6, 10.2, 4.61, 3.1],
  [12.6, 14.3, 5.56, 3.5], [13.4, 16.5, 4.6, -.43], [18, -8.1, 5.8, .23],
]
const gate = { x: 10.4, z: -16.8, yaw: -.21, span: 3.39 }
const pillars = [
  site(6.1, -10.6, .74, .74, 3.6, -.21), site(13.3, -9, .74, .74, 2.1, -.21),
  site(5.3, -5.83, .78, .78, 1.7, -.21), site(12.3, -4.3, .74, .74, 4.3, -.21),
  site(9.4, 8.4, .77, .77, 3.7, .28), site(16.5, 6.2, .77, .77, 1.6, .28),
  site(-11.7, 14.1, .86, .86, 3.3, -.7), site(-14.9, 17.4, .86, .86, 4.67, -.7),
]
const rocks = [
  site(-17.3, -6.7, 1.7, 1.29, 2.8), site(-19.4, -8.2, 1.37, 1.6, 4.4),
  site(-18.3, -17.6, 2.04, 1.73, 3.3), site(-7.7, -17.2, 1.65, 1.6, 1.7),
  site(18.9, -15.9, 1.65, 1.58, 3.25), site(16.6, -16.6, 1, 1.1, 1.6),
  site(19, 13.6, 1.56, 1.16, 2.2), site(6.5, 16.6, 1.33, 1.15, 1.6),
  site(-6.5, 9.2, 1.3, 1.1, 1.9), site(-18.8, 5.3, 1.19, 1.5, 2.8),
]

// Reuse a footprint through the vertical section so that all strata break
// at the same corners. Softer beds wear back beneath the sunlit cap.
function mesa(m: Masonry, x: number, z: number, w: number, d: number, h: number, seed: number) {
  const rand = dice(183 + seed), n = m.low ? 8 : 14
  m.frame(x, soil(x, z), z, .45 * Math.sin(seed))
  const shape = ring(n, a => {
    const r = .82 + rand() * .33
    return [r * Math.sin(a), .076 * (rand() - .5), r * Math.cos(a)]
  })
  const strata = [
    [-.51, 1.37, 0x843e49], [.09, 1.08, 0xb5563d], [.26, .81, 0xcd6540],
    [.31, .84, 0xf48f48], [.34, .77, 0xfdad58], [.38, .69, 0x9b4345],
    [.63, .62, 0xba5732], [.67, .66, 0xe98646], [.73, .81, 0xa54637],
    [.82, .89, 0xf28a44], [.87, .93, 0xfebc65], [.96, .87, 0xd96e38], [1, .76, 0xffcb77],
  ]
  let last: Point[] = []
  for (const [y, radius, col] of strata) {
    const next = shape.map(([a, b, c]): Point =>
      [(a * radius + .15 * y) * w, h * (y + b + a * .036), c * d * radius])
    if (last.length) band(m, last, next, tint(col, .87), col)
    last = next
  }
  cap(m, last, [0, h * 1.04, 0], 0xffc974)
}

function arch(m: Masonry) {
  mesa(m, -11.3, -35, 4.8, 4.4, 10.35, 213)
  mesa(m, 6.3, -35.7, 4.7, 4.8, 9.72, 895)
  m.frame(-2, 0, -35.3, .039)
  // A large window eroded into the cliff beyond the north trail.
  const rand = dice(298)
  let last: Point[] = []
  const layers = [0x903f41, 0xbc5234, 0xf18c46, 0xfbaf53, 0xc76139, 0xffcd72, 0xac573b, 0x873d46]
  for (let i = -12; i <= 12; i++) {
    const t = i / 12, x = t * 8.9
    const edge = 12.67 + .64 * Math.cos(4 * t) + rand() * .57
    const gap = 5.8 + 4.45 * Math.sqrt(1 - t * t) + .6 * rand(), d = 2.2 + .48 * rand()
    const cut: Point[] = [
      [x, gap, d * .65], [x, gap + .23, d * .81], [x, gap * .62 + edge * .38, d],
      [x, gap * .57 + edge * .43, d * 1.03], [x, edge - .41, d], [x, edge, d * .84],
      [x, edge - .12, -d], [x, gap - .08, -d * .86],
    ]
    if (last.length) {
      for (let j = 0; j < 8; j++) {
        const k = (j + 1) % 8
        m.quad(last[j], cut[j], cut[k], last[k], layers[j], undefined, tint(layers[j], 1.12), true)
      }
    }
    last = cut
  }
}

function horizon(m: Masonry) {
  const rand = dice(1497)
  for (let i = 0; i < 33; i++) {
    const t = i * tau / 33, c = Math.cos(t), s = Math.sin(t)
    const r = (32 + 13 * rand()) / Math.max(Math.abs(c), Math.abs(s))
    const x = c * r, z = s * r
    if (z < 0 && Math.abs(x) < 15) continue
    const w = 2 + rand() * 6
    mesa(m, x, z, w, w * .78, 3.7 + rand() * 9.5, i)
  }
  arch(m)
  // Each dune has a long windward slope and a short, curved slip face.
  for (let i = 0; i < 52; i++) {
    const t = i * 2.4, c = Math.cos(t), s = Math.sin(t)
    const r = (28 + rand() * 12) / Math.max(Math.abs(c), Math.abs(s))
    const x = c * r, z = s * r, h = 1.71 + 2.4 * rand(), w = 6 + 8 * rand()
    if (Math.abs(x) < 6 || Math.abs(z) < 5) continue
    m.frame(x, soil(x, z), z, -Math.PI / 2 - t + (rand() - .5) * .72)
    const n = m.low ? 12 : 23
    const section = (p: number): Point[] => {
      const height = h * (1 - p * p * 1.19)
      const bend = 1.3 - 2.5 * p * p + .77 * Math.sin(3 * p + i)
      const tail = 8 * p ** 8
      return [[p * w, -9, bend + 6], [p * w, height * .41 - .27 - tail, bend + 2.78],
        [p * w, height - tail, bend], [p * w, height * .61 - tail, bend - 1.55], [p * w, -9, bend - 3.4]]
    }
    const colors = [0xd8703f, 0xf8a64e, 0xffdf89, 0xd97440, 0xa8443a]
    let last = section(-1)
    for (let j = 1; j <= n; j++) {
      const next = section(2 * j / n - 1)
      for (let k = 0; k < 4; k++)
        m.quad(last[k], next[k], next[k + 1], last[k + 1], colors[k], undefined, colors[k + 1])
      last = next
    }
  }
}

function palm(m: Masonry, x: number, z: number, h: number, yaw: number, index: number) {
  m.frame(x, soil(x, z), z, yaw)
  const rand = dice(index + 733)
  const stem = (p: number): Point => [h * (.19 * p * p - .035 * p), h * p, h * .03 * Math.sin(5 * p)]
  const n = m.low ? 11 : 18
  for (let j = 0; j < n; j++) {
    const r = h * (.052 - j / n * .028)
    m.beam(stem(j ? (j - .24) / n : -.076), stem((j + 1) / n), r, r * 1.21, 0x7d4034, 6, 0xe19a50)
  }
  const [u, v, w] = stem(1)
  const count = m.low ? 12 : 17, steps = m.low ? 7 : 12
  for (let i = 0; i < count; i++) {
    const p = i / count, t = 2.4 * i + rand() * .23, c = Math.cos(t), s = Math.sin(t)
    const length = h * (.45 - .19 * p + .13 * rand())
    const point = (a: number, offset: number, droop: number): Point => {
      const r = a * length, width = length * offset
      const rise = length * ((p * 1.67 - .85) * a + .44 * Math.sin(a * 3.1) - droop)
      return [u + c * r - s * width, v + rise, w + s * r + c * width]
    }
    const bright = p < .41 ? 0x409259 : p < .78 ? 0x8ac84d : 0xbade48
    const shade = p < .41 ? 0x165757 : 0x268252
    for (let j = 0; j < steps; j++) {
      const a = j / steps, b = (j + 1) / steps
      const width = .162 * Math.sin(b * 2.87) * (.91 + rand() * .33)
      for (const side of [-1, 1]) {
        m.quad(point(a, 0, 0), point(b, 0, 0), point(b + width * .69, side * width, width * .73),
          point(a + width * .44, side * width * .75, width * .51), side === 1 ? bright : tint(bright, .74), undefined, shade)
      }
    }
  }
  for (let i = 0; i < 5; i++) {
    const t = i * tau / 5
    boulder(m, [u + .23 * Math.sin(t), v - .29, w + .23 * Math.cos(t)], [.16, .24, .16],
      [0x743930, 0xcb7624, 0xffc138], i)
  }
}

function oasis(m: Masonry) {
  m.frame(-9, 0, -9)
  const rand = dice(773)
  // The terrain has a corresponding level bed. A shallow, walkable sheet
  // of water, a narrow glint at the strand and a band of wet sand.
  const n = m.low ? 48 : 88
  const shore = (t: number, r: number, h: number): Point => {
    const s = r * (.93 + .06 * Math.cos(t * 3) + .04 * Math.sin(t * 7))
    return [5 * Math.sin(t) * s, h, 3.6 * Math.cos(t) * s]
  }
  const levels = [
    [.38, .067, 0x106d97], [.68, .068, 0x06adb5], [.87, .069, 0x39ddcd],
    [.97, .072, 0xa2f7d5], [.98, .073, 0xf3ffd3], [1.04, .075, 0xdca056], [1.11, -.02, 0xffd976],
  ]
  let last: Point[] = []
  levels.forEach(([r, h, col], i) => {
    const section = ring(n, t => shore(t, r, h))
    if (i === 0) cap(m, section, [0, h, 0], col, false)
    else band(m, last, section, levels[i - 1][2], col, false)
    last = section
  })
  for (let i = 0; i < 94; i++) {
    const [u, y, v] = shore(rand() * tau, .88 * Math.sqrt(rand()), .086)
    const size = .041 + rand() * .21
    m.quad([u - size, y, v], [u, y, v - .05], [u + size * 1.2, y, v - .082],
      [u, y, v + .013], i % 3 ? 0x70ecd9 : 0xfffee7)
  }
  for (let i = 0; i < 92; i++) {
    const t = tau * i / 92, [u, , v] = shore(t, .94 + rand() * .15, 0)
    const height = .32 + .47 * rand()
    if (Math.cos(t - .82) > .68) continue
    if (i % 7 === 0) {
      boulder(m, [u, 0, v], [.72, height, .57], sandstone, i + 518)
    } else {
      tuft(m, rand, [u, 0, v], height, 0x296444, i % 3 ? 0xb3e250 : 0xe7d957, 10)
    }
  }
}

function temple(m: Masonry) {
  const { x, z, yaw, span } = gate
  m.frame(x, soil(x, z), z, yaw)
  const deep = 0x103459, red = 0xb04c30
  // Twin tapering pylons, with lapis inlay on both faces of the gateway.
  for (const side of [-1, 1]) {
    const u = side * span
    const outline = (w: number, h: number): Point[] =>
      [[u - w, h, 1.52], [u + w, h, 1.52], [u + w, h, -1.52], [u - w, h, -1.52]]
    band(m, outline(1.83, -.92), outline(1.29, 6.58), 0xc15f31, 0xffc466)
    m.box(u, .2, 0, 3.78, 1, 3.31, red)
    m.box(u, .89, 0, 3.71, .39, 3.38, 0xffbf6d)
    m.box(u, 6.26, 0, 2.86, .57, 3.26, lapis)
    m.box(u, 6.63, 0, 3.25, .24, 3.53, gold)
    m.box(u, 6.94, 0, 3.53, .4, 3.62, 0xe68a40)
    m.box(u, 7.19, 0, 3.67, .14, 3.78, ivory)
    for (const s of [-1, 1]) {
      m.box(u, 3.53, s * 1.53, 1.55, 4.94, .13, gold)
      m.box(u, 3.53, s * 1.61, 1.28, 4.91, .11, deep)
      const a = s * 1.72
      for (const k of [-1, 1]) {
        m.box(u + .59 * k, 3.53, a, .066, 4.92, .05, turquoise)
        m.box(u + .98 * k, 3.53, s * 1.54, .098, 4.91, .08, red)
      }
      for (let i = 0; i < 5; i++) {
        const h = 1.91 + .81 * i, r = i % 2 ? .19 : .38
        m.quad([u, h - .38, a], [u + r, h, a], [u, h + .38, a], [u - r, h, a],
          i % 2 ? 0xfe8f35 : turquoise, undefined, i % 2 ? ivory : 0xbaffeb)
        if (i % 2 === 0) m.box(u, h, a + s * .019, .17, .17, .044, gold)
      }
      for (let j = -3; j <= 3; j++) {
        m.box(u + j * .41, 6.24, s * 1.67, .17, .41, .14, j % 2 ? turquoise : gold)
      }
    }
  }
  m.box(0, 4.93, 0, 4.53, 1.25, 2.54, lapis)
  m.box(0, 4.25, 0, 4.43, .19, 2.78, gold)
  m.box(0, 5.66, 0, 4.43, .31, 2.84, 0xee9c4c)
  m.box(0, 5.89, 0, 4.37, .17, 2.99, ivory)
  for (const s of [-1, 1]) {
    const front = s * 1.75
    m.beam([0, 5, s * 1.21], [0, 5, front], .96, .92, gold, 16)
    m.beam([0, 5, front], [0, 5, front + s * .23], .92, .72, 0xf58220, 16, gold)
    m.beam([0, 5, front + s * .23], [0, 5, front + s * .49], .73, .01, gold, 16, 0xfff8ba, false)
    for (const side of [-1, 1]) {
      for (let j = 0; j < 5; j++) {
        const h = 4.63 + j * .19, end = side * (1.41 + j * .17)
        m.quad([0, h - .16, front], [end - side * .14, h + .05, front], [end, h + .21, front],
          [0, h, front], j % 2 ? 0xe68b25 : 0x36bcb6, undefined, j % 2 ? ivory : 0x78ecdc)
      }
    }
  }
}

function columns(m: Masonry) {
  pillars.forEach(({ x, z, height: h, yaw }, i) => {
    m.frame(x, soil(x, z), z, yaw)
    m.box(0, .04, 0, 1.68, .74, 1.68, 0xd17b42)
    m.box(0, .48, 0, 1.56, .19, 1.56, ivory)
    const stripe = (y: number, r: number, line: number, col: number) =>
      m.beam([0, y, 0], [0, y + line, 0], r, r, col, 12)
    stripe(.53, .71, .36, lapis)
    stripe(.82, .73, .16, gold)
    stripe(.97, .63, h - 1.16, 0xf7ab58)
    if (h > 2.8) {
      stripe(h - .35, .68, .27, lapis)
      stripe(h - .13, .74, .12, turquoise)
      m.box(0, h, 0, 1.68, .27, 1.68, gold)
      for (let j = 0; j < 12; j++) {
        const t = tau * j / 12, a = .58 * Math.sin(t), b = .58 * Math.cos(t)
        m.beam([a, .96, b], [a, h - .34, b], .083, .083, 0xffc775, 5)
      }
    } else {
      const rim = ring(12, t => [.63 * Math.sin(t), h - .22, .63 * Math.cos(t)])
      cap(m, rim, [.31, h + .19, 0], 0xe68c45)
    }
    boulder(m, [.65, 0, .78], [.49, .39, .4], sandstone, i)
  })
}

function scrub(m: Masonry) {
  m.frame()
  const rand = dice(754)
  const banks = [[4.47, 5.41], [-3.97, 5.73], [-5.01, 4.88], [-4.51, 6.11],
    [3.85, 6.37], [5.63, 4.21], [4.51, 4.85], [-5.74, 4.66]]
  for (let i = -banks.length; i < (m.low ? 181 : 290); i++) {
    const [x, z] = i < 0 ? banks[-i - 1] : [rand() * 48 - 24, rand() * 48 - 24]
    if (Math.min(Math.abs(x), Math.abs(z)) < 3.57 || Math.hypot(x, z) < 6 ||
      Math.hypot((x + 9) / 5, (z + 9) / 3.6) < 1.18) continue
    const y = soil(x, z)
    if (i % 4) {
      const r = .17 + .46 * rand()
      boulder(m, [x, y, z], [r, r * .58, r * .74], sandstone, i)
      boulder(m, [x + r, y - .015, z + .23], [r * .44, r * .29, r * .32], sandstone, i + 5)
    } else {
      tuft(m, rand, [x, y, z], .61, 0x155762, 0x7fd096, 18)
      for (let j = 0; j < 3; j++) {
        const u = x + rand() * .46 - .23, h = y + .41 + .47 * rand()
        m.beam([x, y, z], [u, h, z], .038, .028, 0x4e803a, 4)
        m.beam([u, h, z], [u, h + .19, z], .053, .101, 0xb31b39, 6, 0xff6a21)
        m.beam([u, h + .19, z], [u, h + .27, z], .101, .021, 0xff6a21, 6, 0xffe24a)
      }
    }
    for (let j = 0; j < 4; j++) {
      const u = x + rand() * 1.45 - .71, v = z + rand() * 1.35 - .65
      tuft(m, rand, [u, soil(u, v), v], .18 + rand() * .48, 0x944b28, 0xffdf71, m.low ? 6 : 9, .37)
    }
  }
}

export const desert: RegionModel = {
  climate: {
    spring: { clear: 77, cloudy: 17, rain: 3, fog: 3, snow: 0 },
    summer: { clear: 87, cloudy: 11, rain: 2, fog: 0, snow: 0 },
    autumn: { clear: 80, cloudy: 15, rain: 2, fog: 3, snow: 0 },
    winter: { clear: 73, cloudy: 18, rain: 4, fog: 5, snow: 0 },
  },
  obstacles: [...rocks, ...pillars, ...palms.map(([x, z, h]) => site(x, z, h * .062, h * .062, h)),
    ...[-1, 1].map(s => site(gate.x + s * Math.cos(gate.yaw) * gate.span,
      gate.z - s * Math.sin(gate.yaw) * gate.span, 1.84, 1.61, 7.3, gate.yaw)),
  ],
  build(m) {
    horizon(m)
    rocks.forEach(({ x, z, halfX: w, halfZ: d, height: h }, i) => mesa(m, x, z, w, d, h, i))
    oasis(m)
    palms.forEach(([x, z, h, yaw], i) => palm(m, x, z, h, yaw, i))
    temple(m)
    columns(m)
    scrub(m)
    m.frame()
  },
}
