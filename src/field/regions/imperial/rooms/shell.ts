import type { Masonry, Point } from '../../../village/geometry'
import { dice } from '../../../village/paint'
import { lantern, sunSeal } from '../../palace'
import { cream, dark, gold, honey, jade, type Layout, mint, red, wood } from './layout'

export function ring(m: Masonry, x: number,y: number,z: number,r: number,stroke: number,color: number,n=48) {
  const point = (i: number, d: number): Point => [x+d*Math.cos(i*2*Math.PI/n),y+d*Math.sin(i*2*Math.PI/n),z]
  for (let i=0;i<n;i++) m.quad(point(i,r-stroke),point(i+1,r-stroke),point(i+1,r),point(i,r),color)
}

// Painted mountains and a setting sun on individual silk panels. Bands
// share edges and gradually lose contrast into the mist.
export function landscape(m: Masonry, x: number,y: number,z: number,w: number,h: number,seed=27) {
  const rand = dice(seed)
  m.panel(x,y,z,w,h,0xffd89f,undefined,0xffedba)
  const pos = (u: number,v: number,layer: number): Point => [x+w*(u-.5),y+h*v,z+layer*.002]
  const cx = x+w*(rand()*.32-.16)
  ring(m,cx,y+.72*h,z+.003,Math.min(h*.18,w*.16),Math.min(h*.18,w*.16),0xde5838,28)
  for (let band=0;band<4;band++) {
    const row = Array.from({length: 19},(_,i) => {
      const u = i/18, amplitude = Math.sin((1.5+band*.26)*Math.PI*u+band*1.1)
      return .56-band*.119+.126*amplitude+rand()*.137
    })
    for (let i=1;i<row.length;i++) {
      const at = (n: number,base=false) => pos(n/18,base ? 0 : row[n],band+3)
      m.quad(at(i-1,true),at(i,true),at(i),at(i-1),band<3 ? cream : 0x436c66,undefined,
        [0xd6986a,0x928b79,0x537578,0x214256][band])
    }
  }
  for (let k=0;k<4;k++) {
    const u = .18+rand()*.64, v = .75+rand()*.2
    for (const side of [-1,1]) {
      m.quad(pos(u,v,9),pos(u+side*.026,v+.033,9),pos(u+side*.047,v+.039,9),pos(u+side*.026,v+.016,9),dark)
    }
  }
  for (const s of [-1,1]) {
    m.box(x+s*w/2,y+h/2,z+.016,.051,h+.08,.045,wood)
    m.box(x,y+(s>0 ? h : 0),z+.03,w+.19,.084,.085,honey)
  }
  m.panel(x+w*.39,y+.12*h,z+.023,w*.085,h*.092,red)
  sunSeal(m,x+w*.39,y+.166*h,z+.028,Math.min(w*.035,h*.04),cream)
}

function windowBay(m: Masonry, x: number,y: number,z: number,w: number,h: number,imperial: boolean) {
  m.panel(x,y,z,w,h,dark)
  m.panel(x,y+.09,z+.014,w-.17,h-.18,0xffbc6e,undefined,0xffefc1)
  m.glow(x,y+h*.56,z+.1,Math.min(2.92,w*1.4),0xff9d44)
  const n = Math.ceil(w/.44)
  for (let i=1;i<n;i++) m.panel(x+w*(i/n-.5),y+.08,z+.024,.045,h-.16,wood)
  for (const t of [.14,.21,.71,.79,.87]) m.panel(x,y+h*t,z+.037,w,.049,wood)
  for (const s of [-1,1]) {
    m.box(x+s*w*.5,y+h/2,z+.062,.114,h+.17,.14,imperial ? red : wood)
    m.box(x,y+(s===1 ? h : 0),z+.107,w+.32,.114,.23,wood)
    m.panel(x,y+(s===1 ? h : 0),z+.227,w+.33,.033,imperial ? gold : honey)
  }
  if (w>1.6) {
    ring(m,x,y+h*.477,z+.073,w*.216,.049,wood,24)
    sunSeal(m,x,y+h*.477,z+.08,w*.185,wood)
  }
}

function doorLeaves(m: Masonry, plan: Layout) {
  const { imperial,accent } = plan, w = imperial ? 2.86 : 2.1, h = imperial ? 3.44 : 2.81
  m.panel(0,0,.078,w+.31,h+.29,dark)
  for (const s of [-1,1]) {
    m.panel(s*w/4,.03,.083,w*.49,h,imperial ? red : wood,undefined,dark)
    m.panel(s*(w/2-.19),.25,.112,.052,h-.52,gold)
    m.box(s*(w/2+.08),h*.51,.13,.18,h+.17,.22,wood)
    for (const y of [.22,h-.26]) {
      m.panel(s*w/4,y,.11,w*.446,.05,gold)
      for (let i=0;i<4;i++) m.panel(s*(.16+i*(w-.71)/7),y+(y<1 ? .18 : -.18),.125,.085,.085,gold)
    }
  }
  m.box(0,h+.12,.18,w+.73,.26,.38,accent)
  m.panel(0,h,.38,w+.64,.055,gold)
  sunSeal(m,0,h*.49,.138,.65)
  ring(m,0,h*.49,.139,.68,.033,gold)
  for (const s of [-1,1]) lantern(m,s*(w/2+.49),h-.27,.33,.226)
}

export function enclose(plan: Layout) {
  const { room: { halfX:w,halfZ:d,ceiling:h },imperial,accent } = plan
  const panel = imperial ? 0x983238 : 0xd29468
  const eave = imperial ? jade : wood
  const bayCount = Math.max(3,Math.floor(d*.58))
  for (let i=0;i<4;i++) {
    const span = i%2 ? d : w, yaw = -i*Math.PI/2
    const x = [0,w+.17,0,-w-.17][i], z = [-d-.17,0,d+.17,0][i]
    // Fix the shell to the foundation, including the wall beside the stairs.
    plan.place(x,z,2*span+.67,.34,h+.33,m => {
      const face = .171
      m.panel(0,-.08,face,2*span+.06,h+.24,panel,undefined,imperial ? 0x431a38 : 0xf9d698)
      m.box(0,.47,face+.01,2*span,.94,.065,wood)
      for (const y of [.13,.89,h-.86]) {
        m.box(0,y,face+.08,2*span,.21,.114,eave)
        m.panel(0,y+.06,face+.139,2*span,.034,imperial ? gold : honey)
      }
      const n = i%2 ? bayCount : Math.ceil(span/1.61)
      for (let j=0;j<n;j++) {
        const width = 2*span/n, u = (j+.5)*width-span
        m.panel(u,.33,face+.054,width-.29,.37,imperial ? red : 0x984336)
        m.box(u-width/2,h/2,face+.048,.17,h,.2,imperial ? red : wood)
        if (i===2 && Math.abs(u)<2.58) continue
        if (i%2 && (j>0 && j<n-1 || imperial)) {
          const height = Math.min(h-2.28,imperial ? 3.56 : 2.34)
          windowBay(m,u,1.12,face+.13,width*.76,height,imperial)
          if (imperial && h>6.6) {
            m.panel(u,h-1.74,face+.109,width-.28,.68,accent)
            sunSeal(m,u,h-1.39,face+.12,.27)
          }
        }
      }
      m.box(0,h-.3,face+.13,2*span,.71,.42,eave)
      m.panel(0,h-.48,face+.35,2*span,.09,accent)
      if (i===2) {
        m.frame(0,0,d-.16,Math.PI)
        doorLeaves(m,plan)
      }
    },yaw,0)
    plan.overhangs.push({ x,z,yaw,halfX:span+.33,halfZ:.401,base:1.01,height:h })
  }
  // The exit lintel, lanterns and sign project farther than the wall trim.
  plan.overhangs.push({x:0,z:d-.36,halfX:imperial ? 2.25 : 1.86,halfZ:.38,
    base:imperial ? 2.79 : 2.14,height:imperial ? 4.13 : 3.41})
  for (const s of [-1,1]) {
    plan.overhangs.push({x:s*(w-.82),z:0,halfX:.89,halfZ:d,base:h-1.68,height:h})
  }
  // All ceiling beams participate in camera clearance but not locomotion.
  plan.overhangs.push({x:0,z:0,halfX:w,halfZ:d,base:h-.48,height:h+.67})
  plan.detail(0,0,m => {
    m.box(0,h+.09,0,2*w+.6,.18,2*d+.6,imperial ? 0x272c44 : 0x643131)
    for (let i=0;i<=bayCount;i++) {
      const v = d*(2*i/bayCount-1)
      m.box(0,h-.19,v,2*w,.38,.29,eave)
      m.box(0,h-.37,v,2*w,.044,.33,imperial ? mint : honey)
      if (i===0 || i===bayCount) continue
      for (const s of [-1,1]) {
        const x = s*(w-.33)
        m.box(x,h-.53,v,.97,.32,.61,imperial ? red : wood)
        m.beam([s*(w-.1),h-1.6,v],[s*(w-1.71),h-.28,v],.16,.11,eave,6)
      }
    }
    for (let j=-2;j<=2;j++) {
      m.box(j*w/2.5,h-.089,0,.16,.18,2*d,imperial ? red : wood)
    }
  },0,0)
}

export function pendant(plan: Layout,x: number,y: number,z: number,r: number) {
  const ceiling=plan.room.ceiling
  // Give the lens room beside the glowing shade as well as the tiny tassel.
  // The traveller can still pass underneath.
  plan.overhangs.push({x,z,halfX:r+.27,halfZ:r+.27,base:y-2.36*r,height:y+1.66*r})
  plan.detail(x,z,m => {
    m.beam([0,y+r,0],[0,ceiling,0],.027,.027,dark,5)
    lantern(m,0,y,0,r)
    m.glow(0,y,0,r*4.35,0xffab45,r*6.9)
  },0,0)
}
