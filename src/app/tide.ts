import { emit } from '../bytecode'
import { compile } from '../compiler'
import { vec3, type BasinFrame } from '../contracts'
import { createVM } from '../vm'
import { createFieldWorld } from '../world'
import { bath } from '../field/objectives/bridge'

export const cases = {
  rise:{label:'测排量',kg:8,drop:25,depth:190,cooling:0},
  spill:{label:'满槽溢流',kg:8,drop:25,depth:227,cooling:0},
  carry:{label:'冰带承重',kg:1,drop:8,depth:210,cooling:1095},
  break:{label:'冲击破冰',kg:8,drop:25,depth:210,cooling:1095},
}
export type Setting=Omit<typeof cases.rise,'label'>
export type TideRun=Awaited<ReturnType<typeof measureTide>>
export interface TideSample {
  tank:BasinFrame
  y:number
  load:number
  peakPa:number
  thrust:number
  panelN:number
  bendNm:number
  displacement:number
  outside:number
  drops:{x:number;y:number;r:number}[]
}

export function spellFor(cooling:number) {
  return [
    'spell TideGauge(ball: Entity) {',
    '    mana_limit(32768);',
    ...(cooling ? [
      '    var x = -0.28;',
      '    for column in 0..8 {',
      '        var z = -0.04;',
      '        for row in 0..2 {',
      '            let h = level_at(vec3(x, 0, z));',
      '            chill_water(vec3(x, h - 0.001, z), '+cooling+');',
      '            z = z + 0.08;',
      '        }',
      '        x = x + 0.08;',
      '    }',
    ]:[]),
    '    wait_ticks(30);',
    '    let force = panel_load_at(vec3(0.33, 0.1, 0));',
    '    let displaced = displaced_of(ball);',
    '    let spill = spilled_at(vec3(0, 0, 0));',
    '}',
  ].join('\n')
}

export async function measureTide(setup:Setting,signal?:AbortSignal,progress?:(v:number)=>void) {
  signal?.throwIfAborted()
  const center=vec3(0,0,0), depthM=setup.depth*.001
  const spec={...bath,center,depthM}
  const source=spellFor(setup.cooling)
  const built=compile(source)
  if(!built.ir) throw new Error(built.diagnostics[0]?.message??'冰桥编译失败')
  const world=await createFieldWorld({
    basins:[spec],obstacles:[],
    props:[{shape:'Stone',role:'test',material:'Metal',massKg:setup.kg,size:.085,
      position:vec3(0,depthM+.085+.01*setup.drop+.00249,0)}],
  })
  try {
    const origin=vec3(0,1,0)
    const host=world.openCast({id:1,origin,aim:center,ground:true,caster:()=>origin})
    const vm=createVM(emit(built.ir),host)
    vm.start(world.frame.bodies[0].handle)
    const frames:TideSample[]=[]
    const area=bath.dx**2*bath.nx*bath.nz
    const initial=area*depthM*1000
    let crack=-1, spill=-1, contact=-1, peak=0, high=0, errorKg=0, levelError=0
    for(let i=0;i<=150;i++) {
      if (i%10===0 && signal) {
        progress?.(i/150)
        await new Promise(resolve=>setTimeout(resolve,0))
        signal.throwIfAborted()
      }
      if(i && vm.status==='running') vm.tick(world.frame.collisions)
      if(vm.status==='trapped') throw new Error(vm.inspect().trap?.message)
      const f=i?world.step():world.frame
      const tank=f.basins![0],ball=f.bodies[0]
      const held=tank.cells.reduce((a,c)=>a+c.kg,0)
      const outside=f.bodies.slice(1).reduce((s,b)=>s+b.massKg!,0)
      const displacement=ball.displacedM3??0
      if(!ball || ball.fragment) throw new Error('试球损坏')
      errorKg=Math.max(errorKg,Math.abs(initial-held-outside-tank.pendingKg-(f.matter?.evaporatedKg??0)))
      levelError=Math.max(levelError,Math.abs((tank.meanLevel-depthM)*area-displacement+
        (tank.spilledKg-tank.capturedKg+(f.matter?.evaporatedKg??0))/1000))
      const wall=f.panels![1]
      const sample={tank,y:ball.position.y,displacement,thrust:ball.buoyancyN??0,
        load:tank.cells.reduce((a,c)=>a+c.loadN,0),peakPa:Math.max(...tank.cells.map(c=>c.stressPa)),
        panelN:Math.abs(wall.loadN??0),bendNm:wall.bendNm??0,outside,
        drops:(f.water??[]).filter(p=>Math.abs(p.position.x)>.32).slice(0,100)
          .map(p=>({x:p.position.x,y:p.position.y,r:p.radius}))}
      frames.push(sample)
      if(displacement+sample.load>0 && contact<0) contact=i
      if(tank.spilledKg>1e-9 && spill<0) spill=i
      if(tank.iceBreaks && crack<0) crack=i
      if(sample.peakPa>frames[peak].peakPa) peak=i
      if(tank.meanLevel>frames[high].tank.meanLevel) high=i
    }
    const last=frames.at(-1)!
    const carried=crack<0 && frames.slice(-30).every(f=>Math.abs(f.load-setup.kg*9.81)<.1*setup.kg*9.81)
    const result=carried?'承重通过':crack>=0?'冰带破裂':spill>=0?'水已溢出':last.y<.09?'试球触底':'漂浮'
    return {frames,setup,source,initial,peak,high,spill,crack,contact,errorKg,levelError,result,
      mana:vm.budget.mana-vm.inspect().mana,removed:world.frame.matter?.extractedJ??0}
  } finally { world.dispose() }
}
