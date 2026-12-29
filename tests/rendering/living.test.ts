import * as T from 'three'
import {expect,it} from 'vitest'
import {coverKey,vec3} from '../../src/contracts'
import {createFieldWorld} from '../../src/world'
import {fieldOptions,chapters,freeIndex} from '../../src/field/journey'
import {loadRegion} from '../../src/field/regions'
import {farm} from '../../src/field/regions/farm'
import {bindLivingMesh} from '../../src/field/regions/livingMesh'
import {addLanterns} from '../../src/field/regions/lanterns'
import {Masonry} from '../../src/field/village/geometry'
import {createLighting} from '../../src/field/magic/lighting'
import {createOutdoorView} from '../../src/field/magic/outdoors'

it.each(['academy','sanctum','capital','mine','meadow','desert','snow'] as const)(
  '%s 每个物理构件都有驱动原场景的顶点，远景不重复绑定',async id=>{
    const {model}=await loadRegion(id)
    const targets=new Set(model!.outdoors!.members!.map(m=>m.key))
    const roots=new Set<string>()
    const m=new Masonry(true),material=new T.MeshBasicMaterial(),keys=new Set<string>()
    try{
      for(const block of model!.blocks??[model!]){
        m.frame()
        block.build(m)
        const g=m.mesh(material).geometry
        for(const span of g.userData.spans??[]){
          if(span.key.startsWith('@')){roots.add(span.key);continue}
          keys.add(span.key)
          expect(span.end).toBeGreaterThan(span.start)
          expect(span.end).toBeLessThanOrEqual(g.getAttribute('position').count)
        }
        g.dispose()
      }
      const missing:string[]=[]
      for(const b of model!.outdoors!.beds??[])for(let x=Math.floor(b.x0);x<b.x1;x++)
        for(let z=Math.floor(b.z0);z<b.z1;z++)if(!roots.has(coverKey(x,z)))missing.push(coverKey(x,z))
      expect(missing).toEqual([])
      expect([...targets].filter(k=>!keys.has(k))).toEqual([])
      expect([...keys].filter(k=>!targets.has(k))).toEqual([])
    }finally{material.dispose()}
  },20000)

it('冲刷只移动覆盖该处的植被，跨过格边的枝叶跟随相邻河床',async()=>{
  const spec={radius:6,beds:[{kind:'grass' as const,x0:0,x1:1,z0:0,z1:1}]}
  const w=await createFieldWorld({props:[],obstacles:[],outdoors:spec})
  const g=new T.BufferGeometry()
  try{
    const positions=new T.Float32BufferAttribute([.5,0,.5,1.25,1,.5],3)
    g.setAttribute('position',positions)
    g.setAttribute('color',new T.Float32BufferAttribute([1,1,1,1,1,1],3))
    g.userData.spans=[{start:0,end:2,key:coverKey(.5,.5)}]
    const update=bindLivingMesh(g,spec)!
    const base=w.frame,land=base.outdoors!
    const show=(movedKg:number,near:number)=>{
      const heights=Array<number>(144).fill(0)
      heights[9+12*9]=-.2
      heights[7+12*6]=near
      const earth={heights,disturbed:heights.map(Math.abs),movedKg,radius:6,mechanicalJ:0}
      update(0,{...base,wind:vec3(1,0,0),outdoors:{...land,earth}})
    }
    show(12,0)
    const version=positions.version,original=positions.getY(1)
    show(18,0)
    expect(positions.version).toBe(version)
    show(24,-.4)
    expect(positions.getY(0)).toBe(0)
    expect(positions.getY(1)).toBeCloseTo(original-.3,6)
    show(36,0)
    expect(positions.getY(1)).toBe(original)
    update(1,undefined)
    expect(positions.getY(1)).toBe(1)
  }finally{w.dispose();g.dispose()}
})

it('受力木柱在过载前顺着净侧向力弯曲，卸载后从原顶点恢复',async()=>{
  const pillar={key:'post',kind:'post' as const,center:vec3(.5,1.5,.5),half:vec3(.15,1.5,.15),yaw:0}
  const spec={radius:6,members:[pillar]}
  const w=await createFieldWorld({props:[],obstacles:[],outdoors:spec})
  const g=new T.BufferGeometry()
  try{
    const attr=(values:number[])=>new T.Float32BufferAttribute(values,3)
    const positions=attr([.5,0,.5,.5,1.5,.5,.5,3,.5])
    const normals=attr([1,0,0,1,0,0,1,0,0])
    g.setAttribute('position',positions)
    g.setAttribute('normal',normals)
    g.setAttribute('color',attr(Array(9).fill(1)))
    g.userData.spans=[{start:0,end:3,key:'post'}]
    const show=bindLivingMesh(g,spec)!
    const base=w.step(),land=base.outdoors!,post=land.members[0]
    const load=(x:number)=>({...base,outdoors:{...land,members:[
      {...post,loadRatio:.96,forceX:x,lateralN:Math.abs(x)},
    ]}})
    show(0,load(540))
    expect(positions.getX(0)).toBe(.5)
    expect(positions.getX(1)).toBeGreaterThan(.54)
    expect(positions.getX(2)).toBeLessThan(positions.getX(1))
    expect(normals.getY(0)).toBeLessThan(0)
    show(1,load(-540))
    expect(positions.getX(1)).toBeLessThan(.46)
    show(2,base)
    expect(positions.getX(1)).toBe(.5)
    expect(normals.getY(0)).toBe(0)
    const color=g.getAttribute('color')
    const flood=(depthM:number)=>({...base,outdoors:{...land,runoff:[
      {x:.5,z:.5,ground:0,depthM,soilKg:0,vx:0,vz:0,temperatureC:12},
    ]}})
    show(3,flood(.19))
    expect(color.getX(0)).toBeLessThan(.6)
    expect(color.getX(1)).toBe(1)
    show(4,flood(1.52))
    expect(color.getX(1)).toBeLessThan(.6)
    expect(color.getX(2)).toBe(1)
    show(5,base)
    expect(color.getX(0)).toBe(1)
  }finally{w.dispose();g.dispose()}
})

it.each([true,false])('田垄、麦秆和窗灯从当帧取色与位置，复原可还原几何，低画质 %s',async low=>{
  const {area}=await loadRegion('farm')
  const world=await createFieldWorld(fieldOptions(chapters[freeIndex],area))
  const scene=new T.Scene(),light=createLighting(scene),fx=createOutdoorView(scene,true,light)
  const mason=new Masonry(low)
  farm.build(mason)
  const mesh=mason.mesh(new T.MeshBasicMaterial())
  const travel={value:new T.Vector2()}
  const g=mesh.geometry,edit=bindLivingMesh(g,farm.outdoors,{material:mesh.material,travel})!
  const waves=g.getAttribute('airBend') as T.BufferAttribute
  const spans=g.userData.spans as {start:number;end:number;key:string}[]
  const base=world.frame
  try{
    const positions=g.getAttribute('position'),color=g.getAttribute('color')
    const keys=new Set(spans.map(s=>s.key))
    expect(base.outdoors!.cover.filter(f=>!keys.has(f.key)).map(f=>f.key)).toEqual([])
    for(const f of base.outdoors!.members)expect(keys.has(f.key),f.key).toBe(true)
    const windows=new T.Group()
    const update=addLanterns(windows,mason.halos,{value:0},{value:1})!
    const lights=(windows.children[0] as T.Mesh).geometry.getAttribute('centre')
    const lit=()=>Array.from({length:lights.count},(_,i)=>lights.getW(i)).filter(r=>r!==0).length
    const initial=lit()
    const origin=vec3(3.9,1.6,1.3)
    const command=(source=origin,id=1)=>world.openCast({id,origin:source,ground:false,aim:source,caster:()=>source})
    const wheat='@6,-2',row=spans.find(s=>s.key===wheat)!,soil=spans.find(s=>s.key==='furrow'+wheat)!
    const y=()=>positions.getY(row.start+2),red=()=>color.getX(soil.start)
    const before=y(),tint=red(),x=positions.getX(row.start+2)
    edit(.1,{...base,wind:vec3(1.5,0,0)})
    expect(positions.getX(row.start+2)).toBeGreaterThan(x+.031)
    expect(waves.getX(row.start+2)).toBeGreaterThan(.031)
    expect(waves.getX(soil.start)).toBe(0)
    const revision=waves.version
    travel.value.set(.15,0)
    edit(.14,{...base,wind:vec3(1.5,0,0)})
    expect(waves.version).toBe(revision)
    const land=base.outdoors!,radius=land.radius
    const windMask=new Array(4*radius*radius).fill(1)
    windMask[6+radius+(-2+radius)*2*radius]=0
    edit(.17,{...base,wind:vec3(1.5,0,0),outdoors:{...land,windMask}})
    expect(waves.getX(row.start+2)).toBe(0)
    edit(.2,{...base,wind:vec3(-1.5,0,0)})
    expect(waves.getX(row.start+2)).toBeLessThan(-.031)
    expect(positions.getX(row.start+2)).toBeLessThan(x-.031)
    edit(.3,base)
    expect(positions.getX(row.start+2)).toBe(x)
    const sheet=(vx:number,depthM=.009)=>({...base,outdoors:{...base.outdoors!,runoff:[
      {x:6.5,z:-1.5,ground:0,depthM,soilKg:.41,temperatureC:20,vx,vz:0},
    ]}})
    edit(.4,sheet(.51))
    expect(waves.getX(row.start+2)).toBe(0)
    expect(positions.getX(row.start+2)).toBeGreaterThan(x+.07)
    expect(y()).toBeLessThan(before-.05)
    expect(red()).toBeLessThan(.6*tint)
    edit(.5,sheet(-.51))
    expect(positions.getX(row.start+2)).toBeLessThan(x-.07)
    edit(.6,sheet(.51,0))
    expect(positions.getX(row.start+2)).toBe(x)
    expect(red()).toBeLessThan(tint)
    edit(.7,base)
    expect(y()).toBe(before)
    expect(red()).toBe(tint)
    const side=base.outdoors!.members.find(m=>m.key==='cottage0-0')!
    const p=side.center,a=side.yaw
    command(vec3(p.x+Math.sin(a)*2,1.4,p.z+Math.cos(a)*2),2).call('breach',[p,4096n])
    command().call('heat_land',[vec3(6.5,.47,-1.5),16384n])
    for(let i=0;i<110;i++)world.step()
    const f=world.frame
    edit(1.8,f)
    update(1.8,f)
    expect(lit()).toBeLessThan(initial)
    expect(y()).toBeLessThan(before-.1)
    expect(red()).toBeLessThan(tint)
    expect(base.outdoors!.cover.find(m=>m.key===wheat)!.fuelFraction).toBe(1)
    expect(f.outdoors!.cover.find(m=>m.key===wheat)!.fuelFraction).toBeLessThan(1)
    fx.tick(f)
    fx.upload()
    const layer=scene.getObjectByName('Outdoor combustion and airborne tracers') as T.InstancedMesh
    expect(layer.count).toBeGreaterThan(1)
    fx.reset()
    expect(layer.visible).toBe(false)
    edit(0,base)
    update(0,base)
    expect(lit()).toBe(initial)
    expect(y()).toBe(before)
    expect(red()).toBe(tint)
    edit(0,f)
    edit(0,undefined)
    expect(y()).toBe(before)
  }finally{
    fx.dispose()
    light.dispose()
    g.dispose()
    mesh.material.dispose()
    world.dispose()
  }
},20000)
