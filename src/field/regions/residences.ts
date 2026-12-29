import type { Masonry, Point } from '../village/geometry'
import { bazaarBlocks, canalBlocks, eastBlocks, westBlocks, type Courtyard } from './imperial/plots'
import { localPoint, residence } from './doors'
import { lantern, lattice, roof, sunSeal } from './palace'
import type { RegionModel } from './types'

const wood = 0x592e34, lacquer = 0xa64937, lintel = 0xe2a268
const fabrics = { kingfisher: 0xbb3541, slate: 0x23757d, dusk: 0x765498 }
const plaster = { kingfisher: 0xf5cd9b, slate: 0xf3dcb8, dusk: 0xf2b49c }

function awning(m: Masonry, x: number, y: number, z: number, width: number, color: number) {
  const front = z + .56
  m.quad([x - width / 2, y, front], [x + width / 2, y, front],
    [x + width / 2, y + .27, z], [x - width / 2, y + .27, z], color, undefined, wood)
  m.box(x, y, front - .035, width + .17, .061, .083, lintel)
  for (let i = -2; i <= 2; i++) {
    const u = x + width * i / 5
    m.panel(u, y - .29, front, width / 5 - .013, .3, color, undefined, wood)
    m.panel(u, y - .25, front + .012, width / 5 - .013, .027, 0xffce8a)
    m.quad([u, y - .04, front + .013], [u + .068, y - .129, front + .013],
      [u, y - .193, front + .013], [u - .068, y - .129, front + .013], lintel, undefined, 0xffe9bf)
  }
}

function balcony(m: Masonry, width: number, depth: number, tile: Courtyard['tile']) {
  m.box(0, 2.92, 0, width + .32, .23, depth + .32, wood)
  const z = depth / 2
  m.box(0, 2.96, z + .31, width + .09, .14, .76, lacquer)
  m.box(0, 3.72, z + .61, width + .14, .085, .12, lintel)
  m.box(0, 3.22, z + .61, width, .075, .097, wood)
  const divisions = Math.round(width / (m.low ? .52 : .34))
  for (let i = 0; i <= divisions; i++) {
    m.box(width * (i / divisions - .5), 3.33, z + .61, i % 3 ? .065 : .13, .75, .09, lacquer)
  }
  for (const s of [-1, 1]) {
    m.box(s * width / 2, 3.72, z + .32, .11, .085, .69, lintel)
    m.box(s * width / 2, 4.19, z + .53, .135, 2.45, .15, wood)
    m.beam([s * width / 2, 4.75, z + .53], [s * (width / 2 - .45), 5.28, z + .53], .078, .064, wood, 4)
  }
  if (tile === 'slate') return
  // Split lengths of fabric drying over the handrail.
  for (const i of [0, 1]) {
    const x = (i - .5) * .65 - .51
    m.panel(x, 3.13 + .09 * i, z + .694, .6, .63 - .09 * i, i ? 0xefd092 : fabrics[tile])
    m.panel(x, 3.2 + .09 * i, z + .71, .6, .045, i ? lacquer : 0xffd397)
    if (!i) sunSeal(m, x, 3.5, z + .706, .197, 0xffce8a)
  }
}

function herbBox(m: Masonry, x: number, z: number) {
  m.box(x, .47, z, 1.12, .35, .39, lacquer)
  m.box(x, .63, z, 1.18, .05, .44, wood)
  for (let i = 0; i < 25; i++) {
    const u = x - .46 + (i % 9) * .116, v = z + Math.sin(i * .62) * .12
    const h = .82 + .09 * Math.sin(4 * i), dx = .13 * Math.sin(5 * i)
    const leaf: Point = [u + dx, h, v]
    m.quad([u, .61, v], [u + dx - .073, h - .068, v + .03], leaf,
      [u + dx + .073, h - .068, v + .03], 0x224e4d, undefined, i % 2 ? 0x6ca560 : 0xa4b857)
    if (!(i % 4)) m.panel(u + dx, h - .032, v + .057, .07, .07, i % 3 ? 0xffbc62 : 0xff8872)
  }
}

function wallTrim(m: Masonry, span: number, z: number, plot: Courtyard, eave: number) {
  // Use the same baked face lighting as the underlying plaster so the
  // shadow fades into the wall beneath the balcony.
  const d = z + .009
  for (const y of plot.loft ? [2.83, eave - .555] : [eave - .555]) {
    m.quad([-span, y - .62, d], [span, y - .62, d], [span, y, d], [-span, y, d],
      plaster[plot.tile], undefined, 0x603545, true)
  }
  if (m.low) return
  const bays = Math.ceil(span * 3.22)
  for (let i = 1; i < bays; i++) {
    const x = span * (2 * i / bays - 1)
    m.panel(x, .33, z + .028, .029, .52, wood)
  }
}

function house(m: Masonry, plot: Courtyard) {
  const { x, z, yaw, tile, loft } = plot
  const w = plot.halfX - .08, d = plot.halfZ - .22
  const eave = loft ? 5.61 : 3.23, door = plot.threshold
  m.frame(x, 0, z, yaw)
  m.box(0, .16, 0, w * 2 + .14, .32, d * 2 + .34, 0x827581)
  m.box(0, eave / 2, 0, w * 2, eave, d * 2, plaster[tile])
  m.box(0, .57, 0, w * 2 + .05, .57, d * 2 + .05, lacquer)
  m.box(0, .88, 0, w * 2 + .11, .07, d * 2 + .11, wood)
  m.box(0, eave - .42, 0, w * 2 + .44, .29, d * 2 + .46, wood)
  wallTrim(m, w, d, plot, eave)
  for (const s of [-1, 1]) {
    for (const t of [-1, 1]) m.box(s * (w - .03), eave / 2, t * d, .17, eave, .165, wood)
  }
  m.box(door, .138, d + .15, 1.72, .276, .52, 0xc6ad93)
  m.panel(door, .27, d + .032, 1.47, 2.27, wood)
  for (const s of [-1, 1]) {
    const u = door + s * .332
    m.panel(u, .35, d + .041, .61, 2.03, lacquer, undefined, wood)
    lattice(m, u, 1.17, d + .063, .594, 1.15, true, wood)
    m.panel(door + s * .1, 1.05, d + .081, .068, .084, 0xffc359)
    const pane=plot.door.windows![s<0?0:1]
    const span = 2*pane.half+.16
    const centre = door + pane.u
    lattice(m, centre, 1.01, d + .024, span - .16, 1.34, s === 1 || tile !== 'dusk', wood)
    m.box(centre, .967, d + .088, span - .09, .104, .19, wood)
    m.box(door + s * .773, 1.51, d + .08, .105, 2.48, .141, wood)
    if (span > 1.6) herbBox(m, centre, d + .144)
  }
  awning(m, door, 2.58, d + .012, 1.92, fabrics[tile])
  const lamp = (door > 0 ? -1 : 1) * (w - .52)
  m.box(lamp, 2.72, d + .24, .075, .12, .51, wood)
  lantern(m, lamp, 2.37, d + .44, .228)
  if (!residence(plot.door.kind)) {
    // A projecting shop banner and a pair of panels break up the residential
    // frontage. Their crest and silk colour match the stock inside.
    const color = plot.door.kind === 'tea' ? 0x247b78 : plot.door.kind === 'silk' ? 0x99365b : 0x496534
    const side = Math.sign(lamp)
    const u = -side * (w - .17)
    m.box(u, 2.79, d + .56, .09, .09, 1.38, wood)
    m.box(u, 2.79, d + 1.21, .13, .13, .13, lintel)
    m.quad([u,1.17,d+.47], [u,1.17,d+1.13], [u,2.77,d+1.13], [u,2.77,d+.47],
      color, undefined, 0x341f32)
    for (const y of [1.24, 1.31, 2.59]) {
      m.box(u,y,d+.8,.027,.03,.67,0xffdc9c)
    }
    for (const q of [-1,1]) {
      const v = d + .8, p = u + q*.017
      m.quad([p,1.53,v],[p,1.99,v+.24],[p,2.46,v],[p,1.99,v-.24],0xffdb8c)
      const r = p + q*.005
      m.quad([r,1.69,v],[r,1.99,v+.15],[r,2.29,v],[r,1.99,v-.15],color)
    }
    for (const sign of [-1,1]) {
      m.panel(door + sign * .783, .48, d + .164, .142, 1.88, color)
      for (let i = 0; i < 6; i++) sunSeal(m, door + sign * .783, .66 + i*.305, d+.177,.062,0xffe2ac)
    }
  }
  if (loft) {
    balcony(m, 2 * w, 2 * d, tile)
    for (let i = -1; i <= 1; i++) lattice(m, i * w * .63, 3.38, d + .03, w * .54, 1.49, i !== 1, wood)
  } else {
    m.box(door, 2.7, d + .07, .52, .43, .14, wood)
    sunSeal(m, door, 2.7, d + .152, .18)
  }
  roof(m, eave, 2 * w + 1.25, 2 * d + 1.7, 1.43, tile)

  // Side and rear elevations are visible from the service lanes.
  for (const face of [-1, 1, 2]) {
    m.frame(x, 0, z, yaw + face * Math.PI / 2)
    const wall = face === 2 ? d : w, span = face === 2 ? w : d
    if (!m.low) wallTrim(m, span, wall, plot, eave)
    for (let i = 0; i <= Number(loft); i++) {
      const y = i ? 3.52 : 1.24
      lattice(m, 0, y, wall + .032, span * .88, 1.09, !!i, wood)
      m.box(0, y - .047, wall + .072, span, .08, .18, wood)
    }
    for (const s of [-1, 1]) m.box(s * span * .62, eave / 2, wall + .021, .1, eave - .5, .08, wood)
  }
}

function row(plots: readonly Courtyard[]): RegionModel {
  return {
    obstacles: plots,
    doors: plots.map(p => p.door),
    overhangs: plots.flatMap(plot => {
      const { x,z,yaw,halfX,halfZ,loft,height } = plot
      const eaves = { x,z,yaw,halfX:halfX+.56,halfZ:halfZ+.67,base:loft ? 5.2 : 2.76,height }
      // Keep the whole lit lattice pickable up to its actual lintel.
      const face = { ...localPoint(plot,0,halfZ+.25),halfX,halfZ:.4,base:2.46,height:loft ? 3.9 : 3.22 }
      if (residence(plot.door.kind)) return [eaves,face]
      const flag = localPoint(plot,(plot.threshold>0 ? 1 : -1)*(halfX-.25),halfZ+.58)
      return [eaves,face,{ ...flag,halfX:.074,halfZ:.48,base:1.17,height:2.88 }]
    }),
    build(m) {
      for (const plot of plots) house(m, plot)
      m.frame()
    },
  }
}

export const residences = [eastBlocks,westBlocks,bazaarBlocks,canalBlocks].map(row)
