import type { RegionId } from '../atlas/routes'

// Rectangles are only the numerical domains. The visible shoreline is the
// intersection of the current free surface with the same half-metre
// triangulated bed that the traveller and Rapier walk on.
export const waters={
  snow:  {x:0,z:-2.8,dx:.25,nx:40,nz:20,depthM:.158,rimM:.205},
  meadow:{x:4.85,z:.68,dx:.26,nx:28,nz:16,depthM:.111,rimM:.171},
  desert:{x:-9,z:-9,dx:.375,nx:32,nz:25,depthM:.117,rimM:.185},
}
export const fonts=[
  {x:-6.82,z:-4.93,yaw:0},{x:6.82,z:-4.93,yaw:0},
  {x:5.61,z:12.54,yaw:-2.87},{x:-14.52,z:-19.59,yaw:1.04},
]
export const farmWell={x:10.5,z:15,yaw:-2.67,r:.96,inner:.79,rim:1.03}
// The well curb and two roof supports stay open in the centre. The
// traveller, ray test, physics colliders and masonry share these poses.
export const wellStones=Array.from({length:12},(_,i)=>{
  const yaw=farmWell.yaw+i*Math.PI/6
  return {yaw,x:farmWell.x+Math.sin(yaw)*farmWell.r,z:farmWell.z+Math.cos(yaw)*farmWell.r,
    halfX:.285,halfZ:.18,height:farmWell.rim}
})
export const wellPosts=[-1,1].map(s=>({
  x:farmWell.x+s*Math.cos(farmWell.yaw),z:farmWell.z-s*Math.sin(farmWell.yaw),
  yaw:farmWell.yaw,halfX:.095,halfZ:.095,height:3.04,
}))
export function oasisRadius(a:number) {
  return .93+.06*Math.cos(3*a)+.04*Math.sin(7*a)
}

function ease(x:number) {
  const t=Math.max(0,Math.min(1,x))
  return t*t*(3-2*t)
}
export function shoreHeight(id:RegionId,x:number,z:number) {
  if(id!=='meadow' && id!=='desert' && id!=='snow') return 0
  const b=waters[id],u=x-b.x,v=z-b.z
  const edge=Math.max(Math.abs(u)-b.nx*b.dx/2,Math.abs(v)-b.nz*b.dx/2)
  if(edge>=1.12) return 0
  let distance:number
  if(id==='desert') {
    const a=Math.atan2(u/5,v/3.6)
    distance=Math.hypot(u/5,v/3.6)/oasisRadius(a)
  }else if(id==='snow') {
    const bend=.29*Math.sin(u*1.83)+.13*Math.sin(u*3.07+.31)
    distance=Math.hypot((u/4.13)**2,(v-bend)/(1.39+.12*Math.sin(2*u)))
  }else {
    distance=Math.hypot(u/2.81,(v-.28*Math.sin(u*2.16))/(1.17+.18*Math.cos(u*3.16)))
  }
  return b.rimM*ease((distance-.62)/.51)*(1-ease((edge-.16)/.96))
}
