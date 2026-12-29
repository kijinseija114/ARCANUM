import { afterEach,beforeAll,expect,it } from 'vitest'
import { assemble } from '../../src/app/program'
import { compile } from '../../src/compiler'
import { vec3 } from '../../src/contracts'
import { Expedition } from '../../src/field/expedition'
import { packBridge, packBook, type Inscription } from '../../src/field/grimoire'
import { chapters, fieldOptions } from '../../src/field/journey'
import { createFieldWorld } from '../../src/world'

const client={build:async(text:string)=>assemble(compile(text),text)}
const index=chapters.findIndex(c=>c.id==='bridge')
let book:Inscription[], game:Expedition
beforeAll(async()=>{
  const travel=await packBook(client,{name:'Empty',source:'',prefer:false})
  book=await packBridge(client,travel)
  expect(book[5]).toBe(travel[5])
})
afterEach(()=>game?.dispose())
const status=()=>game.journey.read(game.frame).bridge!
function step(n:number){while(n-->0&&!game.journey.complete) game.step()}
async function start(wind=vec3(0,0,0), delay=75){
  const w=await createFieldWorld(fieldOptions(chapters[index]))
  w.setWind?.(wind)
  game=new Expedition(w,index,book,{
    pose:p=>vec3(p.x+.61,1.72,p.z-.53),release(){},tick(){},reset(){},
  },undefined,undefined,undefined,undefined,{arrival:{x:1.4,z:1.4,yaw:0}})
  step(delay)
  expect(status().open).toBe(false)
  expect(status().load).toBe(0)
}
function cast(slot:number){
  game.select(slot)
  expect(game.cast(false,game.autoAim(0,false))).toBe(true)
  step(55)
}
it.each([[1.08,.35,95],[1.52,.47,240],[.36,.13,60]])('横风 (%f,%f) 下等待 %i 步再试载，球仍在托架上',async(x,z,delay)=>{
  await start(vec3(x,0,z),delay)
  const p=game.frame.bodies[0].position
  expect(p.y).toBeGreaterThan(.79)
  cast(0)
  cast(0)
  cast(1)
  step(240)
  expect(status().outcome).toBe('saved')
  expect(status().load).toBeCloseTo(9.81,1)
})

it.each([[0,'sank'],[1,'cracked'],[2,'saved']] as const)('凝桥 %i 次之后卸托，实际结果 %s',async(n,outcome)=>{
  await start()
  for(let i=0;i<n;i++) cast(0)
  if(n) expect(status().thickness,game.notice?.message).toBeGreaterThan(.01)
  if(n===2) expect(status().thickness).toBeGreaterThan(.03)
  cast(1)
  step(240)
  expect(status().open).toBe(true)
  expect(status().outcome).toBe(outcome)
  const marks=game.journey.landmarks(game.frame)
  if(outcome==='saved') expect(marks).toMatchObject([{done:true,primary:false,litRadius:expect.any(Number)}])
  else expect(marks).toHaveLength(0)
  if(n===2) {
    expect(status().load).toBeCloseTo(9.81,1)
    expect(game.frame.basins![0].iceBreaks).toBe(0)
    expect(game.frame.matter!.extractedJ).toBe(32*650*64)
  }
})
