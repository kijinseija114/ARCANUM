import { describe, expect, it } from 'vitest'
import { InstancedMesh, Matrix4, Mesh, Scene } from 'three'
import { vec3, type BasinFrame, type FuelPoolFrame, type PanelFrame, type WorldFrame } from '../../src/contracts'
import { createFlow } from '../../src/rendering/flow'

const frame: WorldFrame = { tick: 0, bodies: [], collisions: [], effects: [] }
function vessel(): BasinFrame {
  return {
    nx:2, nz:2, dx:.1, center:vec3(0,.42,-1.2), rimM:.23, meanLevel:.59,
    spilledKg:0, spilledJ:0, pendingKg:0, pendingJ:0, capturedKg:0, iceBreaks:0,
    cells:[.58,.6,.58,.6].map((level, i) => ({
      x:(i%2-.5)*.1, z:-1.2+(Math.floor(i/2)-.5)*.1, level, heatJ:400000,
      kg:(level-.42)*10, temperatureC:2, iceM:0, broken:false, loadN:0, stressPa:0, displacedM3:0,
    })),
  }
}
const panel: PanelFrame = {
  center:vec3(0,.535,-1.0875),half:vec3(.125,.115,.0125),yaw:0,part:'wall',
  broken:false,integrity:1,open:false,stressPa:0,
}
const mesh = (s: Scene, name: string) => s.getObjectByName(name) as Mesh
const batch = (s: Scene, name: string) => s.getObjectByName(name) as InstancedMesh

describe('水槽液面与相变网格', () => {
  it('未煮沸的水也能辨认吸热与降温，覆油、暂离和重新进入不冒出假热纹',()=>{
    const scene=new Scene(),flow=createFlow(scene)
    function draw(tick:number,temperatureC:number,oil=false,commons=true){
      const basin=vessel()
      Object.assign(basin.cells[0],{temperatureC,oilM:oil?.001:7e-12,oilTemperatureC:20,oilKg:oil?.009:2e-10})
      flow.tick({...frame,tick,basins:[basin]})
      flow.upload(commons)
      const signs=mesh(scene,'Ice faults and surface wakes')
      const ink=signs.geometry.getAttribute('ink')
      const types=new Set<number>()
      if(signs.visible)for(let i=0;i<signs.geometry.drawRange.count/6;i++)if(ink.getW(i*4)>=6)types.add(ink.getW(i*4))
      return [...types]
    }
    expect(draw(1,10)).toEqual([])
    expect(draw(2,10.2)).toEqual([])
    expect(draw(3,44)).toEqual([6])
    expect(draw(4,44,false,false)).toEqual([])
    expect(draw(5,4)).toEqual([7])
    expect(draw(121,4)).toEqual([])
    expect(draw(122,45,true)).toEqual([])
    expect(draw(123,20)).toEqual([])
    expect(draw(124,28)).toEqual([6])
    expect(draw(1,12)).toEqual([])
    flow.dispose()
  })

  it('新冰描边只随凝结浮现，相邻格无内边，融化与离场时消失',()=>{
    const scene=new Scene(),flow=createFlow(scene)
    function draw(tick:number,a:number,b:number,commons=true) {
      const basin=vessel()
      basin.cells[0].iceM=a
      basin.cells[0].oilM=7e-12
      basin.cells[0].oilKg=2e-10
      basin.cells[1].iceM=b
      flow.tick({...frame,tick,basins:[basin]})
      flow.upload(commons)
      const signs=mesh(scene,'Ice faults and surface wakes')
      const ink=signs.geometry.getAttribute('ink')
      let n=0
      if(signs.visible)for(let i=0;i<signs.geometry.drawRange.count/6;i++)if(ink.getW(i*4)===5)n++
      return n
    }
    expect(draw(1,.012,0)).toBe(0)
    expect(draw(2,.012,.01)).toBe(8)
    expect(draw(3,.018,.01)).toBe(12)
    expect(draw(4,.018,.01,false)).toBe(0)
    expect(draw(5,.018,0)).toBe(8)
    expect(draw(6,0,0)).toBe(0)
    expect(draw(7,0,.01)).toBe(8)
    expect(draw(220,0,.01)).toBe(0)
    flow.dispose()
  })

  it('星栖村霜枝只在连续冰面生长，碎片、涨水、融冰和离村都不冒出新霜',()=>{
    const scene=new Scene(),flow=createFlow(scene)
    function draw(tick:number,iceM:number,broken=false,commons=true) {
      const b=vessel()
      Object.assign(b.cells[1],{iceM,broken,displacedM3:tick*.00021})
      flow.tick({...frame,tick,basins:[b]})
      flow.upload(commons)
      const signs=mesh(scene,'Ice faults and surface wakes')
      if(!signs.visible)return 0
      const ink=signs.geometry.getAttribute('ink')
      let branches=0
      for(let i=0;i<signs.geometry.drawRange.count/6;i++)if(ink.getW(i*4)===3)branches++
      return branches
    }
    expect(draw(1,0)).toBe(0)
    expect(draw(2,.012)).toBe(6)
    expect(draw(28,.012)).toBe(18)
    expect(draw(29,.012,true)).toBe(0)
    expect(draw(30,0)).toBe(0)
    expect(draw(35,.01,false,false)).toBe(0)
    expect(draw(36,0)).toBe(0)
    expect(draw(41,.01)).toBe(6)
    flow.dispose()
  })

  it('整冰凹角向水面舒展、凸角向内收，三个相邻扇面共享同一个角，柱心不动',()=>{
    const s=new Scene(), flow=createFlow(s), b=vessel()
    const draw=()=>{
      flow.tick({...frame,basins:[b]})
      flow.upload()
      return mesh(s,'Basin ice').geometry.getAttribute('position')
    }
    b.cells[0].iceM=.012
    const a=draw()
    // A lone north-west tile rounds towards its own centre.
    expect(a.getX(3)).toBeLessThan(-.01)
    expect(a.getZ(3)).toBeLessThan(-1.21)
    b.cells[1].iceM=b.cells[2].iceM=.012
    const p=draw()
    expect(p.getX(3)).toBeGreaterThan(.01)
    expect(p.getZ(3)).toBeGreaterThan(-1.19)
    for(const i of [11,22]) {
      expect(p.getX(i)).toBe(p.getX(3))
      expect(p.getZ(i)).toBe(p.getZ(3))
      expect(p.getY(i)).toBe(p.getY(3))
    }
    for(let i=0;i<3;i++) {
      expect(p.getX(9*i)).toBeCloseTo(b.cells[i].x,6)
      expect(p.getZ(9*i)).toBeCloseTo(b.cells[i].z,6)
    }
    flow.dispose()
  })

  it('柱心水位取实测值，相邻扇面共用同一水线，只有外缘绘制立面', () => {
    const scene = new Scene(), flow = createFlow(scene), b = vessel()
    flow.tick({ ...frame, basins:[b] })
    flow.upload()
    const g = mesh(scene, 'Basin water').geometry
    // flooded is optional; a missing flag must not turn shared ice and
    // water vertices into NaN at the lip of the sheet.
    const motion=g.getAttribute('dynamics')
    for(let i=0;i<b.cells.length*9;i++)expect(motion.getW(i)).toBe(0)
    const vertices = g.getAttribute('position')
    expect(g.drawRange.count).toBe(4*12+8*6)
    expect(vertices.getY(0)).toBeCloseTo(.58)
    expect(vertices.getY(9)).toBeCloseTo(.6)
    expect(vertices.getY(4)).toBeCloseTo(.59)
    expect(vertices.getY(4)).toBe(vertices.getY(10))
    expect(vertices.getX(4)).toBe(vertices.getX(10))
    expect(vertices.getZ(4)).toBe(vertices.getZ(10))
    expect(vertices.getY(5)).toBeCloseTo(.42)
    b.cells[0].kg = 0
    b.cells[3].level = .639
    flow.tick({ ...frame, basins:[b] })
    flow.upload()
    expect(g.drawRange.count).toBe(3*12+8*6)
    expect(vertices.getY(18)).toBeCloseTo(.639)
    flow.dispose()
    expect(scene.children).toHaveLength(0)
  })

  it('承重冰层按密度浮出水面，破裂和没顶时清出缺口，消融后无残留', () => {
    const s = new Scene(), flow = createFlow(s, true), b = vessel()
    const draw = () => { flow.tick({ ...frame, basins:[b] }); flow.upload() }
    b.cells[0].iceM = b.cells[1].iceM = .04
    draw()
    const sheet = mesh(s, 'Basin ice')
    const vertices = sheet.geometry.getAttribute('position')
    expect(vertices.getY(0)).toBeCloseTo(.58+.04*.083)
    expect(vertices.getY(5)).toBeCloseTo(.58-.04*.917)
    expect(sheet.geometry.drawRange.count).toBe(2*12+6*6)
    b.cells[1].broken = true
    draw()
    expect(sheet.geometry.drawRange.count).toBe(12+4*6)
    expect(batch(s,'Basin ice chips').count).toBe(3)
    b.cells[0].flooded = true
    draw()
    expect(sheet.visible).toBe(false)
    expect(batch(s,'Basin ice chips').count).toBe(6)
    b.cells[1].iceM = b.cells[0].iceM = 0
    draw()
    expect(batch(s,'Basin ice chips').visible).toBe(false)
    flow.tick(frame)
    flow.upload()
    expect(s.children.every(o => !o.visible)).toBe(true)
    flow.dispose()
  })

  it('只替换匹配槽体的侧板与水平托架，墙板破裂后消失，普通建筑保留', () => {
    const scene = new Scene(), flow = createFlow(scene)
    const wall: PanelFrame = { ...panel, center:vec3(0,.535,1) }
    const tray: PanelFrame = { ...panel, part:'window', center:vec3(0,.71,-1.2), half:vec3(.04,.009,.04) }
    const draw = () => { flow.tick({ ...frame, basins:[vessel()], panels:[panel,wall,tray] }); flow.upload() }
    draw()
    expect(batch(scene,'Basin glass').count).toBe(1)
    expect(batch(scene,'Building wall').count).toBe(1)
    expect(scene.getObjectByName('Building window')).toBeUndefined()
    const base = batch(scene,'Basin base')
    const m = new Matrix4()
    base.getMatrixAt(base.count - 2, m)
    expect(m.elements[14]).toBeCloseTo(-1.2)
    tray.open = true
    panel.broken = true
    draw()
    base.getMatrixAt(base.count - 2, m)
    expect(m.elements[14]).toBeLessThan(-1.2)
    expect(batch(scene,'Basin glass').count).toBe(0)
    expect(batch(scene,'Building wall').count).toBe(1)
    flow.dispose()
  })

  it('按碎冰快照上传实际位置、厚度和半径，消融后不保留旧冰屑', () => {
    const s = new Scene(), flow = createFlow(s), b = vessel()
    b.cells[0].iceM = .013
    b.cells[0].broken = true
    const p = { id:4, position:vec3(-.04,.56,-1.25), velocity:vec3(.4,0,0),
      radius:.036, thickness:.02, heatJ:1400, kg:.07, flooded:false, yaw:0 }
    b.floes = [p]
    const draw = () => { flow.tick({ ...frame, basins:[b] }); flow.upload() }
    draw()
    const chips = batch(s,'Basin ice chips'), m = new Matrix4()
    expect(chips.count).toBe(3)
    chips.getMatrixAt(0,m)
    const x = m.elements[12]
    expect(m.elements[5]).toBeCloseTo(.01)
    p.position = vec3(.02,.56,-1.25)
    draw()
    chips.getMatrixAt(0,m)
    expect(m.elements[12]-x).toBeCloseTo(.06,5)
    const before = m.elements.slice()
    p.yaw = Math.PI / 2
    draw()
    chips.getMatrixAt(0,m)
    expect(m.elements[12]-p.position.x).toBeCloseTo(before[14]-p.position.z,5)
    expect(m.elements[14]-p.position.z).toBeCloseTo(-before[12]+p.position.x,5)
    expect(m.elements[0]).toBeCloseTo(before[2],6)
    expect(m.elements[2]).toBeCloseTo(-before[0],6)
    // A 90-degree roll maps local thickness (+Y) to +Z, overriding yaw.
    b.floes = [{...p,rotation:{x:Math.SQRT1_2,y:0,z:0,w:Math.SQRT1_2}}]
    draw()
    chips.getMatrixAt(0,m)
    expect(m.elements[5]).toBeCloseTo(0,6)
    expect(m.elements[6]).toBeCloseTo(.01,6)
    expect(m.elements[13]-p.position.y).toBeCloseTo(-before[14]+p.position.z,5)
    b.floes = []
    draw()
    expect(chips.visible).toBe(false)
    flow.dispose()
  })

  it('油膜贴合局部水面或冰面高度，实际燃烧才上传火焰标记', () => {
    const s = new Scene(), flow = createFlow(s), b = vessel()
    Object.assign(b.cells[0],{oilKg:.05,oilM:.005,oilTemperatureC:58,iceM:.02})
    const draw = () => { flow.tick({ ...frame, basins:[b] }); flow.upload() }
    draw()
    const film = mesh(s,'Basin oil')
    const vertices = film.geometry.getAttribute('position'), data = film.geometry.getAttribute('state')
    expect(vertices.getY(0)).toBeCloseTo(.58+.02*.083+.005,6)
    expect(data.getX(0)).toBeCloseTo(.005,6)
    expect(data.getY(0)).toBe(58)
    expect(data.getZ(0)).toBe(0)
    b.cells[0].oilBurning = true
    b.cells[0].broken = true
    draw()
    expect(vertices.getY(0)).toBeCloseTo(.585,6)
    expect(data.getZ(0)).toBe(1)
    b.cells[0].oilM = b.cells[0].oilKg = 0
    draw()
    expect(film.visible).toBe(false)
    flow.dispose()
    expect(s.children).toHaveLength(0)
  })

  it('燃液盘半径、液深和燃烧状态均取最新物理帧，干涸后关闭实例', () => {
    const s = new Scene(), flow = createFlow(s)
    const p: FuelPoolFrame = {
      center:vec3(2,1,-2), radius:.14, depth:.018, kg:.5, temperatureC:22, thermalJ:330,
      chemicalJ:1e6, evaporatedKg:0, burning:false,
    }
    flow.tick({ ...frame, fuelPools:[p] })
    flow.tick({ ...frame, fuelPools:[{...p, radius:.12, depth:.012, burning:true}] })
    flow.upload()
    const fuel = batch(s,'Fuel surface'), m = new Matrix4()
    fuel.getMatrixAt(0,m)
    expect(fuel.instanceColor?.getZ(0)).toBe(1)
    expect(m.elements[0]).toBeCloseTo(.12)
    expect(m.elements[5]).toBeCloseTo(.006)
    expect(m.elements[13]).toBeCloseTo(1.006)
    flow.tick({ ...frame, fuelPools:[{ ...p, kg:0 }] })
    flow.upload()
    expect(fuel.visible).toBe(false)
    flow.dispose()
    expect(s.children).toHaveLength(0)
  })
})
