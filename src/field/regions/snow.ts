import {coverKey} from '../../contracts/outdoors'
import { tint, type Masonry, type Point } from '../village/geometry'
import { dice, tau } from '../village/paint'
import { groundHeight } from './height'
import type { RegionModel } from './types'
import { band, boulder, cap, ring, scrubBeds, site, tuft, type Palette } from './wildKit'

import {living,tree} from './living'
const soil = (x: number, z: number) => groundHeight('snow', x, z)
const drift: Palette = [0x96badc, 0xc0dcf3, 0xf2fbff]
const granite: Palette = [0x354361, 0x617ba0, 0xe1f3ff]
const pines = [
  [-8.8, -6.1, 6.1], [-10.9, -4.6, 4.6], [-14.7, -9.4, 6.7], [-18.3, -6.4, 6.1],
  [-17.7, -13, 8.2], [-13.1, -17.7, 6.7], [-6.9, -14.7, 5.3], [-9, -16.1, 7.8],
  [6.3, -11.4, 4.3], [8.1, -12.8, 7.6], [11.3, -7.8, 4.3], [9.6, -4.8, 6.9],
  [14.9, -15.3, 6.7], [17.8, -11.7, 7.4], [18.6, -9.1, 4.6], [20, -4.8, 5.8],
  [7.8, 6.7, 5.7], [10.7, 11.9, 7.3], [6.2, 18.6, 5.7], [13.6, 16.6, 5.1],
  [18.8, 5.6, 7.7], [16.7, 6.3, 5.6], [18.2, 18.5, 8.2], [-14.6, 16.4, 7.9],
  [-19.5, 10.5, 5.8], [-12.6, 12.8, 6.2], [-8.6, 5.6, 6.5], [-6.1, 13.9, 5.7],
]
const crags = [
  site(-3.8, -19.8, 1.53, 1.3, 3.78, .3), site(-6.8, -20.8, 1.23, .98, 2.42),
  site(4.3, -18.6, 1.69, 1.16, 3.17, -.5), site(6.3, -20.3, 1.28, 1.21, 5.3),
  site(-14.9, -12.4, 1.1, .81, 1.92), site(-6.4, -7.9, 1, .86, 1.45),
  site(5.4, -5.8, .83, .78, 1.21), site(14.7, -4.8, 1.15, .91, 1.75),
  site(-12.7, 6.3, 1.25, 1.32, 2.31), site(-14.9, 7.8, 1.07, .86, 1.4),
  site(-7, 19.8, 1.34, 1.11, 1.71), site(14.7, 11.2, 1.67, 1.29, 3.8),
  site(16, 9.5, 1, .98, 2.23), site(7.4, 15, .81, .7, 1.31),
]

// Alternate sunlit buttresses with narrow, blue-shadowed gullies. The
// snowline drops much farther down the gullies than the exposed ribs.
function peak(m: Masonry, x: number, z: number, radius: number, height: number, seed: number) {
  const rand = dice(seed)
  const y = soil(x, z), n = m.low ? 18 : 28
  const lean = (rand() - .5) * radius * .54, shift = (rand() - .5) * radius * .35
  const summit: Point = [x + lean, height, z + shift]
  const ribs = Array.from({ length: n }, (_, i) => (i % 2 ? .68 : 1) * (.83 + .32 * rand()))
  const snowline = ribs.map((_, i) => (i % 2 ? .24 : .49) + (.24 * rand()))
  const level = (depth: number) => ring(n, (t, i) => {
    const h = depth === 0 ? 0 : depth === 1 ? snowline[i] : .77 + rand() * .12
    const a = t + .21 * h, r = ribs[i] * radius * (1 - h) * (1.14 - .63 * h)
    const u = x + h * lean + Math.sin(a) * r, v = z + h * shift + Math.cos(a) * r
    return [u, h ? (y * .56) * (1 - h) + height * h : soil(u, v) - 3.2, v]
  })
  const base = level(0), edge = level(1), lip = level(2)
  for (let i = 0; i < n; i++) {
    const j = (i + 1) % n
    const shade = .55 + .22 * Math.cos(tau * i / n + .86) + (i % 2 ? .29 : .02)
    const snow = tint(i % 2 ? 0xfffaff : 0xb6d8fd, shade + .22)
    m.quad(base[i], base[j], edge[j], edge[i], tint(0x32486b, shade), undefined, tint(0x788daf, shade))
    m.quad(edge[i], edge[j], lip[j], lip[i], tint(0xbcd5f4, shade), undefined, snow)
    m.quad(lip[i], lip[j], summit, summit, snow, undefined, i % 2 ? 0xfff8ed : 0xc8e7ff)
  }
}

function glacier(m: Masonry) {
  m.frame()
  const rand = dice(824)
  // Successive shelves recede up the north face. Their lips turn sharply
  // over the edge into individual blue columns and tapering icicles.
  for (let layer = 0; layer < 3; layer++) {
    const n = m.low ? 33 : 54
    for (let i = 0; i < n; i++) {
      const u = i / (n - 1) * 2 - 1
      const x = u * (11 - layer * 1.65) - layer * .78
      const z = -25.1 - layer * 3.38 - .93 * Math.cos(u * 6.4) + rand() * .94
      const h = 1.31 + layer * 1.62 + .48 * Math.cos(u * 12 - layer) + rand() * 1.49 + 1.42 * Math.abs(u)
      const w = (17 + 7 * rand()) / n
      const ice = Math.abs(u) < .39 + .16 * Math.sin(x * .14 + layer)
      m.frame(x, 0, z, -.18 * u)
      const rim = (r: number, y: number, d: number) =>
        ring(6, t => [w * Math.sin(t) * r, y + Math.sin(t) * .22, d + Math.cos(t) * 1.32 * r])
      const base = rim(1.36, layer === 0 ? -1.2 : 1.1 * layer, .63)
      const edge = rim(1, h - .36, 0), head = rim(1.13, h, 0), crest = rim(.86, h + .4, -.06)
      band(m, base, edge, ice ? 0x1966a7 : 0x323f5e, ice ? 0x78defb : 0x708cb3)
      band(m, edge, head, 0x6fb6e4, 0xd3f9ff)
      band(m, head, crest, 0xc7ebff, 0xf5faff)
      cap(m, crest, [0, h + .62, -.37], 0xf1faff)
      if (!ice) continue
      for (let j = 0; j < 3; j++) {
        const a = w * (.48 - j * .47), top = h + a * .18
        const depth = 1.43 - .51 * Math.abs(a / w)
        const end: Point = [a, top - .54 - 1.29 * rand(), depth + .26]
        m.beam([a, top, depth], end, .14, .007, 0xe4f9ff, 4, 0x74d8ee)
      }
    }
  }
  m.frame()
}

function pine(m: Masonry, x: number, z: number, h: number, seed: number, far = false) {
  if(!far)m.bind('pine'+seed)
  const rand = dice(seed * 3567)
  m.frame(x, soil(x, z), z, rand() * tau)
  const layers = far ? 3 : m.low ? 4 : 5
  const n = far ? 6 : m.low ? 12 : 18
  const night = seed % 2 ? 0x18395a : 0x183f52
  m.beam([0, -.5, 0], [0, h * .81, 0], h * .056, h * .012, 0x46354b, 6, 0x766277)
  if(!far)m.bind('pine'+seed+'-leaves')
  const width = h * (.141 + rand() * .078)
  for (let layer = 0; layer < layers; layer++) {
    const p = layer / (layers - 1), y = (.235 + p * .54) * h, r = width * (1.1 - p * .64)
    const reach = h * (.31 - p * .085), turn = rand() * tau
    // The overhang of snow sits just behind the dark sawtooth needle tips.
    const skirt = ring(n, (t, i) => {
      const length = far ? r : (i % 2 ? .68 : 1.06) * r * (.94 + .19 * rand())
      return [Math.sin(t + turn) * length, y - .43 * length + rand() * r * .22, Math.cos(t + turn) * length]
    })
    const lift = (s: number, v: number) => skirt.map(([a, b, c]): Point =>
      [a * s, b + v * reach + (y - b) * (1 - s), c * s])
    const edge = lift(.87, .18)
    const top: Point = [0, y + reach, 0]
    cap(m, skirt.slice().reverse(), [0, y + .09 * h, 0], night, false)
    band(m, skirt, edge, night, 0x317281)
    if (far) {
      cap(m, edge, top, 0xc4e1fb)
      continue
    }
    const brim = lift(.97, .22), snow = lift(.72, .41)
    band(m, edge, brim, 0x83afdd, 0xb7dafa)
    band(m, brim, snow, 0xa7c8ec, 0xeaf9ff)
    cap(m, snow, top, 0xddeeff)
    for (let i = 0; i < n; i += 2) {
      const [a, b, c] = skirt[i]
      const l = r * (.19 + .19 * rand())
      for (const s of [-1, 1]) {
        const u = a + c * .18 * s, v = c - a * .18 * s
        m.quad([a * .65, b + l, c * .65], [a * 1.05, b - l, c * 1.05],
          [u, b - .47 * l, v], [u * .83, b + .2 * l, v * .83], night, undefined, 0x468787)
        if (m.low) continue
        m.quad([u * .83, b + .36 * l, v * .83], [a * 1.04, b - l * .15, c * 1.04],
          [a, b + l * .5, c], [a * .49, b + l * 2.2, c * .49], 0x87b6d2, undefined, 0xedfaff)
      }
    }
  }
  m.bind()
  if (!far) boulder(m, [0, 0, 0], [.12 * h, .077 * h, .11 * h], drift, seed)
}

function ice(m: Masonry, h: number, w: number, d: number, seed: number) {
  const rand = dice(456 + seed)
  const n = m.low ? 6 : 9
  for (let i = 0; i < n; i++) {
    const t = tau * i / n, c = Math.cos(t), s = Math.sin(t)
    const span = i ? .69 : 0, r = w * (i ? .17 + .16 * rand() : .53)
    const y = h * (i ? .31 + .45 * rand() : 1)
    const x = span * w * c, z = span * d * s
    const u = x + h * (.19 * span * c - .045), v = z + d * .33 * span * s
    const foot = ring(6, a => [x + r * Math.sin(a), -.42, z + r * Math.cos(a)])
    const head = ring(6, a => [u + .85 * r * Math.sin(a), y * (.74 + .09 * Math.sin(a)), v + .85 * r * Math.cos(a)])
    const tip: Point = [u - .24 * r, y, v]
    band(m, foot, head, i % 2 ? 0x254fb6 : 0x1f75be, i % 2 ? 0x55c8ff : 0x8dfff5)
    cap(m, head, tip, 0xcfffff)
    // Slightly inset, oblique fracture lines break up the long ice faces.
    const [a, b, q] = head[0]
    m.quad([x, 0, z + r * 1.01], [x + r * .082, 0, z + r], [a + r * .07, b, q], [a, b, q + .042],
      0x2e8be2, undefined, 0xfaffff)
    m.quad([a, b, q + .042], [a + r * .07, b, q], tip, tip, 0xffffff)
  }
  boulder(m, [0, 0, 0], [1.36 * w, h * .23, 1.24 * d], drift, seed + 37)
}

function foothills(m: Masonry) {
  const rand = dice(672)
  // Summit heights are absolute, so changing the base terrain won't bury
  // the skyline under the top edge of the chase camera's field of view.
  peak(m, .1, -44, 18, 15.61, 36)
  peak(m, -5.7, -43, 8.2, 12.3, 85)
  peak(m, 4.6, -41, 8.8, 12.9, 162)
  peak(m, -2.3, -39, 6.4, 10.8, 236)
  peak(m, -12, -40, 10, 11.4, 8)
  peak(m, 11, -38, 11.8, 12.7, 32)
  for (let i = 0; i < 22; i++) {
    const t = tau * (i + .26) / 22, c = Math.cos(t), s = Math.sin(t)
    const r = (38 + rand() * 13) / Math.max(Math.abs(c), Math.abs(s))
    const x = c * r, z = s * r
    if (z < 0 && Math.abs(x) < 18) continue
    peak(m, x, z, rand() * 9 + 12, 11.3 + rand() * 10, i + 567)
  }
  for (let i = 0; i < (m.low ? 122 : 218); i++) {
    const t = 2.4 * i, c = Math.cos(t), s = Math.sin(t)
    const r = (25 + rand() * 11) / Math.max(Math.abs(c), Math.abs(s))
    const x = c * r, z = s * r
    if (Math.min(Math.abs(x), Math.abs(z)) < 3.9 || (z < 0 && Math.abs(x) < 9)) continue
    pine(m, x, z, 2.3 + rand() * 5.7, i, true)
  }
}

function winterRoots(){
  const rand=dice(1793)
  const spots:{x:number;z:number;h:number;brush:boolean;i:number}[]=[]
  const lumps:{x:number;z:number;r:number;i:number}[]=[]
  for(let i=0;i<267;i++){
    const x=rand()*49-24.5,z=rand()*49-24.5
    if(Math.min(Math.abs(x),Math.abs(z))<3.42||Math.hypot(x,z)<6)continue
    lumps.push({x,z,r:.31+.74*rand(),i})
    for(let j=0;j<5;j++){
      const u=x+rand()*1.86-.93,v=z+rand()*1.24-.62
      const brush=j===0&&i%2===0
      if(Math.min(Math.abs(u),Math.abs(v))<2.94)continue
      spots.push({x:u,z:v,h:.18+.37*rand()+(brush?.26:0),brush,i})
    }
  }
  return {spots,lumps}
}
const winter=winterRoots()
function undergrowth(m: Masonry) {
  m.frame()
  const rand = dice(1793)
  for (const [x, z, size] of [[4.45, 6.61, .82], [4.02, 6.37, .48], [-3.95, 5.54, .66], [-4.72, 6.23, .92],
    [3.41, -8.68, .57], [3.85, -8.9, .8], [-4.5, -10.56, .88], [-4.41, -9.63, .43]]) {
    m.frame(x, soil(x, z), z)
    ice(m, size, size * .48, size * .4, Math.round(x * 173))
  }
  m.frame()
  for(const {x,z,r,i} of winter.lumps){
    const y=soil(x,z)
    boulder(m,[x,y-.09,z],[r,.36*r,.67*r],i%6?drift:granite,i)
  }
  for(const {x:u,z:v,h:height,brush,i} of winter.spots){
    const h=height-(brush?.26:0),root=soil(u,v)
    m.bind(coverKey(u,v))
    if(!brush){
      tuft(m,rand,[u,root,v],h,i%3?0x56618b:0x655372,i%3?0x92d5ea:0xf4c494,m.low?5:8,-.25)
    }else{
      for(let k=0;k<4;k++){
        const t=k*2.4+i
        const a=u+Math.cos(t)*.29,b=root+h+.32*rand(),c=v+Math.sin(t)*.29
        m.beam([u,root-.06,v],[a,b,c],.033,.016,0x503147,3,0x8e5b5e)
        boulder(m,[a,b,c],[.084,.093,.084],[0xad2455,0xff4248,0xff9b70],i+k,4)
      }
    }
  }
  m.bind()
}

export const snow: RegionModel = {
  climate: {
    spring: { clear: 31, cloudy: 21, rain: 0, fog: 10, snow: 38 },
    summer: { clear: 47, cloudy: 22, rain: 0, fog: 9, snow: 22 },
    autumn: { clear: 36, cloudy: 20, rain: 0, fog: 13, snow: 31 },
    winter: { clear: 21, cloudy: 16, rain: 0, fog: 8, snow: 55 },
  },
  outdoors:{radius:23,beds:scrubBeds(winter.spots,.21),members:pines.flatMap(([x,z,h],i)=>tree('pine'+(i+56),x,z,h,soil(x,z),h*.067,.151,.375))},
  obstacles: [...crags, ...pines.map(([x, z, h]) => living(site(x, z, h * .084, h * .084, h)))],
  build(m) {
    foothills(m)
    glacier(m)
    pines.forEach(([x, z, h], i) => pine(m, x, z, h, i + 56))
    crags.forEach(({ x, z, halfX: w, halfZ: d, height: h, yaw }, i) => {
      m.frame(x, soil(x, z), z, yaw)
      if (i < 4 || i === 8 || i === 11) ice(m, h, w, d, i)
      else {
        boulder(m, [0, -.1, 0], [w * 1.37, h, d * 1.34], granite, 123 + i, 8)
        boulder(m, [-w * .66, 0, d * .61], [.87 * w, .62 * h, .79 * d], drift, i)
      }
    })
    undergrowth(m)
    m.frame()
  },
}
