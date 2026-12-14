import type { Masonry, Point } from '../../../village/geometry'
import { sunSeal } from '../../palace'
import { candles, planter, table } from './furniture'
import { type Blueprint, cream, dark, gold, honey, jade, type Layout, mint, red, wood } from './layout'
import { landscape, pendant, ring } from './shell'

const cinnabar = 0xe2462a, gilt = 0xffe497, bronze = 0xa05529, velvet = 0x78152b

export function pillars(plan: Layout,x: number,rows: number[],radius: number) {
  const { ceiling } = plan.room
  for (const s of [-1,1]) for (const z of rows) {
    plan.place(s*x,z,radius*2.98,radius*2.98,ceiling,m => {
      m.box(0,.195,0,2.92*radius,.39,2.92*radius,cream)
      m.beam([0,.32,0],[0,.59,0],radius*1.43,radius*1.06,jade,12,mint)
      m.beam([0,.53,0],[0,ceiling-.89,0],radius,radius*.91,cinnabar,16,velvet)
      for (const y of [.57,.78,ceiling-1.61,ceiling-1.39]) {
        m.beam([0,y,0],[0,y+.084,0],radius*1.045,radius*1.045,bronze,16,gold)
      }
      // A gilt ribbon spirals round the lacquered column.
      const curve = (i: number,h: number): Point => {
        const r = radius*(1.01-.069*i/48), angle = i*.25*s
        return [r*Math.cos(angle),.94+i*(ceiling-2.77)/48+h,r*Math.sin(angle)]
      }
      for (let i=0;i<48;i++) m.quad(curve(i,0),curve(i+1,0),curve(i+1,.051),curve(i,.051),honey,undefined,gold)
      for (let i=0;i<4;i++) {
        const w = radius*(2.57+i*1.37)
        m.box(0,ceiling-1.17+.221*i,0,w,.22,w*.93,[jade,red,mint,jade][i])
        m.panel(0,ceiling-1.21+.221*i,w*.465+.013,w,.062,gold)
      }
    })
  }
}

function throne(m: Masonry) {
  m.box(0,.13,0,3.61,.26,2.24,bronze)
  m.box(0,.289,0,3.43,.113,2.16,gold)
  m.box(0,.52,0,2.73,.39,1.76,velvet)
  m.box(0,.75,0,2.87,.18,1.89,bronze)
  m.box(0,.873,0,2.49,.17,1.67,red)
  m.box(0,1.93,-.772,2.54,2.41,.26,gold)
  m.panel(0,1.02,-.631,2.29,1.98,velvet,undefined,cinnabar)
  m.box(0,3.16,-.78,2.89,.19,.41,bronze)
  sunSeal(m,0,2.1,-.6,.913,gilt)
  ring(m,0,2.1,-.598,.969,.046,gold)
  for (const s of [-1,1]) {
    m.box(s*1.24,1.11,0,.237,.71,1.69,gold)
    m.box(s*1.24,1.49,0,.42,.22,1.99,bronze)
    m.box(s*1.24,1.63,0,.36,.124,1.96,gilt)
    for (let i=0;i<=3;i++) {
      const x = s*(1.28-i*.348)
      m.beam([x,3.17,-.78],[x+s*.131,3.58+Math.cos(i*2.071)*.19,-.78],.16,.012,gold,9,gilt)
    }
    m.beam([s*1.24,1.52,.91],[s*1.24,1.87,.91],.189,.023,gold,9,gilt)
    m.beam([s*1.26,1.72,-.71],[s*1.26,3.26,-.71],.125,.133,gold,9)
    sunSeal(m,s*1.24,1.53,1.011,.2)
  }
}

function crest(m: Masonry) {
  m.box(0,3.49,0,10.7,6.94,.17,bronze)
  m.panel(0,.21,.098,10.33,6.52,velvet,undefined,jade)
  for (const s of [-1,1]) {
    m.box(5.1*s,3.49,.13,.08,6.66,.13,gold)
    landscape(m,3.98*s,.62,.141,1.61,5.74,s+47)
    for (let i=0;i<5;i++) {
      m.panel(0,.36+i*1.49,.119,6.07,.038,honey)
    }
  }
  const y = 3.87
  for (const [r,t,color] of [[2.94,.067,gold],[2.8,.23,bronze],[2.51,.043,gilt],[1.98,.087,gold]]) {
    ring(m,0,y,.17,r,t,color,72)
  }
  for (let i=0;i<36;i++) {
    const pt = (k: number,r: number): Point => [r*Math.cos(k*.174533),y+r*Math.sin(k*.174533),.181]
    m.quad(pt(i,2.14),pt(i+.42,2.37),pt(i,i%3 ? 2.64 : 2.9),pt(i-.42,2.37),gold,undefined,gilt)
  }
  sunSeal(m,0,y,.187,2.39,gilt)
  m.glow(0,y,.23,4.1,0xff993b)
}

export function silk(m: Masonry,x: number,y: number,z: number,w: number,h: number,color: number) {
  m.box(x,y,z,w+.29,.088,.1,gold)
  for (let i=0;i<10;i++) {
    const pt = (n: number,t: number): Point => {
      const v = n/10-.5
      return [x+w*v,y-h*t+w*.73*Math.abs(v)*t,z+.068*Math.cos(n*Math.PI*.81)+.066*t]
    }
    m.quad(pt(i,1),pt(i+1,1),pt(i+1,0),pt(i,0),i%2 ? velvet : dark,undefined,color)
    m.quad(pt(i,.945),pt(i+1,.945),pt(i+1,.938),pt(i,.938),gold)
  }
  sunSeal(m,x,y-h*.44,z+.158,w*.421,gilt)
  m.beam([x,y-h,z+.13],[x,y-h-.32,z+.13],.049,.021,gold)
}

function dais(plan: Layout) {
  const { halfX:w, halfZ:d } = plan.room
  const top = -8.61, bottom = -5.41, rise = 1.13, half = 2.44, n = 9
  plan.room.platform = { front:top, rise }
  plan.walkHeight = (x,z) => z<=top ? rise : Math.abs(x)<half && z<=bottom
    ? rise*(bottom-z)/(bottom-top) : 0
  plan.detail(0,0,m => {
    m.box(0,rise/2,(top-d)/2,2*w,rise,d+top,wood)
    m.box(0,rise-.057,(top-d)/2,2*w,.113,d+top,0xb7663e)
    for (let i=0;i<n;i++) {
      const h = (i+1)*rise/n, depth = (bottom-top)/n
      const z = bottom-(i+.5)*depth
      m.box(0,h/2,z,half*2,h,depth+.006,0xbc9b8e)
      m.box(0,h-.035,z,half*2,.068,depth,cream)
      m.box(0,h+.003,z,2.66,.012,depth+.014,red)
      m.panel(0,h-rise/n,z+depth*.5+.013,2.66,rise/n,velvet)
      for (const s of [-1,1]) m.box(s*1.25,h+.016,z,.057,.008,depth,gold)
    }
  },0,0)
  for (const s of [-1,1]) {
    plan.place(s*(w+half)/2,top+.014,w-half,.36,1.61,m => {
      m.box(0,.52,0,w-half,1.04,.37,wood)
      m.box(0,1.11,0,w-half,.086,.45,cream)
      m.box(0,1.69,0,w-half,.107,.21,gold)
      for (let i=0;i<8;i++) {
        const x = (w-half-.32)*(i/7-.5)
        m.box(x,1.46,0,.14,.69,.16,jade)
        sunSeal(m,x,.6,.2,.32)
      }
    })
    plan.place(s*half,(top+bottom)/2,.31,bottom-top,1.83,m => {
      const l = (bottom-top)/2
      for (let i=0;i<5;i++) {
        const y=rise*i/4, v=l*(1-i/2)
        m.box(0,.5*y+.31,v,.28,y+.62,.28,cream)
        m.beam([0,y+.61,v],[0,y+.86,v],.176,.01,gold,8)
      }
      m.beam([0,.61,l],[0,rise+.61,-l],.095,.093,cream,8)
    })
  }
}

export const throneRoom: Blueprint = {
  size: [10.41,14.12,9.62],
  furnish(plan) {
    dais(plan)
    pillars(plan,4.68,[-5.61,-.77,4.16,9.21],.432)
    plan.place(0,-11.54,3.62,2.25,3.88,throne)
    plan.place(0,-13.56,10.71,.36,6.98,crest)
    for (const s of [-1,1]) {
      planter(plan,s*7.61,-11.1,true)
      plan.place(s*3.73,-10.36,1.86,1.1,1.79,m => {
        table(m,1.86,1.1,1.14,red)
        for (let j=-1;j<=1;j++) candles(m,.49*j,1.14,0,j ? .54 : .81)
      })
      for (const z of [-6.12,-1.21,3.61,8.62]) {
        plan.detail(0,z,m=>silk(m,s*6.11,8.71,0,1.93,4.68,red))
        pendant(plan,s*3.38,5.53,z,.444)
      }
      plan.detail(0,0,m=>silk(m,s*7.28,8.74,-12.86,2.28,6.19,red))
      for (let i=0;i<4;i++) pendant(plan,s*8.09,3.75,-3.67+i*4.76,.49)
    }
    plan.detail(0,0,m => {
      // Recessed gilded ceiling above the central aisle.
      for (let i=0;i<5;i++) for (const s of [-1,1]) {
        const w = 3.61-.59*i, y = 8.94-.096*i, color = i%2 ? jade : gold
        m.box(s*w,y,0,.16,.145,2*w,color)
        m.box(0,y,s*w,2*w,.145,.16,color)
      }
    },0,0)
  },
}
