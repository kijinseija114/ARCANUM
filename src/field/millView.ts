import * as T from 'three'
import type {WorldFrame} from '../contracts'
import {reducedMotion} from '../rendering/shared'
import {Masonry,type Point} from './village/geometry'
import {berthRadius,lamp,landing,millRun,parcel,shelf,windlass} from './millRun'
import type {Focus} from './hand'
import {gatePoint} from './contact'
import {westPipe} from './commons'

const gold=0xf0b55b,oak=0x64363b,blue=0x18394b,light=0xffedac,enamel=0x24b9b0
const tau=Math.PI*2
const initialLength=Math.hypot(parcel.position.x-landing.x,parcel.position.z-landing.z)
const dockedLength=landing.halfX+parcel.size

function dock(m:Masonry) {
  const {x,z,halfZ}=landing
  m.frame(x,0,z)
  for(const y of [.206,.299]) {
    m.box(0,y,0,.125,.077,halfZ*2,oak)
    m.box(-.065,y,0,.009,.019,halfZ*2,gold)
  }
  for(const side of [-1,1]) {
    const end=side*(halfZ-.04)
    m.beam([0,0,end],[0,.363,end],.067,.056,blue,8)
    m.beam([0,.334,end],[0,.369,end],.067,.062,gold,8,light)
  }
  // A timber gallows and a square paper lantern under green tiles.
  // Leave daylight between that fixed frame and the turning wheel.
  // Carry the shade on the channel side. The old outboard upright hid
  // the bathhouse stone from the approach across the square.
  m.box(-.214,.6,-.052,.068,1.09,.088,oak)
  m.box(-.11,.25,-.052,.29,.073,.099,oak)
  m.box(-.058,1.047,-.052,.46,.055,.094,oak)
  m.beam([-.214,.88,-.052],[-.059,1.053,-.052],.031,.031,gold,5)
  m.beam([0,.83,0],[0,1.04,-.052],.018,.018,gold,6)
  for(const h of [.537,.845]){
    m.box(0,h,0,.399,.032,.372,blue)
    m.box(0,h+.014,0,.386,.01,.368,gold)
  }
  for(const side of [-1,1]){
    for(const d of [-1,1])m.box(side*.159,.699,d*.149,.027,.304,.027,oak)
    m.box(side*.078,.694,.148,.009,.294,.012,0x976339)
  }
  m.box(0,.88,0,.433,.043,.413,0x154b50)
  m.box(0,.913,0,.348,.035,.333,0x287779)
  m.box(0,.939,0,.248,.024,.224,0x46998b)
  m.frame()
}

function reel(m:Masonry) {
  m.beam([0,0,-.16],[0,0,.094],.122,.122,oak,12)
  for(let i=0;i<6;i++) {
    const d=-.144+i*.036
    m.beam([0,0,d],[0,0,d+.03],.141,.141,i%2?gold:light,12)
  }
  for(const d of [-.166,.07])m.beam([0,0,d],[0,0,d+.023],.171,.171,blue,12)
  const onRim=(i:number,r:number,z:number):Point=>[r*Math.cos(i*tau/16),r*Math.sin(i*tau/16),z]
  for(let i=0;i<16;i++){
    m.beam(onRim(i,.209,.107),onRim(i+1,.209,.107),.037,.037,enamel,6)
    if(i%2===0)m.beam([0,0,.11],onRim(i,.228,.11),.016,.022,light,6)
  }
  m.beam([0,0,.09],[0,0,.148],.066,.061,gold,8)
  m.beam([.018,0,.15],[.206,0,.15],.033,.024,oak,6)
  m.beam([.206,0,.135],[.206,0,.252],.041,.036,gold,8)
  m.beam([.206,0,.236],[.206,0,.272],.047,.047,light,8)
}

// Dynamic winding line. Each segment has a fixed world-space diameter
// even in portrait. Reel rotation is tied to the paid-out length.
function createLine(parent:T.Group) {
  const cord=new T.InstancedMesh(new T.CylinderGeometry(1,1,1,6),new T.MeshBasicMaterial(),36)
  cord.frustumCulled=false
  const a=new T.Vector3(),b=new T.Vector3(),axis=new T.Vector3(),up=new T.Vector3(0,1,0)
  const m=new T.Matrix4(),rot=new T.Quaternion(),scale=new T.Vector3(),ink=new T.Color()
  parent.add(cord)
  return {
    update(run:ReturnType<typeof millRun>,active:boolean,phase:number,wound:number) {
      cord.visible=!!run?.tethered
      if(!run?.tethered)return
      const {position,rotation}=run.box
      const knot=a.set(0,parcel.size*.91,0).applyQuaternion(rotation).add(position)
      const startY=Math.max(knot.y,run.level+.042)
      const x=knot.x,z=knot.z
      a.y=startY
      const n=cord.count=Math.min(36,Math.max(6,Math.ceil(run.distance*13)))
      for(let i=0;i<n;i++){
        const t=(i+1)/n,sag=4*t*(1-t)
        b.set(x+(windlass.x-x)*t,
          Math.max(run.level+.031,startY+(windlass.y-startY)*t-.146*(1-.75*wound)*sag),
          z+(windlass.z-z)*t+(active?.19:.306)*(1-.84*wound)*sag)
        axis.subVectors(b,a)
        const thick=i%6===1
        const r=thick?.044:.02
        scale.set(r,axis.length()+.005,r)
        rot.setFromUnitVectors(up,axis.normalize())
        m.compose(axis.addVectors(a,b).multiplyScalar(.5),rot,scale)
        cord.setMatrixAt(i,m)
        const lit=active&&Math.abs(t-phase)<.14
        // The brass bindings travel with the rope, paid out from the
        // float. They don't all flash on at the moment the lamp lights.
        const brass=thick || i===0
        cord.setColorAt(i,ink.setHex(lit?0xfffbc1:brass?light:i%2?0xae7342:0xd79e5d)
          .multiplyScalar(lit?2:brass?.88+.67*wound:.84+.18*wound))
        a.copy(b)
      }
      cord.instanceMatrix.needsUpdate=true
      cord.instanceColor!.needsUpdate=true
    },
    dispose(){cord.removeFromParent();cord.geometry.dispose();cord.material.dispose();cord.dispose()},
  }
}

function frost(m:Masonry) {
  for(let j=0;j<4;j++) {
    m.frame(0,0,0,j*tau/4)
    for(let i=-3;i<=3;i++){
      const x=i*.052,d=parcel.size+.021
      const k=.118+.095*Math.sin(i*8.4+j*3.2)**2
      m.beam([x,0,d],[x+.02*Math.sin(j+i*5),k,d+.021],.06,.002,
        i%2?0x298ccc:0x54d4ef,5,0xf1ffff)
    }
  }
}

// Fit the pressure gauge to the two-necked warmer in its own local frame.
function pressureDial(m:Masonry) {
  for(const x of [-.30,.30]){
    for(const y of [-.052,.138,.192]){
      m.beam([x,y,0],[x,y+.028,0],.124,.124,0x344853,8)
      m.beam([x,y+.012,0],[x,y+.021,0],.127,.127,0xb4764c,8)
    }
  }
  m.beam([0,-.155,.079],[0,-.041,.079],.04,.04,blue,6)
  m.beam([0,-.032,.055],[0,-.032,.11],.155,.155,blue,16)
  m.beam([0,-.032,.11],[0,-.032,.116],.132,.132,0xffe5ad,16)
  for(let i=-3;i<=3;i++){
    const a=i*.58
    const edge=(r:number):Point=>[Math.sin(a)*r,Math.cos(a)*r-.032,.12]
    m.beam(edge(.091),edge(.122),.007,.009,i>1?0xc74935:blue,4)
  }
}

export function createMillView(parent:T.Group,shine:T.Texture) {
  const fittings=new T.MeshBasicMaterial({vertexColors:true,side:T.DoubleSide})
  const ice=new T.MeshBasicMaterial({vertexColors:true,side:T.DoubleSide,transparent:true,opacity:.88})
  const part=(build:(m:Masonry)=>void,mat=fittings)=>{
    const m=new Masonry()
    build(m)
    const mesh=m.mesh(mat)
    parent.add(mesh)
    return mesh
  }
  const pier=part(dock),drum=part(reel),rime=part(frost,ice)
  const dial=part(pressureDial)
  const needle=part(m=>{
    m.beam([0,0,0],[0,.108,0],.017,.006,0xa33325,4)
    m.beam([0,0,0],[0,0,.012],.023,.023,blue,8)
  })
  dial.add(needle)
  needle.position.set(0,-.032,.127)
  const line=createLine(parent)
  drum.position.copy(windlass)
  rime.renderOrder=9
  const glass=new T.MeshBasicMaterial()
  const lantern=part(m=>{
    m.box(0,.04,0,.32,.306,.294,0xffffff)
  },glass)
  lantern.position.copy(lamp)
  // A dark roller shade uncovers the paper as the drum winds in. Its
  // brass weight follows the lower edge, including during a reversal.
  const shade=part(m=>{
    m.box(0,-.144,0,.334,.288,.31,blue)
    for(const y of [-.064,-.141,-.218])m.box(0,y,0,.339,.018,.316,0x315964)
  })
  const hem=part(m=>{
    m.box(0,0,0,.353,.032,.33,gold)
    m.box(0,-.017,0,.351,.012,.329,light)
  })
  shade.name='Windlass shutter'
  hem.name='Windlass brass hem'
  shade.position.copy(lamp)
  shade.position.y+=.188
  hem.position.copy(shade.position)
  const glow=new T.Sprite(new T.SpriteMaterial({map:shine,color:0xffbe55,transparent:true,blending:T.AdditiveBlending,depthWrite:false}))
  glow.position.copy(lamp)
  glow.position.z+=.16
  glow.name='Mooring lantern'
  glow.renderOrder=12
  const echo=new T.Sprite(new T.SpriteMaterial({map:shine,color:0x89fff2,transparent:true,blending:T.AdditiveBlending,depthWrite:false}))
  echo.renderOrder=12
  // The receiver casts a pool of light only while occupied. Its size
  // and the lit waterline distinguish arrival even without colour.
  const reflection=new T.Mesh(new T.PlaneGeometry(.68,.76),new T.MeshBasicMaterial({
    map:shine,color:0xffb94e,transparent:true,blending:T.AdditiveBlending,depthWrite:false,
  }))
  reflection.rotation.x=-Math.PI/2
  reflection.renderOrder=10
  const wake=new T.Mesh(new T.RingGeometry(.96,1,36),new T.MeshBasicMaterial({
    color:0xd5ffff,side:T.DoubleSide,transparent:true,depthWrite:false,
  }))
  wake.rotation.x=-Math.PI/2
  wake.renderOrder=10
  const beads=new T.InstancedMesh(new T.OctahedronGeometry(1),new T.MeshBasicMaterial(),24)
  beads.frustumCulled=false
  parent.add(glow,echo,reflection,wake,beads)
  const paths=[new T.CatmullRomCurve3(westPipe.map(p=>new T.Vector3(...p))),new T.CatmullRomCurve3([
    new T.Vector3(-2.11,.34,.56),new T.Vector3(-1.94,.34,.56),
    new T.Vector3(-1.91,.21,.64),new T.Vector3(-1.7,.16,.65),
  ])]
  const matrix=new T.Matrix4(),pos=new T.Vector3()
  const colours=[new T.Color(0xffb452),new T.Color(0x5bfce5)]

  function update(frame:WorldFrame,focus?:Focus) {
    const run=millRun(frame),still=!!reducedMotion?.matches
    const warmer=frame.vessels?.find(v=>v.dx>.1)
    dial.visible=!!warmer
    if(warmer){
      dial.position.copy(warmer.center)
      dial.quaternion.copy(warmer.rotation)
      needle.rotation.z=-T.MathUtils.clamp(((warmer.pressurePa??101325)-101325)/22000,-1.75,1.75)
    }
    const ref=focus?.hit?.ref
    const onBox=run && (ref?.kind==='body' && ref.id===run.box.handle.id ||
      run.rime>0 && ref?.kind==='basin' && ref.id===shelf.channel && ref.cell===run.cell)
    const matched=!!run?.linked && (!!focus?.berth || !!onBox && !focus?.blocked)
    const wound=run?.tethered?T.MathUtils.clamp((initialLength-run.distance)/(initialLength-dockedLength),0,1):0
    const lightLevel=run?.arrived?1-T.MathUtils.smoothstep(run.distance,dockedLength,berthRadius):0
    line.update(run,matched&&!still,frame.tick%66/66,wound)
    drum.rotation.z=run?.tethered?-run.distance/.135:0
    shade.scale.y=1-.965*wound
    hem.position.y=shade.position.y-.288*shade.scale.y
    rime.visible=!!run?.rime
    wake.visible=!!run?.afloat && !run.rime
    echo.visible=!!run && matched && !run.arrived
    if(run){
      const {box,level}=run,p=box.position
      // The glass and its reflection only turn amber on real arrival.
      echo.scale.setScalar(focus?.berth?.91:.55)
      echo.material.opacity=focus?.berth?.86:.44
      if(focus?.berth) {
        echo.position.copy(p)
        echo.position.y+=box.size
      } else echo.position.copy(glow.position)
      rime.position.set(p.x,run.level,p.z)
      rime.scale.y=run.rime
      wake.position.set(p.x,level+.008,p.z)
      wake.material.color.setHex(run.arrived?0xffde8c:0xd5ffff)
      reflection.position.set(landing.x+.39*(p.x-landing.x),level+.012,landing.z+.39*(p.z-landing.z))
      reflection.scale.setScalar(.52+.42*lightLevel)
      reflection.material.opacity=.35+.47*lightLevel
      const phase=still?.32:frame.tick%75/75
      wake.scale.setScalar(.227+.16*phase)
      wake.material.opacity=(1-phase)*.81
    }
    glass.color.setHex(run?.arrived?0xffdc71:matched?0x469da4:0x385963)
    if(run?.arrived)glass.color.multiplyScalar(.63+.37*lightLevel)
    reflection.visible=glow.visible=!!run?.arrived
    glow.scale.setScalar(.83+.68*lightLevel)
    glow.material.opacity=.27+.45*lightLevel

    // The independent supplies have matching pairs of enamel fittings.
    // Liquid marks follow measured throughput, stopping with the actual flow.
    beads.count=0
    paths.forEach((path,i)=>{
      const b=frame.basins?.[i?3:1],pipe=b?.pipe
      if(!b || !pipe) return
      const dot=(x:number,y:number,z:number,r:number)=>{
        beads.setMatrixAt(beads.count,matrix.makeScale(r,r,r).setPosition(x,y,z))
        beads.setColorAt(beads.count++,colours[i])
      }
      const handle=gatePoint(b)
      dot(handle.x,handle.y,handle.z+.071,pipe.opening?.063:.033)
      const target=frame.basins?.[pipe.target!]
      const inlet=target?.cells[Math.floor(target.nz/2)*target.nx]
      if(inlet) dot(inlet.x,inlet.level+.022,inlet.z,pipe.opening?.052:.026)
      if(Math.abs(pipe.speed)<.015) return
      for(let j=0;j<9;j++){
        path.getPoint((j/9+(still?0:pipe.drainedKg*.22))%1,pos)
        dot(pos.x,pos.y+.026,pos.z,.026)
      }
    })
    beads.instanceMatrix.needsUpdate=true
    if(beads.instanceColor)beads.instanceColor.needsUpdate=true
  }
  return {update,dispose(){
    line.dispose()
    for(const mesh of [pier,drum,rime,dial,needle,lantern,shade,hem,wake,reflection,beads]) {
      mesh.removeFromParent()
      mesh.geometry.dispose()
    }
    glow.removeFromParent()
    echo.removeFromParent()
    beads.dispose()
    for(const m of [glass,fittings,ice,glow.material,echo.material,wake.material,reflection.material,beads.material])m.dispose()
  }}
}
