import { compile } from '../compiler'
import { vec3, type VesselFrame, type WaterCell, type GroundOilFrame } from '../contracts'
import { emit } from '../bytecode'
import { createVM } from '../vm'
import { createFieldWorld, type VesselSpec } from '../world'

const bowl=['.###.','#####','.###.']
const elbow=['##...','#####','#####']
const mouth=['.....','..##>','.....']
export const shapes={
  cup:{label:'八角杯',layers:[bowl,bowl,bowl,bowl,bowl.map(row=>row.replaceAll('#','^'))]},
  bend:{label:'折角斗',layers:[elbow,elbow,elbow,elbow,['##...','####>','#####']]},
  neck:{label:'偏口壶',layers:[bowl,bowl,bowl,['.###.','.###.','.###.'],mouth]},
}
export interface PourPlan { shape:keyof typeof shapes; impulse:number; fill:number; custom?:string; dx?:number; load?:'water'|'oil'|'ice'; sealed?:boolean; baffles?:VesselSpec['baffles'] }
export const firstPour:PourPlan={shape:'neck',impulse:1.8,fill:68}
export function setupVessel(plan:PourPlan):VesselSpec {
  const dx=plan.dx??.065,layers=plan.custom===undefined ? shapes[plan.shape].layers :
    plan.custom.trim().split(/\r?\n\s*\r?\n/).map(s=>s.trim().split(/\s+/))
  const n=layers.flat().join('').replaceAll('.','').length
  if(!n || n>256 || layers.length>12 || layers.some(l=>l.length>12||l.some(row=>row.length>12)))
    throw new Error('工坊每轴最多 12 格，内腔需要 1 至 256 格')
  const litres=n*1000*dx**3*plan.fill/100
  const oil=plan.load==='oil'||plan.load==='ice' ? litres*.2 : 0
  const ice=plan.load==='ice'?litres*.3:0
  return {dx,layers,baffles:plan.custom===undefined?undefined:plan.baffles,center:vec3(0,(layers.length*.5+.111)*dx+.175,0),dryKg:2,
    waterKg:litres-oil-ice+.917*ice,oilKg:.8*oil,iceKg:.917*ice,lid:plan.sealed?0:1,
    oilTemperatureC:ice?0:24,temperatureC:ice?0:24}
}
export async function measurePour(plan:PourPlan=firstPour,signal?:AbortSignal) {
  const spec=setupVessel(plan)
  const {dx,layers}=spec
  // Even a hollow ring or offset neck has a valid query point in its
  // first occupied voxel. The bounding-box centre may be outside the shell.
  const y=layers.findIndex(layer=>layer.some(row=>/[^.]/.test(row)))
  const z=layers[y].findIndex(row=>/[^.]/.test(row))
  const x=layers[y][z].search(/[^.]/)
  const probe=[(x+.5-layers[0][0].length/2)*dx,spec.center.y+(y+.5-layers.length/2)*dx,(z+.5-layers[0].length/2)*dx]
  const source=[
    'spell Pour() {',
    '    let p = vec3('+probe.map(v=>v.toFixed(5)).join(', ')+');',
    '    if vessel_mass_at(p) > 0.0 {',
    '        tip_vessel(p, vec3(0, 0, '+(-plan.impulse).toFixed(2)+'));',
    '    }',
    '}',
  ].join('\n')
  const built=compile(source)
  if(!built.ir) throw new Error(built.diagnostics[0]?.message??'倾转编译失败')
  const w=await createFieldWorld({obstacles:[],props:[],vessels:[spec]})
  try {
    const origin=vec3(0,0,0)
    const host=w.openCast({id:1,origin,aim:spec.center,ground:true,caster:()=>origin})
    const vm=createVM(emit(built.ir),host)
    vm.start()
    const frames:{v:VesselFrame;water:readonly WaterCell[];groundOil:readonly GroundOilFrame[];outside:number}[]=[]
    let first=-1,high=0,errorKg=0
    for(let i=0;i<=120;i++) {
      if(signal && !(i%10)) {
        await new Promise(resolve=>setTimeout(resolve,0))
        signal.throwIfAborted()
      }
      if(i && vm.status==='running') vm.tick(w.frame.collisions)
      if(vm.status==='trapped') throw new Error(vm.inspect().trap?.message)
      const f=i?w.step():w.frame
      const v=f.vessels![0]
      const outside=f.bodies.reduce((s,b)=>s+(b.massKg??0),0)
      frames.push({v,outside,water:f.water??[],groundOil:f.groundOil??[]})
      errorKg=Math.max(errorKg,Math.abs(spec.waterKg-outside-v.kg-v.pendingKg-(f.matter?.evaporatedKg??0)))
      if(v.spilledKg>.0001&&first<0) first=i
      if(v.center.y>frames[high].v.center.y) high=i
    }
    const final=frames.at(-1)!, retained=final.v.kg/spec.waterKg
    const ok=retained>=.5 && retained<=.75
    return {frames,first,high,errorKg,source,retained,ok,work:w.frame.matter?.tippingJ??0}
  } finally {w.dispose()}
}
export type PourRun=Awaited<ReturnType<typeof measurePour>>
