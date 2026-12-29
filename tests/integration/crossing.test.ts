import { afterEach,expect,it } from 'vitest'
import { assemble } from '../../src/app/program'
import { compile } from '../../src/compiler'
import { vec3 } from '../../src/contracts'
import { Expedition } from '../../src/field/expedition'
import { arrival } from '../../src/field/objectives/crossing'
import { packCrossing, packBook } from '../../src/field/grimoire'
import { packTouch } from '../../src/field/touchSpells'
import { chapters, fieldOptions } from '../../src/field/journey'
import { createFieldWorld } from '../../src/world'

const client={build:async(text:string)=>assemble(compile(text),text)}
const index=chapters.findIndex(c=>c.id==='crossing')
let game:Expedition
afterEach(()=>game?.dispose())
async function start(n:number) {
  const travel=await packBook(client,{name:'Empty',source:'',prefer:false})
  const book=await packCrossing(client,travel)
  const w=await createFieldWorld(fieldOptions(chapters[index]))
  game=new Expedition(w,index,book,{
    pose:p=>vec3(p.x+.61,1.72,p.z-.53), release(){}, tick(){}, reset(){},
  },undefined,undefined,undefined,undefined,{arrival})
  for(let i=0;i<n;i++) {
    expect(game.cast(false,game.autoAim(0,false))).toBe(true)
    for(let j=0;j<58;j++) game.step()
  }
}
it.each([0,2])('踏冰渡渠，补冰 %i 次，实测承重与破坏',async n=>{
  await start(n)
  let peak=0, height=0, first=0
  for(let t=0;t<112 && !game.journey.complete;t++) {
    game.step({right:0,forward:1,run:false})
    peak=Math.max(peak,game.frame.basins![0].footLoadN??0)
    first ||= game.frame.basins![0].footLoadN??0
    height=Math.max(height,game.actor.position.y)
  }
  const p=game.journey.read(game.frame).crossing!
  expect(first).toBeCloseTo((65+game.stats.weight)*9.81,2)
  expect(peak).toBeGreaterThanOrEqual(first)
  expect(height).toBeGreaterThan(.165)
  expect(p.outcome).toBe(n===2?'saved':'cracked')
  const crossing=game.journey.crossing!
  if(n===2) {
    expect(p.distance).toBeGreaterThan(3.83)
    expect(crossing.waterEntry).toBeUndefined()
    expect(crossing.landmarks()).toMatchObject([{done:true,primary:false,litRadius:expect.any(Number)}])
  } else {
    expect(game.frame.basins![0].iceBreaks).toBeGreaterThan(0)
    expect(crossing.waterEntry?.tick).toBe(game.frame.tick-18)
    expect(Math.abs(crossing.waterEntry!.point.z)).toBeLessThan(.25)
    expect(crossing.landmarks()).toHaveLength(0)
  }
})
it('用广场的凝霜穿过裂缝，制冷按实结算，过河仍需双脚走完',async()=>{
  await start(0)
  const hands=await packTouch(client)
  const nx=game.frame.basins![0].nx
  const at=(row:number)=>({kind:'basin',id:0,cell:12+nx*row} as const)
  expect(game.touch(hands,{ref:at(17),art:'cold',strength:1,path:[at(14)]})).toBe(true)
  for(let i=0;i<48;i++)game.step()
  expect(game.spent).toBe(32768)
  expect(game.frame.matter!.coolingWorkJ).toBe(game.spent*16)
  expect(game.journey.complete).toBe(false)
  for(let i=0;i<112 && !game.journey.complete;i++)game.step({right:0,forward:1,run:false})
  const result=game.journey.read(game.frame).crossing!
  expect(result.outcome).toBe('saved')
  expect(result.distance).toBeGreaterThan(3.83)
  // The edges can fracture without the ice giving way underfoot.
  expect(game.frame.basins![0].iceBreaks).toBeGreaterThan(0)
  expect(game.journey.crossing?.waterEntry).toBeUndefined()
})
it('从渠外绕行不记为承重过河',async()=>{
  await start(0)
  for(let j=0;j<42;j++) game.step({right:1,forward:0,run:false})
  for(let j=0;j<105;j++) game.step({right:0,forward:1,run:false})
  expect(game.journey.read(game.frame).crossing?.distance).toBe(0)
  expect(game.journey.complete).toBe(false)
})
it('同一块冰上更换板甲、翼盔，双脚接触载荷随实际质量增长',async()=>{
  await start(2)
  for(let j=0;j<20;j++) game.step({right:0,forward:1,run:false})
  for(let j=0;j<8;j++) game.step()
  const load=()=>game.frame.basins![0].footLoadN!
  const before=load(), light=game.stats.weight
  expect(before).toBeGreaterThan(650)
  expect(game.equip({...game.loadout,body:'plate',head:'helm'})).toBe(true)
  game.step()
  expect(load()-before).toBeCloseTo((game.stats.weight-light)*9.81,3)
  expect(load()).toBeGreaterThan(830)
})
