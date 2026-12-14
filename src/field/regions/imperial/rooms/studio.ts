import type { Masonry } from '../../../village/geometry'
import type { HomeStyle } from '../../doors'
import { sunSeal } from '../../palace'
import { bookcase, books, candles, foliage, table, teaSet, vase } from './furniture'
import { cream, dark, gold, honey, jade, type Layout, mint, red, wood } from './layout'
import { landscape } from './shell'

// Six interchangeable sets fit the same worktable and side wall. A change
// of craft never changes stair clearances, the door or the route to the bed.
const bolts = [0xb63049,0x377f86,0x74519f,0xef944f,0x637ea4,0x629667]
const glaze = [0x40629a,0x4c9d89,0xb04b45,0xe2a13f,0x435687]

function spool(m: Masonry,x: number,y: number,z: number,color: number) {
  m.beam([x,y,z],[x,y+.41,z],.137,.137,honey,10)
  m.beam([x,y+.051,z],[x,y+.36,z],.148,.148,color,12,cream)
  m.beam([x,y+.41,z],[x,y+.412,z],.137,.005,honey,10)
}

function zither(m: Masonry) {
  m.box(0,.854,.13,1.98,.127,.47,0x432031)
  m.box(0,.913,.13,1.94,.02,.44,0x87352a)
  for (const s of [-1,1]) {
    const u=s*.864
    m.box(u,.937,.13,.043,.078,.487,cream)
    m.box(u,.826,.13,.059,.06,.488,gold)
  }
  for (let i=-3;i<=3;i++) {
    const v=.13+.056*i
    m.beam([-.96,.925,v],[-.86,.976,v],.006,.005,gold,4)
    m.beam([-.86,.976,v],[.86,.976,v],.005,.005,cream,4,cream,false)
    m.beam([.86,.976,v],[.96,.92,v],.005,.006,gold,4)
    m.box(.955,.941,v,.03,.04,.026,gold)
  }
  for (let i=-6;i<=6;i++) m.box(i*.117,.925,.333,.025,.009,.028,cream)
  candles(m,-.84,.78,-.38,.41)
  books(m,.612,.78,-.36,2,1)
}

function scroll(m: Masonry) {
  m.box(-.12,.803,.061,1.34,.019,.896,cream)
  for (const side of [-1,1]) {
    const x=-.12+.674*side
    m.beam([x,.874,-.5],[x,.874,.62],.063,.063,gold,10)
    m.beam([x,.874,-.395],[x,.874,.514],.087,.087,cream,12)
  }
  for (let i=0;i<8;i++) {
    const h=.29+Math.sin(i*2.48)*.207
    m.box(.319-.13*i,.815,h/2-.29,.028,.004,h,dark)
  }
  m.box(-.563,.818,.318,.12,.007,.12,red)
  m.box(.906,.818,.28,.327,.079,.267,dark)
  vase(m,.889,.78,-.275,.342,jade)
  for (let k=-1;k<=1;k++) {
    const x=.889+.14*k
    m.beam([.889,1.071,-.275],[x,1.48,-.261],.017,.021,honey)
    m.beam([x,1.48,-.261],[x+.05*k,1.61,-.254],.029,.001,cream,6,dark)
  }
}

const assemble: Record<HomeStyle,(m:Masonry,plan:Layout)=>void> = {
  strings: zither,
  ink: scroll,
  garden(m,{accent,seed}) {
    m.beam([0,.802,0],[0,1.041,0],.218,.42,accent,12,honey)
    m.beam([0,1.041,0],[0,1.032,0],.42,.001,dark,12)
    foliage(m,0,1.024,0,.766,true,seed)
    vase(m,-.831,.78,-.236,.51,mint)
    vase(m,.83,.78,.117,.4,cream)
  },
  porcelain(m,{seed}) {
    for (let j=0;j<3;j++) {
      const h=[.65,.856,.51][j]
      vase(m,(j-1)*.69,.8,Math.cos(3*j)*.16,h,glaze[(j+seed)%glaze.length])
    }
    for (let i=0;i<3;i++) {
      const y=.805+i*.065
      m.beam([.235,y,.41],[.235,y+.103,.41],.068,.154,cream,10,mint)
      m.beam([.235,y+.103,.41],[.235,y+.074,.41],.154,0,jade,10)
    }
  },
  textiles(m,{accent}) {
    for(let i=0;i<4;i++) {
      m.box(-.54,.854+i*.118,-.034,.88,.117,.786,bolts[i])
      m.panel(-.54,.817+i*.118,.365,.866,.028,gold)
    }
    m.panel(.47,.258,.694,.792,.556,accent)
    m.panel(.47,.332,.702,.792,.04,gold)
    sunSeal(m,.47,.581,.704,.153,cream)
    for(let i=0;i<3;i++) spool(m,.215+i*.34,.805,-.355,bolts[i+3])
  },
  tea(m,{seed}) {
    teaSet(m,.21,.802,.08)
    if (seed%3) books(m,-.736,.78,-.23,2,3)
    else candles(m,-.813,.79,-.14)
  },
}

export function worktable(plan: Layout,x: number,z: number,yaw: number) {
  const style=plan.room.door.decor ?? 'tea'
  const height = { garden:1.92, porcelain:1.67, ink:1.61, strings:1.36, tea:1.36, textiles:1.28 }
  plan.place(x,z,2.33,1.35,height[style],m=>{
    table(m,2.33,1.35,.78)
    m.box(style==='textiles' ? .47 : 0,.789,0,style==='textiles' ? .79 : 1.07,.019,1.352,plan.accent)
    assemble[style](m,plan)
  },yaw)
}

export function display(plan: Layout,x: number,z: number,w: number,h: number,yaw: number) {
  const style=plan.room.door.decor ?? 'tea'
  plan.place(x,z,w,1,h,m=>{
    if (style==='tea' || style==='ink') return bookcase(m,w,h,plan.seed)
    if (style==='strings') {
      landscape(m,0,.195,-.23,w-.2,h-.26,plan.seed)
      for (const s of [-1,1]) {
        const u=s*(w/2-.245)
        m.box(u,h/2,0,.104,h,.122,wood)
        m.box(u,.062,0,.364,.124,.91,dark)
        m.box(u,h-.057,0,.196,.114,.196,gold)
      }
      m.box(0,h-.19,0,w,.077,.08,honey)
      for(let i=-4;i<=4;i++){
        const u=w*i*.08,y=.69+Math.abs(i)*.21
        m.beam([u,h-.219,0],[u,h-.43,0],.013,.013,red)
        m.beam([u,h-.43,0],[u,y,0],.044,.061,gold,8,honey)
        m.beam([u,y+.11,0],[u,y+.14,0],.064,.064,jade)
      }
      return
    }
    for (const s of [-1,1]) m.box(s*(w/2-.066),h/2,0,.13,h,.79,wood)
    for (let row=0;row<=3;row++) {
      const y=.123+row*(h-.191)/3
      m.box(0,y,0,w,.097,.935,dark)
      m.panel(0,y-.01,.469,w,.023,honey)
      if (row===3) break
      for (let j=-1;j<=1;j++) {
        const u=j*w*.286, base=y+.049, n=(plan.seed+row*3+j+1)
        if (style==='textiles') {
          m.beam([u,base+.236,-.3],[u,base+.236,.373],.208,.208,bolts[n%bolts.length],10)
          m.beam([u,base+.236,.373],[u,base+.236,.38],.208,.049,cream,10,honey)
          m.beam([u,base+.236,.38],[u,base+.236,.427],.049,.042,dark,7)
        } else if (style==='garden') {
          vase(m,u,base,0,.324,glaze[n%glaze.length])
          foliage(m,u,base+.263,0,.34,!!(n%3),n)
        } else vase(m,u,base,0,.436+.077*(n%4),glaze[n%glaze.length])
      }
    }
  },yaw)
}
