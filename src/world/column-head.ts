// One square metre, kg and metres. Divide potential energy by g.
// Lifting a raft replaces part of the column with a solid. A suspended
// grain shares the liquid centroid, not the middle of the raised surface
// and bed (which would include wood). If the interpolated waterline
// crosses a dry shoulder, keep that centroid within the displaced depth.
const rho=1000

export function exclusion(bed:number,depth:number,moment:number){
  return rho*(depth*(bed+.5*depth)-moment)
}

export function grainRise(mass:number,depth:number,offset:number){
  return mass>0?Math.min(depth,Math.max(0,depth+offset/mass)):0
}

// Work of excluding a submerged volume at its true vertical centroid.
// This is both a field inventory and the water part of a crossing hull.
export function displacedWork(bed:number,mass:number,grains:number,depth:number,moment:number){
  if(!mass||!depth)return 0
  const offset=exclusion(bed,depth,moment)
  return 9.81*(depth*mass+offset+grains*grainRise(mass,depth,offset))
}

// Exact finite increase of the column potential per kg of incoming
// water. Negative q withdraws a well-mixed slice. Use a divided
// difference near q=0 so the pressure/fluid work test remains stable.
export function liftHead(bed:number,mass:number,grains:number,q:number,ratio:number,depth=0,offset=0){
  const end=mass+q
  const head=(1+ratio)*(bed+.5*end/rho)+.5*(mass+grains)/rho+depth
  if(!depth||(!ratio&&!grains))return head
  const c=Math.min(0,offset)
  if(!c)return head+ratio*depth
  const old=mass*depth+c,next=end*depth+c
  if(old<=0&&next<=0)return head
  if(old>0&&next>0)return head+ratio*depth+c*(ratio-grains/mass)/end
  if(q===0)return head
  return head+((next>0?(grains+q*ratio)*next/end:0)-(old>0?grains*old/mass:0))/q
}
