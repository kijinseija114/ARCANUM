import { describe, expect, it } from 'vitest'
import { vec3 } from '../../src/contracts/values'
import { ATM, Atmosphere } from '../../src/world/atmosphere'
import { Rooms } from '../../src/world/rooms'
import { basinGeometry } from '../../src/world/basin-spec'
import { emptyMatter } from '../../src/world/thermal'
import { createFieldWorld } from '../../src/world'

const center = vec3(0,0,0)
const still = center
const spec = {center,nx:4,nz:4,dx:.25,rimM:1,depthM:.25,strengthPa:1e7}
const roof = {part:'roof' as const,x:0,z:0,halfX:.525,halfZ:.525,base:1,height:1.025,strengthPa:1e7}
function domain() {
  return {spec,bed:0,cells:Array.from({length:16},(_,i)=>({
    x:(i%4-1.5)*.25,z:(Math.floor(i/4)-1.5)*.25,level:.25,iceM:0
  }))}
}
function sealed() {
  const {walls} = basinGeometry([spec])
  const room = new Rooms([...walls,roof],[spec])
  const gas = new Atmosphere([],room)
  const water = domain()
  gas.displace([water])
  return {room,gas,water}
}

describe('液体占容、有限气体压缩和膨胀',()=>{
  it('按初始气隙充气，水面上升保留氧和干气库存，绝热压缩及逆过程功热闭合',()=>{
    const {room,gas,water}=sealed(), c=room.cells[0], stats=emptyMatter()
    expect(room.cells).toHaveLength(1)
    expect(c.volume).toBeCloseTo(.75,9)
    expect(c.pressure).toBeCloseTo(ATM,6)
    const {dry,oxygenKg,temperature} = c
    for(const col of water.cells) col.level=.5
    gas.displace([water],stats)
    const gamma = 1+287.05/718
    expect(c.volume).toBeCloseTo(.5,9)
    expect(c.pressure).toBeCloseTo(ATM*1.5**gamma,6)
    expect(c.temperature).toBeCloseTo(temperature*1.5**(gamma-1),7)
    expect(c.dry).toBe(dry)
    expect(c.oxygenKg).toBe(oxygenKg)
    expect(stats.compressionJ).toBeCloseTo(c.heat,6)
    const prior = room.snapshot().air![0]
    for(const col of water.cells) col.level=.25
    gas.displace([water],stats)
    expect(stats.compressionJ).toBeCloseTo(0,6)
    expect(c.pressure).toBeCloseTo(ATM,6)
    expect(prior.volumeM3).toBeCloseTo(.5,9)
  })

  it('打开通道让压缩气体排出，热账包含边界功，水位保持不变',()=>{
    const {room,gas,water}=sealed(), c=room.cells[0], stats=emptyMatter()
    for (const col of water.cells) col.level=.32
    gas.displace([water],stats)
    expect(c.pressure-ATM).toBeGreaterThan(10000)
    const initial = c.dry
    room.panels.at(-1)!.broken=true
    room.connect()
    for(let i=0;i<60;i++) room.step(still,stats,()=>{ throw Error('unexpected failure') })
    expect(c.sealed).toBe(false)
    expect(c.dry).toBeLessThan(initial)
    expect(c.volume).toBeCloseTo(.68,9)
    expect(Math.abs(c.pressure-ATM)).toBeLessThan(1)
    expect(c.heat+stats.ambientJ).toBeCloseTo(stats.compressionJ!,5)
  })

  it('显式压力舱仅扣除交叠体积，包含冰面露出和浮油，膨胀做功带来降温',()=>{
    const gas = new Atmosphere([{center:vec3(.25,.5,0),half:vec3(.5,.5,.5),burstPa:9e6}])
    const water = {...domain(),oil:{depthAt:()=>.01}}
    for(const col of water.cells) col.iceM=.12
    gas.displace([water])
    const c=gas.cells[0], initial=c.temperature, stats=emptyMatter()
    expect(c.frame().liquidM3).toBeCloseTo(.75*(.25+.083*.12+.01),8)
    for (const col of water.cells) col.level=.18
    gas.displace([water],stats)
    expect(c.pressure).toBeLessThan(ATM)
    expect(c.temperature).toBeLessThan(initial)
    expect(stats.compressionJ).toBeLessThan(0)
    c.valve=1
    const before=c.dry
    c.step(stats,[])
    expect(c.dry).toBeGreaterThan(before)
  })

  it('整体旋转的方屋只扣除与水柱交叠的八边形，淹没时保留有限正容积',()=>{
    const {walls}=basinGeometry([spec]), yaw=Math.PI/4
    const room=new Rooms([...walls,roof].map(b=>({...b,yaw,
      x:b.x*Math.cos(yaw)+b.z*Math.sin(yaw),z:b.z*Math.cos(yaw)-b.x*Math.sin(yaw)})))
    const gas=new Atmosphere([],room), water=domain()
    gas.displace([water])
    const cell=room.cells[0]
    expect(cell.liquidM3).toBeCloseTo(.25*2*(Math.SQRT2-1),8)
    cell.resizeGas(2,emptyMatter())
    expect(cell.volume).toBeGreaterThan(0)
    expect(Number.isFinite(cell.pressure)).toBe(true)
  })

  it('密闭罐内部物体浸入时，浸没排量与让出的空气容积互抵，气体不凭空压缩',async()=>{
    const world = await createFieldWorld({obstacles:[roof],basins:[spec],
      props:[{role:'test',shape:'Stone',size:.09,massKg:9,position:vec3(0,.52,0)}]})
    const point = vec3(0,.72,0)
    try {
      const host=world.openCast({id:1,origin:point,aim:point,ground:true,caster:()=>point})
      const initial=world.frame.air![0]
      for(let i=0;i<60;i++)world.step()
      const frame=world.frame, air=frame.air![0]
      expect(initial.volumeM3).toBeCloseTo(.75-4*Math.PI*.09**3/3,8)
      expect(air.liquidM3).toBeGreaterThan(initial.liquidM3!+.002)
      expect(air.volumeM3).toBeCloseTo(initial.volumeM3!,8)
      expect(host.call('gas_volume_at',[point])).toBe(air.volumeM3)
      expect(frame.matter!.compressionJ??0).toBeCloseTo(0,6)
      // Wall heat and aerodynamic drag remain active during the drop.
      expect(Math.abs(air.pressurePa-ATM)).toBeLessThan(.001)
      world.reset()
      expect(world.frame.air![0].volumeM3).toBe(initial.volumeM3)
    } finally {world.dispose()}
  })
})
