import {compile} from '../compiler'
import {vec3, type WorldFrame} from '../contracts'
import {emit} from '../bytecode'
import {createVM} from '../vm'
import {createFieldWorld, type FieldOptions, type VesselSpec} from '../world'
import {ATM} from '../world/atmosphere'

export type DeltaPlan={mode:'pour'|'freeze';temperature:number;impulse:number;cooling:number;threshold:number}
export const river:DeltaPlan={mode:'pour',temperature:350,impulse:.19,cooling:520,threshold:15}

export function deltaSetup(p:DeltaPlan) {
  const freeze=p.mode==='freeze'
  const center=freeze ? vec3(0,.101,0) : vec3(-.62,.44,0)
  const v:VesselSpec=freeze ?
    {center,layers:[['#'],['#'],['^']],dx:.06,dryKg:1,waterKg:.5,temperatureC:0,oilKg:.052,
      oilTemperatureC:0,lid:0} :
    {center,layers:[['##','##'],['##','##'],['##','##'],['^^','^^']],dx:.055,dryKg:.85,
      waterKg:1.9,temperatureC:8,oilKg:.32,oilTemperatureC:p.temperature}
  const field:FieldOptions={obstacles:[],props:[],vessels:[v]}
  if(!freeze) {
    field.elevation=Float32Array.from({length:91**2},(_,i)=>.12-.18*(Math.floor(i/91)-45))
    field.basins=[{center:vec3(.3,0,0),nx:6,nz:6,dx:.1,depthM:.09,rimM:.11,temperatureC:0,iceM:Array(36).fill(.005)}]
  }
  const source=(freeze ? [
    'spell IceValve() {',
    '    mana_limit(1200);',
    '    let p = cast_aim();',
    '    chill_water(p, '+p.cooling+');',
    '    wait_ticks(30);',
    '    if vessel_pressure_at(p) > '+(ATM+p.threshold*1000)+'.0 {',
    '        set_lid(p, 1.0);',
    '    }',
    '}',
  ] : [
    'spell FireRun() {',
    '    let p = cast_aim();',
    '    if vessel_oil_at(p) > 0.0 {',
    '        tip_vessel(p, vec3(0, 0, '+(-p.impulse).toFixed(3)+'));',
    '    }',
    '}',
  ]).join('\n')
  return {field,source,v}
}

function sample(f:WorldFrame) {
  const v=f.vessels![0], b=f.basins?.[0], cells=b?.cells??[], drops=f.groundOil??[]
  const film=drops.reduce((s,d)=>s+d.kg,0)
  const floating=drops.reduce((s,d)=>s+(d.floating?d.kg:0),0)
  const inBasin=cells.reduce((s,c)=>s+(c.oilKg??0),0)
  const burning=cells.filter(c=>c.oilBurning).length
  const iceM=b?Math.min(...cells.map(c=>c.iceM)):0
  const burned=f.matter?.fuelBurnedKg??0
  const vapor=f.matter?.escapedFuelKg??0
  const total=(v.oilKg??0)+(v.fuelVaporKg??0)+film+inBasin+burned+vapor
  const pressure=(v.pressurePa??ATM)-ATM
  const onFire=drops.some(d=>d.burning)
  return {frame:f,v,film,floating,inBasin,burning,onFire,iceM,burned,vapor,total,pressure}
}

export async function measureDelta(plan=river,signal?:AbortSignal) {
  const {field,source,v}=deltaSetup(plan)
  const built=compile(source)
  if(!built.ir) throw new Error(built.diagnostics[0]?.message??'编译失败')
  const w=await createFieldWorld(field)
  try {
    const origin=vec3(0,.8,0)
    const host=w.openCast({id:1,origin,aim:v.center,ground:true,caster:()=>origin})
    const vm=createVM(emit(built.ir),host)
    vm.start()
    const frames:ReturnType<typeof sample>[]=[]
    const freeze=plan.mode==='freeze', ticks=freeze?90:240
    let peak=0,fire=-1,arrived=-1,thaw=-1,opened=-1,drift=-1,errorKg=0
    for(let i=0;i<=ticks;i++){
      if(signal && i%12===0){
        await new Promise(resolve=>setTimeout(resolve,0))
        signal.throwIfAborted()
      }
      if(i && vm.status==='running') vm.tick(w.frame.collisions)
      if(vm.status==='trapped') throw new Error(vm.inspect().trap?.message)
      const s=sample(i?w.step():w.frame)
      frames.push(s)
      if(s.pressure>frames[peak].pressure) peak=i
      if(s.onFire && fire<0) fire=i
      if(s.inBasin>.00001 && arrived<0) arrived=i
      if(s.floating>.00001 && drift<0) drift=i
      if(!freeze && s.iceM<1e-6 && thaw<0) thaw=i
      if(s.v.lid && opened<0) opened=i
      errorKg=Math.max(errorKg,Math.abs(s.total-v.oilKg!))
    }
    return {plan,frames,peak,fire,arrived,thaw,drift,opened,source,errorKg,mana:vm.budget.mana-vm.inspect().mana}
  } finally {w.dispose()}
}
export type DeltaRun=Awaited<ReturnType<typeof measureDelta>>
