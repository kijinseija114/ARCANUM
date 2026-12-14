import type { Masonry } from '../../../village/geometry'
import { dice } from '../../../village/paint'
import { lantern, sunSeal } from '../../palace'
import { books, candles, cushion, foliage, planter, table, teaSet, vase } from './furniture'
import { type Blueprint, cream, dark, gold, honey, jade, mint, red, wood } from './layout'
import { landscape, pendant, ring } from './shell'
import { pillars, silk } from './throne'

function counter(m: Masonry,w: number,color: number) {
  m.box(0,.61,0,w,1.22,1.28,wood)
  m.box(0,.14,0,w+.16,.27,1.36,dark)
  m.box(0,1.21,0,w+.24,.18,1.47,honey)
  m.box(0,1.32,0,w+.19,.06,1.42,wood)
  const n=Math.round(w/1.32)
  for (let i=0;i<n;i++) {
    const x=w*((i+.5)/n-.5)
    m.panel(x,.36,.65,w/n-.132,.65,color,undefined,dark)
    sunSeal(m,x,.69,.67,.27,gold)
  }
}

function teaCabinet(m: Masonry) {
  m.box(0,1.88,-.28,3.08,3.76,.16,dark)
  for (const s of [-1,1]) m.box(1.52*s,1.94,0,.12,3.88,.86,honey)
  for (let j=0;j<=4;j++) {
    const y=.16+j*.93
    m.box(0,y,0,3.18,.126,.86,wood)
    m.panel(0,y-.032,.44,3.18,.04,honey)
    if (j<4) for (let k=-2;k<=2;k++) {
      vase(m,k*.568,y+.066,.12,.57+.18*Math.sin(3.7*j+2*k),[jade,red,mint,0xcb783d][j])
    }
  }
}

export const teaRoom: Blueprint = {
  size: [7.62,9.78,5.97],
  furnish(plan) {
    pillars(plan,5.11,[-4.88,0,4.88],.214)
    plan.place(0,-5.02,6.73,1.48,1.64,m => {
      counter(m,6.49,plan.accent)
      for (const x of [-1.96,1.63]) teaSet(m,x,1.36,0)
      vase(m,0,1.36,0,.671)
      foliage(m,0,1.92,0,.74,true)
      books(m,2.71,1.36,.16,2)
    })
    for (const s of [-1,1]) {
      plan.place(4.81*s,-8.79,3.19,.91,3.96,teaCabinet)
      for (let j=0;j<3;j++) {
        const z=-1.58+j*3.54,x=3.31*s
        plan.place(x,z,1.88,1.28,1.08,m => {
          table(m,1.88,1.28,.779)
          m.box(0,.788,0,1.17,.017,1.28,plan.accent)
          teaSet(m,0,.802,0)
          candles(m,.69,.78,-.36,.36)
        },s*.068)
        for (const k of [-1,1]) cushion(plan,x,z+1.18*k,j%2 ? red : plan.accent)
        pendant(plan,x,3.14,z,.317)
      }
      planter(plan,5.97*s,7.99,true)
    }
    plan.detail(0,-9.32,m => {
      landscape(m,0,1.16,.01,5.71,3.64,423)
      ring(m,0,2.99,.089,2.36,.113,honey)
    })
    plan.detail(0,-5.03,m => {
      m.box(0,4.29,0,7.32,.22,.22,wood)
      for (let j=-3;j<=3;j++) {
        const x=j*1.014
        m.panel(x,3.27,.05,.982,.95,plan.accent,undefined,jade)
        m.panel(x,3.34,.066,.98,.038,gold)
        sunSeal(m,x,3.79,.073,.274,cream)
      }
    })
    for (const s of [-1,1]) pendant(plan,s*3.97,3.24,-5.03,.462)
  },
}

const silks = [0xdb4644,0xffa652,0x26877e,0x5b64a8,0xb24575,0x8e4177,0x417b99]
function scrolls(m: Masonry) {
  m.box(0,1.88,-.3,3.61,3.76,.19,dark)
  for (const s of [-1,1]) m.box(1.8*s,1.94,0,.13,3.88,.97,wood)
  for (let i=0;i<=4;i++) {
    const y=.14+i*.96
    m.box(0,y,0,3.72,.11,.99,honey)
    if (i===4) break
    for (let k=-3;k<=3;k++) {
      const x=k*.483,v=y+.317
      const color=silks[(k+10+i*2)%7]
      m.beam([x,v,-.21],[x,v,.436],.231,.231,color,10)
      m.beam([x,v,.436],[x,v,.46],.228,.008,cream,10)
      ring(m,x,v,.468,.205,.064,color,14)
      ring(m,x,v,.47,.11,.057,color,14)
      m.box(x,v+.346,.03,.446,.212,.72,color)
      m.panel(x,v+.31,.397,.437,.031,gold)
    }
  }
}

function loom(m: Masonry) {
  for (const s of [-1,1]) {
    const x=s*1.21
    m.box(x,.17,0,.21,.34,2.54,wood)
    m.box(x,1.21,-.44,.14,2.42,.13,honey)
    m.box(x,.66,.97,.13,1.32,.136,wood)
    m.beam([x,.18,-1.11],[x,1.24,.94],.086,.086,honey,4)
  }
  m.box(0,2.35,-.44,2.96,.18,.17,wood)
  m.beam([-1.44,1.21,.97],[1.44,1.21,.97],.21,.21,wood,10)
  for (let i=0;i<27;i++) {
    const x=(i-13)*.079
    m.beam([x,1.39,.97],[x,2.31,-.44],.021,.014,i%4 ? cream : gold,4)
    m.panel(x,.24,1.198,.081,.99,silks[Math.floor(i/4)])
    m.quad([x-.041,1.23,1.198],[x+.041,1.23,1.198],[x+.041,1.4,.97],[x-.041,1.4,.97],silks[Math.floor(i/4)])
  }
  m.box(0,1.76,.44,2.49,.077,.091,honey)
}

export const clothHall: Blueprint = {
  size: [6.94,8.62,5.72],
  furnish(plan) {
    for (const s of [-1,1]) {
      plan.place(s*4.02,-7.61,3.74,1,4.11,scrolls)
      plan.place(5.96*s,2.36,3.74,1,4.11,scrolls,-s*Math.PI/2)
      planter(plan,s*5.21,6.91,true)
      for (let j=0;j<3;j++) {
        const z=4.58-j*4.24
        plan.detail(0,z,m=>silk(m,s*4.36,5.06,0,1.42,2.47,silks[j+2+(s===1 ? 0 : 2)]))
        pendant(plan,s*2.68,3.82,z,.253)
      }
    }
    plan.place(-3.59,-2.84,2.97,2.57,2.44,loom,.39)
    plan.place(3.1,-2.27,3.79,1.47,1.87,m => {
      counter(m,3.55,plan.accent)
      for (let j=-1;j<=1;j++) {
        for (let i=0;i<4;i++) {
          m.box(j*1.03,1.412+i*.133,0,.91,.133,.97,silks[j+i+2])
          m.panel(j*1.03,1.41+i*.133,.491,.91,.023,gold)
        }
      }
    },-.17)
    plan.detail(0,-7.62,m => {
      silk(m,0,5,0,3.72,4.24,plan.accent)
      for (const s of [-1,1]) lantern(m,s*1.72,3.36,.57,.332)
    })
  },
}

function drawers(m: Masonry) {
  m.box(0,1.94,0,4.32,3.88,.72,dark)
  m.box(0,3.96,0,4.56,.19,.94,honey)
  const rand = dice(277)
  for (let j=0;j<7;j++) for (let i=-3;i<=3;i++) {
    const x=i*.589,y=.34+j*.533,z=rand()<.084 ? .29 : .038
    m.box(x,y,z,.568,.489,.72,(i+j)%2 ? wood : 0x954d33)
    m.panel(x,y,z+.371,.327,.137,cream)
    for (let k=-1;k<=1;k++) m.panel(x+.076*k,y+.029,z+.38,.042,.076,dark)
    m.box(x,y-.122,z+.398,.131,.071,.087,gold)
  }
}

export const pharmacy: Blueprint = {
  size: [6.77,8.18,5.47],
  furnish(plan) {
    plan.place(0,-3.58,7.33,1.47,1.79,m => {
      counter(m,7.09,plan.accent)
      for (let i=-2;i<=2;i++) {
        const x=i*1.19
        if (!i) books(m,x,1.35,.01,2)
        else {
          vase(m,x,1.35,0,.53,i%2 ? jade : mint)
          foliage(m,x,1.79,0,.56,false,i+8)
        }
      }
    })
    for (const s of [-1,1]) {
      plan.place(s*2.39,-7.31,4.48,.94,4.1,drawers)
      plan.place(s*5.78,1.82,4.48,.94,4.1,drawers,-s*Math.PI/2)
      pendant(plan,s*3.28,3.36,-3.6,.344)
      pendant(plan,s*2.86,3.71,3.7,.326)
      planter(plan,5.56*s,-5.96)
      planter(plan,5.52*s,6.69,true)
      plan.place(s*3.31,2.43,2.77,1.16,1.67,m => {
        table(m,2.77,1.16,1.02)
        for (let i=-1;i<=1;i++) {
          m.beam([i*.828,1.02,0],[i*.828,1.34,0],.22,.39,0x975435,9,honey)
          m.beam([i*.828,1.34,0],[i*.828,1.36,0],.38,.002,wood,9)
          foliage(m,i*.828,1.26,0,.62,i===1,i+1)
        }
      },-.41*s)
    }
  },
}
