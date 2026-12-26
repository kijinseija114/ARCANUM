import {afterEach,expect,it} from 'vitest'
import {vec3} from '../../src/contracts'
import {compile} from '../../src/compiler'
import {emit} from '../../src/bytecode'
import {createVM} from '../../src/vm'
import {createFieldWorld,type FieldWorld} from '../../src/world'

let world:FieldWorld
afterEach(()=>world?.dispose())
const origin=vec3(0,1.75,1.25),point=vec3(-.3,.079,.1)
const context={origin,aim:point,id:1,caster:()=>origin,ground:false}
const bed={center:vec3(0,0,0),nx:8,nz:6,dx:.2,depthM:.08,rimM:.14,temperatureC:45}

it('水能反过来给冰块放热，报价无副作用，双方进入同温后停止交换',async()=>{
  world=await createFieldWorld({obstacles:[],basins:[bed],
    props:[{role:'test',shape:'Ice',position:vec3(-1.1,.3,.1),massKg:.63,size:.13}]})
  const h=world.openCast(context),ice=world.frame.bodies[0].handle
  expect(h.quoteMatter!('conduct_water',[ice,point,4096n])).toBe(4096)
  expect(h.call('heat_of',[ice])).toBe(0)
  expect(h.call('water_temp_at',[point])).toBeCloseTo(45,5)
  const q=h.call('conduct_water',[ice,point,4096n]) as number
  expect(q).toBeLessThan(-.63*334000)
  expect(h.call('heat_of',[ice])).toBeCloseTo(-q,6)
  expect(h.call('temperature_of',[ice])).toBeCloseTo(Number(h.call('water_temp_at',[point])),4)
  expect(h.call('conduct_water',[ice,point,4096n])).toBeCloseTo(0,2)
  expect(h.matter!.transferJ).toBeCloseTo(-q,2)
  expect(Math.abs(world.step().energy!.thermalErrorJ)).toBeLessThan(.001)
})

it('向油膜传热有平衡上限，VM 和热端各自只记一次',async()=>{
  const aim=vec3(-.5,.001,0)
  world=await createFieldWorld({obstacles:[],props:[
    {role:'test',shape:'Stone',position:vec3(.35,.26,0),massKg:1,size:.18,heatJ:80000}],
    fuelPools:[{center:vec3(-.5,0,0),radius:.2,kg:.4,temperatureC:20}]})
  const h=world.openCast({...context,aim}),rock=world.frame.bodies[0].handle
  const p=compile('spell Link(target: Entity){ mana_limit(400); let q = conduct_fuel(target, cast_aim(),400); }')
  const vm=createVM(emit(p.ir!),h)
  vm.start(rock)
  vm.tick([])
  expect(vm.inspect().trap).toBeFalsy()
  expect(vm.inspect().mana).toBe(0)
  const probe=world.openCast({...context,id:2,aim})
  expect(probe.call('temperature_of',[rock])).toBeCloseTo(70,5)
  expect(h.matter!.transferJ).toBeCloseTo(40000,4)
  expect(h.matter!.heatingJ).toBe(0)
  expect(probe.call('conduct_fuel',[rock,aim,300n])).toBeCloseTo(0,3)
  expect(Math.abs(world.step().energy!.thermalErrorJ)).toBeLessThan(.001)
})

it('传热连线不能穿墙，端点可见也不能绕过，超额报价不写入库存',async()=>{
  world=await createFieldWorld({obstacles:[{x:-.92,z:.1,halfX:.04,halfZ:.12,height:.73}],
    basins:[bed],props:[{role:'test',shape:'Stone',position:vec3(-1.2,.23,.1),size:.16,heatJ:90000}]})
  const h=world.openCast(context),rock=world.frame.bodies[0]
  expect(world.canTouch!(origin,point)).toBe(true)
  expect(world.canTouch!(origin,rock.position)).toBe(true)
  expect(()=>h.quoteMatter!('conduct_water',[rock.handle,point,4097n])).toThrow()
  expect(()=>h.call('conduct_water',[rock.handle,point,1024n])).toThrow(/可见/)
  expect(h.call('heat_of',[rock.handle])).toBe(90000)
  expect(h.matter!.transferJ).toBe(0)
})

it('只有超过汽化起点的水柱产生局部白汽读数，质量逐格对应实际蒸发',async()=>{
  world=await createFieldWorld({obstacles:[],basins:[{...bed,temperatureC:96}],props:[]})
  expect(world.step().basins![0].cells.some(c=>c.vaporKg)).toBe(false)
  const h=world.openCast(context)
  h.call('heat_water',[point,14000n])
  const f=world.step(),plumes=f.basins![0].cells.filter(c=>c.vaporKg)
  expect(plumes).toHaveLength(1)
  expect(plumes[0].vaporKg).toBeCloseTo(f.matter!.evaporatedKg,6)
  expect(plumes[0].vaporKg).toBeGreaterThan(.05)
  expect(world.step().basins![0].cells.some(c=>c.vaporKg)).toBe(false)
})
