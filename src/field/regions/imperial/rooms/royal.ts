import type { Masonry, Point } from '../../../village/geometry'
import { dice, tau } from '../../../village/paint'
import { sunSeal } from '../../palace'
import { bookcase, books, candles, cushion, foliage, planter, table, teaSet, vase } from './furniture'
import { type Blueprint, cream, dark, gold, honey, jade, mint, red, wood } from './layout'
import { landscape, pendant, ring } from './shell'
import { pillars, silk } from './throne'

function writingDesk(m: Masonry) {
  table(m,3.84,1.69,1.02)
  m.box(0,1.026,0,1.67,.026,.981,cream)
  for (const s of [-1,1]) {
    m.beam([s*.82,1.105,-.55],[s*.82,1.105,.55],.077,.077,honey,8)
    m.beam([s*.82,1.105,-.442],[s*.82,1.105,.442],.082,.082,cream,8)
  }
  for (let i=0;i<9;i++) {
    const u = (i-4)*.14, len = .38+Math.sin(i*1.234)*.25
    m.box(u,1.043,-.33+len/2,.039,.006,len,dark)
  }
  m.box(.48,1.043,.27,.156,.012,.143,red)
  books(m,-1.37,1.02,.26,4)
  candles(m,-1.35,1.02,-.44)
  vase(m,1.37,1.02,-.25,.48)
  for (let i=-1;i<=1;i++) {
    m.beam([1.37,1.4,-.25],[1.37+i*.17,1.91,-.25+i*.094],.017,.021,wood)
  }
  m.box(1.35,1.063,.37,.41,.084,.29,dark)
}

export const library: Blueprint = {
  size: [8.3,10.92,7.58],
  furnish(plan) {
    pillars(plan,5.46,[-6.63,0,6.63],.294)
    for (const s of [-1,1]) {
      for (let i=0;i<4;i++) {
        plan.place(s*7.42,(i-1.5)*5.11,4.81,1,5.35,
          m => bookcase(m,4.81,5.35,29+i),-s*Math.PI/2)
      }
      plan.place(s*4.94,-10.04,3.59,1,5.28,m => bookcase(m,3.59,5.28,17))
      for (const v of [-4.35,2.44]) {
        plan.place(4.37*s,v,2.91,1,2.64,m => bookcase(m,2.91,2.64,84+v),s*.085)
      }
      plan.place(3.35*s,6.35,2.48,1.31,.98,m => {
        table(m,2.48,1.31,.92)
        books(m,-.53,.92,.084,3)
        books(m,-.43,.92,-.4,2,3)
        candles(m,.82,.92,-.33)
      })
      plan.detail(0,0,m=>silk(m,s*2.91,6.77,-9.47,1.23,4.97,0x299881))
      for (const z of [-6.34,-1.43,3.63,8.5]) pendant(plan,s*2.91,4.24,z,.328)
      planter(plan,6.08*s,-8.63)
      cushion(plan,3.43*s,7.73)
    }
    plan.place(0,-6.19,3.84,1.69,1.27,writingDesk)
    cushion(plan,0,-7.83)
    plan.detail(0,-10.43,m => {
      landscape(m,0,1.31,0,4.18,4.59,8)
      m.box(0,.81,0,4.81,.18,.63,dark)
      for (let i=-2;i<=2;i++) books(m,i*.76,.92,0,2+i%2,3+i)
    })
    // Freestanding ladder on the end of the east stack.
    plan.place(6.34,4.8,1.04,1.27,4.92,m => {
      for (const s of [-1,1]) m.beam([.458*s,0,.61],[.458*s,4.92,-.61],.067,.067,wood)
      for (let i=0;i<12;i++) m.box(0,.177+i*.416,.571-i*.104,1.02,.082,.13,honey)
    },-Math.PI/2)
  },
}

function feastTable(m: Masonry,seed: number) {
  table(m,3.14,1.34,.82,red)
  m.box(0,.829,0,3,.017,1.19,0xdc9048)
  m.box(0,.842,0,2.92,.017,1.12,0x902139)
  teaSet(m,0,.854,-.173)
  const rand = dice(seed)
  for (const s of [-1,1]) {
    m.beam([s,.854,0],[s,.911,0],.239,.425,cream,14)
    m.beam([s,.911,0],[s,.94,0],.426,.418,mint,14)
    m.beam([s,.939,0],[s,.943,0],.406,.002,cream,14)
    for (let i=0;i<8;i++) {
      const u = s+.243*Math.cos(i*.898), v = .24*Math.sin(i*.898)
      const color = [0xf17632,0xe33e28,0xffdb87,0x7caa45][Math.floor(4*rand())]
      m.beam([u,.92,v],[u,1.046,v],.071,.105,color,7)
      m.beam([u,1.046,v],[u,1.118,v],.105,.035,color,7,0xffda7e)
    }
    for (const i of [0,1]) m.box(s*(1+i*.06),.869,.49,.49,.024,.027,i ? honey : gold)
  }
}

export const banquet: Blueprint = {
  size: [9.43,12.41,7.26],
  furnish(plan) {
    pillars(plan,6.23,[-7.82,-2.63,2.63,7.82],.344)
    for (const s of [-1,1]) {
      for (let i=0;i<4;i++) {
        const v = (i-1.5)*4.61
        plan.place(4*s,v,3.14,1.34,1.18,m => feastTable(m,45+i),-s*Math.PI/2)
        for (const t of [-1,1]) cushion(plan,5.34*s,v+t*.81)
        pendant(plan,s*4.17,3.52,v,.377)
        plan.detail(0,v,m=>silk(m,s*7.37,6.51,-.9,1.61,3.42,red))
      }
      plan.place(s*4.42,-10.62,2.53,1.19,1.92,m => {
        table(m,2.53,1.19,1.07)
        vase(m,0,1.07,0,.88)
        foliage(m,0,1.83,0,1.04,true)
        candles(m,.88,1.07,0)
        candles(m,-.88,1.07,0)
      })
      planter(plan,s*7.72,10,true)
    }
    plan.place(0,-9.34,3.14,1.34,1.18,m => feastTable(m,18))
    cushion(plan,0,-10.82)
    plan.detail(0,-11.97,m => {
      for (let j=-2;j<=2;j++) landscape(m,j*1.85,1.17,.02,1.71,4.31-Math.abs(j)*.39,j+91)
    })
    for (let j=-2;j<=2;j++) for (let i=-2;i<=2;i++) {
      pendant(plan,i*.96,4.64+Math.abs(i)*.31,j*4.8,i ? .29 : .513)
    }
  },
}

function celestialSphere(m: Masonry) {
  const orbit = (i: number,tilt: number,angle: number,r: number): Point => {
    const t=i*tau/72, x=r*Math.cos(t),y=r*Math.sin(t)*Math.sin(tilt),z=r*Math.sin(t)*Math.cos(tilt)
    return [x*Math.cos(angle)-z*Math.sin(angle),y,x*Math.sin(angle)+z*Math.cos(angle)]
  }
  for (const [n,tilt] of [.18,1.27,-.81,.79].entries()) {
    const at = (i: number) => orbit(i,tilt,n*1.9,2.16+n*.22)
    for (let i=0;i<72;i++) {
      m.beam(at(i),at(i+1),.048,.048,n%2 ? gold : mint,6,0xffe4ab)
      if ((i+3*n)%18===0) {
        const [x,y,z]=at(i)
        const r = n===2 ? .205 : .128
        m.beam([x,y-r,z],[x,y,z],.012,r,jade,9,0x91ffef,false)
        m.beam([x,y,z],[x,y+r,z],r,.012,0x91ffef,9,cream,false)
      }
    }
  }
  m.beam([0,-1.41,0],[0,0,0],.015,.953,0xdb7726,12,0xffea96,false)
  m.beam([0,0,0],[0,1.41,0],.953,.015,0xffea96,12,0xffc14c,false)
  for (let j=0;j<12;j++) {
    const d = j*Math.PI/6
    m.beam([0,0,0],[Math.cos(d)*1.72,0,Math.sin(d)*1.72],.146,.009,gold,6,cream,false)
  }
}

export const observatory: Blueprint = {
  size: [9.4,11.31,10.3],
  furnish(plan) {
    pillars(plan,6.36,[-7.22,-1.6,6.23],.34)
    plan.place(0,-2.16,4.41,4.41,1.58,m => {
      for (let i=0;i<7;i++) {
        const y=i*.178,r=2.47-.161*i
        m.beam([0,y,0],[0,y+.16,0],r,r, i%2 ? 0x38395a : jade,12)
        m.beam([0,y+.16,0],[0,y+.18,0],r+.012,r+.012,gold,12)
      }
      m.beam([0,1.25,0],[0,1.32,0],1.49,.01,mint,18,cream)
      m.glow(0,4.38,0,3.76,0xffb454,5.71)
    })
    plan.overhangs.push({x:0,z:-2.16,halfX:2.91,halfZ:2.91,base:1.81,height:7.31})
    plan.moving.push({
      pivot:{x:0,y:4.45,z:-2.16},build:celestialSphere,
      animate(mesh,t) { mesh.rotation.set(.21+.1*Math.sin(t*.45),t*.22,.31) },
    })
    plan.detail(0,-10.87,m => {
      m.panel(0,.26,0,18.12,9.39,0x412d61,undefined,0x131f49)
      const rand = dice(547)
      for (let i=0;i<148;i++) {
        const x=rand()*17.8-8.9,y=rand()*8.82+.68,r=.035+rand()*.057
        if (i%8) m.panel(x,y,.045,r,r,cream)
        else sunSeal(m,x,y,.048,r*2.1,gold)
      }
      for (const r of [2.4,3.18,4.08]) ring(m,0,5,.063,r,.035,gold,72)
      sunSeal(m,0,5,.066,3.19)
    })
    for (const s of [-1,1]) {
      plan.place(4.36*s,5.69,3.84,1.69,1.42,writingDesk,s*.21)
      cushion(plan,s*4.72,7.11)
      for (const z of [-7.12,-1.76,4.58]) {
        pendant(plan,4.87*s,4.51,z,.34)
        plan.detail(0,z,m=>silk(m,7.18*s,9.47,0,1.81,5.68,0x424c9f))
      }
    }
  },
}
