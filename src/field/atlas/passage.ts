import {soilOffset,type WorldFrame} from '../../contracts'
import {rotate,X,Z} from '../../contracts/edge'
import {CHARACTER_RADIUS} from '../../world/field'
import {occupied,panelTerrain,type Terrain,type Traveller,type WalkInput} from '../motion'
import {crossing,regionEdge,type RegionId} from './routes'
import {joins,type Join} from './joins'

// Waystones retain their ordinary road arrival. Away from them it takes
// a deliberate step into the shared verge. Recoil alone never changes maps.
export function walkingOut(id:RegionId,p:{x:number;z:number},input:WalkInput,yaw:number){
  if(Math.max(Math.abs(p.x),Math.abs(p.z))<regionEdge(id)-.04)return
  const c=Math.cos(yaw),s=Math.sin(yaw)
  const u=input.right*c-input.forward*s,w=-input.right*s-input.forward*c
  for(const e of joins(id)){
    if(e.distance(p.x,p.z)>e.radius-regionEdge(id)+.04||u*X[e.from]+w*Z[e.from]<.33)continue
    const q=e.there(p.x,p.z,e.peer-regionEdge(e.id))
    if(Math.max(Math.abs(q.x),Math.abs(q.z))>regionEdge(e.id)||crossing(e.id,q,3.05))continue
    return e
  }
}

// Resolve the actual landing against the receiving terrain and debris.
// Walk along the edge of a blocker, never through it to the far side.
export function arriveAcross(e:Join,actor:Traveller,base:Terrain,frame:WorldFrame){
  const earth=frame.outdoors?.earth
  const area=panelTerrain(earth?.movedKg?{...base,height:(x,z)=>base.height(x,z)+soilOffset(earth,x,z)}:base,
    frame.panels??[],frame.outdoors?.members)
  const p=e.there(actor.position.x,actor.position.z,e.peer-area.edge+.28)
  for(const t of [0,.45,-.45,.9,-.9,1.35,-1.35,1.8,-1.8,2.25,-2.25]){
    const x=p.x-Z[e.to]*t,z=p.z+X[e.to]*t
    if(Math.max(Math.abs(x),Math.abs(z))>=area.edge||crossing(e.id,{x,z},2.9)||
      occupied(x,z,CHARACTER_RADIUS+.045,area))continue
    const y=area.height(x,z)
    if(frame.bodies.some(b=>b.role!=='summoned'&&b.position.y+b.size>y&&b.position.y-b.size<y+1.78&&
       Math.hypot(b.position.x-x,b.position.z-z)<CHARACTER_RADIUS+b.size+.04))continue
    return {x,z,y,yaw:actor.yaw+e.yaw}
  }
}

export function continueWalk(e:Join,before:Traveller,after:Traveller){
  const [u,w]=rotate(before.moveX,before.moveZ,e.from,e.to)
  after.moveX=u
  after.moveZ=w
  after.speed=before.speed
  if(before.drift){
    const d=before.drift,[x,z]=rotate(d.x,d.z,e.from,e.to),[gaitX,gaitZ]=rotate(d.gaitX,d.gaitZ,e.from,e.to)
    after.drift={x,z,y:d.y,gaitX,gaitZ}
  }
}
