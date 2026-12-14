import * as T from 'three'
import { dice, line, oval, paper, polygon, pool, sparkle, tau, texture, type Brush } from '../../village/paint'
import type { Room } from '../doors'
import type { RegionModel } from '../types'

function border(c: Brush,x: number,z: number,w: number,d: number,ink: string,thickness: number) {
  c.strokeStyle=ink
  c.lineWidth=thickness
  c.strokeRect(x-w,z-d,2*w,2*d)
}

function weave(c: Brush,x: number,z: number,w: number,d: number,color: string) {
  c.save()
  c.translate(x,z)
  c.fillStyle=color
  c.fillRect(-w,-d,w*2,d*2)
  for (let s=-1;s<=1;s+=2) {
    for (let u=-w;u<w;u+=.066) line(c,'#f5c076',.026,u,s*d,u,s*(d+.121))
    for (let v=.48-d;v<d-.22;v+=.362) {
      const u=s*(w-.207)
      polygon(c,'#edb461',u-.065,v,u,v+.096,u+.065,v,u,v-.096)
    }
  }
  for (const [i,inset] of [.031,.077,.309,.372].entries()) {
    border(c,0,0,w-inset,d-inset,i===2?'#ffdf9c':'#cf874b',i%2 ? .042 : .022)
  }
  const count = Math.max(1,Math.floor(d/w+.31))
  for (let i=0;i<count;i++) {
    c.save()
    const r = Math.min(w,d/count)-.43
    c.translate(0,d*((2*i+1)/count-1))
    for (let j=0;j<8;j++) {
      c.rotate(tau/8)
      polygon(c,'#ffba6336',0,.19,-r*.186,r*.593,0,r*.94,r*.186,r*.593)
    }
    c.strokeStyle='#edc47e'
    c.lineWidth=.037
    c.beginPath()
    c.arc(0,0,r*.68,0,tau)
    c.stroke()
    sparkle(c,'#fccd86',0,0,r*.54)
    sparkle(c,color,0,0,r*.32)
    c.restore()
  }
  c.restore()
}

function rug(c: Brush,{door:{kind},halfZ:d,platform}: Room) {
  if (platform) {
    const z = (platform.front-d)/2
    if (kind==='loft') weave(c,0,z+.65,2.88,1.41,'#684468')
    if (kind==='throne') weave(c,0,z,2.69,(platform.front+d)/2,'#9d1e37')
  }
  if (kind==='orrery') {
    oval(c,'#212943',0,-2.16,6.27)
    c.save()
    c.translate(0,-2.16)
    for (const r of [2.74,3.36,4.14,5.92,6.18]) {
      c.beginPath()
      c.arc(0,0,r,0,tau)
      c.strokeStyle=r===4.14 ? '#70bcae' : '#f5bc65'
      c.lineWidth=.062
      c.stroke()
    }
    for (let j=0;j<72;j++) {
      c.rotate(tau/72)
      line(c,'#efbb76',.044,0,5.83,0,j%3 ? 5.58 : 5.45)
      if (j%6===0) sparkle(c,'#ffda93',0,4.82,.38)
    }
    c.restore()
  } else if (kind==='throne') weave(c,0,(d-6.1)/2,1.68,(d+4.97)/2,'#9d1e37')
  else if (kind==='archive') weave(c,0,.94,1.72,6.13,'#1f5867')
  else if (kind==='feast') {
    weave(c,0,1.31,1.78,9.26,'#a32339')
    for (const s of [-1,1]) weave(c,s*4.08,0,1.82,8.64,'#7d2139')
  } else if (kind==='silk') weave(c,0,2.22,1.61,5.66,'#95305a')
  else if (kind==='herbs') weave(c,0,1.86,1.39,3.91,'#435e3a')
  else if (kind==='tea') {
    for (const s of [-1,1]) weave(c,s*3.31,1.89,1.39,5.31,'#245e59')
  } else weave(c,0,kind==='loft'? .63 : .24,3.17,2.31,kind==='loft'?'#255965':'#89343a')
}

export function parquet(root: T.Group,model: RegionModel,room: Room,low: boolean) {
  const { halfX:w,halfZ:d,door:{kind} } = room
  const stone = kind==='throne' || kind==='orrery'
  const density = low ? 56 : 94
  const c=paper(Math.ceil(w*2*density),Math.ceil(d*2*density)),rand=dice(721)
  c.scale(c.canvas.width/(2*w),c.canvas.height/(2*d))
  c.translate(w,d)
  c.fillStyle=stone?'#353346':'#462334'
  c.fillRect(-w,-d,2*w,2*d)
  const step = stone? 1.33 : .406, plank=stone? 1.33 : 3.67
  let row=0
  for (let z=-d;z<d;z+=step) {
    const start = -w-(stone? 0 : row++%3*plank/3)
    for (let x=start;x<w;x+=plank) {
      const inks=stone ? ['#5b4c5a','#695e65','#60515b','#564853'] : ['#844236','#97503b','#8e4d39','#a05d42']
      c.fillStyle=inks[Math.floor(rand()*4)]
      c.fillRect(x+.009,z+.009,plank-.018,step-.018)
      line(c,'#eab0756b',.018,x+.024,z+step-.019,x+.024,z+.022,x+plank-.024,z+.022)
      if (stone) {
        polygon(c,'#c7995b',x-.089,z,x,z-.089,x+.089,z,x,z+.089)
      } else for (let k=0;k<7;k++) {
        const a=x+.05+rand()*1.7,y=z+.041+rand()*.31
        line(c,k%2 ? '#381c3029' : '#eea35b38',.015,a,y,a+.392,y+.026,a+1.11,y,a+1.14+rand()*.57,y)
      }
    }
  }
  rug(c,room)
  for (let i=0;i<5;i++) border(c,0,0,w-.24*i,d-.24*i,'#24193121',.57)
  for (const box of model.obstacles) {
    if (Math.abs(box.x)>=w || Math.abs(box.z)>=d) continue
    c.save()
    c.translate(box.x,box.z)
    c.rotate(-(box.yaw??0))
    const rx=box.halfX, rz=box.halfZ
    pool(c,.17,.19,rx*1.6+.6,rz*1.6+.67,'#1a1026',.79)
    pool(c,0,0,rx*1.73+.13,rz*1.73+.17,'#1c0c22',.74)
    c.restore()
  }
  // Warm, oblique lattice shadows on the polished boards.
  for (let k=-2;k<=2;k++) {
    const z = k*d*.346
    pool(c,-w+.9,z,3.58,1.69,'#ffa450',.44)
    pool(c,w-.9,z,3.16,1.74,'#ffa450',.27)
    for (let i=0;i<6;i++) {
      const y=z-.69+i*.23
      polygon(c,'#ffe19227',-w+.19,y,-w+.19,y+.21,-w+3.89,y+1.57,-w+3.89,y+1.36)
    }
  }
  const map = texture(c)
  map.anisotropy = low?2:6
  // Split the floor at the stair head so the upper storey also receives
  // the parquet, carpet, lattice light and the shadows of its own furniture.
  const platform=room.platform
  const boards=new T.PlaneGeometry(2*w,2*d,1,platform ? 3 : 1).rotateX(-Math.PI/2)
  if (platform) {
    const {position,uv}=boards.attributes
    for (let i=0;i<position.count;i++) {
      const z=i<2 ? -d : i<6 ? platform.front : d
      position.setY(i,i<4 ? platform.rise+.007 : 0)
      position.setZ(i,z)
      uv.setY(i,.5-z/(2*d))
    }
    // The vertical face is furnished by the stairs and balustrade.
    boards.setIndex([0,2,1,2,3,1,4,6,5,6,7,5])
  }
  const plane = new T.Mesh(boards,new T.MeshBasicMaterial({map}))
  root.add(plane)
}
