import type { MemberFrame } from '../contracts/outdoors'
import type { Vec3 } from '../contracts/values'

type Point=Pick<Vec3,'x'|'y'|'z'>
interface Axis extends Point {half:number;radius:number}

function axes(h:Vec3,q:MemberFrame['rotation']){
  const {x,y,z,w}=q
  const axis=(x:number,y:number,z:number,half:number):Axis=>({x,y,z,half,radius:Math.hypot(x,z)})
  return [
    axis(1-2*(y*y+z*z),2*(x*y+w*z),2*(x*z-w*y),h.x),
    axis(2*(x*y-w*z),1-2*(x*x+z*z),2*(y*z+w*x),h.y),
    axis(2*(x*z+w*y),2*(y*z-w*x),1-2*(x*x+y*y),h.z),
  ]
}

// The yaw footprint is a broad phase. In particular it must not seal
// the entire space beneath a tilted roof just because one end touches
// the earth. Use the same six planes for rays, parcels and flow links.
export class TiltedBox {
  private basis:Axis[]
  private edges:{a:Point;b:Point}[]=[]
  constructor(private p:Vec3,half:Vec3,q:MemberFrame['rotation']){
    const basis=this.basis=axes(half,q)
    const corners:Point[]=[]
    for(let k=0;k<8;k++){
      let {x,y,z}=p
      for(let j=0;j<3;j++){
        const a=basis[j],w=(k&(1<<j))?a.half:-a.half
        x+=w*a.x
        y+=w*a.y
        z+=w*a.z
      }
      const b={x,y,z}
      corners.push(b)
      for(const bit of [1,2,4])if(k&bit)this.edges.push({a:corners[k-bit],b})
    }
  }

  // Clip a point or a short vertical cylinder swept against the box.
  // For a cylinder, extend each slab by its directional support.
  sweep(p:Point,dx:number,dy:number,dz:number,r=0,h=0){
    const x=p.x-this.p.x,y=p.y-this.p.y,z=p.z-this.p.z
    let first=-Infinity,last=Infinity,gap=Infinity
    let normal=this.basis[0],sign=1,escape=normal,direction=1
    for(const a of this.basis){
      const u=x*a.x+y*a.y+z*a.z,d=dx*a.x+dy*a.y+dz*a.z
      const extent=a.half+r*a.radius+h*Math.abs(a.y)
      const depth=extent-Math.abs(u)
      if(depth<gap){gap=depth;escape=a;direction=u<0?-1:1}
      if(Math.abs(d)<1e-12){
        if(depth<0)return
        continue
      }
      const s=d>0?-1:1
      const start=(s*extent-u)/d
      if(start>first){first=start;normal=a;sign=s}
      last=Math.min(last,(-s*extent-u)/d)
      if(first>last||last<0||first>1)return
    }
    if(gap>0){normal=escape;sign=direction}
    return {first,last,gap,nx:sign*normal.x,ny:sign*normal.y,nz:sign*normal.z}
  }

  private vertical(x:number,z:number){
    const dx=x-this.p.x,dz=z-this.p.z
    let lo=-Infinity,hi=Infinity
    for(const a of this.basis){
      const u=dx*a.x+dz*a.z
      if(Math.abs(a.y)<1e-10){
        if(Math.abs(u)>a.half)return
        continue
      }
      const mid=this.p.y-u/a.y,d=a.half/Math.abs(a.y)
      lo=Math.max(lo,mid-d)
      hi=Math.min(hi,mid+d)
      if(lo>hi)return
    }
    return {lo,hi}
  }

  // Extreme heights of the vertical section along one horizontal
  // transport link. Its vertices either lie over a segment end or on
  // one of the twelve edges, even for a plank thinner than one cell.
  slice(x:number,z:number,dx=0,dz=0){
    const start=this.vertical(x,z)
    if(!dx&&!dz)return start
    const end=this.vertical(x+dx,z+dz)
    let lo=Math.min(start?.lo??Infinity,end?.lo??Infinity)
    let hi=Math.max(start?.hi??-Infinity,end?.hi??-Infinity)
    const length2=dx*dx+dz*dz
    for(const {a,b} of this.edges){
      const v=(b.x-a.x)*dz-(b.z-a.z)*dx
      if(Math.abs(v)<1e-12)continue
      const t=((x-a.x)*dz-(z-a.z)*dx)/v
      if(t<0||t>1)continue
      const s=(a.x-x+t*(b.x-a.x))*dx+(a.z-z+t*(b.z-a.z))*dz
      if(s<0||s>length2)continue
      const y=a.y+t*(b.y-a.y)
      lo=Math.min(lo,y)
      hi=Math.max(hi,y)
    }
    if(lo<=hi)return {lo,hi}
  }
}

// Conservative horizontal footprint of a tumbling oriented box, aligned
// with its longest projected axis. The exact 3-D collider remains in Rapier.
export function footprint(center:Vec3,h:Vec3,q:MemberFrame['rotation']){
  const a=axes(h,q).map(({x,y,z,half})=>[x*half,y*half,z*half])
  const length=(v:number[])=>v[0]**2+v[2]**2
  const u=a.reduce((p,v)=>length(p)>=length(v)?p:v)
  const yaw=Math.atan2(-u[2],u[0])
  const c=Math.cos(yaw),s=Math.sin(yaw)
  let halfX=0,halfZ=0,halfY=0
  for(const v of a){
    halfX+=Math.abs(v[0]*c-v[2]*s)
    halfZ+=Math.abs(v[0]*s+v[2]*c)
    halfY+=Math.abs(v[1])
  }
  return {x:center.x,z:center.z,halfX,halfZ,yaw,base:center.y-halfY,height:center.y+halfY}
}
