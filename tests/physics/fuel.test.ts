import { describe, expect, it } from 'vitest'
import { emit } from '../../src/bytecode'
import { compile } from '../../src/compiler'
import { vec3, type WorldFrame } from '../../src/contracts'
import { testHut, testPane } from '../../src/field/objectives/smoke'
import { createVM } from '../../src/vm'
import { createFieldWorld } from '../../src/world'
import { Chamber } from '../../src/world/atmosphere'
import { AMBER, copyFuelPools } from '../../src/world/fuel'
import { oxidise, PER_OXYGEN_KG } from '../../src/world/smoke'
import { emptyMatter } from '../../src/world/thermal'

const center = vec3(0, 0, -1.2)
const oil = { center, kg: .1, radius: .22 }
const point = vec3(0, .001, -1.2)
const origin = vec3(0, .09, -1.2)
const box = { center: vec3(0, .5, 0), half: vec3(.5, .5, .5), burstPa: 5000000 }

// Only amber oil is combustible in these test worlds. Both liquid and gas
// carry chemical reservoirs distinct from gas sensible and latent heat.
function balance(f: WorldFrame, initialKg: number, initialHeat: number) {
  const m = f.matter!, pools = f.fuelPools!
  const cells = [...f.chambers ?? [], ...f.air ?? []]
  const vapor = cells.reduce((q, c) => q + (c.fuelVaporKg ?? 0), 0)
  const fuel = cells.reduce((q, c) => q + (c.gasFuelJ ?? 0), 0)
  const liquid = pools.reduce((q, p) => q + p.kg, 0)
  const unburnt = pools.reduce((q, p) => q + p.chemicalJ, 0)
  const thermal = pools.reduce((q, p) => q + p.thermalJ, 0)
  expect(initialKg).toBeCloseTo(liquid + vapor + (m.fuelBurnedKg ?? 0) + (m.escapedFuelKg ?? 0), 9)
  expect(initialKg - liquid).toBeCloseTo((m.fuelEvaporatedKg ?? 0) - (m.fuelCondensedKg ?? 0), 9)
  expect(unburnt + fuel + m.chemicalJ + (m.escapedFuelJ ?? 0)).toBeCloseTo(initialKg * AMBER.fuel, 4)
  expect(m.chemicalJ).toBeCloseTo(m.oxygenUsedKg * PER_OXYGEN_KG, 4)
  const heat = f.bodies.reduce((q,b) => q + (b.thermalJ ?? 0), 0)
  expect(thermal + heat + m.gasJ + m.gasWorkJ + m.ambientJ - m.impactJ)
    .toBeCloseTo(initialHeat + m.heatingJ + m.chemicalJ, 4)
  for (const p of pools) expect(Math.PI * p.radius ** 2 * p.depth * AMBER.density).toBeCloseTo(p.kg, 10)
}

describe('琥珀油膜与可燃蒸气', () => {
  it('燃液盘检查重叠、容积和数量并深拷贝输入', () => {
    expect(() => copyFuelPools([oil,oil])).toThrow('重叠')
    expect(() => copyFuelPools([{...oil,kg:100}])).toThrow('质量')
    expect(() => copyFuelPools([{...oil,temperatureC:NaN}])).toThrow('初温')
    expect(() => copyFuelPools(Array(17).fill(oil))).toThrow('上限')
    expect(copyFuelPools([oil])[0].center).not.toBe(center)
  })
  it('供热按可见性和法力预扣，失败无副作用，读数和复位不污染历史帧', async () => {
    const w = await createFieldWorld({obstacles:testHut,props:[],fuelPools:[oil]})
    try {
      const start = w.frame.fuelPools![0]
      const host = (id: number, p = origin) => w.openCast({id,origin:p,aim:point,caster:()=>p,ground:true})
      const h = host(1)
      expect(h.call('fuel_at',[point])).toBe(.1)
      expect(h.call('fuel_at',[origin])).toBe(0)
      expect(h.call('fuel_vapor_at',[origin])).toBe(0)
      expect(h.quoteMatter!('heat_fuel',[point,1250n])).toBe(1250)
      expect(() => host(2,vec3(0,1,2)).call('heat_fuel',[point,1n])).toThrow('遮挡')
      expect(() => h.call('heat_fuel',[origin,1n])).toThrow()
      expect(() => h.call('heat_fuel',[point,30000n])).toThrow()
      const result = compile('spell Oil() { heat_fuel(cast_aim(), 1250); }')
      const vm = createVM(emit(result.ir!),host(3),{mana:1249})
      vm.start()
      vm.tick()
      expect(vm.inspect().trap?.code).toBe('MANA_LIMIT')
      const f = w.step()
      expect(f.matter!.heatingJ).toBe(0)
      expect(f.fuelPools![0].temperatureC).toBeLessThan(20)
      expect(start.kg).toBe(.1)
      expect(start.temperatureC).toBe(20)
      w.reset()
      expect(w.frame.fuelPools![0]).toEqual(start)
    } finally { w.dispose() }
  })
  it('油膜铺展，蒸气跨单元扩散，起火和开窗排气时质量与两套能量独立守恒', async () => {
    const w = await createFieldWorld({obstacles:testHut,props:[],fuelPools:[oil]})
    try {
      const h = w.openCast({id:1,origin,aim:point,caster:()=>origin,ground:true})
      const start = w.frame.fuelPools![0]
      h.call('heat_fuel',[point,1250n])
      let flames = false
      for (let t = 1; t <= 240; t++) {
        if (t === 41) h.call('heat_air',[origin,5200n])
        if (t === 120) h.call('set_open',[testPane,true])
        const f = w.step()
        if (t % 10 === 0 || t === 41) balance(f,.1,0)
        flames ||= f.fuelPools![0].burning
        if (t === 40) {
          const p = f.fuelPools![0]
          expect(p.radius).toBeGreaterThan(start.radius)
          expect(p.depth).toBeLessThan(start.depth)
          expect(p.temperatureC).toBeLessThan(120)
          expect(h.call('fuel_vapor_at',[origin])).toBeGreaterThan(0)
          expect(f.air!.filter(c => c.fuelVaporKg! > 1e-7).length).toBeGreaterThan(1)
          expect(f.matter!.chemicalJ).toBe(0)
        }
      }
      expect(flames).toBe(true)
      expect(w.frame.matter!.fuelBurnedKg).toBeGreaterThan(.001)
      expect(w.frame.matter!.escapedFuelKg).toBeGreaterThan(0)
    } finally { w.dispose() }
  })
  it('热盘汽化，冷盘回收质量与潜热，同一空间内无需预设流向', async () => {
    const w = await createFieldWorld({obstacles:[],props:[],chambers:[box],fuelPools:[
      {center:vec3(-.2,.04,0),kg:.1,radius:.15,temperatureC:120},
      {center:vec3(.2,.04,0),kg:.1,radius:.15,temperatureC:-15},
    ]})
    try {
      for (let i = 0; i < 360; i++) w.step()
      const [a,b] = w.frame.fuelPools!
      expect(a.kg).toBeLessThan(.09)
      expect(b.kg).toBeGreaterThan(.101)
      expect(b.temperatureC).toBeGreaterThan(-15)
      expect(w.frame.matter!.fuelCondensedKg).toBeGreaterThan(.001)
      expect(w.frame.matter!.chemicalJ).toBe(0)
      balance(w.frame,.2,13000)
    } finally { w.dispose() }
  })
  it('两组同样供热空气，只有预热油盘的一组由气相释热加载窗面、压破窗户并排走未燃蒸气', async () => {
    const obstacles = testHut.map(p => p.part === 'window' ? {...p,strengthPa:22000} : p)
    for (const warm of [false,true]) {
      const w = await createFieldWorld({obstacles,props:[],fuelPools:[oil]})
      try {
        const h = w.openCast({id:1,origin,aim:point,caster:()=>origin,ground:true})
        if (warm) h.call('heat_fuel',[point,1250n])
        let first = -1, broken = -1, peakBending = 0
        for (let t=1;t<=240;t++) {
          if (t === 41) h.call('heat_air',[origin,5200n])
          const f = w.step(), pane = f.panels!.find(p => p.part === 'window')!
          peakBending = Math.max(peakBending, pane.bendNm ?? 0)
          if (pane.broken && broken < 0) broken = t
          if (f.matter!.gasBurnJ && first < 0) first = t
        }
        balance(w.frame,.1,0)
        if (warm) {
          expect(first).toBe(41)
          expect(broken).toBeGreaterThan(first)
          expect(peakBending).toBeGreaterThan(300)
          expect(w.frame.matter!.escapedFuelKg).toBeGreaterThan(0)
          expect(Number(h.call('pressure_at',[origin])) - 101325).toBeLessThan(1000)
        } else {
          expect(first).toBe(-1)
          expect(broken).toBe(-1)
          expect(peakBending).toBeLessThan(200)
          expect(w.frame.matter!.escapedFuelKg ?? 0).toBe(0)
        }
      } finally { w.dispose() }
    }
  })
  it('高温干涸后的残余热量随蒸气排出，空盘不重复产气', async () => {
    const w = await createFieldWorld({obstacles:[],props:[],fuelPools:[{...oil,temperatureC:380}]})
    try {
      w.step()
      const f = w.step(), p = f.fuelPools![0]
      expect(p.kg).toBe(0)
      expect(p.radius).toBe(0)
      expect(f.matter!.escapedFuelKg).toBeCloseTo(.1,9)
      expect(f.matter!.chemicalJ).toBe(0)
      balance(f,.1,72000)
    } finally { w.dispose() }
  })
  it('接触热石时从其焓取热，露天蒸气进入环境账', async () => {
    const w = await createFieldWorld({obstacles:[],fuelPools:[oil],props:[
      {role:'test',shape:'Stone',position:vec3(0,.045,-1.2),massKg:.1,size:.045,heatJ:12000},
    ]})
    try {
      for (let i=0;i<100;i++) w.step()
      expect(w.frame.fuelPools![0].temperatureC).toBeGreaterThan(20)
      expect(w.frame.matter!.contactJ).toBeGreaterThan(100)
      expect(w.frame.matter!.escapedFuelKg).toBeGreaterThan(0)
      balance(w.frame,.1,12000)
    } finally { w.dispose() }
  })
  it('油气与木气按相同比例反应，转化产物保留总质量，氧限制仍有效', () => {
    const c = new Chamber(box), stats = emptyMatter()
    c.hot = true
    c.dry += .04
    c.fuelVaporKg = .04
    c.gasFuelJ = .04 * AMBER.fuel + 200000
    c.oxygenKg *= .16 / c.oxygen
    const initial = c.gasFuelJ, before = c.heat, dry = c.dry
    for (let i = 0; i < 60; i++) oxidise(c,false,stats,[])
    expect(c.oxygen).toBeGreaterThanOrEqual(.14 - 1e-9)
    expect(c.oxygen).toBeLessThan(.15)
    expect(c.gasFuelJ).toBeGreaterThan(0)
    expect(c.fuelVaporKg / .04).toBeCloseTo(c.gasFuelJ / initial,8)
    expect(c.dry).toBe(dry)
    expect(c.heat - before).toBeCloseTo(stats.chemicalJ,5)
  })
})
