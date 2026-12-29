import * as T from 'three'
import type {BasinFrame,PanelFrame,WorldFrame} from '../contracts'
import {belongs,trayBasin} from '../rendering/basins'
import {millAngle,millHouse,millSeat,paddles} from './watermill'
import {reducedMotion} from '../rendering/shared'
import {commonsSites} from './commons'
import {gatePoint,handlePoint,isLatch} from './contact'
import {boulder,tuft} from './regions/wildKit'
import {Masonry,tint,type Point} from './village/geometry'
import {dice,tau} from './village/paint'

const copper=0xb36a46,gold=0xfbc674,dark=0x473745,slate=0x5c617c,cream=0xffefbe
function iris(m:Masonry,random:()=>number,x:number,z:number,y:number) {
  tuft(m,random,[x,y,z],.124+.227*random(),0x21394d,0x67a787,10)
  if(random()<.42) return
  const tip:Point=[x+.04,y+.15+.18*random(),z-.025]
  m.beam([x,y,z],tip,.007,.003,0x588557)
  const tone=random()<.4?0xc7aaff:0xfca2af
  for(let j=0;j<5;j++) {
    const angle=j*tau/5
    const [a,b,c]=tip
    m.beam(tip,[a+.051*Math.sin(angle),b+.034,c+.051*Math.cos(angle)],.006,.022,tone,5,0xffe7fc)
  }
  m.beam(tip,[tip[0],tip[1]+.046,tip[2]],.018,.013,gold)
}

function rim(m:Masonry,b:BasinFrame,panels:readonly PanelFrame[],seed:number) {
  const {x,y,z}=b.center, w=b.nx*b.dx,d=b.nz*b.dx,rock=b.bank==='brook'
  const rand=dice(seed+743),lip=y+b.rimM
  if(b.bank==='garden') return
  if(b.bank==='shore') {
    // Use the actual contours. No decorative plane remains after a retreat.
    const snow=b.cells.some(c=>c.iceM>0),sand=b.cells.some(c=>c.temperatureC>20)
    for(const c of b.cells) {
      const h=c.bedY??0
      if(h<b.meanLevel-.025 || h>lip-.004 || (snow && Math.abs(c.x)<.62) || rand()<.53) continue
      if(snow || sand || rand()<.49) {
        const r=.07+rand()*.14
        boulder(m,[c.x,h-.037,c.z],[r,r*(.32+rand()*.52),r*(.61+rand()*.66)],
          snow?[0x506589,0x9bbbc9,0xe7f4ff]:sand?[0xb7805d,0xdca368,0xffd898]:[0x384959,0x748785,0xadb28d],
          Math.floor(rand()*8192),6)
      } else iris(m,rand,c.x,c.z,h-.023)
    }
    return
  }
  // The bed is just above the paving to avoid z-fighting. Only the static
  // surroundings are batched; a failed bank loses its geometry immediately.
  m.box(x,y-.009,z,w+.03,.024,d+.03,0x24556c)
  if(y>0) {
    m.box(x,y*.5,z,w-.04,y,d-.04,dark)
    for(let i=0;i<3;i++) m.box(x,y*(.18+i*.319),z,w+.015,y*.29,d+.015,tint(slate,1.06+i*.05))
    m.box(x,.034,z,w+.14,.068,d+.14,slate)
    m.box(x,y-.035,z,w+.15,.07,d+.15,copper)
    m.box(x,y-.017,z,w+.165,.012,d+.165,gold)
    for(const a of [-1,1]) for(const b of [-1,1]){
      const u=x+(w/2-.064)*a,v=z+(d/2-.064)*b
      m.box(u,y/2,v,.17,y,.17,0x40394d)
      m.box(u,.07,v,.22,.14,.21,0x625168)
      m.box(u,.147,v,.21,.018,.208,copper)
    }
  }
  for(const p of panels) {
    if(p.broken || p.hidden || !belongs(p,b)) continue
    const across=p.half.x>p.half.z, extent=2*Math.max(p.half.x,p.half.z)
    const nx=across?0:Math.sign(p.center.x-x),nz=across?Math.sign(p.center.z-z):0
    const stone=(u:number,h:number,width:number,height:number,depth:number,color:number,offset=0)=>{
      m.box(p.center.x+(across?u:offset*nx),h,p.center.z+(across?offset*nz:u),across?width:depth,height,across?depth:width,color)
    }
    if(b.bank==='forge') {
      // The bath by the mine tracks is lined with riveted iron. The
      // clinker below the rim stays low enough to clear the ore cart.
      stone(0,lip*.5,extent+.079,lip,.089,0x352e41,.027)
      for(const h of [lip-.029,.038]) stone(0,h,extent+.125,.044,.142,0x975757,.05)
      stone(0,lip-.004,extent+.126,.018,.145,0xc4926b,.052)
      const n=Math.ceil(extent/.5)
      for(let i=0;i<=n;i++) {
        const u=extent*(i/n-.5)
        stone(u,lip*.5,.066,lip+.012,.145,0x4e495a,.061)
        stone(u,lip-.041,.031,.03,.02,0xe6b97f,.136)
        if(i<n) {
          const a=p.center.x+(across?u+rand()*.24:nx*.17)
          const c=p.center.z+(across?nz*.17:u+rand()*.24)
          boulder(m,[a,.018,c],[.06+rand()*.04,.067,.073],[0x33233d,0x4a4161,0x665875],seed+i,6)
        }
      }
      continue
    }
    const n=Math.ceil(extent/(rock?.275:.39)), step=extent/n
    stone(0,y+b.rimM*.46,extent+.08,b.rimM*.95,.078,dark,.027)
    if(!rock) {
      stone(0,lip-.038,extent+.13,.016,.118,copper,.043)
      stone(0,lip-.029,extent+.138,.007,.119,gold,.043)
    }
    for(let i=0;i<n;i++) {
      const u=(i+.5)*step-extent/2
      const a=p.center.x+(across?u:nx*.085),c=p.center.z+(across?nz*.085:u)
      if(rock) {
        const r=.11+rand()*.135
        boulder(m,[a,.053,c],[.15+rand()*.18,r,.11+rand()*.19],[0x42455c,0x72798d,0xb7b4b0],seed+i)
      } else {
        const block=tint([0x797587,0x626780,0x767384,0x8e8590][i%4],.82+.27*rand()).getHex()
        stone(u,y+b.rimM*.43,step-.007,b.rimM*.85,.107,block,.05)
        stone(u,lip-.006,step-.005,.045,.158,block,.052)
        stone(u,lip+.016,step-.008,.004,.014,0xd8b386,.116)
      }
      if(!rock && y===0) {
        const h=.012+.006*rand()
        // Mortar, wet shingle and moss tuck the wall into the paving.
        stone(u,.002,step+.02,.008,.25,0x373043,.144)
        stone(u,h/2,step-.014,h,.092+.084*rand(),tint(slate,.75+rand()*.32).getHex(),.17)
        if(rand()>.56) boulder(m,[a+nx*.128,.012,c+nz*.128],[.102,.039,.075],
          [0x324853,0x476158,0x68856c],i+457,6)
      }
      if((rock?rand()<.57:y===0 && (i===0 || i===n-1 || rand()<.13)) && (!b.pipe || !nx))
        iris(m,rand,a+nx*.093,c+nz*.093,.008)
    }
    if(!rock) for(const s of [-1,1]) {
      stone(s*(extent/2+.06),lip-.027,.144,.103,.153,0x4a4f68,.043)
      stone(s*(extent/2+.06),lip+.031,.127,.017,.14,gold,.043)
      stone(s*(extent/2+.06),lip+.051,.093,.035,.099,0x4e9c96,.043)
    }
  }
  // Ceramic decorative tiles below the surface, visible through the water.
  const count=Math.min(90,Math.ceil(w*d*12))
  for(let i=0;i<count;i++) {
    const a=x+(rand()-.5)*w*.88,c=z+(rand()-.5)*d*.87
    const r=.025+.074*rand()
    boulder(m,[a,y+.005,c],[r,r*.29,r*.74],[0x273647,0x597481,0x82948e],i+seed,5)
  }
}

// Short exposed bends connect the two real wall seats. Across longer
// stretches the pipe runs below the paving so the path stays walkable.
function connect(m:Masonry,b:BasinFrame,dst:BasinFrame) {
  const radius=(b.pipe?.diameterM??.04)*.5
  const zIn=b.center.z+((b.nz&1)?0:.5*b.dx)
  const zOut=dst.center.z+((dst.nz&1)?0:.5*dst.dx)
  const x=b.center.x+b.dx*b.nx*.5,u=dst.center.x-dst.dx*dst.nx*.5
  const start:Point=[x-.012,b.center.y+radius+.008,zIn]
  const end:Point=[u+.04,dst.center.y+radius+.008,zOut]
  const path:Point[]=Math.hypot(x-u,zIn-zOut)<1.1
    ? [start,[x+.164,start[1],zIn],[x+.192,start[1]-.061,zIn],
      [u-.154,end[1]+.062,zOut],[u-.12,end[1],zOut],end]
    : [start,[x+.211,start[1],zIn],[x+.273,start[1]-.064,zIn],[x+.273,-.024,zIn]]
  function segment(a:Point,b:Point){
    const r=radius+.012
    m.beam(a,b,r,r,0x9b624f,10,0xcf8859)
    const lerp=(s:number):Point=>[a[0]+(b[0]-a[0])*s,a[1]+(b[1]-a[1])*s,a[2]+(b[2]-a[2])*s]
    m.beam(lerp(.08),lerp(.21),r+.007,r+.007,copper,10,gold)
  }
  for(let i=1;i<path.length;i++) segment(path[i-1],path[i])
  if(path.at(-1)!==end) segment([u-.19,-.016,zOut],end)
  for(const [p,d] of [[start,1],[end,-1]] as const) {
    const neck=(n:number):Point=>[p[0]+n*d,p[1],p[2]]
    m.beam(neck(-.025),neck(.029),radius+.034,radius+.031,gold,10,copper)
    m.beam(neck(-.026),neck(-.029),radius+.01,radius+.007,0x2d2030,10)
    m.beam(neck(.107),neck(.145),radius+.044,radius+.031,0x365561,10,gold)
  }
}

function wheel(m:Masonry,b:BasinFrame) {
  const {x,y,z}=gatePoint(b),open=!!b.pipe?.opening
  const point=(a:number,r:number,depth=0):Point=>[x+r*Math.sin(a),y+r*Math.cos(a),z+depth]
  const axis:Point=[x,y,z]
  const wide=b.nx*b.dx,bed=b.center.y
  const d=z-.124
  // Bronze crescent and inset enamel along the pump bridge.
  m.beam([x-wide/2-.054,y-.049,d],[x+wide/2+.054,y-.049,d],.028,.028,0x53323d,6)
  for(const s of [-1,1]) {
    const foot=x+s*(wide/2+.046)
    m.beam([foot,bed+.09,d],[foot,y-.009,d],.052,.061,0x364055,8,0x63414a)
    m.beam([foot,y-.045,d],[foot,y-.014,d],.065,.065,copper,8,gold)
    m.beam([foot,y-.01,d],[foot,y+.087,d],.045,.004,0x24877a,6,0xaffcd9)
    let prev:Point=[foot,y-.06,d]
    for(let i=1;i<=7;i++){
      const t=i/7,p:Point=[foot-s*(wide*.5-.005)*t,y-.06-.068*Math.sin(Math.PI*t),d]
      m.beam(prev,p,.014,.014,copper,7,gold)
      prev=p
    }
  }
  m.beam([x,b.center.y+b.rimM*.22,z-.1],[x,y+.038,z-.1],.049,.034,dark,8)
  m.beam([x,y,z-.123],[x,y,z+.039],.038,.029,copper,10,gold)
  for(let i=0;i<24;i++) {
    const a=tau*i/24
    m.beam(point(a,.139),point(a+tau/24,.139),.016,.016,gold,5,copper)
    if(i%6===0) m.beam(axis,point(a+(open?.785:0),.135),.017,.009,gold,6)
  }
  const a=open?Math.PI*.68:-.3
  m.beam(point(a,.125),point(a,.175,.015),.018,.035,copper,8,gold)
  m.beam(point(a,.175,.015),point(a,.175,.068),.035,.026,open?0x59f4de:0xed5a3e,8,cream)
  m.beam([x,y,z+.037],[x,y,z+.057],.035,.021,open?0x84ffe5:gold,8,cream)
}

export function createBanks(scene:T.Scene) {
  const material=new T.MeshBasicMaterial({vertexColors:true,side:T.DoubleSide})
  let mesh:T.Mesh|undefined, last=''
  const rotors:{wheel:T.Mesh;id:number;r:number}[]=[]
  function rotate(beds:readonly BasinFrame[]) {
    for(const {wheel,id,r} of rotors) {
      const a=millAngle(beds[id],r)
      wheel.rotation.z=reducedMotion?.matches?0:a
    }
  }
  function clear() {
    mesh?.removeFromParent()
    mesh?.geometry.dispose()
    mesh=undefined
    for(const {wheel} of rotors) {
      wheel.removeFromParent()
      wheel.geometry.dispose()
    }
    rotors.length=0
  }
  function update(frame:WorldFrame) {
    const beds=frame.basins?.filter(b=>b.bank)??[]
    const panels=frame.panels??[]
    const tray=panels.find(p=>trayBasin(p,frame.basins))
    if(!beds.length && !tray) {if(mesh) clear();last='';return}
    const signature=beds.map(b=>[b.center.x,b.center.y,b.center.z,b.nx,b.nz,b.dx,b.bank,b.pipe?.opening].join('/')).join('|')+
      panels.map(p=>p.broken?'x':isLatch(p)&&p.open?'o':'-').join('')+
      (tray?'/'+tray.center.z:'')
    if(last===signature) return rotate(beds)
    last=signature
    clear()
    const m=new Masonry()
    beds.forEach((b,i)=>{
      rim(m,b,panels,i*128)
      if(b.pipe) {
        wheel(m,b)
        const seat=millSeat(b)
        if(seat) {
          millHouse(m,seat)
          const rotor=paddles(seat).mesh(material)
          rotor.name='水车 · 过水轮'
          rotor.position.set(seat.x,seat.y,seat.z)
          scene.add(rotor)
          rotors.push({wheel:rotor,id:i,r:seat.r})
        }
        const dst=b.pipe.target!==undefined && frame.basins?.[b.pipe.target]
        // The old far west run curves around the raised stone apron.
        if(dst && (b.center.x!==commonsSites.gate.x || b.center.z!==commonsSites.gate.z)) connect(m,b,dst)
      }
    })
    // Small metal release catches follow the structural panels.
    for(const p of panels) {
      if(!isLatch(p) || p.broken || p.hidden) continue
      const {x,y,z}=handlePoint(p,frame.basins)
      if(p===tray) {
        // Put the handle outside the stroke across the water. Its shaft
        // retracts with the actual tray, even when activated by a spell.
        const base=p.center.y
        m.beam([p.center.x+.092,base,z],[x,base,z],.018,.018,copper,8,gold)
        m.beam([x,base-.064,z],[x,base+.017,z],.035,.048,dark,8,gold)
        m.beam([x,base,z],[x,y,z],.018,.018,gold,8)
      } else m.beam([p.center.x,p.center.y,p.center.z],[x,y,z],.016,.009,gold,7)
      m.beam([x,y-.042,z],[x,y+.025,z],.036,.061,dark,8,copper)
      m.beam([x,y+.025,z],[x,y+.075,z],.061,.015,p.open?0x3ab7ab:0xf29b32,8,cream)
    }
    rotate(beds)
    mesh=m.mesh(material)
    mesh.name='水岸 · 石沿、陶片与闸轮'
    scene.add(mesh)
  }
  return {update,dispose(){clear();material.dispose()}}
}
