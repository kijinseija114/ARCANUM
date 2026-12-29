import * as T from 'three'
import {coverKey,type MemberSpec} from '../../contracts'
import {buildDryingHouse,dryingHouse} from '../village/dryingHouse'
import {buildingAtlas} from '../village/architecture'
import {buildVillageVerge} from '../village/shops'
import {Masonry} from '../village/geometry'
import {dice} from '../village/paint'
import {bindLivingMesh} from './livingMesh'
import {boulder,tuft} from './wildKit'
import {visible,type Verge} from './verge'

function silhouette(m:Masonry,s:MemberSpec,seed:number){
  const {center:p,half:h,kind}=s
  m.frame(p.x,p.y,p.z,s.yaw)
  m.bind(s.key)
  if(kind==='crown'){
    for(let k=0;k<7;k++){
      const a=2.4*k,r=.74*(1-k/8)
      boulder(m,[Math.sin(a)*h.x*r,(k/6-.62)*h.y,Math.cos(a)*h.z*r],[h.x*.78,h.y*.61,h.z*.78],
        k%2?[0x2c5655,0x68a65b,0xd9de61]:[0x214e54,0x419462,0xa2d769],seed+k,5)
    }
  }else if(kind==='trunk'){
    m.beam([0,-h.y-.17,0],[0,h.y+.22,0],h.x*1.1,h.x*.68,0x483847,6,0x98604e)
    for(const t of [-1,1])m.beam([0,h.y*.36,0],[t*h.x*2.7,h.y+.76,t*h.z],h.x*.69,.072,0x643f36,5)
  }else{
    const dark=kind==='masonry'?0x535661:kind==='roof'?0x295063:0x734337
    const light=kind==='masonry'?0xa2a1ae:kind==='roof'?0x438187:kind==='straw'?0xebad40:0xb77c45
    m.box(0,0,0,2*h.x,2*h.y,2*h.z,dark)
    m.box(0,h.y*.69,0,2*h.x+.033,h.y*.51,2*h.z+.033,light)
  }
  m.bind()
}

function build(bank:Verge){
  const {edge,area,spec}=bank
  const m=new Masonry(true),inView=(x:number,z:number)=>visible(edge,x,z)
  const village=edge.id==='village'
  if(village)buildVillageVerge(m,inView)
  const dry=new Set(dryingHouse.map(k=>k.key))
  const house=spec?.members?.some(p=>dry.has(p.key)&&inView(p.center.x,p.center.z))
  if(house)buildDryingHouse(m)
  bank.draw?.(m,inView)
  const rand=dice(1099+edge.peer)
  if(!bank.draw)for(const p of spec?.members??[]){
    const {x,z}=p.center
    if(!inView(x,z)||house&&dry.has(p.key))continue
    if(village&&(p.key.startsWith('shop')||p.key.startsWith('lamp')))continue
    silhouette(m,p,1+Math.floor(6000*rand()))
  }
  m.frame()
  for(const b of spec?.beds??[]){
    for(let z=Math.floor(b.z0);z<b.z1;z++)for(let x=Math.floor(b.x0);x<b.x1;x++){
      if(!inView(x+.5,z+.5))continue
      m.bind(coverKey(x,z))
      const wheat=b.kind==='wheat'
      for(let j=0;j<(wheat?4:2);j++){
        const u=x+.18+.64*rand(),w=z+.18+.64*rand()
        const h=(.73+.33*rand())*(b.height??(wheat?.94:b.kind==='grass'?.49:.89))
        tuft(m,rand,[u,area.height(u,w),w],h,wheat?0x9b5935:0x336653,wheat?0xffdb6f:0xbed94a,5,.21)
      }
    }
  }
  if(!m.vertexCount)return
  const mesh=m.mesh(new T.MeshBasicMaterial({vertexColors:true,side:T.DoubleSide,
    map:village?buildingAtlas():null}))
  const p=edge.here(0,0)
  mesh.name='远岸 · '+edge.id
  mesh.position.set(p.x,0,p.z)
  mesh.rotation.y=-edge.yaw
  mesh.castShadow=true
  // A neighbouring canopy is outside the local camera collision grid.
  // When the boom projects into that chart, clip its foreground right
  // up to the shared edge, not just the lens's usual 5 cm near plane.
  const near={value:0}
  mesh.material.onBeforeCompile=shader=>{
    shader.uniforms.vergeNear=near
    shader.fragmentShader='uniform float vergeNear;\n'+shader.fragmentShader.replace(
      /void\s+main\s*\(\s*\)\s*\{/, '$&\n if (gl_FragCoord.w * vergeNear > 1.) discard;')
  }
  const animate=bindLivingMesh(mesh.geometry,spec)
  return {mesh,animate,near}
}

// Keep vertex spans in the original coordinate system for the lifetime
// of the current view. The neighbour still owns every root and beam.
export function createVergeView(scene:T.Scene,structure?:(mat:T.Material)=>void){
  const parts=new Map<Verge['edge'],ReturnType<typeof build>>()
  function update(banks:readonly Verge[],time:number,color:T.Color,exposure:number,eye?:T.Vector3){
    for(const [edge,p] of parts)if(!banks.some(b=>b.edge===edge)){
      if(p){
        p.mesh.removeFromParent()
        p.mesh.material.map?.dispose()
        p.mesh.material.dispose()
        p.mesh.geometry.dispose()
      }
      parts.delete(edge)
    }
    for(const b of banks){
      if(!parts.has(b.edge)){
        const p=build(b)
        if(p){
          structure?.(p.mesh.material)
          scene.add(p.mesh)
        }
        parts.set(b.edge,p)
      }
      const p=parts.get(b.edge)
      if(!p)continue
      p.near.value=eye?Math.max(.16,1.45-b.edge.distance(eye.x,eye.z)):0
      p.mesh.material.color.copy(color).multiplyScalar(exposure)
      p.animate?.(time,b.frame)
    }
  }
  return {update,dispose:()=>update([],0,new T.Color(),1)}
}
