import {member} from '../regions/living'
import {plank,slate,stone} from './architecture'
import type {Masonry,Patch,Point} from './geometry'

// A raised drying rack with a loft and tiled roof. All end bearings meet
// the local soil directly. The four posts have independent contact patches.
const x=-10.77,z=-19.51,h=2.09
export const piles=[-1,1].flatMap(u=>[-1,1].map(v=>({
  x:x+.96*u,z:z+v*1.02,halfX:.315,halfZ:.315,height:h,yaw:0,living:true
})))
export const dryingHouse=[
  ...piles.map((p,i)=>member('granary-pile'+i,'post',p)),
  member('granary-deck','wall',{x,z,halfX:1.12,halfZ:1.41,height:.26},h),
  member('granary-loft','straw',{x,z,halfX:1.01,halfZ:1.32,height:.63},h+.26),
  member('granary-roof','roof',{x,z,halfX:1.3,halfZ:1.68,height:.86},h+.89),
]

export function buildDryingHouse(m:Masonry){
  const beam=0x874939,wood=0xbe7845,cane=0xe2b55e,stripe=0xe48e40
  const brass=0xe1aa61,iron=0x423942
  for(const [i,p] of piles.entries()){
    m.bind('granary-pile'+i)
    m.frame(p.x,0,p.z)
    m.box(0,.13,0,.63,.26,.63,0xb7acba,stone)
    m.box(0,.285,0,.595,.066,.595,0x635367)
    m.box(0,.34,0,.556,.048,.556,0xc1a899)
    // Turn the plank grain to run up each post. Intermediate rings are
    // also vertices for a water stain and bending near the foot.
    for(let k=0;k<4;k++){
      m.frame(p.x,0,p.z,k*Math.PI/2)
      const rings=[.36,.46,.62,.86,1.28,1.73,h]
      for(let j=1;j<rings.length;j++){
        const a=rings[j-1],b=rings[j]
        const patch:Patch=[plank[0]+(a-.36)*139,plank[1]+32*((k+i)%5),139*(b-a),62]
        m.quad([.255,a,.255],[.255,b,.255],[-.255,b,.255],[-.255,a,.255],
          0xd28b67,patch,0xba7556,true)
      }
      for(const y of [.427,1.74,1.99])for(const u of [-.184,.184]){
        m.beam([u,y,.28],[u,y,.304],.03,.022,brass,5)
      }
    }
    m.frame(p.x,0,p.z)
    for(const y of [.427,1.74,1.99])m.box(0,y,0,.573,.085,.573,iron)
    m.box(0,h-.03,0,.602,.06,.602,beam)
    m.beam([0,1.43,0],[0,h,(i%2?-.64:.64)],.084,.108,wood,4)
    m.beam([0,1.43,0],[i<2?.61:-.61,h,0],.084,.108,wood,4)
  }
  m.frame(x,0,z)
  m.bind('granary-deck')
  for(const s of [-1,1])m.box(s*.96,h+.08,0,.26,.16,2.86,beam)
  for(let i=0;i<12;i++)m.box(0,h+.21,-1.29+.235*i,2.28,.105,.227,i%2?0xe99b64:0xd9895e,plank)
  m.bind('granary-loft')
  m.box(0,h+.57,0,1.98,.6,2.55,0xb8753b,plank)
  for(const s of [-1,1]){
    for(let i=-4;i<=4;i++){
      const f=i%2?stripe:cane
      const dy=.036*Math.sin(17*i+3*s)
      m.box(s,h+.52+dy,.272*i,.086,.49,.222,f)
      m.box(.21*i,h+.52-dy,s*1.29,.185,.48,.085,f)
      m.box(s*1.042,h+.57+dy,.272*i,.017,.44,.024,0xffdc80)
      m.box(.21*i,h+.57-dy,s*1.333,.022,.44,.017,0xffdc80)
    }
    for(const t of [.29,.72,.86]){
      m.box(s*1.03,h+t,0,.103,.061,2.71,beam)
      m.box(0,h+t,s*1.32,2.15,.061,.092,wood)
    }
  }
  m.bind('granary-roof')
  const y=h+.85
  for(const s of [-1,1]){
    const at=(r:number,d:number):Point=>[s*1.29*r,y+.87*(1-r)**1.32+.08*d**4,d*1.68]
    for(let k=0;k<6;k++){
      const a=k/6,b=(k+1)/6
      for(let j=0;j<6;j++){
        const l=j/3-1,r=l+1/3
        const patch:Patch=[slate[0]+slate[2]*j/6,slate[1]+slate[3]*a,slate[2]/6,slate[3]/6]
        m.quad(at(b,l),at(b,r),at(a,r),at(a,l),s<0?0x6dc2bb:0x559ca7,patch)
      }
      for(const d of [-1,1]){
        m.beam(at(a,d),at(b,d),.064,.067,beam,5,wood)
        const tip=at(b,d)
        m.beam([tip[0],tip[1],tip[2]+.051*d],[tip[0],tip[1],tip[2]+.077*d],.029,.025,brass,6)
      }
    }
    m.box(s*1.26,y-.05,0,.139,.142,3.38,beam)
    m.box(0,y+.045,s*1.495,2.55,.135,.149,wood)
    m.box(0,y+.46,s*1.495,.107,.89,.131,beam)
    for(const u of [-1,1])m.beam([u*.82,y+.1,s*1.495],[0,y+.57,s*1.495],.045,.058,wood,4)
    m.beam([0,y+.9,s*1.54],[0,y+.962,s*1.78],.121,.094,0x365267,8)
    m.beam([0,y+.962,s*1.78],[0,y+.963,s*1.813],.077,.047,brass,8)
  }
  m.beam([0,y+.872,-1.63],[0,y+.872,1.63],.1,.1,0x264252,8)
  m.bind()
  m.frame()
}
