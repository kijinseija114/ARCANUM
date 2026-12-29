import {expect,it} from 'vitest'
import * as T from 'three'
import {soilOffset,vec3} from '../../src/contracts'
import {createFieldWorld} from '../../src/world'
import {fieldOptions,chapters,freeIndex} from '../../src/field/journey'
import {loadRegion} from '../../src/field/regions'
import {bindSoil} from '../../src/field/regions/surface'
import {actionFor,deliverTouch} from '../../src/field/touchSpells'
import {soilGesture} from '../../src/field/hand'
import {contactAt} from '../../src/field/contact'
import {groundHeight} from '../../src/world/water-geometry'

const origin=vec3(3.9,1.6,1.3),aim=vec3(6.5,.4,-1.5)
const across=vec3(0,0,1),along=vec3(1,0,0)
it('长划始终送风，蓄满再短划才转动沟向，不随帧率切回',()=>{
  expect(soilGesture(undefined,1,.34)).toBe(false)
  const turn=soilGesture(undefined,1,.1)
  expect(turn).toBe(true)
  expect(soilGesture(turn,1,.36)).toBe(false)
  const gust=soilGesture(undefined,.47,.08)
  expect(soilGesture(gust,1,.14)).toBe(false)
})
it.each(['unchanged','along','across'])('同一缺口，堆土与沟底改变灌溉路径 %s',async variant=>{
  const {area}=await loadRegion('farm')
  const settings=fieldOptions(chapters[freeIndex],area)
  const w=await createFieldWorld(settings)
  try{
    const h=w.openCast({id:1,origin,aim,ground:false,caster:()=>origin})
    const earth=()=>w.frame.outdoors!.earth!
    const held=()=>w.frame.basins!.reduce((sum,b)=>sum+b.pendingKg+b.cells.reduce((k,p)=>k+p.kg,0),0)
    const initial=held()
    const old=earth(),y=Number(h.call('ground_at',[aim]))
    const axis=variant==='along'?along:across
    expect(h.quoteMatter!('furrow',[aim,axis,1440n])).toBe(1440)
    expect(earth().movedKg).toBe(0)
    expect(()=>h.call('furrow',[vec3(3.5,.08,-1.5),axis,1440n])).toThrow()
    if(variant!=='unchanged'){
      expect(Number(h.call('furrow',[aim,axis,1440n]))).toBeGreaterThan(400)
      w.step()
      expect(Number(h.call('ground_at',[aim]))).toBeCloseTo(y-.24,6)
      expect(earth().heights.reduce((s,a)=>s+a,0)).toBeCloseTo(0,9)
      expect(earth().movedKg).toBeCloseTo(1450*earth().heights.reduce((s,a)=>s+Math.max(0,a),0),6)
      expect(old.heights.every(a=>a===0)).toBe(true)
      const f=w.frame.outdoors!.cover.find(p=>p.key==='@6,-2')!
      expect(f.exposed).toBe(0)
      expect(f.fuelKg).toBeCloseTo(.44)
      expect(f.center.y-f.half.y).toBeCloseTo(y-.24,6)
      expect(Math.abs(w.frame.energy!.mechanicalErrorJ)).toBeLessThan(1)
      const point=vec3(6.2,.2,-1.26)
      expect(h.call('ground_at',[point])).toBeCloseTo(groundHeight(settings,point.x,point.z)+soilOffset(earth(),point.x,point.z),6)
    }
    const panel=w.frame.panels!.find(p=>p.center.x>4.3&&Math.abs(p.center.z+1.49)<.05)!
    h.call('breach',[panel.center,4096n])
    for(let i=0;i<239;i++)w.step()
    const land=w.frame.outdoors!,channel=w.frame.basins![0]
    const east=land.runoff.reduce((s,r)=>s+(r.x>6?r.depthM*1000:0),0)
    expect(land.runoff.some(r=>r.x===3.5&&r.z<=0&&r.z>=-5.5)).toBe(false)
    const outside=land.waterKg+land.soilKg+land.waterOutKg
    expect(held()+outside).toBeCloseTo(initial,5)
    expect(outside).toBeCloseTo(channel.spilledKg-channel.capturedKg+w.frame.basins![1].spilledKg,5)
    if(variant==='along')expect(east).toBeGreaterThan(20)
    else if(variant==='across')expect(east).toBeLessThan(.2)
    else expect(east).toBeGreaterThan(7)
    expect(Math.abs(w.frame.energy!.mechanicalErrorJ)).toBeLessThan(10)
    expect(Math.abs(w.frame.energy!.thermalErrorJ)).toBeLessThan(.01)
    w.reset()
    expect(earth().movedKg).toBe(0)
    expect(w.frame.outdoors!.cover.find(p=>p.key==='@6,-2')!.exposed).toBe(1)
  }finally{w.dispose()}
},20000)

it.each([1,-1])('沟头临近高坎时，沿地形三角面限制合成坡度，坡向 %i',async side=>{
  const elevation=new Float32Array(181**2)
  // The existing bank starts just beyond the last node of this cut.
  for(let u=0;u<=180;u++)for(let v=0;v<=180;v++)
    elevation[u*181+v]=.56*Math.min(1,Math.max(0,side*(u*.5-45.5)-1))
  const w=await createFieldWorld({obstacles:[],props:[],outdoors:{radius:6,soil:'loam'},elevation})
  try{
    const at=vec3(.5,0,.5),origin=vec3(.5,1.6,3)
    const h=w.openCast({id:1,origin,aim:at,ground:true,caster:()=>origin})
    const kg=Number(h.call('furrow',[at,along,1600n]))
    expect(kg).toBeGreaterThan(0)
    expect(kg).toBeLessThan(500)
    w.step()
    const level=(x:number,z:number)=>Number(h.call('ground_at',[vec3(.5+x,0,.5+z)]))
    const y=level(side,0)
    expect(y).toBeLessThan(0)
    expect(Math.hypot(level(2*side,0)-y,level(side,side)-y)).toBeCloseTo(.64,5)
    expect(w.frame.outdoors!.earth!.heights.reduce((s,h)=>s+h,0)).toBeCloseTo(0,8)
    expect(()=>h.call('furrow',[at,along,1600n])).toThrow('坡面')
  }finally{w.dispose()}
})
it('土方量受功限制，抬起的网格同时落到画面、刚体和法术采样上',async()=>{
  const w=await createFieldWorld({props:[],obstacles:[],outdoors:{radius:6,soil:'loam'}})
  const at=vec3(.5,0,.5),h=w.openCast({id:1,origin,aim:at,ground:true,caster:()=>origin})
  const g=new T.PlaneGeometry(8,8,16,16).rotateX(-Math.PI/2)
  g.setAttribute('color',new T.Float32BufferAttribute(new Float32Array(17*17*3).fill(1),3))
  try{
    const update=bindSoil(g)
    const mass=Number(h.call('furrow',[at,along,8n]))
    expect(mass).toBeGreaterThan(0)
    expect(mass).toBeLessThan(8)
    w.step()
    expect(w.frame.energy!.driveWorkJ).toBeCloseTo(8*16,3)
    expect(Number(h.call('furrow',[at,along,1500n]))).toBeGreaterThan(300)
    const mound=vec3(.5,1,1.5)
    const rock=h.call('summon',['Stone',mound])!
    w.step()
    const earth=w.frame.outdoors!.earth!
    expect(update(earth)).toBe(true)
    const pos=g.getAttribute('position')
    expect(pos.getY(11*17+9)).toBeCloseTo(Number(h.call('ground_at',[mound])),5)
    expect(pos.getY(9*17+9)).toBeCloseTo(Number(h.call('ground_at',[at])),5)
    expect(update(earth)).toBe(false)
    update()
    expect(pos.getY(11*17+9)).toBeCloseTo(0)
    for(let i=0;i<40;i++)w.step()
    const body=w.frame.bodies.find(b=>b.handle.id===(rock as {id:number}).id)!
    expect(body.position.y).toBeGreaterThan(body.size+.03)
  }finally{g.dispose();w.dispose()}
})

it('坠落物长时间静止后，挖掉支脚下的土还会继续下沉',async()=>{
  const w=await createFieldWorld({props:[],obstacles:[],outdoors:{radius:6,soil:'loam',members:[
    {kind:'roof',key:'tile',center:vec3(1.5,1.4,.5),half:vec3(.15,.12,.15),yaw:0},
  ]}})
  try{
    const tile=()=>w.frame.outdoors!.members[0]
    for(let t=0;t<280;t++)w.step()
    expect(tile().detached).toBe(true)
    expect(tile().moving).toBe(false)
    const initial=tile().center.y
    const at=vec3(.5,0,.5),source=vec3(.5,1.65,2.5)
    const h=w.openCast({id:1,origin:source,aim:at,ground:true,caster:()=>source})
    h.call('furrow',[at,along,1500n])
    for(let t=0;t<45;t++)w.step()
    const y=Number(h.call('ground_at',[tile().center]))
    expect(tile().center.y).toBeLessThan(initial-.062)
    expect(tile().center.y).toBeGreaterThan(y)
  }finally{w.dispose()}
})

it('御风在松土上蓄满才开沟，划动始终送风',async()=>{
  const {area}=await loadRegion('farm')
  const w=await createFieldWorld(fieldOptions(chapters[freeIndex],area))
  try{
    const ref={kind:'cover' as const,id:w.frame.outdoors!.cover.findIndex(p=>p.key==='@6,-2')}
    const hit=contactAt(w.frame,ref)!
    const t={ref,art:'push' as const,path:[],strength:1}
    expect(actionFor(hit,t)).toBe('Furrow')
    expect(actionFor(hit,{...t,strength:.7})).toBe('Gust')
    expect(actionFor(hit,{...t,direction:along})).toBe('Gust')
    expect(actionFor(hit,{...t,direction:along,till:true})).toBe('Furrow')
    const guide=w.previewFurrow!(aim,across)!
    expect(guide.length).toBe(3)
    expect(guide.every(p=>p.x===aim.x)).toBe(true)
    expect(w.previewFurrow!(vec3(3.5,.08,-1.5),across)).toBeUndefined()
    const delivery=deliverTouch(w.frame,{...t,amount:1400,limit:1536,action:'Furrow'},vec3(0,0,6),
      vec3(.7,1.5,6),18,area)!
    expect(delivery.impulse!.x).toBeGreaterThan(0)
    const h=w.openCast({id:1,origin,aim,ground:false,caster:()=>origin})
    delivery.check!(h)
    expect(w.frame.outdoors!.earth!.movedKg).toBe(0)
  }finally{w.dispose()}
})
