import RAPIER from '@dimforge/rapier3d-compat'
import { beforeAll, describe, expect, it } from 'vitest'
import { vec3 } from '../../src/contracts'
import { createFieldWorld } from '../../src/world'
import { DT, spawn, type Body } from '../../src/world/arena'
import { Buoyancy, hull, submerged, wettedArea } from '../../src/world/buoyancy'
import { Parcel } from '../../src/world/water'
import { WaterGeometry } from '../../src/world/water-geometry'

beforeAll(async () => {
  const world = await createFieldWorld({ props: [], obstacles: [] })
  world.dispose()
})

function trial(run: (b: Body, coupling: Buoyancy) => void, shape: 'Cube' | 'Stone' = 'Cube', massKg = .4) {
  const physics = new RAPIER.World(vec3(0, -9.81, 0))
  try {
    const b = spawn(physics, { kind: 'Entity', id: 1, generation: 1 }, 'test', shape, vec3(0, 1, 0),
      undefined, undefined, { size: .05, massKg })
    const coupling = new Buoyancy()
    coupling.prepare(b)
    run(b, coupling)
  } finally { physics.free() }
}

function sheet() {
  return [-1, 1].flatMap(i => [-1, 1].map(j => {
    const p = new Parcel(.115 * i, 1, .07 * j)
    p.resize(.00025)
    p.y -= p.depth / 2
    p.supported = true
    return p
  }))
}

function momentum(b: Body, water: Parcel[]) {
  const v = b.rigid.linvel()
  const x = water.reduce((s, p) => s + p.vx * p.volume * 1000, v.x * b.mass)
  const y = water.reduce((s, p) => s + p.vy * p.volume * 1000, v.y * b.mass)
  const z = water.reduce((s, p) => s + p.vz * p.volume * 1000, v.z * b.mass)
  return vec3(x, y, z)
}

describe('水团和刚体冲量交换', () => {
  it('显式尺寸或质量恰好等于默认值时仍使用试件实量', () => {
    for (const sample of [undefined, { size: .42 }, { massKg: 1 }]) {
      const physics = new RAPIER.World(vec3(0, -9.81, 0))
      try {
        const b = spawn(physics, { kind: 'Entity', id: 1, generation: 1 }, 'test', 'Cube', vec3(0, 1, 0),
          undefined, undefined, sample)
        const coupling = new Buoyancy()
        const p = new Parcel(.48, 1, 0)
        p.resize(.00025)
        p.y -= p.depth / 2
        p.supported = true
        coupling.begin([b], true)
        coupling.solve([p], new WaterGeometry(), DT, 1)
        expect(b.displacedM3).toBeCloseTo(sample ? p.volume : 0, 10)
      } finally { physics.free() }
    }
  })

  it('半浸没方体的浮力等于排水重力，水团承受等量反向冲量', () => {
    trial((b, coupling) => {
      const water = sheet()
      coupling.begin([b], true)
      coupling.solve(water, new WaterGeometry(), DT, 1)
      expect(b.displacedM3).toBeCloseTo(.0005, 10)
      expect(b.buoyancyN).toBeCloseTo(.5 * 9.81, 8)
      expect(b.rigid.linvel().y * b.mass).toBeCloseTo(.5 * 9.81 * DT, 6)
      expect(momentum(b, water).y).toBeCloseTo(0, 6)
      expect(b.rigid.angvel().z).toBeCloseTo(0, 6)
      coupling.begin([b], false)
      expect(b.buoyancyN).toBe(0)
      expect(b.displacedM3).toBe(0)
    })
  })

  it('浅吃水方体的浮心在浸水段中点，翻转后也不会露出水面',()=>{
    trial(b=>{
      for(const angle of [0,Math.PI/2,Math.PI]){
        b.rigid.setRotation({x:0,y:0,z:Math.sin(angle/2),w:Math.cos(angle/2)},true)
        const h=hull(b,b.position)
        const wet=submerged(h,-.048)
        expect(wet.fraction).toBeCloseTo(.02,6)
        expect(wet.arm.y).toBeCloseTo(-.049,6)
        expect(wet.arm.x).toBeCloseTo(0,6)
        expect(wet.arm.z).toBeCloseTo(0,6)
      }
    })
  })

  it('箱底刚入水时底面已湿，侧面仅浸到水线，斜置的两段面积互补',()=>{
    trial(b=>{
      const h=hull(b,b.position)
      expect(wettedArea(h,-.051)).toBe(0)
      expect(wettedArea(h,-.048)).toBeCloseTo(.01+4*.1*.002,10)
      expect(wettedArea(h,0)).toBeCloseTo(.03,10)
      b.rigid.setRotation({x:.2,y:-.4,z:.4,w:.8},true)
      const tilted=hull(b,b.position)
      let prior=0
      for(let j=-10;j<=10;j++){
        const d=j*.01
        const a=wettedArea(tilted,d)
        expect(a).toBeGreaterThanOrEqual(prior)
        expect(a+wettedArea(tilted,-d)).toBeCloseTo(.06,9)
        prior=a
      }
    })
    trial(b=>{
      const h=hull(b,b.position)
      expect(wettedArea(h,-.04)).toBeCloseTo(2*Math.PI*.05*.01,10)
      expect(wettedArea(h,1)).toBeCloseTo(4*Math.PI*.05**2,10)
    },'Stone')
  })

  it('旋转方体改变浮心，左右倾斜产生方向相反的扭矩', () => {
    const turns: number[] = []
    for (const s of [-1, 1]) trial((b, coupling) => {
      b.rigid.setRotation({ x: 0, y: 0, z: s * Math.sin(Math.PI / 16), w: Math.cos(Math.PI / 16) }, true)
      coupling.begin([b], true)
      coupling.solve(sheet(), new WaterGeometry(), DT, 1)
      expect(b.displacedM3).toBeCloseTo(.0005, 9)
      turns.push(b.rigid.angvel().z)
    })
    expect(Math.abs(turns[0])).toBeGreaterThan(.01)
    expect(turns[0]).toBeCloseTo(-turns[1], 6)
  })

  it('随水流加速时水流减速，水平动量保持不变', () => {
    trial((b, coupling) => {
      const water = sheet()
      for (const p of water) p.vx = 2
      coupling.begin([b], true)
      coupling.solve(water, new WaterGeometry(), DT, 1)
      expect(b.rigid.linvel().x).toBeGreaterThan(0)
      expect(b.rigid.linvel().x).toBeLessThan(2)
      expect(water.every(p => p.vx < 2)).toBe(true)
      expect(momentum(b, water).x).toBeCloseTo(2, 6)
    })
  })

  it('空中水弹扫过小球会被排开并交换动量，悬空液滴不提供静浮力', () => {
    trial((b, coupling) => {
      const p = new Parcel(.17, 1, 0)
      p.resize(.0001)
      p.vx = 18
      coupling.begin([b], true)
      coupling.solve([p], new WaterGeometry(), DT, 1)
      expect(p.x).toBeLessThan(-.05)
      expect(p.vx).toBeLessThan(18)
      expect(b.rigid.linvel().x).toBeGreaterThan(0)
      expect(momentum(b, [p]).x).toBeCloseTo(1.8, 6)
      expect(b.buoyancyN).toBe(0)
      expect(.5 * (.4 * b.rigid.linvel().x ** 2 + .1 * p.vx ** 2)).toBeLessThan(.5 * .1 * 18 ** 2)
    }, 'Stone')
  })

  it('移动方体扫过静水时把水排到前方，自身承受阻力', () => {
    trial((b, coupling) => {
      const p = new Parcel(.12, 1, 0)
      p.resize(.0001)
      b.position = vec3(.24, 1, 0)
      b.rigid.setTranslation(b.position, true)
      b.rigid.setLinvel(vec3(.24 / DT, 0, 0), true)
      const before = momentum(b, [p]).x
      coupling.begin([b], true)
      coupling.solve([p], new WaterGeometry(), DT, 1)
      expect(p.x).toBeGreaterThan(b.position.x + b.size)
      expect(p.vx).toBeGreaterThan(0)
      expect(b.rigid.linvel().x).toBeLessThan(.24 / DT)
      expect(momentum(b, [p]).x).toBeCloseTo(before, 6)
    })
  })

  it('极轻试件限速时同步缩小反向冲量，不额外产生动量', () => {
    trial((b, coupling) => {
      const water = sheet()
      coupling.begin([b], true)
      coupling.solve(water, new WaterGeometry(), DT, 1)
      expect(b.rigid.linvel().y).toBeCloseTo(48, 5)
      expect(momentum(b, water).y).toBeCloseTo(0, 8)
    }, 'Cube', .0001)
  })

  it('水量不足时排量受限，完整薄板隔绝压力和水流拖动', () => {
    for (const sealed of [true, false]) trial((b, coupling) => {
      const p = new Parcel(.07, 1.02, 0)
      p.resize(.00004)
      p.supported = true
      p.vx = -1
      const geometry = new WaterGeometry()
      geometry.rebuild([], sealed ? [{ x: .055, z: 0, halfX: .001, halfZ: .25, height: 2 }] : [])
      coupling.begin([b], true)
      coupling.solve([p], geometry, DT, 1)
      expect(b.displacedM3).toBeCloseTo(sealed ? 0 : p.volume, 10)
      if (sealed) expect(Math.hypot(b.rigid.linvel().x, b.rigid.linvel().y)).toBe(0)
      else expect(b.rigid.linvel().x).toBeLessThan(0)
    })
  })
})

async function tank(massKg: number) {
  const obstacles = [-1, 1].flatMap(s => [
    { x: s * .12, z: 0, halfX: .01, halfZ: .22, height: 2 },
    { x: 0, z: s * .12, halfX: .22, halfZ: .01, height: 2 },
  ])
  const water = Array.from({ length: 6 }, (_, i) => ({
    role: 'test' as const, shape: 'Ice' as const, size: .04, massKg: 1.5, heatJ: 657900,
    position: vec3((i % 3 - 1) * .008, .07 + i * .1, 0),
  }))
  const world = await createFieldWorld({ obstacles, props: [...water, {
    role: 'test', shape: 'Stone', size: .045, massKg, material: massKg < .3 ? 'Wood' : 'Metal',
    position: vec3(0, 1.26, 0),
  }] })
  try {
    let meanY = 0, meanKg = 0
    for (let i = 1; i <= 180; i++) {
      const frame = world.step(), ball = frame.bodies[6]
      expect(ball.buoyancyN).toBeCloseTo(ball.displacedM3! * 9810, 7)
      if (i <= 120) continue
      meanY += ball.position.y / 60
      meanKg += ball.displacedM3! * 1000 / 60
    }
    expect(world.frame.water!.reduce((m, p) => m + p.kg, 0)).toBeCloseTo(9, 7)
    return { meanY, meanKg }
  } finally { world.dispose() }
}

describe('同体积异密度的真实水槽', () => {
  it('150 g 木球上浮，稳定排量接近自身质量', async () => {
    const result = await tank(.15)
    expect(result.meanY).toBeGreaterThan(.12)
    expect(Math.abs(result.meanKg - .15)).toBeLessThan(.035)
  }, 20000)

  it('1 kg 金属球沉底，排水量等于整个球体积', async () => {
    const result = await tank(1)
    expect(result.meanY).toBeCloseTo(.045, 2)
    expect(result.meanKg).toBeCloseTo(4 * Math.PI / 3 * .045 ** 3 * 1000, 5)
  }, 20000)
})
