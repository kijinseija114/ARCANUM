import {expect,it} from 'vitest'
import {Group,InstancedMesh,Scene,Sprite,Texture} from 'three'
import {vec3,type BasinFrame,type SceneBody,type WorldFrame} from '../../src/contracts'
import {createHeatThreads} from '../../src/field/heatThreads'
import {createMillView} from '../../src/field/millView'
import {berthRadius,landing,parcel} from '../../src/field/millRun'
import {createFieldWorld} from '../../src/world'
import {createBodies} from '../../src/field/magic/bodies'
import {createLighting} from '../../src/field/magic/lighting'

const frame:WorldFrame={tick:1,bodies:[],collisions:[],effects:[]}
const from=vec3(3,1,0),to=vec3(1,1,0)
const link={from,to,joules:120000}

it('小柴捆烧尽后，八块残材各自保留四根短木的断面和物理位置',async()=>{
  const world=await createFieldWorld({obstacles:[],props:[{
    role:'test',shape:'Cube',material:'Wood',packing:'logs',position:vec3(2,.22,1),
    size:.22,massKg:.14,heatJ:.14*1600*400,
  }]})
  const scene=new Scene(),light=createLighting(scene),bodies=createBodies(scene,false,light)
  try{
    for(let i=0;i<5100&&!world.frame.bodies.some(b=>b.fragment);i++)world.step()
    const {tick,bodies:pieces}=world.frame
    expect(pieces).toHaveLength(8)
    expect(pieces.every(b=>b.fragment&&b.packing==='logs'&&b.fuelFraction===0)).toBe(true)
    expect(pieces.reduce((sum,b)=>sum+b.massKg!,0)).toBeCloseTo(.14,8)
    bodies.upload(new Map(),tick,0,pieces)
    const mesh=scene.children.find(c=>c instanceof InstancedMesh && c.count===8 &&
      c.geometry.hasAttribute('surfaceState')) as InstancedMesh
    expect(mesh).toBeDefined()
    const ends=new Set<string>(),p=mesh.geometry.getAttribute('position')
    for(let i=0;i<p.count;i++){
      const x=p.getX(i),y=p.getY(i),z=p.getZ(i)
      expect(Math.max(Math.abs(x),Math.abs(y),Math.abs(z))).toBeLessThanOrEqual(1)
      if(z>.89 && Math.abs(x)===.5 && Math.abs(y)===.5)ends.add(x+','+y)
    }
    expect(ends.size).toBe(4)
    for(const [i,b] of pieces.entries()){
      expect(mesh.instanceMatrix.array[16*i+12]).toBeCloseTo(b.position.x,5)
      expect(mesh.geometry.getAttribute('surfaceState').getW(i)).toBe(1)
    }
  }finally{
    bodies.dispose()
    light.dispose()
    world.dispose()
  }
})

it('灯罩跟随系绳收放，近岸才亮，单独传热、离开水面或燃烧不能点亮岸灯',()=>{
  const group=new Group(),shine=new Texture(),mill=createMillView(group,shine)
  const hem=group.getObjectByName('Windlass brass hem')!
  const lamp=group.getObjectByName('Mooring lantern') as Sprite
  const pool:BasinFrame={nx:18,nz:11,dx:.2,center:vec3(0,0,.65),rimM:.175,meanLevel:.131,
    spilledKg:0,spilledJ:0,pendingJ:0,pendingKg:0,capturedKg:0,iceBreaks:0,
    cells:Array.from({length:198},(_,i)=>({
      x:i%18*.2-1.7,z:Math.floor(i/18)*.2-.35,floor:0,level:.131,kg:5.24,heatJ:0,
      temperatureC:0,iceM:0,broken:false,loadN:0,stressPa:0,displacedM3:0,
    }))}
  const box:SceneBody={...parcel,handle:{kind:'Entity',id:11,generation:1},velocity:vec3(0,0,0),
    color:{kind:'Color',r:.8,g:.5,b:.2},rotation:{x:0,y:0,z:0,w:1}}
  const draw=(distance:number,burning=false,y=.131+box.size)=>{
    const b={...box,position:vec3(landing.x-distance,y,landing.z),burning}
    mill.update({...frame,bodies:[b],basins:[pool,pool,pool],heatLinks:[link]})
    return hem.position.y
  }
  const initial=draw(1.65)
  expect(lamp.visible).toBe(false)
  const approaching=draw(berthRadius+.12)
  expect(approaching).toBeGreaterThan(initial)
  expect(lamp.visible).toBe(false)
  expect(draw(berthRadius-.02)).toBeGreaterThan(approaching)
  expect(lamp.visible).toBe(true)
  const near=lamp.material.opacity
  draw(.33)
  expect(lamp.material.opacity).toBeGreaterThan(near)
  expect(draw(berthRadius+.12)).toBeCloseTo(approaching)
  expect(lamp.visible).toBe(false)
  draw(.33,true)
  expect(lamp.visible).toBe(false)
  draw(.33,false,2)
  expect(lamp.visible).toBe(false)
  mill.dispose()
  shine.dispose()
  expect(group.children).toHaveLength(0)
})

it('木柴只在实际收到足量邻火辐射时显出热星，移开火源后不残留',()=>{
  const scene=new Scene(),threads=createHeatThreads(scene,{matches:false})
  const mesh=scene.children[0] as InstancedMesh
  const wood:SceneBody={shape:'Cube',material:'Wood',packing:'logs',role:'test',size:.22,
    handle:{kind:'Entity',id:10,generation:1},position:to,velocity:vec3(0,0,0),
    color:{kind:'Color',r:1,g:.6,b:.4},rotation:{x:0,y:0,z:0,w:1}}
  const draw=(tick:number,joules:number,burning=false)=>{
    threads.tick({...frame,tick,bodies:[{...wood,burning,radiantContact:joules?{from,joules}:undefined}]})
    threads.update()
    return mesh.count
  }
  expect(draw(1,15)).toBe(0)
  expect(draw(2,310)).toBeGreaterThan(5)
  const before=mesh.instanceMatrix.array[12]
  draw(4,310)
  expect(mesh.instanceMatrix.array[12]).toBeLessThan(before)
  expect(draw(5,0)).toBe(0)
  expect(draw(6,310,true)).toBe(0)
  threads.dispose()
})

it('热端和冷端只有在热量实际转移时才连成一线，跳帧能看见，重置后不留痕',()=>{
  const scene=new Scene(),threads=createHeatThreads(scene,{matches:false})
  const mesh=scene.children[0] as InstancedMesh
  const x=(i:number)=>mesh.instanceMatrix.array[i*16+12]
  threads.tick(frame)
  threads.update({charging:true,art:'cold',strength:1,path:[],resonance:{from,to,alpha:1,other:{kind:'body',id:2,generation:1}}})
  expect(mesh.count).toBe(20)
  for(let i=0;i<mesh.count;i++)expect(Math.abs(x(i)-2)).toBeGreaterThan(.17)
  threads.update()
  expect(mesh.visible).toBe(false)
  threads.tick({...frame,tick:2,heatLinks:[{...link,joules:0}]})
  threads.update()
  expect(mesh.count).toBe(0)
  const delivered={...frame,tick:3,heatLinks:[link]}
  threads.tick(delivered)
  threads.tick(delivered)
  threads.tick({...frame,tick:14})
  threads.update()
  expect(mesh.count).toBe(31)
  expect(x(0)).toBe(3)
  expect(x(15)).toBe(2)
  expect(x(30)).toBe(1)
  const peak=()=>{
    const r=Array.from({length:31},(_,i)=>mesh.instanceColor!.getY(i))
    return x(r.indexOf(Math.max(...r)))
  }
  const first=peak()
  threads.tick({...frame,tick:30})
  threads.update()
  expect(peak()).toBeLessThan(first)
  threads.tick({...frame,tick:59})
  threads.update()
  expect(mesh.count).toBe(32)
  expect(x(31)).toBe(1)
  threads.tick({...frame,tick:97})
  threads.update()
  expect(mesh.visible).toBe(false)
  threads.tick({...delivered,tick:98,heatLinks:Array(40).fill(link)})
  threads.update()
  expect(mesh.count).toBeLessThanOrEqual(8*32)
  threads.tick(frame)
  threads.update()
  expect(mesh.visible).toBe(false)
  threads.dispose()
  expect(scene.children).toHaveLength(0)
})

it('从冷处往回划时仍从热端起亮，预览停在缺口，真实传热才越过缺口并在身后收暗',()=>{
  const scene=new Scene(),threads=createHeatThreads(scene,{matches:false})
  const mesh=scene.children[0] as InstancedMesh
  const position=(i:number)=>mesh.instanceMatrix.array[i*16+12]
  const brightness=(i:number)=>mesh.instanceColor!.getY(i)
  const peak=()=>{
    const values=Array.from({length:mesh.count},(_,i)=>brightness(i))
    return position(values.indexOf(Math.max(...values)))
  }
  const preview=(tick:number)=>{
    threads.tick({...frame,tick})
    threads.update({charging:true,point:to,end:from,heatFlow:-1,art:'cold',strength:1,path:[]})
    return peak()
  }
  const early=preview(4)
  expect(early).toBeGreaterThan(2.5)
  const late=preview(34)
  expect(late).toBeLessThan(early)
  expect(late).toBeGreaterThan(2)
  for(let i=0;i<mesh.count;i++)expect(Math.abs(position(i)-2)).toBeGreaterThan(.1)
  threads.tick({...frame,tick:40,heatLinks:[link]})
  threads.update()
  const hot=brightness(0)
  threads.tick({...frame,tick:82})
  threads.update()
  expect(peak()).toBeLessThan(2)
  expect(brightness(0)).toBeLessThan(hot*.2)
  expect(brightness(17)).toBeGreaterThan(brightness(0))
  threads.dispose()
})

it('减少动态效果时保留两端色差，连接没有移动亮点',()=>{
  const scene=new Scene(),threads=createHeatThreads(scene,{matches:true})
  const mesh=scene.children[0] as InstancedMesh
  threads.tick({...frame,heatLinks:[link]})
  threads.update()
  const color=mesh.instanceColor!.array.slice()
  expect(color[0]).toBeGreaterThan(color[2])
  expect(color[90]).toBeLessThan(color[92])
  threads.tick({...frame,tick:42})
  threads.update()
  expect(mesh.count).toBe(31)
  expect(mesh.instanceColor!.array).toEqual(color)
  threads.dispose()
})

it('蓄力仅呈现室内热端的预览，撤手即消散，排热后保留一阵暖流',()=>{
  const scene=new Scene(),threads=createHeatThreads(scene,{matches:false})
  const mesh=scene.children[0] as InstancedMesh
  const space={center:vec3(3,1.25,0),half:vec3(1,1.25,.55),yaw:Math.PI/4}
  const exhaust={point:vec3(3,.4,0),radius:.4,heatJ:800000,workJ:256000,pressureRisePa:18000,space}
  const hold={charging:true,art:'cold' as const,strength:1,path:[],exhaust}
  threads.tick(frame)
  threads.update({...hold,blocked:true})
  expect(mesh.visible).toBe(false)
  threads.update({...hold,exhaust:{...exhaust,space:undefined,pressureRisePa:0}})
  expect(mesh.visible).toBe(false)
  const ymax=()=>Math.max(...Array.from({length:mesh.count},(_,i)=>mesh.instanceMatrix.array[i*16+13]))
  threads.update({...hold,exhaust:{...exhaust,pressureRisePa:2000}})
  const low=ymax()
  threads.update(hold)
  expect(ymax()).toBeGreaterThan(low+.6)
  expect(ymax()).toBeLessThan(2.5)
  const count=mesh.count
  const window={part:'window' as const,center:vec3(4,1,0),half:vec3(.5,.5,.06),yaw:0,
    open:false,broken:false,integrity:1,stressPa:0}
  const connected={...hold,exhaust:{...exhaust,space:{...space,windows:[1]}}}
  threads.update(connected,[window,{...window,open:true}])
  expect(mesh.count).toBe(count)
  threads.update(connected,[window,{...window,broken:true}])
  expect(mesh.count).toBe(count)
  threads.update(connected,[window,window])
  expect(mesh.count).toBeGreaterThan(count)
  threads.update()
  expect(mesh.visible).toBe(false)
  threads.tick({...frame,tick:2,heatExhaust:[exhaust]})
  threads.tick({...frame,tick:37})
  threads.update()
  expect(mesh.visible).toBe(true)
  for(let i=0;i<mesh.count;i++){
    const x=mesh.instanceMatrix.array[i*16+12]-3,z=mesh.instanceMatrix.array[i*16+14]
    expect(Math.abs(x-z)*Math.SQRT1_2).toBeLessThan(1)
    expect(Math.abs(x+z)*Math.SQRT1_2).toBeLessThan(.55)
  }
  threads.tick({...frame,tick:80})
  threads.update()
  expect(mesh.visible).toBe(false)
  threads.dispose()
})
