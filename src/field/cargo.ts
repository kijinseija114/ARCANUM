import * as T from 'three'
import {Masonry, type Point} from './village/geometry'
import {dice,tau} from './village/paint'

// Local units are diameters. Bake the boards and fittings into one mesh so
// every crate still uses a single draw and the rigid body's own transform.
export function freightCrate() {
  const points: number[] = [], colors: number[] = []
  const unit = new T.BoxGeometry().toNonIndexed()
  const position = unit.getAttribute('position')
  const v = new T.Vector3(), orient = new T.Quaternion()
  const add = (x: number, y: number, z: number, w: number, h: number, d: number, tint: number, angle = 0) => {
    const c = new T.Color(tint)
    const cos = Math.cos(angle), sin = Math.sin(angle)
    for (let i = 0; i < position.count; i++) {
      const a = position.getX(i) * w, b = position.getY(i) * h
      v.set(x + a * cos - b * sin, y + a * sin + b * cos, z + position.getZ(i) * d).applyQuaternion(orient)
      points.push(v.x, v.y, v.z)
      colors.push(c.r, c.g, c.b)
    }
  }
  add(0, 0, 0, .91, .91, .91, 0x503643)
  for (let face = 0; face < 6; face++) {
    orient.setFromEuler(face < 4 ? new T.Euler(0, face * Math.PI / 2, 0)
      : new T.Euler(face === 4 ? Math.PI / 2 : -Math.PI / 2, 0, 0))
    for (let i = 0; i < 5; i++) {
      add((i - 2) * .152, 0, .458, .14, .76, .018, i % 2 ? 0xbc703d : 0xd98a4e)
    }
    for (const sign of [-1, 1]) {
      add(sign * .422, 0, .468, .085, .916, .04, 0xffcc80)
      add(0, sign * .422, .468, .76, .085, .04, 0xf2b863)
      add(0, 0, .472, 1.015, .07, .018, 0xf7bd70, sign * Math.PI / 4)
      for (const side of [-1, 1]) {
        add(sign * .42, side * .42, .49, .137, .137, .02, 0x4e4964)
        add(sign * .42, side * .42, .499, .056, .056, .002, 0xffdc85, Math.PI / 4)
      }
    }
    add(0, 0, .488, .236, .236, .012, 0x534565, Math.PI / 4)
    add(0, 0, .497, .118, .118, .006, 0xffe399, Math.PI / 4)
  }
  unit.dispose()
  const geometry = new T.BufferGeometry()
  geometry.setAttribute('position', new T.Float32BufferAttribute(points, 3))
  geometry.setAttribute('color', new T.Float32BufferAttribute(colors, 3))
  geometry.computeVertexNormals()
  return geometry
}

// A square skiff of lashed timbers with a round, striped mooring drum.
// As with the stacks below it is drawn in diameters in the body's frame.
export function millFloat(material:T.Material) {
  const m=new Masonry()
  const dark=0x193d50,wood=0x955037,enamel=0x24b9b0,ivory=0xffefc4
  for(let j=-2;j<=2;j++){
    m.box(j*.197,-.377,0,.188,.235,.99,j%2?wood:0xc17a47)
  }
  for(const side of [-1,1]){
    m.box(0,-.29,side*.37,1,.13,.093,dark)
    m.box(0,-.265,side*.445,1,.074,.058,ivory)
    // The skiff can roll over. Keep the binding visible from underneath.
    m.box(side*.299,-.484,0,.129,.04,.995,enamel)
    m.box(side*.299,-.488,0,.136,.04,.36,ivory)
  }
  const tier=(a:number,b:number,r:number,end:number,c:number)=>
    m.beam([0,a,0],[0,b,0],r,end,c,12)
  tier(-.24,-.138,.46,.49,dark)
  tier(-.138,.108,.49,.462,enamel)
  tier(.108,.184,.462,.438,ivory)
  tier(.184,.218,.44,.432,dark)
  tier(.218,.42,.102,.102,wood)
  tier(.42,.49,.177,.177,0xffc573)
  for(let i=0;i<8;i++){
    const a=i*tau/8,b=(i+1)*tau/8
    m.beam([.36*Math.cos(a),.265,.36*Math.sin(a)],[.36*Math.cos(b),.265,.36*Math.sin(b)],
      .099,.099,i%2?ivory:enamel,8)
    m.beam([0,.23,0],[.347*Math.cos(a),.23,.347*Math.sin(a)],.026,.025,0xe6b761,5)
  }
  const g=m.mesh(material).geometry
  g.computeVertexNormals()
  return g
}

// Tied firewood and market stock use the same wood material as a crate.
// The bindings, bark and end grain turn, char and fracture with the body.
export function woodLoad(kind:'logs'|'slats'|'straw',material:T.Material) {
  const m=new Masonry(),rand=dice(426)
  if(kind==='straw'){
    // A square bale. A few uneven cut ends project beyond the pressed
    // fibres. Two dyed bindings make the turn of the bale easy to read.
    m.box(0,0,0,.933,.914,.945,0xb2762f)
    const stalk=[0xf9ba4a,0xffdc75,0xd79039,0xf9c454,0xed9e36]
    for(let i=0;i<17;i++)for(const s of [-1,1]){
      const u=(i-8)*.055
      const len=.92+.066*rand(),off=.018*(rand()-.5)
      m.box(off,u,s*.464,len,.061,.038+.027*rand(),stalk[i%5])
      m.box(off,s*.459,u,len,.043+.026*rand(),.058,stalk[(i+2)%5])
      for(let k=0;k<5;k++){
        const z=(k-2)*.177+.03*(rand()-.5)
        m.box(s*(.462+.014*rand()),u,z,.052,.061,.193,stalk[Math.floor(rand()*5)])
      }
    }
    for(const s of [-1,1])for(const x of [-.284,.284]){
      m.box(x,s*.486,0,.073,.026,.984,0x733b31)
      m.box(x,0,s*.486,.073,.983,.026,0x733b31)
      for(const side of [-1,1]){
        const tint=side===1?0x52968a:0x225561
        m.box(x+side*.013,s*.499,0,.024,.01,.987,tint)
        m.box(x+side*.013,0,s*.499,.024,.989,.01,tint)
      }
      m.box(x,.044,s*.492,.099,.095,.036,0x523747)
      m.box(x,.044,s*.513,.06,.059,.012,0xffcb71)
    }
  } else if(kind==='logs') {
    for(let j=0;j<4;j++) for(let i=0;i<4;i++) {
      const x=(i-1.5)*.238,y=(j-1.5)*.237,r=.102+.015*rand(),d=.416+.073*rand()
      const bark=[0x663628,0x90452b,0x6f352d,0xa05436][Math.floor(rand()*4)]
      const gold=[0xe0a265,0xeaa967,0xce8849,0xf3bb79][Math.floor(rand()*4)]
      m.beam([x,y,-d],[x,y,d],r,r,bark,8,bark,false)
      for(const s of [-1,1]) {
        const v=s*d
        const at=(u:number,a:number,z:number):Point=>[x-s*Math.sin(a)*u*r,y+Math.cos(a)*u*r,v+s*z]
        const cut=rand()*tau
        for(let k=0;k<8;k++) {
          const a=k*tau/8,b=(k+1)*tau/8
          if(k%2===0) m.quad(at(0,a,0),at(.46,a,0),at(.46,b,0),at(.46,b+tau/8,0),gold)
          for(const [r0,r1,ink] of [[.46,.54,0xb76d39],[.54,.89,gold],[.89,1,bark]]) {
            m.quad(at(r0,a,0),at(r1,a,0),at(r1,b,0),at(r0,b,0),ink)
          }
        }
        m.quad(at(.13,cut,.002),at(.94,cut-.067,.002),at(.94,cut+.074,.002),at(.38,cut+.02,.002),bark)
      }
    }
    for(const z of [-.29,.265]) for(const d of [-.017,0,.017]) for(const side of [-1,1]) {
      const ink=d===0?0x9c6946:0xd8a45d
      m.box(side*.479,0,z+d,.023,.971,.016,ink)
      m.box(0,side*.476,z+d,.967,.021,.016,ink)
    }
  } else {
    m.box(0,-.065,0,.91,.81,.91,0x543345)
    for(let i=0;i<5;i++) for(const s of [-1,1]) {
      const h=-.406+i*.178
      m.box(0,h,s*.47,.91,.142,.051,i%2?0xc68648:0xa65c36)
      m.box(s*.47,h,0,.05,.142,.91,i%2?0xa55d32:0xbc7442)
    }
    for(const s of [-1,1]) for(const t of [-1,1]) {
      m.box(s*.453,-.012,t*.453,.092,.96,.092,0x623435)
      m.box(s*.448,.405,t*.448,.103,.05,.103,0xd59a56)
    }
    m.box(0,.404,0,.926,.163,.925,0x29655e)
    for(const s of [-1,1]) {
      m.box(.13,.27,s*.492,.565,.396,.01,0x368579)
      m.box(.13,.113,s*.494,.565,.036,.01,0xffc378)
      m.box(.13,.102,s*.4945,.075,.075,.011,0xe1ae55)
      m.box(s*.305,.489,0,.031,.017,.967,0xffd88d)
      m.box(0,.486,s*.323,.957,.016,.029,0xffcc85)
    }
  }
  const geometry=m.mesh(material).geometry
  geometry.computeVertexNormals()
  return geometry
}

// An irregular mineral band provides a stable visual cue for spin.
export function veinedStone() {
  const geometry = new T.IcosahedronGeometry(.5, 2)
  const p = geometry.getAttribute('position')
  const colors: number[] = []
  for (let i = 0; i < p.count; i++) {
    const x = p.getX(i), y = p.getY(i), z = p.getZ(i)
    // Chip a few planes off the round proxy, preserving its contact patch.
    const r=Math.min(1,.976+.018*Math.sin(21*x+18*z)+.022*Math.cos(y*17+x*5-2*z))
    p.setXYZ(i,Math.min(.47,x*r),Math.min(.44,y*(y<-.38?1:r)),Math.max(-.455,z*r))
    const seam = Math.abs(y + .46 * x + .067 * Math.sin(z * 12 + x * 4) - .1)
    const tint = new T.Color(seam < .044 ? 0xdfa867 : seam < .12 ? 0x494359 : y>.224?0xa199a2:0x74677d)
    tint.multiplyScalar(.89 + .18 * Math.cos(x * 17 - y * 24 + z * 15))
    colors.push(tint.r, tint.g, tint.b)
  }
  geometry.setAttribute('color', new T.Float32BufferAttribute(colors, 3))
  geometry.computeVertexNormals()
  return geometry
}
