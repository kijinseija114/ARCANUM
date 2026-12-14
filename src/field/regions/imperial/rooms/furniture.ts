import { type Masonry, type Point, tint } from '../../../village/geometry'
import { dice } from '../../../village/paint'
import { sunSeal } from '../../palace'
import { cream, dark, gold, honey, jade, type Layout, mint, red, wood } from './layout'

export function table(m: Masonry, w: number,d: number,h: number,color=wood) {
  m.box(0,h-.071,0,w,.14,d,color)
  m.box(0,h-.148,0,w+.036,.047,d+.036,honey)
  m.box(0,h-.243,0,w-.15,.157,d-.15,dark)
  for (const a of [-1,1]) for (const b of [-1,1]) {
    const x = a*(w/2-.17),z = b*(d/2-.17)
    m.box(x,(h-.09)/2,z,.117,h-.09,.117,color)
    m.box(x,.086,z,.168,.172,.168,dark)
    m.box(x,.171,z,.142,.052,.142,gold)
    m.beam([x,h-.46,z],[x-a*.24,h-.21,z],.037,.049,color,5)
  }
}

export function cushion(plan: Layout,x: number,z: number,color=plan.accent) {
  plan.place(x,z,.73,.73,.35,m => {
    m.box(0,.115,0,.62,.23,.62,dark)
    m.box(0,.25,0,.73,.068,.73,honey)
    m.box(0,.31,0,.68,.12,.68,color)
    m.box(0,.298,0,.69,.018,.69,cream)
    m.box(0,.376,0,.5,.012,.5,tint(color,1.21))
  })
}

export function vase(m: Masonry,x: number,y: number,z: number,h: number,color=jade) {
  const rows = [[0,.22],[.086,.225],[.37,.33],[.55,.31],[.75,.145],[.91,.13],[.98,.185],[1,.17]]
  const ink = [color,cream,cream,color,color,cream,gold]
  for (let i=1;i<rows.length;i++) {
    const [a,r] = rows[i-1], [b,s] = rows[i]
    m.beam([x,y+a*h,z],[x,y+b*h,z],h*r,h*s,ink[i-1],m.low ? 7 : 12)
  }
  m.beam([x,y+h,z],[x,y+h*.98,z],h*.17,.008,dark,9)
  sunSeal(m,x,y+h*.45,z+h*.328,h*.127,color)
}

export function teaSet(m: Masonry,x: number,y: number,z: number) {
  m.box(x,y+.032,z,.92,.064,.56,dark)
  m.box(x,y+.066,z,.88,.015,.5,honey)
  m.beam([x,y+.073,z],[x,y+.18,z],.116,.188,jade,10,mint)
  m.beam([x,y+.18,z],[x,y+.309,z],.188,.1,mint,10,jade)
  m.beam([x,y+.306,z],[x,y+.375,z],.13,.032,gold,8)
  m.beam([x+.081,y+.152,z],[x+.294,y+.29,z],.071,.039,mint,7)
  for (const s of [-1,1]) {
    m.beam([x+s*.309,y+.076,z+.12],[x+s*.309,y+.194,z+.12],.055,.087,cream,8)
    m.beam([x+s*.309,y+.194,z+.12],[x+s*.309,y+.191,z+.12],.075,.003,0xaf6934,8)
    m.beam([x+s*.132,y+.26,z],[x+s*.103,y+.46,z],.017,.018,dark,4)
  }
  m.beam([x-.105,y+.46,z],[x+.105,y+.46,z],.017,.017,dark,4)
}

export function books(m: Masonry,x: number,y: number,z: number,count: number,seed=0) {
  const colors = [jade,0x733442,0x414379,0x287073,0x98412c,0x596136]
  for (let i=0;i<count;i++) {
    const color = colors[(seed+i)%colors.length], u=x+.042*Math.sin(seed+i)
    m.box(u,y+.04+i*.09,z,.63,.071,.422,cream)
    m.box(u,y+.08+i*.09,z,.65,.023,.45,color)
    m.panel(u,y+.005+i*.09,z+.22,.651,.079,color)
    m.panel(u+.19,y+.014+i*.09,z+.226,.063,.062,gold)
  }
}

export function bookcase(m: Masonry,w: number,h: number,seed: number) {
  const rand = dice(seed), rows = Math.floor((h-.25)/.64)
  m.box(0,h/2,-.36,w,h,.12,dark)
  for (const s of [-1,1]) m.box(s*(w-.113)/2,h/2,0,.113,h,.84,wood)
  for (let i=0;i<=rows;i++) {
    const y = .128+i*(h-.23)/rows
    m.box(0,y,0,w+.04,.108,.88,wood)
    m.panel(0,y-.027,.449,w,.032,honey)
    if (i===rows) break
    const n = Math.floor((w-.25)/.75)
    for (let j=0;j<n;j++) {
      const x = (j-(n-1)/2)*(w-.22)/n
      if (rand()<.23) {
        for (let k=0;k<4;k++) {
          const u = x+(k-1.5)*.147, high = .43+.13*rand()
          m.box(u,y+.06+high/2,.087,.125,high,.52,[red,jade,honey,mint][k])
          m.panel(u,y+.18,.352,.105,.056,gold)
        }
      } else books(m,x,y+.06,.13,2+Math.floor(rand()*4),Math.floor(21*rand()))
    }
  }
  m.box(0,h,0,w+.27,.15,1,dark)
  m.box(0,h+.07,0,w+.17,.045,.9,honey)
}

export function foliage(m: Masonry,x: number,y: number,z: number,size: number,bloom=false,seed=34) {
  const rand = dice(seed)
  const base: Point = [x,y,z]
  for (let i=0;i<12;i++) {
    const a=i*2.4, r=size*(.24+rand()*.47), h=size*(.53+.63*rand())
    const tip: Point = [x+r*Math.cos(a),y+h,z+r*Math.sin(a)]
    const half: Point = [x+r*.49*Math.cos(a),y+h*.88,z+r*.49*Math.sin(a)]
    m.beam(base,half,.029*size,.016*size,wood,4)
    m.beam(half,tip,.016*size,.007*size,bloom ? wood : 0x276052,4)
    for (const s of [-1,1]) {
      const dx=Math.cos(a+s*1.24)*.19*size,dz=Math.sin(a+s*1.24)*.19*size
      const [u,v,w]=half
      m.quad([u,v-.14*size,w],[u+dx-dz*.39,v,w+dz+dx*.39],[u+dx*1.9,v+.16*size,w+dz*1.9],
        [u+dx+dz*.39,v+.05*size,w+dz-dx*.39],0x135346,undefined,i%2 ? mint : 0xb7c36d)
    }
    if (bloom) for (const v of [0,.7,1.6,2.6,3.7]) {
      const [a,b,c] = tip, r = size*.124, u = Math.sin(v)*r, w = Math.cos(v)*r
      m.quad([a,b,c],[a+u-w*.69,b+r*.52,c+w+u*.69],[a+u,b+r*1.36,c+w],
        [a+u+w*.69,b+r*.56,c+w-u*.69],i%3 ? 0xd43a62 : red,undefined,i%3 ? 0xffb29c : cream)
    }
  }
}

export function planter(plan: Layout,x: number,z: number,bloom=false) {
  plan.place(x,z,.87,.87,2.18,m => {
    vase(m,0,0,0,1.19,plan.accent)
    foliage(m,0,1,0,1.12,bloom,plan.seed+Math.floor(x*11))
  })
}

export function candles(m: Masonry,x: number,y: number,z: number,h=.48) {
  m.beam([x,y,z],[x,y+.094,z],.158,.079,gold,8)
  m.beam([x,y+.087,z],[x,y+h,z],.074,.069,red,8)
  m.beam([x,y+h,z],[x,y+h+.16,z],.063,.001,0xffad37,7,0xffffcc,false)
  m.glow(x,y+h+.057,z,.89,0xffac42)
}
