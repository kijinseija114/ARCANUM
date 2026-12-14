import { regionEdge } from '../../atlas/routes'
import type { Masonry } from '../../village/geometry'
import type { Obstacle } from '../../village/map'
import { lantern, roof, sunSeal } from '../palace'
import type { RegionModel } from '../types'
import { kiosks } from './streets'

const edge = regionEdge('capital')
const stone = 0x847580, pearl = 0xe2cdb4, jade = 0x254e66, red = 0xb8292e, gold = 0xffc85a
const walls: Obstacle[] = []
for (let i=0;i<4;i++) {
  const yaw = i*Math.PI/2, c = Math.cos(yaw), s = Math.sin(yaw)
  // Leave the west and south roads open at the two waystones.
  const halfX = (edge-4.85)/2
  for (const u of i===1 || i===2 ? [halfX-edge,edge-halfX] : [0]) {
    walls.push({
      x: c*u-s*edge, z: -s*u-c*edge, halfX: u ? halfX : edge,
      halfZ: .36, yaw, height: 4.37,
    })
  }
}

function wall(m: Masonry, plot: Obstacle) {
  const { x,z,halfX:w,yaw } = plot
  m.frame(x,0,z,yaw)
  m.box(0,1.78,0,w*2,3.56,.69,0x985048)
  m.box(0,.52,0,w*2,1.04,.77,stone)
  m.box(0,1.05,0,w*2,.1,.82,pearl)
  m.box(0,3.56,0,w*2,.48,.91,jade)
  m.box(0,3.71,0,w*2,.089,1.02,0x709391)
  const count = Math.round(w/1.11)
  for (let i=0;i<count;i++) {
    const u = ((2*i+1)/count-1)*w
    m.box(u,4.02,0,1.46,.58,.72,stone)
    m.box(u,4.29,0,1.53,.12,.83,pearl)
    if (i%3===0) {
      m.box(u,1.97,.39,.43,3.42,.23,red)
      m.box(u,3.29,.43,.73,.32,.27,jade)
      m.panel(u,3.28,.58,.61,.049,gold)
    }
  }
}

const posts = kiosks.flatMap(p => [-1,1].flatMap(a => [-1,1].map(b =>
  ({ x: p.x+2.61*a,z: p.z+2.61*b,halfX: .34,halfZ: .34,height: 4.37 }))))
function pavilion(m: Masonry, x: number, z: number) {
  m.frame(x,0,z)
  for (const a of [-1,1]) for (const b of [-1,1]) {
    const u = a*2.61, v = b*2.61
    m.box(u,.23,v,.67,.46,.67,pearl)
    m.beam([u,.46,v],[u,4.22,v],.211,.16,red,10,0x782034)
    for (const y of [.48,3.36,3.52]) m.beam([u,y,v],[u,y+.093,v],.226,.226,gold,9)
    m.box(u,3.78,v,.58,.24,.58,jade)
    m.box(u,3.97,v,.83,.21,.83,0x4c958d)
    lantern(m,u*.73,3.22,v*.97,.283)
  }
  for (let i=0;i<4;i++) {
    m.frame(x,0,z,i*Math.PI/2)
    m.box(0,4.19,2.61,6.62,.31,.37,red)
    m.box(0,4.37,2.61,6.68,.07,.45,gold)
    for (const s of [-1,1]) {
      m.beam([s*2.61,3.15,2.61],[s*1.7,4.04,2.61],.082,.143,jade,6)
      sunSeal(m,.81*s,4.19,2.81,.145)
    }
  }
  m.frame(x,0,z)
  roof(m,4.82,7.41,7.41,2.28,'kingfisher')
  m.beam([0,7.05,0],[0,8.22,0],.25,.01,gold,8)
  m.box(0,.34,0,.69,.68,.69,jade)
  m.box(0,.72,0,1.44,.14,1.44,pearl)
  m.box(0,.8,0,1,.044,1,0xf5b968)
  for (let i=-5;i<=5;i++) {
    m.box(0,.83,.088*i,.9,.009,.008,stone)
    m.box(.088*i,.83,0,.008,.009,.9,stone)
  }
  for (let i=0;i<15;i++) {
    const u = .088*((i*11)%7-3), v = .088*((i*3)%8-4)
    m.beam([u,.831,v],[u,.871,v],.04,.031,i%2 ? pearl : 0x22263b,8)
  }
}

export const garden: RegionModel = {
  obstacles: [...walls, ...posts,
    ...kiosks.map(p => ({ ...p,halfX: .72,halfZ: .72,height: .87 }))],
  overhangs: kiosks.map(p => ({ ...p,halfX: 3.71,halfZ: 3.71,base: 3.71,height: 7.7 })),
  build(m) {
    for (const plot of walls) wall(m,plot)
    for (const { x,z } of kiosks) pavilion(m,x,z)
    m.frame()
  },
}
