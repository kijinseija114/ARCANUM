import { compile } from '../compiler'
import { emit } from '../bytecode'
import { vec3 } from '../contracts'
import { createVM } from '../vm'
import { createFieldWorld, type FieldOptions } from '../world'
import { ATM } from '../world/atmosphere'

export type HydroMode = 'gate' | 'lid'
const center = vec3(0,0,0)
const flow: FieldOptions = {obstacles:[],props:[],basins:[{
  center,nx:12,nz:8,dx:.1,rimM:.5,depthM:.38,strengthPa:5500,
  pipe:{lengthM:8,diameterM:.08,opening:1,speedMps:120},
}]}
const sealed: FieldOptions = {
  obstacles:[{part:'roof',x:0,z:0,halfX:.525,halfZ:.525,base:1,height:1.025,strengthPa:1e7}],
  props:[],
  basins:[
    {center,nx:8,nz:8,dx:.125,rimM:1,depthM:.4,strengthPa:1e7},
    {center:vec3(-2,1,0),nx:8,nz:8,dx:.125,rimM:.6,depthM:.42,strengthPa:1e7,
      pipe:{target:0,lengthM:1.8,diameterM:.1,opening:1,speedMps:120}},
  ],
}

export function hydroSpell(mode:HydroMode, steps:number) {
  if (!Number.isSafeInteger(steps) || steps<1 || steps>120) throw new RangeError('实验步数超出范围')
  if (mode==='gate') return [
    'spell Sluice() {',
    '    mana_limit(1600);',
    '    let port = cast_aim();',
    '    wait_ticks(180);',
    '    for i in 0..'+steps+' {',
    '        set_gate(port, 1.0 - to_float(i + 1) / '+steps+'.0);',
    '        wait_ticks(1);',
    '    }',
    '}',
  ].join('\n')
  return [
    'spell Unseal() {',
    '    mana_limit(560);',
    '    let probe = cast_origin();',
    '    wait_ticks('+steps+');',
    '    if gas_volume_at(probe) < 0.5999 {',
    '        breach(cast_aim(), 560);',
    '    }',
    '}',
  ].join('\n')
}

export interface HydroSample {
  tick:number
  pressure:number
  structural:number
  force:number
  speed:number
  opening:number
  drained:number
  volume:number
  work:number
  temp:number
  level:number
  upperLevel:number
  received:number
  open:boolean
}

export async function measureHydro(mode:HydroMode, steps:number, signal?:AbortSignal, control=false) {
  signal?.throwIfAborted()
  const gate = mode==='gate'
  const source = hydroSpell(mode,steps)
  const result = compile(source)
  if (!result.ir) throw new Error(result.diagnostics[0]?.message ?? '阀门法术编译失败')
  const world = await createFieldWorld(gate ? flow : sealed)
  try {
    const origin = gate ? vec3(0,.18,0) : vec3(.28,.74,.28)
    const aim = gate ? origin : vec3(0,1.0125,0)
    const host = world.openCast({id:1,origin,aim,ground:true,caster:()=>origin})
    const vm = createVM(emit(result.ir),host)
    if (!control || gate) vm.start()
    const frames: HydroSample[] = []
    let peak=0, load=0, open=-1
    const end = gate ? 330 : 120
    for(let tick=0;tick<=end;tick++) {
      if (signal && tick%25===0) {
        await new Promise(resolve=>setTimeout(resolve,0))
        signal.throwIfAborted()
      }
      if(tick && vm.status==='running') vm.tick(world.frame.collisions)
      if(vm.status==='trapped') throw new Error(vm.inspect().trap?.message)
      const f=tick ? world.step() : world.frame
      const basin=f.basins![0], upper=f.basins![1]
      const pipe=gate ? basin.pipe : upper.pipe, air=f.air?.[0]
      const plate=gate ? f.panels![1] : f.panels!.find(p=>p.part==='roof')!
      const pressure=gate ? pipe!.surgePa : air!.pressurePa-ATM
      frames.push({tick,pressure,structural:plate.stressPa,force:plate.loadN ?? 0,
        speed:pipe?.speed ?? 0,opening:pipe?.opening ?? 0,drained:pipe?.drainedKg ?? 0,
        volume:air?.volumeM3 ?? 0,work:f.matter?.compressionJ ?? 0,temp:air?.temperatureC ?? 0,
        level:basin.meanLevel,upperLevel:upper?.meanLevel ?? 0,
        received:gate ? 0 : basin.cells.reduce((sum,c)=>sum+c.kg,0)-400,open:plate.broken})
      if (pressure>frames[peak].pressure) peak=tick
      if (plate.stressPa>frames[load].structural) load=tick
      if (plate.broken && open<0) open=tick
    }
    return {mode,steps,frames,peak,load,open,source,mana:vm.budget.mana-vm.inspect().mana}
  } finally {world.dispose()}
}
export type HydroRun = Awaited<ReturnType<typeof measureHydro>>
