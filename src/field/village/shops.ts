import * as T from 'three'
import type { Daylight } from './daylight'
import { awning, banner, buildingAtlas, gable, lantern, loft, plank, sign, slate, stall, stone, wall } from './architecture'
import { Masonry, tint } from './geometry'
import type { Patch, Point } from './geometry'
import { houses, lanterns, stalls } from './map'
import type { WorldFrame } from '../../contracts/world'
import { grove,shopEave } from './grove'
import { bindLivingMesh } from '../regions/livingMesh'
import { dice } from './paint'
import { buildDryingHouse } from './dryingHouse'
import { addGarlands } from './flags'

const oak = 0x89505a, dark = 0x42283e, gold = 0xffba6a, edge = 0x38334f
const colors = [0x709fd8, 0xc56b85, 0x7e9fd4, 0x69c9aa, 0xc87988, 0xac92d0, 0x81a9cf]
const sides = [-1, 1]
export type Glow = [Point, number, string?]

function paperLamp(m: Masonry, x: number, y: number, z: number, k: number, glows: Glow[]) {
  const a = .156 * k, b = .254 * k
  for (let i = 0; i < 6; i++) {
    const u = Math.PI * i / 3, v = Math.PI * (i + 1) / 3
    const l = x + a * Math.cos(u), r = x + a * Math.cos(v)
    const f = z + a * Math.sin(u), t = z + a * Math.sin(v)
    m.quad([l, y - b, f], [r, y - b, t], [r, y + b, t], [l, y + b, f], tint(0xfff5cf, 1.38), lantern)
  }
  for (const s of sides) m.box(x, y + b * s, z, a * 1.78, .054 * k, a * 1.78, dark)
  m.beam([x, y - b, z], [x, y - b - .24 * k, z], .018 * k, .038 * k, 0xd93642, 4)
  glows.push([m.point(x, y, z), 1.73 * k,m.support])
}

// A gabled tiled roof is swept along two curves. Both the eaves and the
// ridge rise towards the ends, and the slope flattens near the gutters.
function roof(m: Masonry, width: number, depth: number, y: number, h: number, tile: number) {
  function at(u: number, v: number): Point {
    return [u * width, y + h * (1 - Math.abs(u)) ** 1.56 + .26 * v ** 4 + .05 * u ** 4, v * depth]
  }
  for (const s of sides) {
    for (let i = 0; i < 5; i++) {
      const u = i / 5 * s, next = (i + 1) / 5 * s
      for (let j = 0; j < 6; j++) {
        const a = j / 3 - 1, b = (j + 1) / 3 - 1
        const patch: Patch = [slate[0] + slate[2] * j / 6, slate[1] + slate[3] * i / 5, slate[2] / 6, slate[3] / 5]
        m.quad(at(next, a), at(next, b), at(u, b), at(u, a), tint(tile, s < 0 ? 1.33 : .78), patch)
      }
      for (const t of sides) {
        const a = at(u, t), b = at(next, t)
        const lo: Point = [a[0], a[1] - .17, a[2]], hi: Point = [b[0], b[1] - .17, b[2]]
        m.quad(lo, hi, b, a, dark, undefined, oak)
        if (m.low) m.quad([a[0], a[1] - .08, a[2] + t * .012], [b[0], b[1] - .08, b[2] + t * .012], b, a, gold)
        else {
          m.beam(a, b, .061, .061, gold, 4)
          m.beam(lo, hi, .034, .034, edge, 4)
        }
      }
    }
    for (let j = 0; j < 6; j++) {
      const a = at(s, j / 3 - 1), b = at(s, (j + 1) / 3 - 1)
      m.quad([a[0], a[1] - .18, a[2]], [b[0], b[1] - .18, b[2]], b, a, edge, undefined, oak)
      m.beam(a, b, .045, .045, tile, 4)
    }
    for (let j = 0; j < 3; j++) m.beam(at(0, j * s / 3), at(0, (j + 1) * s / 3), .14, .14, edge, 6)
    const [x, b, z] = at(0, s)
    m.beam([x, b, z], [0, b + .55, z + .22 * s], .124, .017, gold, 5)
    m.beam([0, b - .01, z], [0, b + .12, z + .34 * s], .085, .025, gold, 5)
  }
}

function dormer(m: Masonry, b: number, eave: number, h: number, tile: number) {
  const p = eave + .19 * h, bottom = p - .08, peak = p + 1.18, front = b + .02
  const [x, y, w, d] = gable
  const patch: Patch = [x, y, w / 2, d]
  m.quad([-1, bottom, front], [0, bottom, front], [0, peak, front], [-1, p + .16, front],
    0xffffff, patch, undefined, false, y + d * .81, y)
  m.quad([0, bottom, front], [1, bottom, front], [1, p + .16, front], [0, peak, front],
    0xffffff, [x + w / 2, y, w / 2, d], undefined, false, y, y + d * .81)
  m.box(0, bottom, front, 2.18, .12, .22, oak)
  for (const s of sides) {
    m.quad([s * 1.12, p + .09, b + .18], [s * 1.12, p + .09, b - 1.46], [0, peak, b - 1.46],
      [0, peak, b + .18], tile, slate)
    m.beam([s * 1.12, p + .09, b + .18], [0, peak, b + .18], .066, .063, gold, 4)
    m.quad([s, bottom, front], [s, bottom, b - 1.07], [s, p + .16, b - 1.07], [s, p + .16, front], dark)
  }
  m.beam([0, peak, b + .17], [0, peak + .32, b + .23], .11, .01, gold)
}

function restaurant(m: Masonry, i: number, glows: Glow[]) {
  const { x, z, yaw, halfX, halfZ, height } = houses[i]
  const w = halfX - .13, d = halfZ - .13
  const turned = [0, 3, 7, 10, 12].includes(i)
  const upper = height > 6.2, eave = shopEave(i),key='shop'+i
  const h = height - eave - .47, tile = colors[i % colors.length]
  m.frame(x, 0, z, yaw)
  m.bind(key+'-base')
  m.box(0, .17, 0, w * 2 + .21, .34, d * 2 + .21, 0xffffff, stone)
  m.bind(key+'-roof')
  m.box(0, 2.63, 0, w * 2 + .31, .18, d * 2 + .31, oak)
  if (upper) m.box(0, eave - .07, 0, w * 2 + .5, .19, d * 2 + .5, dark)
  for (const a of sides) for (const b of sides) {
    m.bind(key+(b>0?'-0':'-2'))
    m.box(w * a, eave * .5, d * b, .2, eave, .2, oak)
    m.box(w * a, .32, d * b, .26, .52, .26, edge)
  }
  m.bind(key+'-roof')
  if (turned) m.frame(x, 0, z, yaw + Math.PI / 2)
  roof(m, (turned ? d : w) + .66, (turned ? w : d) + .66, eave, h, tile)
  m.frame(x, 0, z, yaw)
  // Smoke vent and copper cap
  m.box(.54 * w, eave + h * .63, -d * .48, .48, h * .91, .48, 0xdbc7c0, stone)
  m.box(.54 * w, eave + h * 1.08, -d * .48, .61, .16, .61, edge)
  m.box(.54 * w, eave + h * 1.14, -d * .48, .53, .07, .53, 0x937180)
  for (let face = 0; face < 4; face++) {
    const front = face === 0, gabled = (face % 2 === 0) !== turned
    const a = face % 2 === 0 ? w : d, b = face % 2 === 0 ? d : w
    const azimuth = yaw + face * Math.PI / 2
    const light = .76 + .32 * Math.max(0, -Math.sin(azimuth) * .66 - Math.cos(azimuth) * .55)
    const style = front ? i % 3 : 3
    m.bind(key+'-'+face)
    m.frame(x, 0, z, azimuth)
    m.panel(0, .29, b, 2 * a, 2.32, tint(0xd7c7ff, light * .5), wall(style), tint(0xffe5d3, light * 1.55))
    if (upper) {
      m.panel(0, 2.68, b, 2 * a, eave - 2.65, tint(0xffdfcd, light * 1.49), wall(4 + (face + i) % 4), tint(0xbaa9e1, light * .81))
    } else {
      m.panel(0, 2.68, b, 2 * a, eave - 2.65, 0x856075, plank)
    }
    m.bind(key+'-roof')
    if (gabled) {
      // Trim the triangular gable texture to the curved roofline.
      const tileMap = (i + face) % 3 === 1 ? loft : gable
      for (let j = -5; j < 5; j++) {
        const left = j / 5, right = (j + 1) / 5
        const y = (u: number) => h * (1 - Math.abs(u) * a / (a + .66)) ** 1.56 + .106
        const l = y(left), r = y(right)
        const patch: Patch = [tileMap[0] + (j + 5) * tileMap[2] / 10, tileMap[1], tileMap[2] / 10, tileMap[3]]
        const v = (rise: number) => tileMap[1] + tileMap[3] * (1 - (rise + .11) / (h + .22))
        m.quad([a * left, eave - .11, b], [a * right, eave - .11, b], [a * right, eave + r, b], [a * left, eave + l, b],
          0xffffff, patch, undefined, false, v(l), v(r))
      }
    } else {
      const p = b / (b + .66)
      const edgeY = (u: number) => eave + h * (1 - p) ** 1.56 + .05 * p ** 4 + .26 * (u / (a + .66)) ** 4
      for (let j = -3; j < 3; j++) {
        const l = j * a / 3, r = (j + 1) * a / 3
        m.quad([l, eave - .11, b], [r, eave - .11, b], [r, edgeY(r), b], [l, edgeY(l), b], dark)
      }
      if (front && upper) dormer(m, b, eave, h, tile)
    }
    m.bind(key+'-'+face)
    m.quad([-a - .28, 2.61, b + .42], [a + .28, 2.61, b + .42], [a + .28, 2.91, b - .05], [-a - .28, 2.91, b - .05], tile, slate)
    m.box(0, 2.57, b + .37, 2 * a + .59, .11, .17, dark)
    if (front || (face === 1 && i < 4)) {
      // Shallow hanging balcony with carving and a planter below the sill.
      if (upper) {
        m.box(0, 2.94, b + .19, 2 * a - .38, .13, .47, oak)
        m.box(0, 3.42, b + .38, 2 * a - .43, .078, .093, oak)
        for (let j = -7; j <= 7; j++) m.box((a - .28) * j / 7, 3.18, b + .38, .056, .46, .055, j % 7 ? dark : gold)
        if (front && i % 2 === 0) {
          m.box(0, 3.34, b + .53, 2 * a - 1.06, .22, .29, 0x994953, plank)
        }
      }
      for (const s of sides) {
        m.beam([s * (a - .19), 1.98, b], [s * (a - .19), 2.59, b + .47], .081, .079, oak, 4)
        m.beam([s * (a - .29), eave - .59, b], [s * (a - .29), eave + .04, b + .65], .078, .083, oak, 4)
        m.box(s * (a - .32), 2.49, b + .34, .06, .37, .06, dark)
        paperLamp(m, s * (a - .32), 2.13, b + .34, .96, glows)
      }
      if (front) {
        m.box(0, .105, b + .15, 2 * a - .34, .22, .38, 0xb9a2a4, stone)
        const side = i % 2 === 0 ? 1 : -1
        m.box(side * (a - .14), 3.97, b + .82, .093, .088, 1.81, oak)
        m.box(side * (a - .14), 3.53, b + 1.22, .11, .76, .69, 0xffdeac, sign)
        for (const u of sides) {
          m.panel(side * (a - .14), 3.15, b + 1.22 + u * .351, .115, .76, oak)
        }
        if (i % 3 === 0) {
          const c = a * .31
          for (let j = 0; j < 4; j++) {
            const u = c + (j - 1.5) * .49
            m.panel(u, 1.99, b + .44, .46, .54, 0xffd6ce, banner)
          }
        }
        if (i === 3 || i === 7 || i === 11) {
          for (let j = -2; j <= 2; j++) paperLamp(m, j * .71, eave - .42, b + .46, .81, glows)
        }
      }
    }
  }
}

function bazaar(m: Masonry, glows: Glow[]) {
  const rand = dice(44)
  stalls.forEach(({ x, z, yaw, halfX: w, halfZ: d }, i) => {
    m.frame(x, 0, z, yaw)
    const key='stall'+i
    m.bind(key)
    const canopy = i % 2 ? 0x9efaf5 : 0xffbfac
    m.box(0, .46, 0, 2 * w, .91, 2 * d, 0x974d4b, plank)
    m.box(0, .94, 0, 2 * w + .1, .096, d * 2 + .085, oak)
    m.panel(0, .98, -d + .056, 2 * w, 1.31, 0xffd3b7, stall)
    m.panel(0, .98, -d + .045, 2 * w, 1.31, 0x743e49, plank)
    for (const s of sides) {
      m.bind(key+'-'+s)
      m.box(w * s, 1.29, -d + .05, .11, 2.59, .12, oak)
      m.box(w * s, 1.09, d - .08, .105, 2.2, .105, oak)
      m.bind(key+'-roof')
      m.quad([-w - .19, 2.22, s * (d + .19)], [w + .19, 2.22, s * (d + .19)], [w + .19, 2.83, 0], [-w - .19, 2.83, 0], canopy, awning)
      m.panel(0, 2.035, s * (d + .19), 2 * w + .38, .19, canopy, awning)
      paperLamp(m, (w - .21) * s, 1.8, d + .01, .87, glows)
    }
    m.bind(key)
    for (let j = -1; j < 2; j++) {
      const u = w * j * .62
      m.box(u, 1.06, d * .36, w * .56, .19, .61, 0xb87757, plank)
      for (let k = 0; k < 9; k++) {
        const px = u + (k % 3 - 1) * .189, pz = d * .36 + (Math.floor(k / 3) - 1) * .137
        const color = [0xff634b, 0xffc754, 0x99cb7a][(i + j + 1) % 3]
        m.beam([px, 1.135, pz], [px, 1.24 + rand() * .058, pz], .125, .032, color, 5)
      }
    }
  })
}

function post(m: Masonry, glows: Glow[], x: number, z: number, i: number) {
  m.bind('lamp'+i)
  m.frame(x, 0, z, Math.atan2(-x, -z))
  m.box(0, .17, 0, .44, .34, .44, 0xaea0b3, stone)
  m.box(0, 1.65, 0, .153, 2.84, .153, oak)
  for (const y of [.41, 2.68, 2.91]) m.box(0, y, 0, .18, .09, .18, gold)
  m.box(0, 2.92, .24, .126, .09, 1.058, oak)
  m.beam([0, 2.47, 0], [0, 2.91, .5], .055, .055, oak, 4)
  m.beam([0, 3.02, 0], [0, 3.27, 0], .18, .005, edge, 4)
  m.beam([0, 3.24, 0], [0, 3.48, 0], .056, .006, gold, 4)
  m.box(0, 2.78, .64, .04, .29, .04, dark)
  paperLamp(m, 0, 2.26, .64, 1.32, glows)
  if (i % 3 !== 2) {
    const u = x > 0 ? 1 : -1
    m.box(.34 * u, 2.46, 0, .9, .056, .055, gold)
    m.panel(.432 * u, 1.25, 0, .546, 1.18, i % 2 ? 0xffe0ef : 0x9dddee, banner)
  }
}

// Same authored eaves, wall spans and texture coordinates from across
// the river. No independent copy of those members in the simulation.
export function buildVillageVerge(m:Masonry,visible:(x:number,z:number)=>boolean){
  const glows:Glow[]=[]
  houses.forEach(({x,z},i)=>{if(visible(x,z))restaurant(m,i,glows)})
  lanterns.forEach(([x,z],i)=>{if(visible(x,z))post(m,glows,x,z,i)})
  m.bind()
  m.frame()
}

export function addVillageShops(parent: T.Group, glows: Glow[], low: boolean, light: Daylight) {
  // Each face has its own vertices, so a changing key light can sweep the
  // walls and tiled roofs without splitting any of the original batches.
  const material = new T.ShaderMaterial({
    vertexColors: true, side: T.DoubleSide, fog: true,
    uniforms: { ...T.UniformsUtils.clone(T.UniformsLib.fog), ...light, uAtlas: { value: buildingAtlas() } },
    vertexShader: /* glsl */`
      uniform vec3 uSun;
      uniform float uDirect;
      varying vec3 vColor;
      varying vec2 vUv;
      #include <fog_pars_vertex>
      void main(){
        vec4 mvPosition=modelViewMatrix*vec4(position,1.);
        vUv=uv;
        float sun=max(0.,dot(normal,uSun));
        vColor=color*(1.+uDirect*(.62*sun-.23));
        gl_Position=projectionMatrix*mvPosition;
        #include <fog_vertex>
      }
    `,
    fragmentShader: /* glsl */`
      uniform sampler2D uAtlas;
      uniform vec3 uAmbient;
      uniform float uLamp;
      varying vec3 vColor;
      varying vec2 vUv;
      #include <fog_pars_fragment>
      void main(){
        vec3 texel=texture2D(uAtlas,vUv).rgb;
        // Preserve warm paper lanterns and windowpanes after nightfall.
        float lit=smoothstep(.55,.94,texel.r)*smoothstep(.08,.34,texel.r-texel.b);
        vec3 windowLight=mix(vec3(.68,.76,.94),vec3(1.36,1.08,.84),uLamp);
        vec3 ink=texel*vColor*mix(uAmbient,windowLight,lit);
        gl_FragColor=vec4(ink,1.);
        #include <colorspace_fragment>
        #include <fog_fragment>
      }
    `,
  })
  const m = new Masonry(low)
  const update:((t:number,frame?:WorldFrame)=>void)[]=[]
  const batch=()=>{
    const g=m.add(parent,material)
    g.computeVertexNormals()
    const bind=bindLivingMesh(g,grove)
    if(bind)update.push(bind)
  }
  for (let i = 0; i < houses.length; i++) {
    restaurant(m, i, glows)
    batch()
  }
  buildDryingHouse(m)
  bazaar(m, glows)
  lanterns.forEach(([x, z], i) => post(m, glows, x, z, i))
  m.bind()
  batch()
  update.push(addGarlands(parent,material))
  return (t:number,frame?:WorldFrame)=>{for(const paint of update)paint(t,frame)}
}
