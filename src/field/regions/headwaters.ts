import type { Masonry } from '../village/geometry'
import { member } from './living'

// A surveyed impoundment and an old dry stream bed. Coordinates and
// initial water level only. There is no downstream target or breach hook.
export const tarn={x0:-15,x1:-7,z0:4,z1:12,levelM:2.32,temperatureC:8}
const invert=.92
export const weir=Array.from({length:4},(_,i)=>member('weir'+i,'masonry',
  {x:tarn.x0+1+2*i,z:tarn.z1,halfX:1,halfZ:.39,height:1.96,yaw:0},invert))

const smooth=(a:number,b:number,x:number)=>{
  const k=Math.min(1,Math.max(0,(x-a)/(b-a)))
  return k*k*(3-2*k)
}

export function headwaterHeight(x:number,z:number,y:number){
  if(x<=-20||x>=-3||z<=.5||z>=26)return y
  const d=Math.abs(x+11)
  const blend=smooth(.5,3.5,z)*(1-smooth(4.5,8,d))*(1-smooth(23.5,26,z))
    *(1-smooth(-5,-3,x))
  const ridge=Math.max(smooth(3.5,4.5,d),1-smooth(3.5,4.5,z))
  const pool=invert+ridge*(1.84+.11*Math.sin(.97*z-.56*x))
  const bend=.48*Math.sin(.45*(z-14))
  const bank=smooth(1.28,3.65,Math.abs(x+11-bend))
  const thalweg=invert-.075*Math.min(11,Math.max(0,z-tarn.z1))
  const stream=thalweg+bank*(.67+.1*Math.sin(.4*z+x))
  const height=pool+(stream-pool)*smooth(12,15,z)
  return y+blend*(height-y)
}

// Segment profiles, course joints and the timber hoardings all share
// the pose of the block that carries them.
export function buildWeir(m:Masonry){
  for(const [i,p] of weir.entries()){
    m.frame(p.center.x,invert,p.center.z)
    m.bind(p.key)
    m.box(0,.93,0,1.999,1.86,.71,0x445463)
    for(let row=0;row<5;row++){
      const widths=row%2?[.47,1.02,.47]:[.96,1.01]
      let start=-.985
      for(const w of widths){
        m.box(start+w/2,.191+.36*row,.01,w-.018,.338,.749,
          [0x77828a,0x837e7b,0xa39b89,0x757880][(i+row+widths.length)%4])
        start+=w
      }
    }
    for(const x of [-.79,.79]){
      m.box(x,1.07,.431,.166,1.73,.175,0x684339)
      for(const y of [.49,1.36,1.81]){
        m.box(x,y,.446,.179,.118,.196,0x4a4243)
        m.box(x,y,.552,.052,.055,.042,0xffc772)
      }
    }
    m.box(0,1.86,0,1.99,.2,.96,0x535b69)
    m.box(0,1.51,.51,1.74,.15,.144,0x9a5134)
    m.box(0,.35,.51,1.8,.13,.144,0x634437)
    m.beam([-.8,.48,.52],[.8,1.44,.52],.09,.09,0x7e4d33,4,0xb07141)
  }
  m.bind()
  m.frame()
}
