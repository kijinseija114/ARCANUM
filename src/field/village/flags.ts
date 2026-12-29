import * as T from 'three'
import type { WorldFrame } from '../../contracts/world'
import { coverKey, windExposure, type AirColumn } from '../../contracts/outdoors'
import { Masonry, type Point } from './geometry'
import { houses, stalls } from './map'
import { grove } from './grove'

// Short runs of festival flags over the side alleys. The centre line of
// the square remains clear for the tall light columns in the last trial.
function garland(m: Masonry, a: Point, b: Point) {
  const at = (u: number, y = 0): Point => [
    a[0] + (b[0] - a[0]) * u,
    a[1] + (b[1] - a[1]) * u - 1.85 * u * (1 - u) + y,
    a[2] + (b[2] - a[2]) * u,
  ]
  const colors = [0xfaba6f, 0xc45768, 0x769fb3, 0xe59188]
  for (let j = 0; j < 8; j++) {
    const u = j / 8, v = (j + 1) / 8
    m.quad(at(u, -.021), at(v, -.021), at(v), at(u), 0x493445)
    const end = at((u + v) * .5, -.39)
    m.quad(end, end, at(v - .019), at(u + .019), colors[j % 4])
  }
}

function corner(m: Masonry, i: number, side: number): Point {
  const { x, z, halfX, halfZ, yaw } = houses[i]
  m.frame(x, 0, z, yaw)
  const p = m.point(side * (halfX - .14), 4.25, halfZ - .11)
  m.frame()
  return p
}

const attachments = [
  ['shop0-0', 'shop2-0'], ['shop1-0', 'shop3-0'],
  ['shop0-0', 'stall2-roof'], ['shop1-0', 'stall1-roof'],
]

// Four short, inextensible cords. A failed fixing releases just that end.
// The pennants share the cord vertices and remain in the same draw call.
export function addGarlands(parent:T.Group, material:T.Material) {
  const m = new Masonry()
  garland(m, corner(m, 0, 1), corner(m, 2, -1))
  garland(m, corner(m, 1, -1), corner(m, 3, 1))
  garland(m, corner(m, 0, -1), [stalls[2].x, 2.82, stalls[2].z])
  garland(m, corner(m, 1, 1), [stalls[1].x, 2.82, stalls[1].z])
  const g = m.add(parent, material)
  g.computeVertexNormals()
  const pos = g.getAttribute('position') as T.BufferAttribute
  const rest = pos.array.slice(), delta = new T.Vector3(), next = new T.Vector3()
  const fronts=new Map<string,AirColumn>()
  const air=new T.Vector3()
  const cords = attachments.map((pair, k) => {
    const anchors = pair.map(key => grove.members!.findIndex(s => s.key === key))
    const first = k * 64
    const at = Array.from({length:9}, (_,i) => new T.Vector3().fromBufferAttribute(pos, first + (i === 8 ? 58 : i * 8 + 3)))
    const home = at.map(v => v.clone()), prev = at.map(v => v.clone())
    const length = at.slice(1).map((v,i) => v.distanceTo(at[i]))
    let active = false,leaning=false
    return (frame:WorldFrame|undefined, steps:number, reset:boolean) => {
      const members = frame?.outdoors?.members
      const start = members?.[anchors[0]]?.detached ? 0 : 1
      const end = members?.[anchors[1]]?.detached ? 8 : 7
      const loose = start === 0 || end === 8
      if (active && (reset || !loose)) {
        active = false
        pos.array.set(rest.subarray(first*3,(first+64)*3),first*3)
        for (let i=0;i<9;i++) prev[i].copy(at[i].copy(home[i]))
        leaning=true
      }
      const wind=frame?.wind
      const sample=(x:number,y:number,z:number)=>{
        const p=fronts.get(coverKey(x,z)),wx=wind?.x??0,wz=wind?.z??0
        const k=p?Math.min(1,Math.max(0,(9-y+p.ground)/6)):0
        const ratio=windExposure(frame?.outdoors,x,z,y-(p?.ground??0))
        return air.set(wx*ratio+(p?.gustX??0)*k,0,wz*ratio+(p?.gustZ??0)*k)
      }
      if(!loose){
        if(!wind?.x&&!wind?.z&&!fronts.size&&!leaning)return false
        let changed=false
        for(let j=0;j<8;j++){
          const id=first+8*j+4,i=3*id,x=rest[i],y=rest[i+1],z=rest[i+2]
          const v=sample(x,y,z),speed=v.length()
          // Balance wind drag against gravity around the two stitched
          // corners. Keep the drop length fixed and both anchors pinned.
          const lean=.4*speed*speed,drop=.39/Math.hypot(1,lean)
          const k=drop*.4*speed
          const u=Math.fround(x+k*v.x),h=Math.fround(y+.39-drop),w=Math.fround(z+k*v.z)
          if(u===pos.getX(id)&&h===pos.getY(id)&&w===pos.getZ(id))continue
          pos.setXYZ(id,u,h,w)
          pos.setXYZ(id+1,u,h,w)
          changed=true
        }
        const prior=leaning
        leaning=!!(wind?.x||wind?.z||fronts.size)
        return changed||prior&&!leaning
      }
      active = true
      for (let t=0;t<steps;t++) {
        for (let i=start;i<=end;i++) {
          const p = at[i]
          next.subVectors(p,prev[i]).multiplyScalar(p.y <= .05 ? .68 : .98).add(p)
          next.addScaledVector(sample(p.x,p.y,p.z),1/3600)
          next.y -= 9.81 / 3600
          prev[i].copy(p)
          p.copy(next)
        }
        for (let sweep=0;sweep<5;sweep++) for (let j=0;j<8;j++) {
          const i = sweep%2 ? 7-j : j, a = at[i], b = at[i+1]
          delta.subVectors(b,a)
          const k = 1 - length[i] / Math.max(.001,delta.length())
          if (i >= start) a.addScaledVector(delta,i < end ? k*.5 : k)
          if (i < end) b.addScaledVector(delta,i >= start ? -k*.5 : -k)
          a.y=Math.max(.041,a.y)
          b.y=Math.max(.041,b.y)
        }
      }
      // The two upper pennant corners sit just inside each segment. Lay
      // the tip flat when a pennant reaches the street.
      for (let j=0;j<8;j++) {
        const a=at[j], b=at[j+1], id=first+8*j
        const write=(v:number,u:number,y=0)=>{
          next.lerpVectors(a,b,u)
          next.y+=y
          if(next.y<.016){
            next.z+=Math.sqrt(Math.max(0,y*y-(y-next.y+.016)**2))
            next.y=.016
          }
          pos.setXYZ(id+v,next.x,next.y,next.z)
        }
        write(0,0,-.021);write(1,1,-.021);write(2,1);write(3,0)
        write(4,.5,-.39);write(5,.5,-.39);write(6,.848);write(7,.152)
      }
      return true
    }
  })
  let tick=-1
  return (_:number,frame?:WorldFrame) => {
    const t=frame?.tick??-1
    if(t===tick&&t>0)return
    const steps=Math.min(60,Math.max(1,t-tick))
    let moved=false
    fronts.clear()
    for(const p of frame?.outdoors?.air??[])if(Math.abs(p.gustX)+Math.abs(p.gustZ)>.02)fronts.set(coverKey(p.x,p.z),p)
    for(const update of cords)if(update(frame,steps,t<=tick))moved=true
    tick=t
    if(moved){pos.needsUpdate=true;g.computeVertexNormals();g.computeBoundingSphere()}
  }
}
