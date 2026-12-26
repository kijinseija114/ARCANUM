import type {BasinFrame} from '../contracts'
import {Masonry, tint, type Point} from './village/geometry'
import {dice, tau} from './village/paint'

// A small undershot wheel on the wide, raised mill races. The same mount
// defines the visible axle and the disc available to a pointing gesture.
export function millSeat(b:BasinFrame) {
  if(b.bank!=='stone' || !b.pipe || b.center.y<=0 || b.nx*b.dx<.9 || b.rimM<.3) return
  const r=Math.min(.81,.53+b.nx*b.dx*.123)
  return {x:b.center.x,y:b.center.y+b.rimM-.138+r,z:b.center.z-b.nz*b.dx*.5+.175,r}
}
export type MillSeat=NonNullable<ReturnType<typeof millSeat>>

// A geared flow indicator on the supply line. Only water actually metered
// through the pipe turns it, including coast-down after closing the valve.
export function millAngle(b:BasinFrame,r:number) {
  if(!b.pipe?.diameterM) return 0
  const area=Math.PI*(b.pipe.diameterM*.5)**2
  return b.pipe.drainedKg/(1000*area*r*3.6)
}

const oak=0x703b35,bark=0x442435,honey=0xd08247,brass=0xe5a756,light=0xffdb87
export function paddles({r}:MillSeat) {
  const m=new Masonry(),n=14
  const at=(a:number,k:number,z:number):Point=>[Math.sin(a)*k*r,Math.cos(a)*k*r,z]
  for(const s of [-1,1]) for(let i=0;i<n;i++) {
    const a=tau*i/n,b=tau*(i+1)/n,d=s*.097
    m.beam(at(a,.12,d),at(a,.832,d),.019,.029,i%2?oak:honey,5,oak)
    m.beam(at(a,.79,d),at(b,.79,d),.046,.046,oak,7,honey)
    m.beam(at(a,.87,d),at(b,.87,d),.014,.014,brass,5,light)
    m.beam(at(a,.79,d),at(a,.79,s*.151),.021,.016,brass,6,light)
    if(s===1) {
      const p=at(a,.967,-.12),q=at(a,.967,.12)
      m.quad(at(a+.085,.735,-.12),p,q,at(a+.085,.735,.12),bark,undefined,i%2?0xb56239:0xd89558)
      m.beam(p,q,.017,.017,0x623b36,5,honey)
    }
  }
  for(const [z,k,color] of [[.11,.157,bark],[.141,.132,brass],[.16,.097,oak],[.176,.064,0x49b59d]])
    m.beam([0,0,-z],[0,0,z],k,k,color,12,color)
  for(let i=0;i<4;i++) {
    const a=i*Math.PI/2
    m.beam(at(a,.019,.18),at(a,.132,.18),.029,.002,light,4)
  }
  return m
}

export function millHouse(m:Masonry,{x,y,z,r}:MillSeat) {
  m.frame(x,0,z)
  const arch=y+r+.112,w=r+.257
  for(const s of [-1,1]) {
    const u=s*(r+.12)
    m.box(u,y*.5,-.11,.144,y,.164,bark)
    m.box(u,arch*.5,-.116,.104,arch,.117,oak)
    m.box(u,.098,-.11,.264,.196,.265,0x54445a)
    for(const h of [.19,y-.13,arch-.19]) m.box(u,h,-.11,.153,.047,.175,brass)
    m.beam([u,y+.11,-.112],[s*.23,arch-.06,-.119],.064,.048,oak,6,honey)
    m.beam([u,.24,-.11],[u,y,-.11],.069,.062,bark,6,oak)
  }
  m.box(0,y,-.16,2*w-.1,.176,.107,bark)
  m.box(0,arch-.073,-.093,2*w,.143,.199,oak)
  m.box(0,arch-.032,.012,2*w,.018,.019,honey)
  // Tiles sit above the wheel, clear of the handwheel in front.
  const roof=(u:number,v:number):Point=>[u,arch+.17*Math.abs(u/w)**3-.28*Math.abs(v)+.143,v-.062]
  for(const s of [-1,1]) for(let i=0;i<16;i++) {
    const a=w*(i/8-1),b=w*((i+1)/8-1),end=.474*s
    const color=tint(i%2?0x28646b:0x1b5667,.82+.19*Math.sin(i*1.44))
    m.quad(roof(a,0),roof(a,end),roof(b,end),roof(b,0),color,undefined,0x589384)
    m.beam(roof(a,0),roof(a,end),.019,.023,0x356375,6,0x679287)
    m.beam(roof(a,end),roof(b,end),.033,.033,oak,6,honey)
    m.beam(roof(a,0),roof(b,0),.036,.036,bark,6,brass)
  }
  // A pair of warm paper lamps and trailing moss tie the mechanism
  // to the market stalls. All fittings stay in the same static batch.
  const rand=dice(433)
  for(const s of [-1,1]) {
    const u=s*(w-.13),h=arch-.045
    m.beam([u,h+.093,.316],[u,h-.143,.316],.012,.012,brass)
    for(const k of [0,-.21]) m.beam([u,h-.114+k,.316],[u,h-.146+k,.316],.069,.079,bark,8,honey)
    m.beam([u,h-.14,.316],[u,h-.23,.316],.072,.112,0xe46530,8,light)
    m.beam([u,h-.23,.316],[u,h-.33,.316],.112,.069,light,8,0xff7f38)
    m.beam([u,h-.36,.316],[u,h-.488,.316],.012,.026,0xd74b32,6)
    for(let i=0;i<4;i++){
      const d=s*(r+.116+rand()*.106)
      for(let j=0;j<4+i*2;j++) {
        const a=d+.04*Math.sin(.96*j+i),b=h-.06*j-.07*i
        m.beam([a,b,.007],[a+s*(rand()-.65)*.16,b-.123,.082],.041,.004,0x244347,5,j%2?0x78ab66:0x538356)
      }
    }
  }
  m.frame()
}
