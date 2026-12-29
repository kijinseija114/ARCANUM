import {vec3,type Vec3} from '../contracts/values'
import {streetAperture as opening,type StreetFace} from '../contracts/world'
import type {Fronts,Shutter} from '../world/facade'
import {localPoint,type Door} from './regions/doors'

type Resolve=(door:Door,side:number,wake:boolean)=>Shutter|undefined

// Exterior picking follows the actual trim and window widths. The room
// remains the sole owner of each hinge, obstruction and broken frame.
// Looking at a closed house must not allocate a second physics world.
export function streetWindows(doors:readonly Door[],ground:(x:number,z:number)=>number,resolve:Resolve):Fronts {
  const links:{face:StreetFace;shutter:Shutter;current:()=>Shutter|undefined;c:number;s:number}[]=[]
  for(const door of doors){
    if(!door.windows)continue
    const base=ground(door.x,door.z)
    for(const side of [0,-1,1]){
      const pane=side?door.windows[side<0?0:1]:undefined
      const u=pane?.u??0,at=localPoint(door,u,.143),port=localPoint(door,u,opening.out)
      const section=pane?opening.window:opening.door
      const face:StreetFace={
        center:vec3(at.x,base+section.y,at.z),
        half:vec3(pane?.half??opening.door.halfX,section.halfY,.035),
        yaw:door.yaw,part:pane?'window':'door',open:false,broken:false,
        port:vec3(port.x,base+section.y,port.z),
      }
      const current=()=>resolve(door,side,false)
      const shutter:Shutter={
        part:face.part,port:face.port,
        get open(){return current()?.open??false},
        get broken(){return current()?.broken??false},
        get smoke(){return current()?.smoke},
        canMove:()=>current()?.canMove()??true,
        swing(open){if(open!==this.open)resolve(door,side,true)?.swing(open)},
        strike(q){resolve(door,side,true)?.strike(q)},
      }
      links.push({face,shutter,current,c:Math.cos(door.yaw),s:Math.sin(door.yaw)})
    }
  }
  let view=links.map(link=>link.face)
  return {
    snapshot(){
      let changes:StreetFace[]|undefined
      for(let i=0;i<links.length;i++){
        const leaf=links[i].current()
        const open=leaf?.open??false,broken=leaf?.broken??false
        const smoke=open||broken?leaf?.smoke:undefined
        if(open===view[i].open&&broken===view[i].broken&&smoke===view[i].smoke)continue
        changes??=view.slice()
        changes[i]={...view[i],open,broken,smoke}
      }
      if(changes)view=changes
      return view
    },
    at(p:Vec3){
      for(const {face:{center:a,half:h},c,s,shutter} of links){
        const x=p.x-a.x,z=p.z-a.z
        if(Math.abs(p.y-a.y)<=h.y+.012&&Math.abs(x*c-z*s)<=h.x+.012&&Math.abs(x*s+z*c)<=h.z+.012)return shutter
      }
    },
  }
}
