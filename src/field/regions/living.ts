import { vec3, type Member, type MemberSpec } from '../../contracts'
import type { Obstacle } from '../village/map'

export const living=(o:Obstacle):Obstacle=>({...o,living:true})
export function member(key:string,kind:Member,site:Obstacle,ground=0):MemberSpec{
  return {key,kind,center:vec3(site.x,ground+site.height*.5,site.z),
    half:vec3(site.halfX,site.height*.5,site.halfZ),yaw:site.yaw??0}
}
export function tree(key:string,x:number,z:number,h:number,base:number,r=.26,width=.245,fork=.405){
  const bottom=h*fork
  return [
    member(key,'trunk',{x,z,halfX:r,halfZ:r,height:bottom},base),
    member(key+'-leaves','crown',{x,z,halfX:h*width,halfZ:h*width,height:h-bottom},base+bottom)
  ]
}

// In planted streets the stone foot, woody stem and foliage have
// independent temperatures and supports. Heights are measured from paving.
export function planterTree(key:string,p:Obstacle,foot:number,fork:number,trunk:number,crown:number){
  return [
    member(key+'-bed','masonry',{...p,height:foot}),
    member(key,'trunk',{...p,halfX:trunk,halfZ:trunk,height:fork-foot},foot),
    member(key+'-leaves','crown',{...p,halfX:crown,halfZ:crown,height:p.height-fork},fork),
  ]
}

export function walls(key:string,site:Obstacle,w:number,d:number,eave:number,ground=0){
  const members:MemberSpec[]=[]
  const yaw=site.yaw??0
  for(let face=0;face<4;face++){
    const angle=yaw+face*Math.PI/2
    const halfX=face%2?d-.122:w+.1,b=face%2?w:d
    const x=site.x+Math.sin(angle)*b,z=site.z+Math.cos(angle)*b
    members.push(member(key+'-'+face,'wall',{x,z,yaw:angle,halfX,halfZ:.109,height:eave},ground))
  }
  members.push(member(key+'-roof','roof',{...site,halfX:w+.42,halfZ:d+.48,height:site.height-eave},ground+eave))
  return members
}
