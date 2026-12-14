import { type Masonry, type Point } from '../../village/geometry'
import { dice } from '../../village/paint'
import type { Obstacle } from '../../village/map'
import { balustrade, lantern } from '../palace'
import type { RegionModel } from '../types'
import { bridges, canal, pools } from './streets'

const stone = 0xc6bbb4, ivory = 0xffe2b2, wood = 0x803037, teal = 0x1b6170
const reaches: Obstacle[] = []
let prev = canal.start
for (const crossing of [...bridges, { z: canal.end, depth: 0 }]) {
  const end = crossing.z - crossing.depth/2
  reaches.push({ x: canal.x, z: (prev+end)/2, halfX: canal.radius, halfZ: (end-prev)/2, height: .49 })
  prev = crossing.z + crossing.depth/2
}

function lotus(m: Masonry, x: number, z: number, scale: number, bloom: boolean) {
  const p = (a: number, r: number, y: number): Point =>
    [x+scale*r*Math.cos(a),.071+scale*y,z+scale*r*Math.sin(a)]
  for (let i=0;i<9;i++) {
    const a = i*.67
    m.quad(p(a,0,.017),p(a,.36,.044),p(a+.34,.396,.061),p(a+.67,.36,.044),
      i%3 ? 0x458768 : 0x307465,undefined,0x95c365)
    if (!bloom) continue
    m.quad(p(a,0,.08),p(a-.76,.14,.17),p(a,.23,.34),p(a+.76,.14,.17),
      0xc53d70,undefined,0xffdfc3)
  }
}

function pond(m: Masonry, pool: Obstacle, index: number) {
  const { x,z,halfX:w,halfZ:d } = pool
  m.frame(x,0,z)
  m.quad([-w,.038,d],[w,.038,d],[w,.038,-d],[-w,.038,-d],0x197274,undefined,0x349497)
  const rand = dice(index*293+51)
  for (let i=0;i<Math.ceil(w*d*13);i++) {
    const u = (rand()-.5)*(2*w-.69), v = (rand()-.5)*2*d
    const l = rand()*.43+.035, h = rand()*.089+.03
    const shade = [0x206974,0x5ab8ad,0x248281,0x99d3b1,0x3d9d9e]
    m.quad([u-l,.042,v],[u,.042,v+h],[u+l,.042,v],[u,.042,v-h],shade[i%5])
  }
  for (let i=0;i<w*d*.96;i++) {
    const u = (i%2 ? -1 : 1)*(w-.74-rand()*.62), v = (rand()-.5)*(d*2-1)
    lotus(m,u,v,.51+rand()*.8,i%3===0)
  }
  for (const s of [-1,1]) {
    m.box(s*(w-.1),.16,0,.22,.32,d*2,stone)
    m.box(s*(w-.1),.36,0,.29,.09,d*2,ivory)
    const n = Math.max(1,Math.round(d/.94))
    for (let i=0;i<=n;i++) {
      const v = (d-.13)*(2*i/n-1)
      m.box(s*(w-.1),.27,v,.29,.54,.28,stone)
      m.box(s*(w-.1),.53,v,.33,.085,.31,ivory)
    }
    if (w>3) {
      m.box(0,.15,s*d,w*2,.3,.31,stone)
      balustrade(m,0,.16,s*d,w*2-.1,7)
    }
  }
}

function bridge(m: Masonry, b: typeof bridges[number]) {
  const w = canal.radius+.3, d = b.depth/2
  m.frame(canal.x,0,b.z)
  m.box(0,.028,0,w*2,.056,2*d,wood)
  const n = 19
  for (let i=0;i<n;i++) {
    const x = (2*i+1-n)*w/n
    m.box(x,.054,0,2*w/n-.014,.032,2*d,i%3 ? 0xc4804d : 0xb75f39)
  }
  for (const s of [-1,1]) {
    const z = (d+.095)*s
    m.box(0,.4,z,2*w,.23,.13,wood)
    m.box(0,.56,z,2*w,.055,.085,ivory)
    m.box(0,.89,z,2*w,.12,.19,0xd43628)
    m.box(0,.953,z,2*w,.035,.17,0xffb64b)
    for (let i=-3;i<=3;i++) {
      const x = w*i/3
      m.box(x,.52,z,.14,1.04,.18,wood)
      m.box(x,.93,z,.21,.16,.24,teal)
      m.beam([x,1.01,z],[x,1.25,z],.13,.02,0xffc561,6)
      if (Math.abs(i)===3) {
        m.box(x,1.03,z,.08,1.64,.09,wood)
        lantern(m,x,1.58,z,.22)
      }
    }
  }
}

function koi(m: Masonry, color: number) {
  m.beam([0,0,.28],[0,0,.12],.008,.095,color,7,0xfff4d3,false)
  m.beam([0,0,.12],[0,0,-.09],.095,.046,0xfff4d3,7,color,false)
  m.quad([0,0,-.08],[-.11,.018,-.25],[0,.012,-.22],[.11,.018,-.25],color,undefined,0xffc28d)
  for (const s of [-1,1]) m.quad([0,0,.14],[s*.151,.005,-.016],[s*.09,.01,-.035],[0,0,.02],color)
}

export const waterside: RegionModel = {
  obstacles: [
    ...reaches, ...pools.map(p => ({ ...p, height: 1.01 })),
    ...bridges.flatMap(b => [-1,1].map(s => ({
      x: canal.x, z: b.z+s*(b.depth/2+.095), halfX: canal.radius+.34, halfZ: .096, height: 1.18,
    }))),
  ],
  moving: [...pools,reaches[0],reaches[2]].map(({ x,z,halfZ },i) => ({
    pivot: { x, y: .123, z },
    build: m => koi(m, i%2 ? 0xff9623 : 0xf44823),
    animate(mesh,t) {
      const a = t*.58+i*4.1, r = Math.min(halfZ*.52,2.35)
      mesh.position.set(.84*Math.sin(a),0,r*Math.cos(a))
      mesh.rotation.y = Math.atan2(.84*Math.cos(a),-r*Math.sin(a))
    },
  })),
  build(m) {
    reaches.forEach((water,i) => pond(m,water,i))
    pools.forEach((water,i) => pond(m,{ ...water,height: 1.01 },i+12))
    for (const b of bridges) bridge(m,b)
    m.frame()
  },
}
