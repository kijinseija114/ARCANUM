import {Mesh, Scene} from 'three'
import {afterEach, describe, expect, it} from 'vitest'
import {assemble} from '../../src/app/program'
import {compile} from '../../src/compiler'
import {vec3} from '../../src/contracts'
import {commonsHeight, commonsSites as site} from '../../src/field/commons'
import {packCommons, rites} from '../../src/field/commonsSpells'
import {createCommonsView} from '../../src/field/commonsView'
import {defaultLoadout} from '../../src/field/equipment'
import {Expedition} from '../../src/field/expedition'
import {chapters, fieldOptions, freeIndex} from '../../src/field/journey'
import {createFieldWorld} from '../../src/world'
import type {FieldWorld} from '../../src/world/field'

let world:FieldWorld|undefined
afterEach(()=>{world?.dispose();world=undefined})
async function enter() {
  const w=world=await createFieldWorld(fieldOptions(chapters[freeIndex]))
  const advance=(n:number)=>{for(let tick=0;tick<n;tick++) w.step()}
  advance(120)
  const cast=(origin=vec3(.55,1.65,5.5),id=1)=>w.openCast({origin,caster:()=>origin,ground:false,aim:site.jar,id})
  return {w,advance,cast}
}

describe('星栖村 · 同一自由场地',()=>{
  it('matches the sloping apron to the village floor and releases its single hardware mesh',()=>{
    expect(commonsHeight(-4,2)).toBeCloseTo(.30)
    expect(commonsHeight(-3,2)).toBeCloseTo(.12)
    expect(commonsHeight(-2.5,2)).toBe(0)
    expect(commonsHeight(0,0)).toBe(0)
    const scene=new Scene(),view=createCommonsView(scene)
    expect(view.root.children).toHaveLength(1)
    const gear=view.root.children[0] as Mesh
    gear.geometry.computeBoundingSphere()
    expect(gear.geometry.boundingSphere!.radius).toBeGreaterThan(4)
    view.dispose()
    expect(scene.children).toHaveLength(0)
  })

  it.each([false,true])('drains the pot down the slope with preheating = %s',async hot=>{
    const {w,cast}=await enter()
    const host=cast()
    expect(w.frame.bodies.some(b=>b.shape==='Crystal')).toBe(true)
    expect(w.frame.vessels![0].spilledOilKg).toBe(0)
    expect(w.frame.basins![0].iceBreaks).toBe(0)
    expect(w.frame.basins![1].pipe!.drainedKg).toBe(0)
    if(hot) {
      const pot=w.frame.vessels![0]
      // Four exposed columns of the upright pot. Deliver heat only at the source.
      for(const x of [-.5,.5]) for(const z of [-.5,.5]) {
        const p=vec3(pot.center.x+x*pot.dx,pot.center.y+1.5*pot.dx,pot.center.z+z*pot.dx)
        expect(host.call('fuel_at',[p])).toBeGreaterThan(.04)
        host.call('heat_fuel',[p,2450n])
      }
    }
    host.call('set_open',[site.tray,true])
    let peak=0,fire=false,melted=false
    for(let t=0;t<180;t++) {
      const ice=w.step().basins![0].cells
      peak=Math.max(peak,ice.reduce((sum,c)=>sum+(c.oilKg??0),0))
      fire ||= ice.some(c=>c.oilBurning)
      melted ||= ice.some(c=>c.iceM<1e-5)
    }
    expect(peak).toBeGreaterThan(.001)
    expect(fire).toBe(hot)
    expect(melted).toBe(hot)
  },20000)

  it('resolves asymmetric gas combustion and ice fracture while both are in motion',async()=>{
    const {w,cast}=await enter()
    const host=cast()
    expect(host.call('pockets_at',[site.left])).toBe(2n)
    host.call('heat_air',[site.left,320n])
    host.call('set_open',[site.drop,true])
    w.step()
    expect(host.call('vessel_flame_at',[site.left])).toBe(true)
    expect(host.call('vessel_flame_at',[site.right])).toBe(false)
    expect(Number(host.call('vessel_pressure_at',[site.left]))).toBeGreaterThan(
      Number(host.call('vessel_pressure_at',[site.right])))
    let merged=false,roll=0
    for(let t=0;t<64;t++){
      const f=w.step()
      merged ||= f.vessels![1].pockets!.length===1
      for(const floe of f.basins![0].floes!){
        const omega=floe.angularVelocity!
        roll=Math.max(roll,Math.hypot(omega.x,omega.z))
      }
    }
    expect(merged).toBe(true)
    expect(roll).toBeGreaterThan(.1)
    expect(w.frame.basins![0].iceBreaks).toBeGreaterThan(0)
    expect(host.call('floe_breaks_at',[site.ice])).toBeGreaterThan(0n)
  },20000)

  it.each([1,5])('supports the same steel ball only after sufficient cooling, casts = %d',async repeats=>{
    const book=await packCommons({build:async source=>assemble(compile(source),source)})
    const loadout={...defaultLoadout,body:'robe',core:'sapphire',focus:'sun'} as const
    const game=new Expedition(await createFieldWorld(fieldOptions(chapters[freeIndex])),freeIndex,book,{
      pose:()=>vec3(.55,1.65,5.5),tick(){},reset(){},release(){},
    },undefined,loadout)
    try {
      const advance=(n:number)=>{for(let tick=0;tick<n;tick++)game.step()}
      const use=(name:string)=>{
        const i=rites.findIndex(s=>s.name===name)
        expect(game.cast(false,{point:rites[i].point},false,book[i])).toBe(true)
        advance(45)
      }
      advance(120)
      for(let i=0;i<repeats;i++) use('HoldSheet')
      expect(game.spent).toBe(repeats*15840)
      const min=Math.min(...game.frame.basins![0].cells.map(c=>c.iceM))
      expect(min).toBeCloseTo(repeats===5 ? .0218 : .00676,4)
      use('StrikeSheet')
      advance(75)
      const ice=game.frame.basins![0]
      expect(ice.iceBreaks===0).toBe(repeats===5)
      const ball=game.frame.bodies.find(b=>b.material==='Metal')!
      expect(ball.position.y>.09).toBe(repeats===5)
    } finally {game.dispose()}
  },20000)

  it('feeds the ice channel while an enclosed fire consumes oxygen, then vents through the window',async()=>{
    const {w,cast,advance}=await enter()
    cast().call('set_gate',[site.gate,1])
    const hot=cast(vec3(site.door.x,1.65,-2.5),2)
    const wood=w.frame.bodies.find(b=>b.material==='Wood' && b.position.z<-4)!
    expect(hot.call('sealed_at',[site.wood])).toBe(false)
    hot.call('heat',[wood.handle,32000n])
    hot.call('set_open',[site.door,false])
    advance(60)
    expect(hot.call('sealed_at',[site.wood])).toBe(true)
    expect(w.frame.air!.some(c=>c.sealed && c.oxygen<.209 && c.pressurePa>101625)).toBe(true)
    expect(w.frame.basins![1].pipe!.drainedKg).toBeGreaterThan(.1)
    expect(w.frame.basins![0].cells.some(c=>c.iceM<1e-5)).toBe(true)
    hot.call('set_open',[site.window,true])
    w.step()
    expect(hot.call('sealed_at',[site.wood])).toBe(false)
    expect(w.frame.jets!.length).toBeGreaterThan(0)
  },20000)
})
