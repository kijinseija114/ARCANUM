import * as T from 'three'
import type {StreetFace} from '../../contracts/world'
import {Masonry} from '../village/geometry'

// The closed leaf is part of the district batch. A recess hides its
// paint only while the two pairs of folding leaves are in motion,
// open, or gone. Draw all houses in at most three calls.
export function createStreetView(scene:T.Scene,bind:(m:T.Material)=>void){
  const mat=new T.MeshBasicMaterial({side:T.DoubleSide,vertexColors:true})
  bind(mat)
  const m=new Masonry()
  const batch=(name:string,n:number)=>{
    const mesh=new T.InstancedMesh(m.mesh(mat).geometry,mat,n)
    mesh.name=name
    mesh.count=0
    mesh.visible=mesh.frustumCulled=false
    mesh.instanceMatrix.setUsage(T.DynamicDrawUsage)
    scene.add(mesh)
    return mesh
  }
  const wood=0x512738,oak=0x834138,gold=0xf5b165
  m.panel(0,-1,0,2,2,0x5a3440,undefined,0x130f26)
  m.panel(0,-.69,.004,1.69,1.56,0x281d32,undefined,0x17182b)
  // Receding screens, low shelves and lamplight behind the shutters.
  // All details stay inside the frame even seen from a side street.
  m.panel(0,-.23,.005,.98,.78,0xa85e47,undefined,0x39263a)
  for(let k=-3;k<=3;k++)m.panel(.16*k,-.23,.006,.024,.79,0x321d31)
  for(const y of [-.23,.07,.39,.54])m.panel(0,y,.007,1.09,.038,0x271a2c)
  m.panel(0,-.54,.008,1.2,.27,0x372030,undefined,0x21192e)
  m.panel(0,-.29,.009,1.16,.036,0x854238,undefined,0xaa6544)
  for(const s of [-1,1]){
    m.panel(.55*s,-.52,.01,.077,1.18,0x582e33,undefined,0x24172b)
    m.quad([s*.59,.65,.01],[s*.89,.92,.01],[s*.89,.77,.01],[s*.59,.52,.01],0x6b3c40,undefined,0x342135)
    for(let k=0;k<3;k++){
      const x=s*(.11+k*.139),h=.09+.067*((k+1)%2)
      m.panel(x,-.24,.012,.107,h,0x462b37,undefined,s===1?0xa95d46:0x477070)
      m.panel(x,h-.249,.013,.101,.021,0xcb8e55)
    }
  }
  m.panel(.264,.45,.012,.019,.44,0x492936)
  m.panel(.264,.24,.013,.161,.235,0xf9ae61,undefined,0xffcf7f)
  for(const y of [.21,.465])m.panel(.264,y,.014,.18,.038,0x8a4636)
  m.quad([-1,-1,.01],[1,-1,.01],[.63,-.53,.01],[-.63,-.53,.01],0x814338,undefined,0x312134)
  for(let k=-2;k<=2;k++){
    const x=.39*k
    m.quad([x,-.98,.013],[x+.016,-.98,.013],[x*.64+.009,-.53,.013],[x*.64,-.53,.013],0x4b2936)
  }
  for(const s of [-1,1]){
    m.panel(.65*s,-.56,.014,.045,1.42,0x693538,undefined,0x23172a)
    m.box(.966*s,0,.028,.073,2,.039,wood)
    m.box(0,.953*s,.032,2,.083,.043,s===1?wood:oak)
  }
  m.panel(0,-.535,.016,1.35,.034,0xb56349)
  const inside=batch('临街门窗 · 洞口',192)
  m.box(0,0,0,.985,1.93,.045,oak)
  for(const side of [-1,1]){
    m.box(side*.45,0,0,.09,1.96,.071,wood)
    m.box(0,side*.876,0,.94,.076,.073,wood)
    m.box(0,0,side*.029,.83,1.58,.01,0xa96043)
    m.box(0,.17,side*.037,.83,1.17,.01,0xffc077)
    for(let i=-2;i<=2;i++)m.box(0,.17+.285*i,side*.05,.88,.043,.022,wood)
    m.box(0,.17,side*.05,.058,1.18,.025,wood)
    m.box(0,-.63,side*.053,.18,.054,.029,gold)
  }
  const leaves=batch('临街门窗 · 折扇',768)
  for(const s of [-1,1])for(let k=0;k<5;k++){
    const x=.38*k-.8
    m.quad([x,s*.94,.037],[x+.17,s*.94,.037],[x+.059,s*(.79-.12*Math.cos(k*7+s)),.047],
      [x+.042,s*.66,.051],wood,undefined,k%2?0xb47047:0xda9f56)
  }
  const splinters=batch('临街门窗 · 断茬',192)
  const all=[inside,leaves,splinters]
  const pivot=new T.Matrix4(),local=new T.Matrix4(),t=new T.Matrix4()
  let last:readonly StreetFace[]|undefined
  let moving=false
  const openness:number[]=[]
  function update(dt:number,faces?:readonly StreetFace[],reduced=false){
    if(faces===last&&!moving)return
    for(const b of all)b.count=0
    moving=false
    if(!faces)openness.length=0
    for(const [index,p] of (faces??[]).entries()){
      const target=p.open||p.broken?1:0,old=openness[index]??target
      const k=openness[index]=reduced||p.broken?target:
        old+Math.min(1,dt*3.7,Math.abs(target-old))*Math.sign(target-old)
      moving||=k!==target
      if(!k||inside.count>=inside.instanceMatrix.count)continue
      const {x:w,y:h}=p.half
      pivot.makeRotationY(p.yaw).setPosition(p.center.x,p.center.y,p.center.z)
      t.multiplyMatrices(pivot,local.makeScale(w,h,1))
      inside.setMatrixAt(inside.count++,t)
      if(p.broken){splinters.setMatrixAt(splinters.count++,t);continue}
      const angle=1.465*k*k*(3-2*k),c=Math.cos(angle),s=Math.sin(angle)
      for(const side of [-1,1])for(const fold of [-1,1]){
        const x=side*w*(1-(.5+.25*fold)*c),z=.069+w*.25*s
        local.makeRotationY(-angle*fold*side).setPosition(x,0,z)
        t.multiplyMatrices(pivot,local).scale(size.set(w*.5,h,1))
        leaves.setMatrixAt(leaves.count++,t)
      }
    }
    last=faces
    for(const b of all){
      b.visible=b.count>0
      if(!b.visible)continue
      b.instanceMatrix.clearUpdateRanges()
      b.instanceMatrix.addUpdateRange(0,16*b.count)
      b.instanceMatrix.needsUpdate=true
    }
  }
  const size=new T.Vector3()
  return {update,dispose(){
    for(const b of all){b.removeFromParent();b.geometry.dispose();b.dispose()}
    mat.dispose()
  }}
}
