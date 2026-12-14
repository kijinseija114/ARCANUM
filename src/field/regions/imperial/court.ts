import { type Masonry, type Point } from '../../village/geometry'
import type { Obstacle } from '../../village/map'
import type { Door } from '../doors'
import { balustrade, lantern, lattice, roof, sunSeal } from '../palace'
import type { RegionModel } from '../types'
import { courtGates as gates } from './streets'

const amber = 0xffce65, red = 0xc82e2e, wine = 0x782038, jade = 0x185065, silk = 0x51ad9a
const marble = 0xf4dfc2, stone = 0xa29696, ink = 0x24253a

// The wings leave two real openings through the precinct wall. Behind them
// the full width of the courtyard is traversable from gate to gate.
const wings = [-1,1].map(s => ({
  x: s*13.36, z: -17.92, halfX: 3.56, halfZ: 4.5, height: 12.5,
}))
const northHall = { x: 0, z: -36, halfX: 9.82, halfZ: 4.32, height: 17.45 }
const greatHalls = [...wings, northHall]
const doors: Door[] = greatHalls.map(({x,z,halfZ}) => ({
  x, z: z+halfZ, yaw: 0, halfWidth: 1.06, street: x ? '王宫前朝' : '王宫内苑',
  ...x < 0 ? { id: 'library', name: '天禄阁', kind: 'archive' as const }
    : x > 0 ? { id: 'banquet', name: '含章殿', kind: 'feast' as const }
    : { id: 'stars', name: '摘星台', kind: 'orrery' as const },
}))
const pagodas = [-1,1].map(s => ({
  x: s*27.65, z: -17.53, halfX: 3.98, halfZ: 4.12, height: 17.9,
}))
const walls = [-1,1].map(s => ({
  x: s*35.92, z: -14.08, halfX: 4.36, halfZ: .58, height: 4.34,
}))

function column(m: Masonry, x: number, z: number, base: number, height: number, radius: number) {
  m.box(x, base+.16,z, radius*3,.32,radius*3,marble)
  m.beam([x,base+.26,z],[x,base+height,z],radius,radius*.87,red,8,wine)
  for (const y of [base+.36,base+height-.52,base+height-.39]) {
    m.beam([x,y,z],[x,y+.071,z],radius*1.05,radius*1.05,amber,8)
  }
  for (let i = 0; i < 3; i++) {
    const y = base + height - .31 + i*.16
    m.box(x,y,z, .52 + i*.28,.15,.53+i*.26, [jade,red,silk][i])
    m.panel(x, y-.025, z+.27+i*.13, .49+i*.28, .055, amber)
  }
}

function doubleDoor(m: Masonry, z: number) {
  m.panel(0,0,z,2.72,3.42,ink)
  for (const s of [-1,1]) {
    m.panel(s*.54,.09,z+.018,1.05,2.97,red,undefined,wine)
    m.panel(s*.97,.17,z+.032,.045,2.8,amber)
    m.box(s*1.2,1.57,z+.025,.18,3.16,.19,jade)
    for (const y of [.24,.37,2.69,2.91]) m.panel(s*.52,y,z+.039,.94,.047,amber)
    for (let j=0;j<6;j++) m.panel(s*.83,.63+j*.353,z+.033,.092,.091,amber)
  }
  sunSeal(m,0,1.64,z+.045,.75)
  m.box(0,3.21,z+.06,2.81,.31,.23,amber)
  m.panel(0,3.08,z+.19,2.74,.25,jade)
  m.box(0,.057,z+.21,2.42,.115,.48,marble)
}

// A floor is a complete four-sided elevation. The return walls of these
// halls are visible from the garden and through the side gates.
function storey(m: Masonry, at: Obstacle, y: number, w: number, d: number, h: number,
  entry: boolean, upper: boolean, pagoda: boolean) {
  const top = y+h
  m.frame(at.x,y,at.z)
  m.box(0,h*.5,0,w,h,d,upper ? red : wine)
  m.box(0,.24,0,w+.16,.48,d+.16,upper ? jade : stone)
  m.box(0,.5,0,w+.21,.09,d+.21,upper ? amber : marble)
  m.box(0,h-.31,0,w+.62,.57,d+.62,jade)
  m.box(0,h-.55,0,w+.72,.048,d+.72,amber)
  m.box(0,h-.15,0,w+.79,.085,d+.79,silk)
  for (let side=0;side<4;side++) {
    m.frame(at.x,y,at.z,side*Math.PI/2)
    const face = side%2 ? d : w, front = (side%2 ? w : d)/2
    const aisle = entry && side === 0
    const count = Math.max(3,Math.floor(face/3.4)*2+1)
    const size = (face-.24)/count
    for (let i=0;i<count;i++) {
      const x = size*(i-(count-1)/2)
      if (aisle && Math.abs(x)<1.98) continue
      const bottom = upper ? .73 : 1, high = h-bottom-.78
      if (upper && m.low && side !== 0) {
        m.panel(x,bottom,front+.025,size*.69,high,0xffd579,undefined,0xa94d32)
      } else {
        lattice(m,x,bottom,front+.02,size*.74,high,!pagoda || i%2===1,0x612033)
      }
      m.box(x,bottom-.062,front+.067,size*.84,.115,.17,red)
    }
    if (aisle) doubleDoor(m,front+.09)
    if (!upper && !m.low) for (const s of [-1,1]) {
      m.box(s*(face/2-.15),h/2,front+.073,.19,h-.04,.23,red)
      m.box(s*(face/2-.15),h-.71,front+.21,.49,.28,.4,jade)
    }
    if (!upper && side === 0) for (const s of [-1,1]) {
      lantern(m, s*(face/2-.52),h-1.13,front+.49,.32)
      if (aisle) column(m,s*1.53,front+.31,0,h-.42,.155)
    }
  }
  m.frame(at.x,0,at.z)
  roof(m,top+.22,w+(pagoda ? 2.54 : 1.92),d+2.12,upper ? 1.55 : 1.68,'amber',m.low && upper)
}

function spire(m: Masonry, h: number) {
  m.beam([0,h,0],[0,h+1.98,0],.21,.008,amber,9,0xffffbe)
  for (let i=0;i<4;i++) {
    const r = .47-i*.084, y = h+.22+i*.26
    m.beam([0,y,0],[0,y+.11,0],r*.42,r,jade,8,amber)
    m.beam([0,y+.11,0],[0,y+.18,0],r,r*.4,amber,8)
  }
}

function hall(m: Masonry, building: Obstacle) {
  const north = building === northHall
  const w = building.halfX*2-.27, d = building.halfZ*2-.29
  storey(m,building,0,w,d,4.24,true,false,false)
  storey(m,building,4.97,w*.86,d*.85,2.87,false,true,false)
  storey(m,building,8.77,w*(north ? .67 : .65),d*.61,2.05,false,true,false)
  if (north) {
    storey(m,building,11.7,6.9,4.36,2.67,false,true,false)
    // The ring of the observatory rises behind the throne hall's gold crest.
    m.frame(building.x,16.7,building.z)
    for (const r of [1.12,1.89]) for (let k=0;k<32;k++) {
      const pt = (i: number): Point => [r*Math.cos(i*Math.PI/16),r*Math.sin(i*Math.PI/16),0]
      m.beam(pt(k),pt(k+1),.055,.055,amber,4,0xffef99,false)
    }
    sunSeal(m,0,0,.03,1.65,0xffe992)
    m.glow(0,0,.04,3.64,0xff9444)
  }
}

function pagoda(m: Masonry, tower: Obstacle) {
  const w = tower.halfX*2, d = tower.halfZ*2
  storey(m,tower,0,w,d,4.05,false,false,true)
  for (let i=0;i<4;i++) {
    const y = 4.66 + i*2.6, side = 6.1 - i*.91
    storey(m,tower,y,side,side,2.18,false,true,true)
    if (!m.low) for (const s of [-1,1]) for (const t of [-1,1]) {
      lantern(m,s*(side/2+.55),y+1.97,t*(side/2+.53),.194)
    }
  }
  spire(m,16.02)
}

function gate(m: Masonry, at: { x: number; z: number }) {
  m.frame(at.x,0,at.z)
  for (const s of [-1,1]) {
    column(m,s*2.64,0,0,3.93,.241)
    m.beam([s*2.64,2.65,0],[s*1.57,3.78,0],.13,.15,jade,6)
    lantern(m,s*1.92,3.08,.24,.28)
  }
  m.box(0,3.97,0,6.78,.45,.92,jade)
  m.box(0,3.86,0,6.8,.086,.95,amber)
  m.box(0,4.23,0,6.88,.12,1.18,red)
  for (const s of [-1,1]) {
    m.box(0,3.82,.57*s,2.44,.77,.19,amber)
    m.panel(0,3.48,.68*s,2.32,.66,ink)
    for (let i=-1;i<=1;i++) sunSeal(m,i*.66,3.81,.69*s,i ? .17 : .31)
  }
  roof(m,4.53,7.68,3.74,1.24,'kingfisher')
}

export const court: RegionModel = {
  doors,
  obstacles: [
    ...greatHalls, ...pagodas, ...walls,
    ...gates.flatMap(g => [-1,1].map(s => ({ x: g.x+2.64*s, z: g.z, halfX: .41, halfZ: .41, height: 4.13 }))),
  ],
  overhangs: [
    ...gates.map(g => ({ ...g, halfX: 3.78, halfZ: 1.82, base: 3.38, height: 5.9 })),
    ...[...greatHalls,...pagodas].map(b => ({
      ...b, halfX: b.halfX+1, halfZ: b.halfZ+1, base: 3.62,
    })),
  ],
  build(m) {
    for (const b of greatHalls) hall(m,b)
    for (const b of pagodas) pagoda(m,b)
    for (const g of gates) gate(m,g)
    for (const w of walls) {
      m.frame(w.x,0,w.z)
      m.box(0,1.63,0,w.halfX*2,3.26,.92,red)
      m.box(0,.33,0,w.halfX*2,.66,1.16,stone)
      m.box(0,.66,0,w.halfX*2,.1,1.22,marble)
      for (const s of [-1,1]) {
        for (let i=-1;i<=1;i++) sunSeal(m,i*2.8,1.96,.47*s,.48)
        balustrade(m,0,2.66,.56*s,w.halfX*2-.21,8)
      }
      roof(m,3.62,w.halfX*2+.42,2.07,.68,'kingfisher')
    }
    m.frame()
  },
}
