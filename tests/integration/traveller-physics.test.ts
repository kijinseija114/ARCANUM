import {VillageClock} from '../../src/field/calendar'
import {expect,it} from 'vitest'
import {assemble} from '../../src/app/program'
import {compile} from '../../src/compiler'
import {vec3} from '../../src/contracts'
import {packCommons,rites} from '../../src/field/commonsSpells'
import {Expedition} from '../../src/field/expedition'
import {chapters,fieldOptions,freeIndex} from '../../src/field/journey'
import {still} from '../../src/field/motion'
import {TravelWorlds} from '../../src/field/travelWorlds'
import {createFieldWorld} from '../../src/world'

const client={build:async(source:string)=>assemble(compile(source),source)}
const fresh=()=>createFieldWorld(fieldOptions(chapters[freeIndex]))
const view={pose:()=>vec3(.55,1.65,5.5),tick(){},reset(){},release(){}}

it.each(['KindlePocket','Displace'])('监听器按气相放热开闸，比较 %s 与液塞移动',async name=>{
  const book=await packCommons(client)
  const game=new Expedition(await fresh(),freeIndex,book,view)
  try {
    const step=(n:number)=>{for(let t=0;t<n;t++)game.step(still,0)}
    const cast=(name:string)=>{
      const i=rites.findIndex(r=>r.name===name)
      expect(game.cast(false,{point:rites[i].point},false,book[i])).toBe(true)
      step(45)
    }
    step(120)
    cast('FlameRelay')
    expect(game.spent).toBe(0)
    expect(game.reserved).toBe(12)
    cast(name)
    const fire=name==='KindlePocket'
    expect(game.frame.basins![1].pipe!.opening).toBe(fire?1:0)
    expect(game.spent).toBe(fire?332:170)
    if(fire) {
      cast('IceTrip')
      step(30)
      expect(game.frame.basins![0].cells[50].iceM).toBeLessThan(.001)
      expect(game.frame.basins![1].pipe!.opening).toBe(0)
    }
    game.dispel()
    expect(game.reserved).toBe(0)
  } finally {game.dispose()}
},20000)

it('星栖村环境杖术使用实际法力，离开保留水闸与破冰，再次进入可重新施法',async()=>{
  const book=await packCommons(client)
  const map=new TravelWorlds()
  try {
    const world=await map.visit('village',fresh)
    const game=new Expedition(world,freeIndex,book,view)
    const advance=(g:Expedition,n:number)=>{for(let i=0;i<n;i++)g.step(still,0)}
    const perform=(g:Expedition,name:string)=>{
      const i=rites.findIndex(s=>s.name===name)
      expect(g.cast(false,{point:rites[i].point},false,book[i])).toBe(true)
      advance(g,54)
      expect(g.notice?.injury).toBeFalsy()
      return g.lastCost
    }
    expect(game.commons).toBe(true)
    advance(game,120)
    expect(perform(game,'KindlePocket')).toBe(320)
    expect(game.frame.vessels![1].burnedOilKg).toBeGreaterThan(0)
    expect(perform(game,'StrikeSheet')).toBe(16)
    expect(perform(game,'ChangeFlow')).toBe(12)
    const frame=game.frame
    expect(frame.basins![0].floeBreaks).toBeGreaterThan(0)
    expect(frame.basins![1].pipe!.drainedKg).toBeGreaterThan(.01)
    game.suspend()
    const remote=await map.visit('other',()=>createFieldWorld({props:[],obstacles:[]}))
    const clock=new VillageClock(0,42)
    for(let i=0;i<20;i++){map.advanceVillage(remote,clock);clock.advance(1)}
    const again=new Expedition(await map.visit('village',fresh),freeIndex,book,view)
    expect(again.frame.tick).toBe(frame.tick+20)
    map.advanceVillage(again.world,clock)
    expect(again.frame.tick).toBe(frame.tick+20)
    expect(again.frame.basins![1].pipe!.drainedKg).toBeGreaterThan(frame.basins![1].pipe!.drainedKg)
    expect(perform(again,'ChangeFlow')).toBe(12)
    expect(again.frame.basins![1].pipe!.opening).toBe(0)
    again.suspend('retry')
    const restarted=await map.visit('village',fresh,true)
    expect(restarted.frame.tick).toBe(0)
    expect(restarted.frame.basins![0].floeBreaks).toBe(0)
    expect(restarted.frame.basins![1].pipe!.drainedKg).toBe(0)
  } finally {map.dispose()}
},25000)

it.each(['FireSpill','HoldSheet'])('环境杖术 %s 通过编译、预算和固定步结算',async name=>{
  const book=await packCommons(client)
  const game=new Expedition(await fresh(),freeIndex,book,view)
  try {
    for(let i=0;i<120;i++)game.step(still,0)
    const i=rites.findIndex(s=>s.name===name)
    expect(game.cast(false,{point:rites[i].point},false,book[i])).toBe(true)
    for(let t=0;t<235;t++)game.step(still,0)
    expect(game.health).toBe(100)
    expect(game.spent).toBe(rites[i].mana)
    const c=game.frame.basins![0].cells
    if(name==='FireSpill') {
      expect(game.frame.matter!.fuelBurnedKg).toBeGreaterThan(0)
      expect(c.some(p=>p.iceM===0)).toBe(true)
    } else {
      expect(c.every(p=>p.iceM>.0031)).toBe(true)
      expect(game.frame.matter!.extractedJ).toBeGreaterThan(0)
    }
  }finally{game.dispose()}
},20000)
