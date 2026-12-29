import {vec3,type SceneBody,type WorldFrame} from '../contracts'

// The cargo rests on the projecting end of the sheet. Its underside is
// flush with the freeboard, so spawning it never applies a drop impact.
const size=.158, thickness=.012
export const shelf={channel:2,column:9,row:7,thickness}
export const parcel={
  role:'test',shape:'Cube',packing:'slats',size,massKg:1.8,
  position:vec3(.17,.131+.083*thickness+size,1.04),
} as const
export const landing={x:1.855,z:1.34,halfX:.054,halfZ:.26,height:.34,furnishing:true}
export const lamp=vec3(landing.x,.65,landing.z)
export const windlass=vec3(landing.x-.052,.356,landing.z+.156)
export const berthRadius=.91
export const parcelBody=(b:SceneBody)=>b.role==='test' && b.packing==='slats' && b.size===size && !b.fragment

// A reversible, local response. Read the real crate, sheet and water at its
// current position, including after leaving the village. No quest state,
// assumed sequence of spells, applied forces or scripted motion.
export function millRun(frame:WorldFrame) {
  const basin=frame.basins?.[shelf.channel]
  const box=basin && frame.bodies.find(parcelBody)
  if(!basin || !box) return
  const {x,y,z}=box.position
  const col=Math.floor((x-basin.center.x)/basin.dx+basin.nx/2)
  const row=Math.floor((z-basin.center.z)/basin.dx+basin.nz/2)
  const cell=col>=0 && col<basin.nx && row>=0 && row<basin.nz ? row*basin.nx+col : -1
  const water=basin.cells[cell]
  const afloat=!!water && water.kg>0 && Math.abs(y-size-water.level)<.112
  const frozen=afloat && !water.broken && !water.flooded && water.iceM>=.001 &&
    Math.abs(y-size-water.level-.083*water.iceM)<.017
  const rime=frozen?Math.min(1,water.iceM/thickness):0
  const distance=Math.hypot(x-landing.x,z-landing.z)
  const arrived=afloat && distance<berthRadius && !box.burning
  // The hauling line is paid out across the open channel. A loose float
  // on the street, or a burning one, can still be handled with the wand.
  const tethered=!!water && water.kg>0 && !box.burning && distance<3.72 && Math.abs(y-size-water.level)<.82
  const linked=afloat && tethered
  return {box,cell,rime,arrived,afloat,linked,tethered,distance,level:water?.level??0}
}
