import type { Masonry } from '../../../village/geometry'
import { lattice, sunSeal } from '../../palace'
import { books, cushion, foliage, planter, vase } from './furniture'
import { type Blueprint, cream, dark, gold, honey, type Layout, wood } from './layout'
import { landscape, pendant } from './shell'
import { display, worktable } from './studio'

function bed(m: Masonry,color: number) {
  m.box(0,.29,0,3.41,.58,2.12,dark)
  m.box(0,.486,0,3.45,.077,2.16,honey)
  m.box(0,.68,0,3.31,.24,2.04,cream)
  m.box(.34,.83,0,2.56,.19,2.04,color)
  m.box(.34,.745,1,2.56,.37,.084,color)
  m.box(-.74,.924,0,.077,.012,2.05,gold)
  m.box(-1.31,.938,0,.52,.27,1.45,0xffd3a7)
  m.box(0,1.36,-1,3.52,1.1,.15,wood)
  for (const s of [-1,1]) {
    for (const t of [-1,1]) {
      m.box(s*1.68,1.48,t, .129,2.96,.129,wood)
      m.box(s*1.68,2.67,t,.169,.12,.17,gold)
      m.box(s*1.68,.63,t,.19,.091,.19,honey)
    }
    m.box(1.69*s,2.93,0,.19,.14,2.33,wood)
    m.box(0,2.93,1.07*s,3.65,.15,.16,wood)
    for (let k=0;k<5;k++) {
      const u = 1.626-k*.127, a = u*s,b=(u-.13)*s, z=1.11+k%2*.037
      const shade = k%2 ? color : 0xc47353
      m.quad([a,.56,z],[b,.69,z],[b-s*.23,2.88,z],[a-s*.23,2.88,z],shade,undefined,color)
      m.panel((a+b)/2-s*.094,1.48,z+.024,.136,.088,gold)
    }
  }
  m.box(0,2.931,0,3.42,.067,2.17,color)
  m.panel(0,2.66,1.16,3.38,.312,color)
  for (let i=-5;i<=5;i++) sunSeal(m,i*.299,2.81,1.174,.093,gold)
}

function chest(m: Masonry) {
  m.box(0,.582,0,1.99,1.154,.83,dark)
  for (let j=0;j<3;j++) for (const s of [-1,1]) {
    m.panel(s*.48,.12+.325*j,.427,.915,.285,wood,undefined,honey)
    m.box(s*.48,.29+.325*j,.458,.22,.052,.069,gold)
  }
  m.box(0,1.17,0,2.12,.112,.966,wood)
  vase(m,.45,1.23,0,.49,0x58908b)
  foliage(m,.45,1.61,0,.54,true)
  books(m,-.41,1.23,.08,2)
}

function living(plan: Layout,sign: number,loft: boolean) {
  const { halfX:w,halfZ:d } = plan.room, color = plan.accent
  const tx = -sign*(loft ? 1.96 : 1.67), z = loft ? .75 : .25
  worktable(plan,tx,z,-.13*sign)
  for (const s of [-1,1]) cushion(plan,tx-.17*s*sign,z+s*1.34)
  plan.place(sign*(w-.83),d-2.36,2.11,1,1.94,chest,-sign*Math.PI/2)
  if (!loft) {
    display(plan,-sign*(w-.79),2.39,2.41,2.55,sign*Math.PI/2)
    plan.detail(sign*(w-.36),2.26,m => landscape(m,0,1.38,0,2.21,1.62,plan.seed),-sign*Math.PI/2)
    plan.place(sign*(w-.79),-.37,2.2,1.11,2.38,m => {
      m.box(0,1.15,0,2.2,2.3,.94,wood)
      for (const s of [-1,1]) {
        m.panel(s*.5,.174,.49,.934,1.97,dark)
        m.panel(s*.5,.26,.505,.81,1.78,color,undefined,wood)
        sunSeal(m,s*.5,1.28,.522,.344,gold)
        m.box(s*.186,1.17,.594,.054,.283,.108,gold)
      }
      m.box(0,2.32,0,2.36,.128,1.11,dark)
    },-sign*Math.PI/2)
  }
  planter(plan,-sign*(w-1.16),d-1.23,!!(plan.seed%2))
  pendant(plan,tx,loft ? 3.44 : 2.96,z,.276)
  pendant(plan,sign*2.37,loft ? 4.33 : 2.99,d-1.6,.241)
}

function bedroom(plan: Layout,s: number) {
  const { halfZ:d,ceiling:h } = plan.room
  const x = -s*2.27
  plan.place(x,-d+1.71,3.53,2.31,3.07,m => bed(m,plan.accent))
  plan.place(s*2.03,-d+.99,2.12,.97,1.89,chest)
  plan.detail(s*2.03,-d+.48,m => {
    landscape(m,0,1.96,0,1.8,1.42,plan.seed)
  })
  pendant(plan,s*3.59,h-.98,-d+2.04,.272)
}

export const home: Blueprint = {
  size: [5.37,6.89,4.22],
  furnish(plan) {
    const s = plan.seed%2 ? 1 : -1
    bedroom(plan,s)
    living(plan,s,false)
    // A short double-sided partition screens the bed from the entrance.
    plan.place(-s*3.13,-2.86,3.09,.24,2.51,m => {
      m.box(0,1.24,0,3.02,2.48,.174,dark)
      for (const side of [-1,1]) {
        for (let i=-1;i<=1;i++) {
          m.panel(i,.25,.091*side,.91,2.03,plan.accent)
          m.panel(i,.76,.107*side,.79,1.4,0xffb875,undefined,cream)
          sunSeal(m,i,1.48,.122*side,.35,wood)
        }
      }
      m.box(0,2.51,0,3.19,.095,.25,honey)
    },s*.073)
  },
}

const landing = -2.83, foot = 2.53, height = 2.61, width = 2.28

function staircase(plan: Layout,s: number) {
  const { halfX:w,halfZ:d } = plan.room
  const centre = s*(w-width/2), edge = s*(w-width), length = foot-landing
  plan.room.platform = { front:landing, rise:height }
  plan.walkHeight = (x,z) => z<=landing ? height
    : s*x>w-width && z<foot ? height*(foot-z)/length : 0
  plan.detail(0,0,m => {
    const n = 16
    for (let i=0;i<n;i++) {
      const top=(i+1)*height/n, depth=length/n, v=foot-(i+.5)*depth
      m.box(centre,top/2,v,width,top,depth+.005,wood)
      m.box(centre,top-.037,v,width+.02,.074,depth+.063,honey)
      m.box(centre,top-.018,v+depth/2,width,.031,.057,cream)
    }
    m.box(0,height-.09,(-d+landing)/2,2*w,.18,d+landing,honey)
    m.box(0,1.2,(-d+landing)/2,2*w,2.4,d+landing,wood)
  },0,0)
  plan.place(edge,(foot+landing)/2,.145,length,height+.84,m => {
    for (let i=0;i<=8;i++) {
      const z=length*(.5-i/8),y=height*i/8
      m.box(0,y/2+.41,z,.12,y+.82,.12,dark)
      m.box(0,y+.73,z,.162,.067,.166,gold)
    }
    m.beam([0,.86,length/2],[0,height+.86,-length/2],.09,.09,wood,8)
  })
  const span=2*w-width
  plan.place(-s*width/2,landing+.04,span,.28,height+.84,m => {
    m.box(0,1.23,0,span,2.46,.31,dark)
    const n=Math.floor(span/1.4)
    for (let i=0;i<n;i++) {
      const u=span*((i+.5)/n-.5)
      m.panel(u,.19,.17,span/n-.15,2.13,wood)
      lattice(m,u,.76,.184,span/n-.25,1.42,i%2===0,dark)
      sunSeal(m,u,.47,.192,.196)
    }
    for (let i=0;i<17;i++) {
      const x=(i/16-.5)*span
      m.box(x,height+.39,0,.089,.78,.085,wood)
    }
    m.box(0,height+.78,0,span,.12,.14,wood)
    m.box(0,height+.84,0,span,.036,.16,gold)
  })
}

export const loft: Blueprint = {
  size: [6.02,8.46,6.76],
  furnish(plan) {
    const s = plan.seed%2 ? 1 : -1
    staircase(plan,s)
    living(plan,s,true)
    bedroom(plan,s)
    display(plan,-s*5.19,2.8,3.32,2.7,s*Math.PI/2)
    for (const sign of [-1,1]) pendant(plan,2.41*sign,4.61,3.79,.36)
  },
}
