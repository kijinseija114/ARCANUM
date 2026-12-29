// All normal velocities point from the source toward the receiver.
// Weight follows the share of submerged hull in a hydraulic column.
export interface MovingMass {kg:number;speed:number;weight?:number}
export interface ContactVolume {i:number;volume:number}

export function boreImpact(up:MovingMass[],down:MovingMass[],hull:MovingMass,workJ:number){
  if(!up.length||!down.length||!(workJ>0)||
    up.some(p=>!(p.speed>0))||down.some(p=>!(p.speed<0)))return
  const all=[...up,...down,hull]
  if(all.some(p=>!(p.kg>0&&(p.weight??1)>0)))return
  const share=all.map(p=>p.weight??1)
  const change=new Float64Array(all.length)

  // Resolve the few touching columns together. A small patch takes a
  // smaller impulse. The common velocity is chosen so the net impulse
  // is exactly zero for EVERY trial, not just on reaching equilibrium.
  // In the limit all participants move together. Their bulk motion
  // cannot be spent on the gravitational cost of displacing water.
  function solve(t:number){
    let kg=0,momentum=0
    for(let i=0;i<all.length;i++){
      const b=change[i]=t*share[i]/(1-t+t*share[i])
      kg+=b*all[i].kg
      momentum+=b*all[i].kg*all[i].speed
    }
    const mean=momentum/kg
    let lift=0
    for(let i=0;i<all.length;i++){
      const relative=all[i].speed-mean,b=change[i]
      lift+=.5*all[i].kg*b*(2-b)*relative*relative
      change[i]=b*relative
    }
    return lift
  }
  const available=solve(1)
  if(!(workJ<=available))return
  if(share.every(w=>w===1)){
    const ratio=workJ/available
    solve(ratio/(1+Math.sqrt(1-ratio)))
  }else{
    let lo=0,hi=1
    for(let k=0;k<40;k++){
      const mid=.5*(lo+hi)
      if(solve(mid)<workJ)lo=mid
      else hi=mid
    }
    // At a grazing corner a very small weight makes this function
    // steep near 1. Take the affordable fraction of the upper impulse
    // analytically. Scaling it uniformly preserves momentum.
    const cost=solve(hi)
    let square=0
    for(let i=0;i<all.length;i++)square+=.5*all[i].kg*change[i]**2
    const linear=cost+square
    const factor=2*workJ/(linear+Math.sqrt(Math.max(0,linear*linear-4*square*workJ)))
    for(let i=0;i<change.length;i++)change[i]*=factor
  }
  const upstream=up.map((p,i)=>p.speed-change[i])
  const downstream=down.map((p,i)=>p.speed-change[i+up.length])
  const transferJ=up.reduce((q,p,i)=>q+.5*p.kg*change[i]*(p.speed+upstream[i]),0)
  return {upstream,downstream,hull:hull.speed-change[all.length-1],transferJ}
}
