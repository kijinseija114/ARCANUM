import {afterEach,expect,it} from 'vitest'
import {MAX_STROKE,vec3,type Vec3} from '../../src/contracts'
import {createFieldWorld,type FieldWorld} from '../../src/world'
import {emit} from '../../src/bytecode'
import {compile} from '../../src/compiler'
import {createVM} from '../../src/vm'

const origin=vec3(0,1.5,1.6),aim=vec3(.1,.109,.1)
const bed={center:vec3(0,0,0),dx:.2,nx:10,nz:8,rimM:.19,depthM:.11,temperatureC:0}
let w:FieldWorld
afterEach(()=>w?.dispose())
const context={origin,aim,ground:false,id:1,caster:()=>origin}
const scene=async (ice=false)=>w=await createFieldWorld({props:[],obstacles:[],
  basins:[{...bed,iceM:ice?Array(80).fill(.01):undefined}]})

it('双足入水排开相同体积，运动把冲量交给水流，出水仍保持质量和焓',async()=>{
  await scene()
  const feet=vec3(-.32,0,.1),v=vec3(0,0,0),kicks:Vec3[]=[]
  w.attachCharacter({feet:()=>feet,massKg:65,velocity:()=>v,impulse:j=>kicks.push(j),hurt:()=>0})
  const first=w.step().basins![0],ambient=w.frame.matter!.ambientJ
  expect(first.wadedM3).toBeGreaterThan(.001)
  expect((first.meanLevel-bed.depthM)*80*bed.dx**2).toBeCloseTo(first.wadedM3!,9)
  const mass=first.cells.reduce((s,c)=>s+c.kg,0),heat=first.cells.reduce((s,c)=>s+c.heatJ,0)
  v.x=2
  for(let i=0;i<17;i++) { feet.x+=v.x/60;w.step() }
  const moving=w.frame.basins![0]
  expect(kicks.reduce((s,j)=>s+j.x,0)).toBeLessThan(-.5)
  expect(moving.cells.some(c=>(c.velocity?.x??0)>.02)).toBe(true)
  expect(w.frame.energy!.characterWorkJ).toBeLessThan(-1)
  feet.x=2
  for(let i=0;i<90;i++)w.step()
  const last=w.frame.basins![0]
  expect(last.wadedM3).toBe(0)
  expect(last.meanLevel).toBeCloseTo(bed.depthM,9)
  expect(last.cells.reduce((s,c)=>s+c.kg,0)).toBeCloseTo(mass,9)
  expect(last.cells.reduce((s,c)=>s+c.heatJ,0)+w.frame.matter!.ambientJ-ambient).toBeCloseTo(heat,5)
  expect(Math.abs(w.frame.energy!.mechanicalErrorJ)).toBeLessThan(1)
})

it('脚落在完整厚冰上，冰板承重时不会再向水里插入双腿',async()=>{
  w=await createFieldWorld({props:[],obstacles:[],basins:[{...bed,iceM:Array(80).fill(.074)}]})
  w.attachCharacter({feet:()=>vec3(0,.116,0),massKg:60,velocity:()=>vec3(0,0,0),hurt:()=>0})
  const b=w.step().basins![0]
  expect(b.footLoadN).toBeGreaterThan(500)
  expect(b.wadedM3).toBe(0)
  expect(b.meanLevel).toBeCloseTo(.11,8)
})

it('有界的手势样本只读，Arc 读到的每点费用仍经 VM 检查',async()=>{
  await scene()
  const stroke=[{point:{...aim},mana:360},{point:vec3(.3,.109,.1),mana:120}]
  const host=w.openCast({...context,stroke})
  stroke[0].point.x=23
  stroke[1].mana=400
  expect(host.call('stroke_size',[])).toBe(2n)
  const p=host.call('stroke_point',[0n]) as Vec3
  p.x=18
  expect(host.call('stroke_point',[0n])).toEqual(aim)
  expect(host.call('stroke_mana',[1n])).toBe(120n)
  expect(()=>host.call('stroke_point',[-1n])).toThrow()
  expect(()=>host.call('stroke_point',[2n])).toThrow()
  expect(()=>w.openCast({...context,id:2,stroke:Array(MAX_STROKE+1).fill(stroke[0])})).toThrow()
  expect(()=>w.openCast({...context,id:2,stroke:[{point:aim,mana:1.5}]})).toThrow()
  const code=compile('spell Trace(){ mana_limit(460); for i in 0..2 { chill_water(stroke_point(i),stroke_mana(i)); } }')
  const vm=createVM(emit(code.ir!),host)
  vm.start()
  vm.tick([])
  expect(vm.inspect().trap?.code).toBe('MANA_LIMIT')
  expect(vm.inspect().mana).toBe(100)
  expect(w.step().basins![0].cells.filter(c=>c.iceM>.001)).toHaveLength(1)
})

it('推水施加局部动量，预算包含反冲。流速快照与水下查询相同，未付费时不改变水面',async()=>{
  await scene()
  const kicks:Vec3[]=[]
  w.attachCharacter({feet:()=>origin,massKg:60,velocity:()=>vec3(0,0,0),impulse:j=>kicks.push(j),hurt:()=>0})
  const host=w.openCast(context)
  const args=[aim,vec3(110,0,-40),1n]
  expect(host.quoteMatter!('push_water',args)).toBe(1)
  expect(kicks).toHaveLength(0)
  expect(host.call('water_velocity_at',[aim])).toEqual(vec3(0,0,0))
  const accepted=host.call('push_water',args) as Vec3
  expect(accepted.x).toBeGreaterThan(1)
  expect(accepted.x).toBeLessThan(110)
  expect(accepted.z).toBeLessThan(0)
  expect(kicks[0].x).toBe(-accepted.x)
  expect(kicks[0].z).toBe(-accepted.z)
  const physical=host.magic!.physics!
  expect(physical.workJ+physical.recoilJ).toBeLessThanOrEqual(16)
  expect(physical.recoilJ).toBeCloseTo((accepted.x**2+accepted.z**2)/120,6)
  const frame=w.step()
  const c=frame.basins![0].cells[45]
  expect(c.velocity).toEqual(host.call('water_velocity_at',[aim]))
  expect(c.velocity!.x).toBeGreaterThan(0)
  expect(frame.energy!.driveWorkJ).toBeCloseTo(physical.workJ,6)
  const water=frame.basins![0].cells
  expect(water.some(c=>c.level>.1101)).toBe(true)
  expect(water.reduce((s,c)=>s+c.kg,0)).toBeCloseTo(352,6)
})

it('连续冰盖隔开表层推力，隔墙无法命中，越权请求没有副作用',async()=>{
  await scene(true)
  const host=w.openCast(context)
  expect(host.call('push_water',[aim,vec3(12,0,1),24n])).toEqual(vec3(0,0,0))
  const blocked=w.openCast({...context,id:2,origin:vec3(1.4,.08,0)})
  expect(()=>blocked.call('push_water',[aim,vec3(12,0,1),24n])).toThrow(/遮挡/)
  expect(()=>host.call('push_water',[aim,vec3(900,0,1),24n])).toThrow()
  expect(()=>host.call('push_water',[vec3(4,.1,1),vec3(2,0,1),24n])).toThrow()
  expect(w.step().basins![0].cells.every(c=>!c.velocity)).toBe(true)
})

it('材料和油面制冷遵守热库下限，热量与压缩功排入环境',async()=>{
  const oil=vec3(-.5,.001,0)
  w=await createFieldWorld({obstacles:[],props:[{role:'test',shape:'Stone',position:vec3(.5,.15,0),heatJ:12000,size:.15}],
    fuelPools:[{center:vec3(-.5,0,0),kg:.25,radius:.2,temperatureC:40}]})
  const h=w.openCast(context),rock=w.frame.bodies[0].handle
  expect(h.quoteMatter!('chill',[rock,1000n])).toBe(1000)
  expect(h.call('heat_of',[rock])).toBe(12000)
  expect(h.call('chill',[rock,1000n])).toBe(12000)
  expect(h.call('chill_fuel',[oil,1000n])).toBeCloseTo(40000,5)
  expect(h.matter!.ambientJ).toBeCloseTo(84000,5)
  expect(h.matter!.extractedJ).toBeCloseTo(52000,5)
  expect(h.matter!.coolingWorkJ).toBe(32000)
  expect(w.step().energy!.thermalErrorJ).toBeCloseTo(0,5)
})
