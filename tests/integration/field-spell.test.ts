import {readFileSync} from 'node:fs'
import {expect,it} from 'vitest'
import {assemble,importCircle} from '../../src/app/program'
import {compile} from '../../src/compiler'
import {vec3,type Vec3} from '../../src/contracts'
import {contactAt} from '../../src/field/contact'
import {Expedition} from '../../src/field/expedition'
import {packBook} from '../../src/field/grimoire'
import {chapters,fieldOptions,freeIndex} from '../../src/field/journey'
import {loadRegion} from '../../src/field/regions'
import {terrain} from '../../src/field/motion'
import {createVM} from '../../src/vm'
import {createFieldWorld} from '../../src/world'

function circle(source:string){
  const result=assemble(compile(source),source)
  expect(result.program,result.diagnostics.map(d=>d.message).join(' ')).toBeDefined()
  return importCircle(result.program!.svg).code
}

it('室外原语可编译并从法阵恢复，保留读数、传热和施力的类型',()=>{
  const code=circle(`spell Survey(target: Entity) {
    mana_limit(32768);
    let p = cast_aim();
    let q = vec3(1.0, 0.0, 0.0);
    let state = ground_at(p) + dry_mass_at(p) + moisture_at(p) + land_temp_at(p);
    let load = support_at(p) + load_ratio_at(p);
    let j = gust_at(p, q, 16);
    if state > 0.0 && load < 0.8 {
      let path = furrow(p, j, 900);
      let water = spray_water(p, q, 15);
      let heat = conduct_land(target, p, 42);
      let shore = conduct_shore(target.position, p, 42);
      let paired = conduct_surfaces(p, p + q, 42);
    } else {
      heat_land(p, 240);
      wait_ticks(8);
      let out = chill_land(p, 120);
    }
  }`)
  expect(code.functions[code.entry].name).toBe('Survey')
})

it('导入无源码法阵，蓄势中的落梁按原接触点命中，杖术发出后坐标固定',async()=>{
  const source='spell Wick(){ mana_limit(300); heat_land(cast_aim(),300); wait_ticks(32); }'
  const built=importCircle(assemble(compile(source),source).program!.svg)
  const book=await packBook({build:async text=>assemble(compile(text),text)},{
    name:'无源码',source:'',prefer:true,built,kind:'graph',
  })
  expect(book[5].aimSurface).toBe(true)
  expect(book.slice(0,5).every(s=>!s.aimSurface)).toBe(true)
  const center=vec3(.5,3,.5),local=vec3(.3,0,.095)
  const world=await createFieldWorld({obstacles:[],props:[],outdoors:{radius:9,members:[
    {key:'beam',kind:'roof',center,half:vec3(1,.1,.1),yaw:0},
  ]}})
  const shots:Vec3[]=[]
  const game=new Expedition(world,freeIndex,book,{
    pose:()=>vec3(.5,1.6,5.4),release:(_,aim)=>shots.push(aim),tick(){},reset(){},
  },5,undefined,terrain([]))
  try{
    const contact={kind:'member' as const,id:0,local}
    const point=contactAt(world.frame,contact)!.point
    expect(game.cast(false,{point,contact})).toBe(true)
    let at=point
    for(let i=0;i<18&&!shots.length;i++){
      at=contactAt(world.frame,contact)!.point
      game.step()
    }
    expect(world.frame.outdoors!.members[0].detached).toBe(true)
    expect(at.y).toBeLessThan(point.y-.08)
    expect(shots).toEqual([at])
    expect(game.spent).toBe(300)
    for(let i=0;i<10;i++)game.step()
    expect(contactAt(world.frame,contact)!.point.y).toBeLessThan(at.y-.1)
    expect(game.active[0].aim).toEqual(at)
  }finally{game.dispose()}
})

it('法阵在两片草木间导热，法力不足不会改变任一端的热量',async()=>{
  const w=await createFieldWorld({props:[],obstacles:[],outdoors:{radius:8,beds:[
    {kind:'wheat',x0:0,x1:6,z0:0,z1:1},
  ]}})
  const a=vec3(.5,.4,.5),b=vec3(5.5,.4,.5),o=vec3(2,1.5,4)
  const host=(id:number)=>w.openCast({id,origin:o,aim:a,ground:true,caster:()=>o})
  try{
    const h=host(1)
    h.call('heat_land',[a,16384n])
    const before=h.call('land_temp_at',[a])
    for(const cap of [32,1024]){
      const vm=createVM(circle(`spell Link(){
        mana_limit(${cap});
        let a = cast_aim();
        let q = conduct_surfaces(a, a + vec3(5.0, 0.0, 0.0), 100);
      }`),host(cap))
      vm.start()
      vm.tick()
      if(cap===32){
        expect(vm.inspect().trap).toBeDefined()
        expect(h.call('land_temp_at',[a])).toBe(before)
        expect(h.call('land_temp_at',[b])).toBe(20)
        expect(h.matter!.transferJ).toBe(0)
      }else{
        expect(vm.inspect().trap).toBeUndefined()
        expect(vm.inspect().mana).toBe(924)
        expect(h.call('land_temp_at',[b])).toBeGreaterThan(20)
        expect(h.matter!.transferJ).toBeCloseTo(25600,5)
      }
    }
    w.step()
    expect(Math.abs(w.frame.energy!.thermalErrorJ)).toBeLessThan(.001)
  }finally{w.dispose()}
})

it.each(['unlit','off-axis','clear','blocked'])('越岸水向前探热，渠水真的飞过堤岸，沿途能被截住 · %s',async mode=>{
  const code=circle(readFileSync('docs/examples/AcrossBank.arc','utf8'))
  const {area}=await loadRegion('farm')
  const opts=fieldOptions(chapters[freeIndex],area)
  if(mode==='blocked')opts.obstacles=[...opts.obstacles,{x:5,z:-1.5,halfX:.1,halfZ:1.6,height:3}]
  const w=await createFieldWorld(opts)
  try{
    const moisture=()=>{
      const {cover,members}=w.frame.outdoors!
      return [...cover,...members].reduce((sum,f)=>sum+f.moistureKg,0)
    }
    const initial=moisture()
    const source=()=>w.frame.basins![0]
    const cell=source().cells.findIndex(c=>Math.abs(c.x-3.78)<.01&&Math.abs(c.z+1.49)<.01)
    const p=contactAt(w.frame,{kind:'basin',id:0,cell})!.point
    const ear=vec3(6.5,.46,-1.5)
    if(mode!=='unlit'){
      const o=vec3(7,1,-1)
      w.openCast({id:1,origin:o,aim:ear,ground:false,caster:()=>o}).call('heat_land',[ear,16384n])
    }
    for(let i=0;i<12;i++)w.step()
    const origin=vec3(1.35,1.5,p.z+(mode==='off-axis'?3:0))
    const thrown=mode==='clear'||mode==='blocked'
    const vm=createVM(code,w.openCast({id:2,origin,aim:p,ground:false,caster:()=>origin}))
    vm.start()
    vm.tick()
    expect(vm.inspect().trap).toBeUndefined()
    expect(vm.inspect().mana).toBe(thrown?0:12)
    w.step()
    const kg=source().spilledKg
    if(!thrown)expect(kg).toBe(0)
    else{
      expect(kg).toBeGreaterThan(1)
      expect(w.frame.water!.reduce((sum,drop)=>sum+drop.kg,0)).toBeCloseTo(kg,6)
    }
    for(let i=0;i<70;i++)w.step()
    const land=w.frame.outdoors!
    expect(w.frame.water).toHaveLength(0)
    expect(land.waterKg+land.soilKg+land.vaporKg+land.waterOutKg+moisture()).toBeCloseTo(kg+initial,5)
    expect(land.runoff.some(r=>r.x>6&&r.depthM>1e-5)).toBe(mode==='clear')
    expect(land.cover.find(c=>c.key==='@6,-2')!.watts>0).toBe(mode==='blocked'||mode==='off-axis')
    expect(Math.abs(w.frame.energy!.thermalErrorJ)).toBeLessThan(.001)
  }finally{w.dispose()}
},15000)

it('分烟读实际风速。无烟和顺风时不耗费，换边瞄准会反向送风',async()=>{
  const code=circle(readFileSync('docs/examples/PartSmoke.arc','utf8'))
  const run=async(side:number,lit=true,crosswind=0)=>{
    const w=await createFieldWorld({obstacles:[],props:[],outdoors:{radius:10,beds:[
      {kind:'wheat',x0:0,x1:1,z0:0,z1:1},
    ]}})
    try{
      const p=vec3(.5,.4,.5),o=vec3(.5,1.5,.5+side*4)
      w.setWind!(vec3(crosswind,0,0))
      const host=(id:number)=>w.openCast({id,origin:o,aim:p,ground:false,caster:()=>o})
      const vm=createVM(code,host(1))
      vm.start()
      for(let i=0;i<248;i++){
        vm.tick()
        if(i===35){
          expect(vm.inspect().mana).toBe(96)
          if(lit)host(2).call('heat_land',[p,16384n])
        }
        w.step()
      }
      const f=w.frame.outdoors!
      expect(vm.inspect().trap).toBeUndefined()
      expect(f.smokeKg+f.smokeOutKg).toBeCloseTo(w.frame.matter!.smokeProducedKg??0,8)
      expect(Math.abs(w.frame.energy!.thermalErrorJ)).toBeLessThan(.001)
      expect(Math.abs(w.frame.energy!.mechanicalErrorJ)).toBeLessThan(.01)
      const offset=f.air.reduce((s,c)=>s+(c.x-p.x)*(c.smoke+c.plume),0)/(f.smokeKg||1)
      return {cost:96-vm.inspect().mana,offset}
    }finally{w.dispose()}
  }
  expect((await run(1,false)).cost).toBe(0)
  expect((await run(1,true,3)).cost).toBe(0)
  const east=await run(1),west=await run(-1)
  expect(east.cost).toBeGreaterThan(0)
  expect(east.cost).toBe(west.cost)
  expect(east.cost).toBeLessThanOrEqual(96)
  expect(east.offset).toBeGreaterThan(.2)
  expect(west.offset).toBeLessThan(-.2)
},15000)

it.each([false,true])('守住一丛麦秆，只在遇热时抽热扣费，外来火源 %s',async lit=>{
  const source=readFileSync('docs/examples/WatchEmbers.arc','utf8')
  const w=await createFieldWorld({obstacles:[],props:[],outdoors:{radius:6,beds:[
    {kind:'wheat',x0:-2,x1:3,z0:-2,z1:3},
  ]}})
  try{
    const p=vec3(.5,.35,.5),o=vec3(.5,1.6,3)
    const start=(id:number)=>w.openCast({id,origin:o,aim:p,ground:true,caster:()=>o})
    const host=start(1),external=start(2)
    const vm=createVM(circle(source),host)
    vm.start()
    let peak=0
    for(let i=0;i<306;i++){
      vm.tick()
      if(i===42&&lit)external.call('heat_land',[p,16384n])
      const f=w.step()
      peak=Math.max(peak,f.outdoors!.dryBurnedKg)
      if(i===40)expect(vm.inspect().mana).toBe(12288)
    }
    expect(vm.inspect().trap).toBeUndefined()
    expect(vm.inspect().mana<12288).toBe(lit)
    expect(peak>0).toBe(lit)
    expect(peak).toBeLessThan(.1)
    expect(w.frame.outdoors!.cover.every(c=>!c.watts)).toBe(true)
    expect(w.frame.outdoors!.cover.filter(c=>c.fuelFraction<1)).toHaveLength(lit?1:0)
    expect(Math.abs(w.frame.energy!.thermalErrorJ)).toBeLessThan(.001)
  }finally{w.dispose()}
},15000)
