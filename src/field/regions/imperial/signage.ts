import * as T from 'three'
import { horizontal } from '../../motion'
import { Masonry, type Point } from '../../village/geometry'
import { paper, polygon, sparkle, texture } from '../../village/paint'
import type { Height } from '../height'
import { localPoint, residence } from '../doors'
import type { RegionModel } from '../types'
import type { Corner } from './navigation'

// One shared texture for all physical nameplates. The plaques follow the
// same local entry frames as the doors and interaction volumes.
export function nameplates(root: T.Group,model: RegionModel,height: Height) {
  if (!model.doors?.length) return
  // A room needs a single exit plate. Allocate only the occupied rows,
  // mapping them back to Masonry's common 2048 × 1024 texture coordinates.
  const columns = Math.min(model.doors.length,6)
  const wAtlas = columns*336, hAtlas = Math.ceil(model.doors.length/columns)*112
  const u = 2048/wAtlas, v = 1024/hAtlas
  const c = paper(wAtlas,hAtlas), plates = new Masonry(), inlays = new Masonry()
  model.doors.forEach((door,i) => {
    const a = i%columns*336, b = Math.floor(i/columns)*112
    const street = !model.room
    const house = residence(door.kind) || ['silk','tea','herbs'].includes(door.kind)
    const great = door.kind==='throne'
    const w = street ? (house ? 1.72 : great ? 2.69 : 2.27) : 1.59
    const y = street ? (house ? 2.631 : great ? 2.817 : 3.209) : (house ? 2.942 : 3.56)
    const step = localPoint(door,0,.92)
    const base = height(step.x,step.z)
    const face = street ? (house ? .59 : great ? .99 : .31) : .59
    c.save()
    c.translate(a,b)
    c.fillStyle = '#edb865'
    c.fillRect(0,0,336,100)
    polygon(c,house ? '#29313a' : '#1a3041',5,18,18,5,318,5,331,18,331,82,318,95,18,95,5,82)
    for (const x of [27,309]) sparkle(c,'#f3bf62',x,50,12)
    c.font = 'bold 56px "Microsoft YaHei",sans-serif'
    c.textAlign = 'center'
    c.textBaseline = 'middle'
    c.fillStyle = '#ffebad'
    c.fillText(street ? door.name : '出口',168,53,237)
    c.restore()
    plates.frame(door.x,base,door.z,door.yaw)
    plates.panel(0,y-w*.122,face,w,w*.244,0xffffff,[(a+1)*u,(b+1)*v,334*u,98*v])
    inlays.frame(step.x,base+.031,step.z,door.yaw)
    const xy = (k: number,r: number): Point => [r*Math.sin(k*Math.PI/12),0,r*Math.cos(k*Math.PI/12)]
    for (let n=0;n<24;n++) {
      inlays.quad(xy(n,.444),xy(n+1,.444),xy(n+1,.48),xy(n,.48),0xffce74)
      if (!(n%3)) inlays.quad([0,0,0],xy(n-1,.119),xy(n,n%6 ? .273 : .423),xy(n+1,.119),0xffe2a4)
    }
  })
  inlays.add(root,new T.MeshBasicMaterial({side:T.DoubleSide,vertexColors:true}))
  return plates.add(root,new T.MeshBasicMaterial({map:texture(c),side:T.DoubleSide}))
}

// Keep a single dynamic buffer. Only the active route changes as the player
// moves. Both sides of each arrow follow the steps under their own vertices.
export function streetTrail(root: T.Group,height: Height) {
  const buffer = new T.BufferAttribute(new Float32Array(144*12*3),3)
  buffer.setUsage(T.DynamicDrawUsage)
  const color = new Float32Array(buffer.array.length)
  for (let i=0;i<buffer.count;i++) new T.Color(i%12<6 ? 0x803323 : 0xffdc6d).toArray(color,i*3)
  const geometry = new T.BufferGeometry()
  geometry.setAttribute('position',buffer)
  geometry.setAttribute('color',new T.BufferAttribute(color,3))
  const arrows = new T.Mesh(geometry,new T.MeshBasicMaterial({
    side:T.DoubleSide,vertexColors:true,transparent:true,opacity:.94,depthWrite:false,
  }))
  arrows.visible = false
  arrows.frustumCulled = false
  arrows.renderOrder = 2
  root.add(arrows)
  return (path: readonly Corner[],quiet: boolean) => {
    arrows.visible = !quiet && path.length>1
    if (!arrows.visible) return
    let count = 0, offset = .56
    // Sample back from the entrance, keeping the trail anchored to the ground.
    for (let i=path.length-1;i>0;i--) {
      const a=path[i], b=path[i-1], len=horizontal(a,b)
      if (len<.001) continue
      const dx=(a.x-b.x)/len, dz=(a.z-b.z)/len
      while (offset<len && count+12<=buffer.count) {
        const put = (u: number,v: number,extra=0) => {
          const x = a.x - (offset-v)*dx - u*dz, z = a.z - (offset-v)*dz + u*dx
          // Tilt the tip towards the camera above the pavement so the gold
          // face remains legible when looking straight along an avenue.
          buffer.setXYZ(count++,x,height(x,z)+.153+.24*v+extra,z)
        }
        for (const layer of [0,1]) for (const s of [-1,1]) {
          put(0,.33-.045*layer,.01*layer)
          put((.37-.06*layer)*s,-.16+.028*layer,.01*layer)
          put(0,.015+.034*layer,.01*layer)
        }
        offset+=1.19
      }
      offset-=len
    }
    buffer.needsUpdate=true
    geometry.setDrawRange(0,count)
  }
}
