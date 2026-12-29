import type { MemberSpec } from '../contracts/outdoors'

interface Site {x:number;z:number}
export interface Bearing extends Site {area:number;share:number}

// Horizontal intersection of the two actual, yawed faces. Each patch
// supplies a quadrature rule with the same first moment as the polygon.
// Include extreme points so a narrow edge can still support a load.
export function bearingPatch(upper:MemberSpec,lower:MemberSpec):Bearing[]{
  const a=upper.center,b=lower.center,h=upper.half,k=lower.half
  if(a.y<=b.y||Math.abs(a.y-h.y-b.y-k.y)>.12)return []
  if(Math.max(Math.abs(a.x-b.x),Math.abs(a.z-b.z))>h.x+h.z+k.x+k.z)return []
  const c=Math.cos(upper.yaw),s=Math.sin(upper.yaw)
  const site=(x:number,z:number)=>({x:a.x+x*c+z*s,z:a.z-x*s+z*c})
  let poly=[site(-h.x,-h.z),site(h.x,-h.z),site(h.x,h.z),site(-h.x,h.z)]
  const clip=(x:number,z:number,r:number)=>{
    if(!poly.length)return
    const side=(p:Site)=>x*(p.x-b.x)+z*(p.z-b.z)-r
    const next:Site[]=[]
    let last=poly[poly.length-1],u=side(last)
    for(const p of poly){
      const v=side(p)
      if((u>0)!==(v>0)){
        const t=u/(u-v)
        next.push({x:last.x+t*(p.x-last.x),z:last.z+t*(p.z-last.z)})
      }
      if(v<=0)next.push(p)
      last=p
      u=v
    }
    poly=next
  }
  const u=Math.cos(lower.yaw),v=Math.sin(lower.yaw)
  clip(u,-v,k.x)
  clip(-u,v,k.x)
  clip(v,u,k.z)
  clip(-v,-u,k.z)
  if(poly.length<3)return []
  const x=poly.reduce((sum,p)=>sum+p.x,0)/poly.length
  const z=poly.reduce((sum,p)=>sum+p.z,0)/poly.length
  const samples=poly.map(p=>({...p,area:0,share:0}))
  let total=0
  for(let i=0;i<samples.length;i++){
    const p=samples[i],q=samples[(i+1)%samples.length]
    const third=Math.abs((p.x-x)*(q.z-z)-(p.z-z)*(q.x-x))/6
    p.area+=third
    q.area+=third
    total+=third
  }
  if(total<1e-5)return []
  samples.push({x,z,area:total,share:0})
  return samples
}

// Rigid plate on compressible contacts. Solve for affine pressure such
// that the vertical force and both tipping moments balance. Soil and
// timber in contact may push, never pull. Re-solve without unloaded sites.
export function balance(sites:Bearing[],x:number,z:number){
  for(const p of sites)p.share=p.area
  for(let pass=0;pass<16;pass++){
    let a=0,mx=0,mz=0
    for(const p of sites)if(p.share>0){
      a+=p.area
      mx+=p.area*p.x
      mz+=p.area*p.z
    }
    if(a<=0)return false
    mx/=a
    mz/=a
    let xx=1e-10,zz=1e-10,xz=0
    for(const p of sites)if(p.share>0){
      const u=p.x-mx,v=p.z-mz,r=p.area/a
      xx+=r*u*u
      xz+=r*u*v
      zz+=r*v*v
    }
    const d=xx*zz-xz*xz
    const u=((x-mx)*zz-(z-mz)*xz)/d,v=((z-mz)*xx-(x-mx)*xz)/d
    let clipped=false,xp=0,zp=0
    for(const p of sites)if(p.share>0){
      p.share=p.area/a*(1+u*(p.x-mx)+v*(p.z-mz))
      if(p.share< -1e-9)clipped=true
      if(p.share<0)p.share=0
      xp+=p.x*p.share
      zp+=p.z*p.share
    }
    if(!clipped)return Math.hypot(xp-x,zp-z)<.015
  }
  return false
}
