import { it, expect, afterEach } from 'vitest'
import { vec3, type WorldFrame } from '../../src/contracts'
import { createFieldWorld, type FieldWorld, type FieldOptions } from '../../src/world'
import { liquidHeat } from '../../src/world/water-heat'
import { measureTide, cases } from '../../src/app/tide'
import { emit } from '../../src/bytecode'
import { compile } from '../../src/compiler'
import { createVM } from '../../src/vm'

const ref={nx:8,nz:8,dx:.08,depthM:.2,rimM:.25,center:vec3(0,0,0),temperatureC:2}
const probe=vec3(.04,.199,.04), origin=vec3(0,.9,0)
let world:FieldWorld
async function start(props:FieldOptions['props']=[],spec=ref) {
  world=await createFieldWorld({basins:[spec],props,obstacles:[]})
  return world.openCast({id:1,ground:true,origin,aim:probe,caster:()=>origin})
}
const first=(f:WorldFrame)=>f.basins![0]
const energy=(f:WorldFrame)=>first(f).cells.reduce((s,c)=>s+c.heatJ,0)+first(f).pendingJ+
  f.bodies.reduce((s,b)=>s+b.thermalJ!,0)+f.matter!.ambientJ+f.matter!.gasJ+f.matter!.gasWorkJ-f.matter!.impactJ
afterEach(()=>{world?.dispose()})

it('开场已浸水的冰块在第一帧就排水并建立浮力，不多算一步热量或机械功',async()=>{
  const spec={...ref,nx:11,nz:15,dx:.18,rimM:.12,depthM:.095}
  await start([{role:'test',shape:'Ice',position:vec3(.14,.212,.95),size:.155,massKg:2.85}],spec)
  const f=world.frame,b=f.bodies[0]
  const displaced=first(f).cells.reduce((v,c)=>v+(c.level-spec.depthM)*spec.dx**2,0)
  expect(displaced).toBeGreaterThan(.004)
  expect(b.displacedM3).toBeCloseTo(displaced,10)
  expect(b.buoyancyN).toBeCloseTo(displaced*9810,7)
  expect(b.velocity.y).toBe(0)
  expect(f.matter!.contactJ).toBe(0)
  const next=world.step()
  expect(Math.abs(next.energy!.mechanicalErrorJ)).toBeLessThan(.002)
  expect(Math.abs(next.energy!.thermalErrorJ)).toBeLessThan(1e-5)
})

it('跨水线的一步也要为抬水做功，落下、浮出和再入水都不能透支水柱',async()=>{
  const spec={...ref,nx:11,nz:15,dx:.18,rimM:.12,depthM:.095}
  await start([{role:'test',shape:'Ice',position:vec3(.14,.41,.95),size:.155,massKg:2.85}],spec)
  let wet=false,rose=false,peak=0,deepest=0
  for(let i=0;i<100;i++){
    const f=world.step(),b=f.bodies[0]
    peak=Math.max(peak,Math.abs(f.energy!.mechanicalErrorJ))
    wet||=!!b.displacedM3
    rose||=wet&&b.velocity.y>.1
    deepest=Math.max(deepest,b.displacedM3??0)
    const rise=first(f).cells.reduce((v,c)=>v+(c.level-spec.depthM)*spec.dx**2,0)
    expect(rise).toBeCloseTo(b.displacedM3!,9)
  }
  expect(deepest).toBeGreaterThan(.004)
  expect(rose).toBe(true)
  expect(peak).toBeLessThan(.04)
})

it('浅渠中漂浮的麦捆达到静力平衡，排水不会周期性抬高自己的水线',async()=>{
  const kg=1.2
  await start([{role:'test',shape:'Cube',packing:'straw',size:.155,massKg:kg,position:vec3(0,.23,0)}],
    {...ref,nx:7,nz:9,dx:.22,depthM:.089,rimM:.135,temperatureC:6})
  const mass=()=>first(world.frame).cells.reduce((s,c)=>s+c.kg,0)
  const initial=mass()
  let residual=0,heave=0
  for(let i=0;i<1200;i++){
    const f=world.step()
    residual=Math.max(residual,Math.abs(f.energy!.mechanicalErrorJ))
    if(i>=900)heave=Math.max(heave,Math.abs(f.bodies[0].velocity.y))
  }
  const {buoyancyN,displacedM3}=world.frame.bodies[0]
  expect(residual).toBeLessThan(.3)
  expect(heave).toBeLessThan(.0005)
  expect(buoyancyN).toBeCloseTo(kg*9.81,2)
  expect(displacedM3).toBeCloseTo(kg/1000,6)
  expect(mass()).toBeCloseTo(initial,8)
  expect(first(world.frame).spilledKg).toBe(0)
},15000)

it('静水时四面受压，水位不自发漂移。控水术只能在可见、实际有水的位置执行',async()=>{
  const host=await start()
  const p=vec3(.02,.08,.03)
  expect(host.call('level_at',[p])).toBeCloseTo(.2,10)
  expect(host.call('pressure_at',[p])).toBeCloseTo(101325+.12*9810,6)
  expect(host.call('pressure_at',[vec3(.39,.08,.03)])).toBe(101325)
  expect(host.call('water_at',[p])).toBeCloseTo(.2,8)
  expect(()=>host.call('chill_water',[vec3(.04,.21,.04),10n])).toThrow()
  const behind=world.openCast({id:2,ground:true,origin:vec3(.6,.1,0),aim:p,caster:()=>origin})
  expect(()=>behind.call('chill_water',[p,20n])).toThrow(/遮挡/)
  for(let i=0;i<100;i++)world.step()
  expect(world.frame.panels!.map(w=>Math.abs(w.loadN!))).toEqual(Array(4).fill(expect.closeTo(.5*9810*.2**2*.64,4)))
  expect(first(world.frame).spilledKg).toBe(0)
  expect(first(world.frame).cells.every(c=>Math.abs(c.level-.2)<1e-10)).toBe(true)
})

it('抽热只降低一格焓，废热含压缩功，其他列仍流动，重新加热后冰面消失',async()=>{
  const host=await start()
  const prev=world.frame, initial=energy(prev)
  expect(host.quoteMatter!('chill_water',[probe,1280n])).toBe(1280)
  expect(host.call('water_temp_at',[probe])).toBeCloseTo(2)
  expect(host.call('chill_water',[probe,1280n])).toBe(81920)
  const frozen=world.step()
  const c=first(frozen).cells[36]
  expect(first(prev).cells[36].iceM).toBe(0)
  expect(c.iceM).toBeGreaterThan(.03)
  expect(first(frozen).cells.filter(s=>s.iceM>.001)).toHaveLength(1)
  expect(host.call('ice_at',[probe])).toBeCloseTo(c.iceM,7)
  expect(host.call('water_at',[probe])).toBeCloseTo(.2-.917*c.iceM,6)
  expect(energy(frozen)).toBeCloseTo(initial+1280*16,5)
  host.call('heat_water',[probe,5120n])
  const melted=world.step()
  expect(host.call('ice_at',[probe])).toBe(0)
  expect(energy(melted)).toBeCloseTo(initial+(1280+5120)*16,5)
  expect(first(frozen).cells[36].iceM).toBe(c.iceM)
  world.reset()
  expect(first(world.frame).spilledKg).toBe(0)
  expect(energy(world.frame)).toBeCloseTo(initial,6)
})

it('制冷法力不足，指令原子拒付',async()=>{
  const host=await start()
  const build=compile('spell Test() { mana_limit(50); chill_water(vec3(0, 0.19, 0), 51); }')
  const vm=createVM(emit(build.ir!),host)
  vm.start()
  vm.tick([])
  expect(vm.inspect().trap?.code).toBe('MANA_LIMIT')
  expect(vm.inspect().mana).toBe(50)
  expect(host.matter!.extractedJ??0).toBe(0)
  expect(first(world.step()).cells.every(c=>c.iceM===0)).toBe(true)
})

it('融水入槽后转移真实质量、体积与焓，旧来源不再重复渲染',async()=>{
  await start([{shape:'Ice',role:'test',position:vec3(0,.35,0),massKg:.25,size:.03,heatJ:liquidHeat(.25,50)}])
  const initial=energy(world.frame)
  for(let i=0;i<65;i++) world.step()
  const f=world.frame
  expect(first(f).capturedKg).toBeCloseTo(.25,7)
  expect(first(f).meanLevel).toBeCloseTo(.2+.00025/.4096,8)
  expect(f.bodies).toHaveLength(0)
  expect(f.water).toHaveLength(0)
  expect(energy(f)).toBeCloseTo(initial,3)
})

it('局部供热可汽化水柱，蒸汽与余水不重复计量',async()=>{
  const host=await start()
  const initial=energy(world.frame)
  host.call('heat_water',[probe,32768n])
  // 1.28 kg at 2°C needs 524339.2 J just to reach saturation.
  expect(world.step().matter!.escapedSteamKg).toBe(0)
  host.call('heat_water',[probe,100n])
  const f=world.step()
  expect(f.matter!.escapedSteamKg).toBeGreaterThan(0)
  expect(first(f).cells.reduce((s,c)=>s+c.kg,0)+f.matter!.escapedSteamKg).toBeCloseTo(81.92,8)
  expect(energy(f)).toBeCloseTo(initial+32868*16,4)
})

it('排水量与实际球缺体积一致，密度较小的试件在水面达到浮力平衡',async()=>{
  const a=await measureTide(cases.rise)
  expect(a.spill).toBe(-1)
  expect(a.levelError).toBeLessThan(1e-8)
  expect(a.frames.at(-1)!.displacement).toBeCloseTo(4/3*Math.PI*.085**3,9)
  const light=await measureTide({...cases.rise,kg:1,drop:8})
  const last=light.frames.slice(-40)
  expect(last.reduce((s,f)=>s+f.thrust,0)/last.length).toBeCloseTo(9.81,0)
  expect(light.frames.at(-1)!.y).toBeGreaterThan(.19)
})

it('越沿水团在槽外继续流动，累计外流与水位变化逐帧闭合',async()=>{
  const t=await measureTide(cases.spill)
  expect(t.contact).toBeGreaterThan(0)
  expect(t.spill).toBeGreaterThan(t.contact)
  expect(t.frames[t.high].tank.meanLevel).toBeGreaterThan(.23)
  expect(t.frames.at(-1)!.outside).toBeGreaterThan(.9)
  expect(t.frames.some(f=>f.drops.some(d=>d.y<.15))).toBe(true)
  expect(t.errorKg).toBeLessThan(1e-7)
  expect(t.levelError).toBeLessThan(1e-8)
},15000)

it('单侧破口形成横流，拖带最初水平静止的浮球',async()=>{
  const host=await start([{role:'test',shape:'Stone',material:'Wood',massKg:.51,
    size:.062,position:vec3(0,.2,0)}])
  for (let i=0;i<30;i++) world.step()
  expect(Math.abs(world.frame.bodies[0].velocity.x)).toBeLessThan(.002)
  host.call('breach',[vec3(.33,.15,0),400n])
  for(let i=0;i<24;i++) world.step()
  expect(first(world.frame).spilledKg).toBeGreaterThan(0)
  expect(world.frame.bodies[0].position.x).toBeGreaterThan(.005)
  expect(world.frame.bodies[0].velocity.x).toBeGreaterThan(.03)
})

it('不允许重叠、分数格、超预算网格或超出槽沿的初始水量',async()=>{
  for(const basins of [[ref,ref],[{...ref,nx:2.5}],[{...ref,nx:64}],[{...ref,depthM:.26}]]){
    await expect(createFieldWorld({basins,props:[],obstacles:[]})).rejects.toThrow()
  }
})
