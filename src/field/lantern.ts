import * as T from 'three'
import {CRYSTAL,crystalHull} from '../contracts/crystal'

// A capped octagonal lantern made of stained glass and fine brass seams.
// All ornament lies on the glass faces. No decorative aiming halo.
export function lanternGlass() {
  const hull=crystalHull(1)
  const positions:number[]=[],colors:number[]=[]
  const vertex=(p:T.Vector3,light:number)=>{
    positions.push(p.x,p.y,p.z)
    colors.push(light,light*(.85+.17*light),light*(.93+.23*light))
  }
  const point=(i:number)=>new T.Vector3().fromArray(hull,3*i)
  const top=point(0),foot=point(1),h=CRYSTAL.shoulder
  for(let i=0;i<CRYSTAL.sides;i++) {
    const a=point(2+i*2),b=point(2+((i+1)%CRYSTAL.sides)*2)
    const at=(u:number,y:number)=>a.clone().lerp(b,u).setY(y)
    const facet=[.74,.41,.93,.68,.49,.89,.65,.82][i]
    vertex(top,1.72); vertex(b,facet);vertex(a,facet*.55)
    vertex(foot,.17);vertex(at(0,-h),facet*.6);vertex(at(1,-h),facet*.96)
    const band=(u:number,v:number,y:number,w:number,l:number,t=l)=>{
      vertex(at(u,y),l);vertex(at(u,w),t);vertex(at(v,w),t)
      vertex(at(u,y),l);vertex(at(v,w),t);vertex(at(v,y),l)
    }
    const inner=h-.052,edge=.056
    band(0,1,-h,-inner,.165)
    band(0,1,inner,h,1.3)
    band(0,edge,-inner,inner,.206)
    band(1-edge,1,-inner,inner,1.06)
    const sides=[at(edge,-inner),at(edge,inner),at(1-edge,inner),at(1-edge,-inner)]
    const ends=[at(.5,-.337),at(.21,0),at(.5,.337),at(.79,0)]
    for(let j=0;j<4;j++) {
      const k=(j+1)%4
      vertex(ends[j],1.79);vertex(sides[j],facet*.5);vertex(ends[k],1.28)
      vertex(sides[j],facet*.5);vertex(sides[k],facet*.89);vertex(ends[k],1.28)
      vertex(at(.5,0),2.41);vertex(ends[j],.63);vertex(ends[k],.98)
    }
  }
  const g=new T.BufferGeometry()
  g.setAttribute('position',new T.Float32BufferAttribute(positions,3))
  g.setAttribute('color',new T.Float32BufferAttribute(colors,3))
  return g
}

const flat=Math.cos(Math.PI/CRYSTAL.sides)
const slope=flat/(CRYSTAL.tip-CRYSTAL.shoulder)
const planes=Array.from({length:CRYSTAL.sides},(_,i)=>{
  const a=(i+.5)*2*Math.PI/CRYSTAL.sides,x=Math.cos(a),z=Math.sin(a)
  return [{x,z,y:0,d:flat},{x,z,y:slope,d:CRYSTAL.tip*slope},{x,z,y:-slope,d:CRYSTAL.tip*slope}]
}).flat()

// Clip a ray in the actual body frame against each face. This rejects
// the transparent corners and still allows touching the two pointed tips.
export function lanternDistance(local:T.Ray,radius:number) {
  let enter=0,leave=Infinity
  const o=local.origin,v=local.direction
  for(const n of planes) {
    const gap=n.d*radius-(n.x*o.x+n.y*o.y+n.z*o.z)
    const speed=n.x*v.x+n.y*v.y+n.z*v.z
    if(Math.abs(speed)<1e-9) {
      if(gap<0) return Infinity
    } else if(speed>0) leave=Math.min(leave,gap/speed)
    else enter=Math.max(enter,gap/speed)
    if(enter>leave) return Infinity
  }
  return enter>0?enter:leave
}
