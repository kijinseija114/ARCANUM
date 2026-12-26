import { afterEach, beforeAll, describe, expect, it } from 'vitest'
import { assemble } from '../../src/app/program'
import { compile } from '../../src/compiler'
import { vec3 } from '../../src/contracts'
import { Expedition } from '../../src/field/expedition'
import { packAirplay, packBook, packSmoke, type Inscription } from '../../src/field/grimoire'
import { chapters, fieldOptions } from '../../src/field/journey'
import { prepareSmoke } from '../../src/field/objectives/smoke'
import { createFieldWorld } from '../../src/world'

const client = { build: async (text: string) => assemble(compile(text), text) }
const index = chapters.findIndex(c => c.id === 'smoke')
let book: Inscription[]
let game: Expedition
beforeAll(async () => {
  const original = await packBook(client, { name:'Empty',source:'',prefer:false })
  book = await packSmoke(client, await packAirplay(client,original))
  expect(book[5]).toBe(original[5])
})
afterEach(()=>game?.dispose())
const status = () => game.journey.read(game.frame).smoke!
function step(n:number) { for (let i=0;i<n && !game.journey.complete;i++) game.step() }
async function start() {
  const world = await createFieldWorld(fieldOptions(chapters[index]))
  await prepareSmoke(world)
  game = new Expedition(world,index,book,{
    pose:p=>vec3(p.x+.61,1.72,p.z-.53),release(){},tick(){},reset(){},
  })
  step(30)
  expect(status().energy).toBeGreaterThan(300000)
  expect(status().released).toBe(0)
  expect(game.frame.bodies[0].burning).toBe(false)
}
function cast(slot:number) {
  game.select(slot)
  expect(game.cast(false,game.autoAim(0,false))).toBe(true)
  step(50)
}

describe('回火警戒',()=>{
  it('开窗后烟气先于木料起火，关卡读取真实释热',async()=>{
    await start()
    cast(1)
    expect(status().sealed).toBe(false)
    step(110)
    expect(status().outcome).toBe('flash')
    expect(status().released).toBeGreaterThan(20000)
    expect(status().released).toBe(game.frame.matter!.gasBurnJ)
  },15000)

  it.each([1,2])('两次施法转移热量后，第 %i 号索引通风能排走烟气，计入结构损失',async slot=>{
    await start()
    const energy = status().energy
    cast(0)
    expect(game.frame.matter!.transferJ).toBe(524288)
    expect(status().woodC).toBeGreaterThan(200)
    cast(0)
    expect(status().woodC).toBeLessThan(200)
    expect(game.frame.bodies[1].temperatureC).toBeGreaterThan(80)
    expect(game.frame.matter!.transferJ).toBeGreaterThan(700000)
    cast(slot)
    expect(status().sealed).toBe(false)
    step(1150)
    expect(status().outcome).toBe('saved')
    expect(status().broken).toBe(slot===2)
    expect(status().energy).toBeLessThan(energy*.6)
    expect(game.frame.matter!.escapedFuelJ).toBeGreaterThan(0)
    expect(status().released).toBe(0)
  },15000)
})
