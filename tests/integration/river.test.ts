import { afterEach,expect,it } from 'vitest'
import { assemble } from '../../src/app/program'
import { compile } from '../../src/compiler'
import { JOULES_PER_MP,vec3 } from '../../src/contracts'
import { Expedition } from '../../src/field/expedition'
import { packBook,packRiver } from '../../src/field/grimoire'
import { chapters,fieldOptions } from '../../src/field/journey'
import { riverArrival } from '../../src/field/objectives/river'
import { createFieldWorld } from '../../src/world'

const client={build:async(text:string)=>assemble(compile(text),text)}
const index=chapters.findIndex(c=>c.id==='river')
let game:Expedition
afterEach(()=>game?.dispose())

function checkUnspilled() {
  // The open, superheated reservoir can already evaporate and burn
  // while supported, before any liquid crosses the lip.
  const v=game.frame.vessels![0]
  expect(v.spilledOilKg).toBe(0)
  expect(v.oilKg!+v.fuelVaporKg!+v.burnedOilKg!+v.escapedOilKg!).toBeCloseTo(.32,9)
}

async function start(wait=120,source='',wind=0) {
  const travel=await packBook(client,{name:'Local',source,prefer:false})
  const book=await packRiver(client,travel)
  expect(book[5]).toBe(travel[5])
  game=new Expedition(await createFieldWorld(fieldOptions(chapters[index])),index,book,{
    pose:p=>vec3(p.x+.61,1.72,p.z-.53), release(){}, tick(){}, reset(){},
  },undefined,undefined,undefined,undefined,{arrival:riverArrival})
  game.world.setWind?.(vec3(wind,0,wind*.3))
  game.world.setPrecipitation?.(wind>1?1:0,0)
  for(let i=0;i<wait;i++) game.step()
  expect(progress().released).toBe(false)
  expect(progress().seconds).toBe(8)
  checkUnspilled()
}
const progress=()=>game.journey.read(game.frame).river!
function cast(slot:number,ground=false) {
  expect(game.select(slot)).toBe(true)
  expect(game.cast(ground,game.autoAim(0,ground))).toBe(true)
}

it('流火救冰，布阵封口后放壶，实际落地而壶内油量守恒',async()=>{
  await start(550)
  cast(0,true)
  for(let i=0;i<52;i++) game.step()
  expect(game.frame.vessels![0].lid).toBe(0)
  expect(game.journey.complete).toBe(false)
  cast(0)
  for(let i=0;i<510 && !game.journey.complete;i++) game.step()
  const p=progress()
  expect(p.outcome).toBe('saved')
  expect(p.displaced).toBe(true)
  expect(p.peakOil).toBe(0)
  expect(p.stable).toBe(120)
  expect(p.thickness).toBeGreaterThan(.004)
  checkUnspilled()
  expect(p.spent).toBeGreaterThan(0)
},30000)
it.each([[false,0],[true,0],[true,1.52]] as const)('流火救冰，卸托后流火入渠，施法抽热 %s，风速分量 %f',async (mend,wind)=>{
  await start(120,'',wind)
  cast(0)
  let low=1,fire=false,flow=false,patched=false
  for(let i=0;i<510 && !game.journey.complete;i++) {
    game.step()
    const p=progress()
    low=Math.min(low,p.thickness)
    fire ||= !!game.frame.basins![0].cells.some(c=>c.oilBurning)
    flow ||= !!game.frame.groundOil?.length
    if(mend && p.thickness<.003 && !game.gesture) {
      cast(1)
      patched=true
    }
  }
  const p=progress()
  expect(flow).toBe(true)
  expect(fire).toBe(true)
  expect(low).toBeLessThan(.003)
  expect(p.peakOil).toBeGreaterThan(.001)
  expect(patched).toBe(mend)
  expect(p.outcome).toBe(mend?'saved':'thawed')
  if(mend) {
    expect(p.spent).toBeGreaterThan(420)
    expect(game.frame.matter?.coolingWorkJ).toBe((p.spent-16)*JOULES_PER_MP)
    expect(game.frame.matter?.extractedJ).toBe((p.spent-16)*JOULES_PER_MP*4)
    expect(p.thickness).toBeGreaterThanOrEqual(.003)
    expect(p.stable).toBe(120)
  }
},30000)

it('工坊施法也计入本局预算，超支后冰再厚也不算完成',async()=>{
  await start(10,'spell Overcool() { mana_limit(16000); chill_water(vec3(0.15,0.088,0.05),13000); }')
  cast(5)
  for(let i=0;i<36 && !game.journey.complete;i++) game.step()
  expect(progress().spent).toBe(13000)
  expect(progress().outcome).toBe('budget')
  expect(progress().score).toBe(0)
  expect(game.frame.matter?.coolingWorkJ).toBe(13000*JOULES_PER_MP)
},20000)
