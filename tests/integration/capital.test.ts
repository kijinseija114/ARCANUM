import * as T from 'three'
import { describe, expect, it } from 'vitest'
import { vec3 } from '../../src/contracts'
import { crossing, exits, regionEdge } from '../../src/field/atlas/routes'
import { ChaseCamera } from '../../src/field/camera'
import { chapters, fieldOptions, freeIndex } from '../../src/field/journey'
import { horizontal, occupied, sight, siteError, spawnTraveller, terrain, walk } from '../../src/field/motion'
import { loadRegion } from '../../src/field/regions'
import { doorway, inside, localPoint, outside, residence } from '../../src/field/regions/doors'
import { Footpaths } from '../../src/field/regions/imperial/navigation'
import { bridges, canal } from '../../src/field/regions/imperial/streets'
import { ScenerySight } from '../../src/field/regions/occlusion'
import { Masonry } from '../../src/field/village/geometry'
import { createFieldWorld } from '../../src/world'

const city = () => loadRegion('capital')
const chamber = (id: string) => loadRegion('capital',id)
const chapter = chapters[freeIndex]

describe('皇城各坊与可进入建筑', () => {
  it('只有皇城扩到八十米，场地边界、法阵和城门坐标一致', async () => {
    const { area } = await city()
    expect(area.edge).toBe(40)
    expect(regionEdge('farm')).toBe(22)
    expect(exits('capital').map(e=>[e.x,e.z])).toEqual([[-39,0],[0,39]])
    expect(crossing('capital',{x:-21,z:0})).toBeUndefined()
    expect(crossing('capital',{x:0,z:21})).toBeUndefined()
    expect(siteError(vec3(0,0,27),vec3(0,0,33),18,area)).toBeUndefined()
    expect(siteError(vec3(0,0,27),vec3(0,0,41),18,area)).toContain('太远')
    expect(area.camera.some(b=>b.x===-41.7)).toBe(true)
    expect(area.camera.some(b=>b.x===-23.7 && b.halfZ===24)).toBe(false)
  })

  it('各街区的楼房、店铺和四处宫殿都能沿路线走到对应门前', async () => {
    const { model,area } = await city()
    const doors = model!.doors!
    expect(new Set(doors.map(d=>d.id)).size).toBe(doors.length)
    expect(new Set(doors.map(d=>d.kind)).size).toBeGreaterThanOrEqual(9)
    expect(doors.filter(d=>d.street.startsWith('王宫')).length).toBeGreaterThanOrEqual(4)
    expect(doors.length).toBeGreaterThanOrEqual(39)
    const world = await createFieldWorld(fieldOptions(chapter,area))
    try {
      const bodies=world.frame.bodies
      const routes = new Footpaths(area,bodies.map(b=>({
        x:b.position.x,z:b.position.z,halfX:b.size,halfZ:b.size,height:2,
      })))
      // Run the normal smoke test from the arrival point. After an edit to
      // the street layout, optionally walk every ordered pair of addresses.
      const starts=[{name:'朱雀御道',x:0,z:6}]
      if (process.env.ARCANUM_ALL_STREETS==='1') {
        for (const door of doors) starts.push({ name:door.name,...outside(door) })
      }
      for (const door of doors) {
        const destination = outside(door)
        expect(occupied(destination.x,destination.z,.35,area),door.name).toBe(false)
        expect(doorway(doors,destination)).toBe(door)
        expect(doorway(doors,localPoint(door,0,-.04))).toBeUndefined()
        routes.guide(destination)
        for (const start of starts) {
          if (horizontal(start,destination)<.001) continue
          const trip=start.name+' → '+door.name
          const actor=spawnTraveller(start.x,start.z)
          const path=routes.route(actor.position)
          expect(path.length,trip).toBeGreaterThan(1)
          for (const turn of path.slice(1)) {
            for (let i=0;i<1600 && horizontal(actor.position,turn)>.18;i++) {
              const dx=turn.x-actor.position.x, dz=turn.z-actor.position.z
              const length=Math.hypot(dx,dz)
              const hit=walk(actor,{forward:-dz/length,right:dx/length,run:false},0,undefined,bodies,undefined,area)
              if (hit>.01) throw Error('路线撞墙 '+trip)
              if (crossing('capital',actor.position)) throw Error('路线误出城 '+trip)
            }
            expect(horizontal(actor.position,turn),trip).toBeLessThanOrEqual(.18)
          }
          expect(doorway(doors,actor.position),trip).toBe(door)
        }
      }
      routes.guide()
      expect(routes.route(spawnTraveller().position)).toEqual([])
    } finally { world.dispose() }
  },120_000)

  it('内河阻挡步行，三座桥均可双向过河',async () => {
    const { area }=await city()
    for (const z of [-6,6,19]) expect(occupied(canal.x,z,.32,area)).toBe(true)
    for (const b of bridges) for (const s of [-1,1]) {
      const actor = spawnTraveller(canal.x-3.29*s,b.z)
      for (let i=0;i<99;i++) walk(actor,{forward:0,right:s,run:false},0,undefined,[],undefined,area)
      expect(s*(actor.position.x-canal.x)).toBeGreaterThan(canal.radius+.3)
    }
  })

  it('南门街两侧的门牌互相引路时，转弯和直线捷径都避开出城范围', async () => {
    const { area,model }=await city()
    const addresses=model!.doors!.filter(d=>d.z>29).map(outside)
    const routes=new Footpaths(area)
    expect(addresses.length).toBeGreaterThan(5)
    for (const end of addresses) {
      routes.guide(end)
      for (const start of addresses) {
        if (start===end) continue
        const path=routes.route(start)
        expect(path.length).toBeGreaterThan(1)
        for (let i=1;i<path.length;i++) {
          const a=path[i-1], b=path[i]
          const length=Math.ceil(horizontal(a,b)*10)
          for (let k=0;k<length;k++) {
            const x=a.x+(b.x-a.x)*k/length, z=a.z+(b.z-a.z)*k/length
            if (crossing('capital',{x,z})) throw Error('误入南门传送范围')
          }
        }
      }
    }
  })

  it('从沿河摊位背后与两座城门的边缘都能重新接上引路', async () => {
    const { area,model }=await city()
    const routes=new Footpaths(area)
    const goal=outside(model!.doors!.find(d=>d.id==='hall')!)
    routes.guide(goal)
    const starts=[{x:26,z:6.5},{x:26,z:21.5}]
    for (const side of [-1,1]) {
      for (const depth of [38.25,39,39.75]) {
        starts.push({x:side*2.75,z:depth},{x:-depth,z:side*2.75})
      }
    }
    for (const start of starts) {
      const actor=spawnTraveller(start.x,start.z)
      expect(occupied(start.x,start.z,.32,area)).toBe(false)
      const route=routes.route(start)
      expect(route.at(-1)).toBe(goal)
      for (const next of route.slice(1)) {
        for (let i=0;i<1600 && horizontal(actor.position,next)>.18;i++) {
          const x=next.x-actor.position.x, z=next.z-actor.position.z, l=Math.hypot(x,z)
          walk(actor,{right:x/l,forward:-z/l,run:false},0,undefined,[],undefined,area)
          if (crossing('capital',actor.position)) throw Error('回街途中误出城')
        }
        expect(horizontal(actor.position,next)).toBeLessThanOrEqual(.18)
      }
      expect(doorway(model!.doors!,actor.position)?.id).toBe('hall')
    }
  })

  it('从各坊门前到两个城门，世界路线只在终段进入选中的出口', async () => {
    const { area,model }=await city()
    const paths=new Footpaths(area)
    for (const gate of exits('capital')) {
      paths.guide(gate)
      for (const door of model!.doors!) {
        const start=outside(door)
        const path=paths.route(start)
        expect(path.at(-1)).toBe(gate)
        const actor=spawnTraveller(start.x,start.z)
        for (const next of path.slice(1)) {
          for (let i=0;i<1350 && horizontal(actor.position,next)>.18;i++) {
            const dx=next.x-actor.position.x, dz=next.z-actor.position.z, len=Math.hypot(dx,dz)
            walk(actor,{forward:-dz/len,right:dx/len,run:false},0,undefined,[],undefined,area)
            const crossingAt=crossing('capital',actor.position)
            if (crossingAt) {
              expect(next).toBe(gate)
              expect(crossingAt).toBe(gate)
              break
            }
          }
        }
        expect(crossing('capital',actor.position),door.name).toBe(gate)
        const apron=path.at(-2)!
        expect(paths.route(apron)).toEqual([apron,gate])
      }
    }
  })

  it('每个门牌有独立室内落点、出口和墙体，非法门牌不能绕过加载校验', async () => {
    const doors = (await city()).model!.doors!
    for (const door of doors) {
      const { id,area,model } = await chamber(door.id)
      expect(id).toBe('capital')
      expect(area.indoors).toBe(true)
      const room=model!.room!
      expect(room.door.id).toBe(door.id)
      const start=inside(room)
      expect(occupied(start.x,start.z,.34,area),door.name).toBe(false)
      expect(doorway(model!.doors!,start)).toBeUndefined()
      const actor=spawnTraveller(start.x,start.z)
      for (let i=0;i<80;i++) walk(actor,{forward:-1,right:0,run:false},0,undefined,[],undefined,area)
      expect(actor.position.z,door.name).toBeCloseTo(room.halfZ-.32)
      expect(doorway(model!.doors!,actor.position)?.id).toBe(door.id)
      expect(fieldOptions(chapter,area).props).toEqual([])
    }
    await expect(chamber('unknown')).rejects.toThrow('入口')
    await expect(loadRegion('village','hall')).rejects.toThrow('区域')
  })

  it('王座台阶和两种镜像楼梯能平稳上行、下行，物理地面与脚下高度一致',async () => {
    const doors=(await city()).model!.doors!
    const lofts=doors.filter(d=>d.kind==='loft')
    const signs=new Set<number>()
    for (const id of ['hall',...lofts.map(d=>d.id)]) {
      const { area }=await chamber(id)
      const hall=id==='hall'
      const sign=area.height(4.8,0)>0 ? 1 : -1
      if (!hall && signs.has(sign)) continue
      if (!hall) signs.add(sign)
      const x=hall ? 0 : sign*4.8
      const actor=spawnTraveller(x,hall ? -4.8 : 3.4)
      const steps=hall ? 73 : 112
      const run=(direction:number)=>{
        let jump=0
        for(let i=0;i<steps;i++) {
          const y=actor.position.y
          walk(actor,{forward:direction,right:0,run:false},0,undefined,[],undefined,area)
          jump=Math.max(jump,Math.abs(y-actor.position.y))
        }
        return jump
      }
      expect(run(1)).toBeLessThan(.055)
      expect(actor.position.y).toBeCloseTo(hall ? 1.13 : 2.61)
      const {x:u,y,z}=actor.position
      const world=await createFieldWorld({ ...fieldOptions(chapter,area),
        props:[{role:'test',shape:'Stone',position:vec3(u,y+.91,z)}] })
      try {
        for (let i=0;i<100;i++) world.step()
        const stone=world.frame.bodies[0]
        expect(stone.position.y-stone.size).toBeCloseTo(y,1)
      } finally {world.dispose()}
      expect(run(-1)).toBeLessThan(.055)
      expect(actor.position.y).toBeCloseTo(0)
    }
    expect(signs.size).toBe(2)
  })

  it('六套民居陈设不封住入户动线，左右两种楼梯旁的墙板均落到地面', async () => {
    const homes=(await city()).model!.doors!.filter(d=>residence(d.kind))
    const styles=new Set(homes.map(h=>h.decor))
    expect(styles).toEqual(new Set(['ink','garden','strings','porcelain','tea','textiles']))
    for (const entry of homes) {
      const {area,model}=await chamber(entry.id)
      const room=model!.room!, start=inside(room)
      const actor=spawnTraveller(start.x,start.z)
      const walkTo=(x:number,z:number)=>{
        for(let i=0;i<320;i++) {
          const dx=x-actor.position.x,dz=z-actor.position.z,dist=Math.hypot(dx,dz)
          if(dist<.15) return
          walk(actor,{forward:-dz/dist,right:dx/dist,run:false},0,undefined,[],undefined,area)
        }
        throw Error(entry.name+' 的卧房路线受阻')
      }
      if (room.platform) {
        const s=area.height(4.8,0)>0 ? 1 : -1
        walkTo(s*4.8,3.69)
        walkTo(s*4.8,-4.8)
        expect(actor.position.y).toBeCloseTo(room.platform.rise)
        const m=new Masonry(true)
        model!.build(m)
        const mesh=m.mesh(new T.MeshBasicMaterial({side:T.DoubleSide}))
        const seam=new T.Raycaster(new T.Vector3(s*(room.halfX-.52),.35,2.9),new T.Vector3(s,0,0),0,.59)
        expect(seam.intersectObject(mesh).length,entry.name).toBeGreaterThan(0)
        mesh.geometry.dispose()
        mesh.material.dispose()
      }
      walkTo(0,-4.52)
      expect(actor.position.y).toBeCloseTo(room.platform?.rise ?? 0)
    }
  })

  it('挂帘不挡路，镜头会在帘前稳定停住，反向和斜向投射也能找到最近的面', () => {
    const cloth=new T.PlaneGeometry(3.4,6.5).translate(.72,2.2,3.4)
    const other=new T.PlaneGeometry(4,6.5).translate(.72,2.2,5.9)
    const curtains=new ScenerySight()
    curtains.add(other)
    curtains.add(cloth)
    const a=new T.Vector3(-3,1.63,0),b=new T.Vector3(4,2.6,6.8)
    expect(curtains.fraction(a,b)).toBeCloseTo(.5)
    expect(curtains.fraction(b,a)).toBeCloseTo(.5)
    expect(curtains.fraction(a,a)).toBe(1)
    expect(curtains.fraction(a,new T.Vector3(-3,1.6,9))).toBe(1)
    const rig=new ChaseCamera()
    rig.area=terrain([])
    rig.scenery=curtains
    const frame={tick:0,bodies:[],collisions:[],effects:[]}
    const look=()=>rig.update(1/60,vec3(0,0,0),frame,false,true)
    look()
    const eye=rig.camera.position.clone()
    expect(eye.z).toBeGreaterThan(3)
    expect(eye.z).toBeLessThan(3.4)
    for (let i=0;i<120;i++) {
      look()
      expect(eye.distanceTo(rig.camera.position)).toBeLessThan(.001)
    }
    rig.yaw=Math.PI
    for (let i=0;i<90;i++) look()
    expect(rig.camera.position.z).toBeLessThan(-6)
    cloth.dispose()
    other.dispose()
  })

  it.each(['hall','library','banquet','stars','teahouse','dyer','herbalist','bell','plum','carp','bamboo','lotus','brocade'])(
    '%s 可独立生成，室内镜头不穿过天花板与四壁',async id=>{
      const {area,model}=await chamber(id)
      const room=model!.room!,p=inside(room)
      const rig=new ChaseCamera()
      rig.area=area
      const material=new T.MeshBasicMaterial()
      for(const low of [true,false]) {
        const m=new Masonry(low)
        let triangles=0
        for(const part of [model!,...model!.moving??[]]) {
          m.frame()
          part.build(m)
          const g=m.mesh(material).geometry
          if (!low && part===model) {
            rig.scenery=new ScenerySight()
            rig.scenery.add(g)
          }
          const vertices=g.getAttribute('position')
          expect(vertices.array.every(Number.isFinite)).toBe(true)
          expect(g.index!.array.every(i=>i<vertices.count)).toBe(true)
          triangles+=g.index!.count/3
          g.dispose()
        }
        expect(triangles).toBeGreaterThan(900)
        expect(triangles).toBeLessThan(70000)
      }
      material.dispose()
      for (let i=0;i<12;i++) {
        const pos=vec3(p.x,0,p.z)
        rig.reset()
        rig.yaw=i*Math.PI/6
        rig.pitch=.11+(i%3)*.47
        rig.distance=20
        rig.update(0,pos,{ tick:0,bodies:[],collisions:[],effects:[] },false,true)
        const {x,y,z}=rig.camera.position
        expect(Math.abs(x)).toBeLessThan(room.halfX)
        expect(Math.abs(z)).toBeLessThan(room.halfZ)
        expect(y).toBeLessThan(room.ceiling)
        expect(sight(vec3(p.x,1.63,p.z),vec3(x,y,z),.055,area.camera)).toBe(1)
        expect(rig.scenery!.fraction(new T.Vector3(p.x,1.63,p.z),rig.camera.position)).toBe(1)
      }
    },
  )
})
