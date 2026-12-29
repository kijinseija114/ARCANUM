import { type Masonry, type Point } from '../../village/geometry'
import type { Obstacle } from '../../village/map'
import { lantern, sunSeal } from '../palace'
import type { RegionModel } from '../types'
import { living,member } from '../living'

type Wares = 'fruit' | 'pottery' | 'fabric'
interface Stall extends Obstacle { yaw: number; wares: Wares; cloth: number }
const stall = (x: number,z: number,yaw: number,wares: Wares,cloth: number): Stall =>
  ({ x,z,yaw,wares,cloth,halfX: 1.66,halfZ: .75,height: 3.31 })
const shops = [
  // Copper Market is a small square inside the western residential block.
  stall(-28.23,12.21,.08,'fruit',0xc93939),
  stall(-30.21,15.31,Math.PI/2,'fabric',0x405592),
  stall(-25.72,15.13,-Math.PI/2,'pottery',0x318775),
  // Parallel rows become the lantern market on the way to the south gate.
  stall(-5.61,21.4,Math.PI/2,'fabric',0xb24469),
  stall(-5.61,30.76,Math.PI/2,'fruit',0x397d6d),
  stall(5.61,23,-Math.PI/2,'pottery',0x5c5598),
  stall(5.61,32.13,-Math.PI/2,'fabric',0xd4472e),
  // Leave the towpath open behind both awnings.
  stall(24.61,6.72,-Math.PI/2,'fruit',0x408179),
  stall(24.68,21.6,-Math.PI/2,'pottery',0xb14448),
]
const red = 0xc44c31, dark = 0x482435, gold = 0xffc667, plank = 0xa45940

function goods(m: Masonry, kind: Wares) {
  const fruit = [0xe74532,0xe59425,0x77a52f]
  const enamel = [0x337985,0xd1d9bd,0x346298]
  for (let i=0;i<3;i++) {
    const x = i*.91-.91
    m.box(x,1.01,.21,.88,.14,.75,plank)
    m.box(x,1.08,.22,.84,.043,.67,dark)
    if (kind === 'fruit') {
      for (let j=0;j<11;j++) {
        const u = x+.24*((j%3)-1)+.029*Math.sin(j), v = .21+.21*((Math.floor(j/3)%3)-1)
        const h = j<9 ? 1.12 : 1.28
        m.beam([u,h-.047,v],[u,h+.065,v],.08,.128,fruit[i],6)
        m.beam([u,h+.065,v],[u,h+.154,v],.128,.055,fruit[i],6,0xffdc75)
      }
    } else if (kind === 'pottery') {
      for (const s of [-1,1]) {
        const u = x+s*.202, v = .18+s*.106
        const high = 1.44+.077*i+.09*s
        m.beam([u,1.096,v],[u,1.26,v],.12,.192,enamel[i],9,0xeef2c6)
        m.beam([u,1.26,v],[u,high,v],.192,.088,0xeef2c6,9,enamel[i])
        m.beam([u,high,v],[u,high+.07,v],.101,.117,enamel[i],9,gold)
      }
    } else {
      for (let j=0;j<4;j++) {
        const h = 1.15+j*.13, tint = [0xec8c56,0xac3359,0x367b8e,0x91905b][(i+j)%4]
        m.box(x,h,.15,.81-j*.044,.127,.6,tint)
        m.panel(x,h-.036,.459,.74,.022,gold)
      }
    }
    sunSeal(m,x,.59,.681,.206,gold)
  }
}

export const marketFrames=shops.flatMap((p,i)=>{
  const key='booth'+i
  return [
    member(key,'rail',{...p,height:1}),
    ...[-1,1].map(s=>member(key+'-'+s,'post',{
      x:p.x+s*1.49*Math.cos(p.yaw),z:p.z-s*1.49*Math.sin(p.yaw),yaw:p.yaw,
      halfX:.068,halfZ:.65,height:1.54},1)),
    member(key+'-top','awning',{...p,halfX:1.89,halfZ:1.03,height:.66},2.54),
  ]
})

function awning(m: Masonry, shop: Stall, i:number) {
  const key='booth'+i
  m.bind(key)
  const { cloth } = shop
  m.frame(shop.x,0,shop.z,shop.yaw)
  m.box(0,.52,0,3.26,.87,1.31,dark)
  m.box(0,.535,0,3.19,.67,1.34,cloth)
  m.box(0,.93,0,3.39,.145,1.49,plank)
  for (const s of [-1,1]) {
    m.bind(key+'-'+s)
    m.box(s*1.49,1.54,-.6,.13,3.08,.13,dark)
    m.box(s*1.49,1.26,.6,.105,2.52,.105,plank)
    m.beam([s*1.49,3.06,-.63],[s*1.49,2.58,.99],.053,.053,red,4)
    lantern(m,s*1.49,2.04,.77,.18)
  }
  m.bind(key+'-top')
  for (let j=0;j<9;j++) {
    const a = (j-4.5)*.4, b = a+.4, color = j%2 ? 0xffd38d : cloth
    m.quad([a,2.61,1.03],[b,2.61,1.03],[b,3.16,-.84],[a,3.16,-.84],color,undefined,dark)
    m.panel(a+.2,2.32,1.03,.4,.29,color,undefined,plank)
    m.quad([a,2.32,1.03],[a+.2,2.217,1.03],[b,2.32,1.03],[b,2.39,1.03],color)
    m.panel(a+.2,2.37,1.035,.39,.039,gold)
  }
  m.box(0,3.13,-.88,3.8,.14,.1,plank)
  m.box(0,2.61,1.03,3.77,.096,.09,gold)
  m.bind(key)
  goods(m,shop.wares)
  m.bind()
}

// Each cord is attached to the facing eaves and bows in the centre.
const strings = [
  [-14.8,7.3,5.82,4.65],[-14.7,15.28,5.48,3.94],[14.75,6.58,5.62,4.62],
  [14.7,22.7,5.4,3.74],[-31.58,7.74,5.72,4.12],[-31.54,22.63,5.36,3.88],
  [0,22.24,17.9,5.27],[0,31.24,17.68,5.14],
]
function festoon(m: Masonry, [x,z,width,h]: number[]) {
  m.frame(x,h,z)
  const n = Math.round(width/1.1)
  const knot = (i: number): Point => {
    const u = i/n
    return [(u-.5)*width, (u-.5)**2*width*.31-width*.078,Math.sin(u*Math.PI)*.18]
  }
  for (let i=1;i<=n;i++) {
    const p = knot(i)
    m.beam(knot(i-1),p,.017,.017,dark,3)
    if (i<n) lantern(m,p[0],p[1]-.24,p[2],i%2 ? .165 : .212)
  }
}

export const market: RegionModel = {
  obstacles: shops.map(living),
  overhangs: [
    ...shops.map(p => ({...p,halfX:1.9,halfZ:1.09,base:2.12,living:true})),
    ...strings.map(([x,z,width,h]) => ({x,z,halfX:width/2,halfZ:.39,base:h-width*.078-.58,height:h+.04})),
  ],
  build(m) {
    shops.forEach((plot,i)=>awning(m,plot,i))
    for (const placement of strings) festoon(m,placement)
    m.frame()
  },
}
