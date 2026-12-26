import { vec3, type WorldFrame } from '../../contracts'
import type { FieldOptions } from '../../world/field'
import { groundHeight } from '../../world/water-geometry'
import type { Landmark } from '../journey'

// The ramp is local to the plaza. The shelf is an ordinary operable panel,
// so the player can study the initial state before gravity takes over.
export const riverArrival={x:.98,z:1.15,yaw:0}
export const riverRig:FieldOptions={
  props:[],
  obstacles:[{part:'window',x:-.62,z:0,halfX:.085,halfZ:.085,base:.31,height:.3235,strengthPa:1e7}],
  elevation:Float32Array.from({length:181**2},(_,i)=>{
    const x=Math.floor(i/181)/2-45,z=i%181/2-45
    return Math.abs(z)<=.5 && x>=-1 && x<=.5 ? .12-.18*x : 0
  }),
  vessels:[{center:vec3(-.62,.44,0),layers:[['##','##'],['##','##'],['##','##'],['^^','^^']],
    dx:.055,dryKg:.85,waterKg:1.9,temperatureC:8,oilKg:.32,oilTemperatureC:350}],
  basins:[{center:vec3(.3,0,0),nx:6,nz:6,dx:.1,depthM:.09,rimM:.11,temperatureC:0,iceM:Array(36).fill(.005)}],
}
export const riverBudget=12000
export function riverHeight(x:number,z:number) {
  // Inside the tank, the bed and any load-bearing sheet replace the apron.
  if(x>0 && x<=.6 && Math.abs(z)<.3) return 0
  return groundHeight(riverRig,x,z)
}
const duration=8*60,hold=2*60,minimum=.003
function sample(f:WorldFrame) {
  const vessel=f.vessels![0],b=f.basins![0]
  const seal=vessel.lid===0
  const released=!!f.panels?.some(p=>p.part==='window'&&(p.open||p.broken))
  const oil=b.cells.reduce((s,c)=>s+(c.oilKg??0),0)
  const flame=b.cells.some(c=>c.oilBurning) || !!f.groundOil?.some(c=>c.burning)
  const sheet=b.cells.map(c=>c.broken||c.flooded?0:c.iceM)
  const thickness=Math.min(...sheet)
  const displaced=vessel.center.y<.39
  return {seal,released,oil,flame,thickness,displaced,sheet}
}
export interface RiverProgress extends ReturnType<typeof sample> {
  seconds:number
  spent:number
  stable:number
  peakOil:number
  score:number
  outcome?:'saved'|'thawed'|'budget'
}
export class River {
  private start?:number
  private last=-1
  private run?:RiverProgress
  get finished(){return !!this.run?.outcome}
  landmarks():Landmark[] {
    if(this.finished || this.run?.released || this.run?.seal) return []
    return [{kind:'pad',mode:'ground',position:vec3(-.62,0,1.5),done:false,primary:true}]
  }
  read(f:WorldFrame) {
    const p:RiverProgress=this.run??{...sample(f),seconds:8,spent:0,stable:0,peakOil:0,score:0}
    const state=p.released ? p.seconds+' s' : p.seal?'已封壶':'待卸托'
    const label=state+' · 最薄 '+(1000*p.thickness).toFixed(1)+' mm · '+(p.flame?'流火':p.seal?'密封':'敞口')
    return {river:p,label,marks:this.landmarks(),value:p.stable/hold,finished:this.finished}
  }
  observe(f:WorldFrame,spent:number) {
    if(this.finished || f.tick<=this.last) return
    this.last=f.tick
    const s=sample(f),prev=this.run
    if(s.released) this.start??=f.tick
    const elapsed=this.start===undefined?0:f.tick-this.start+1
    const seconds=Math.max(0,Math.ceil((duration-elapsed)/60))
    // Only the final two seconds count. Uninterrupted coverage is required
    // across all 36 physical columns, with no credit for detached ice.
    const stable=elapsed>duration-hold && s.released && s.displaced && s.thickness>=minimum
      ? (prev?.stable??0)+1 : 0
    const peakOil=Math.max(prev?.peakOil??0,s.oil)
    const outcome=spent>riverBudget ? 'budget' : elapsed<duration ? undefined : stable>=hold ? 'saved':'thawed'
    const score=outcome==='saved' ? Math.round(500+250*(1-spent/riverBudget)+250*Math.max(0,1-peakOil/.32)) : 0
    this.run={...s,spent,stable,peakOil,seconds,score,outcome}
    if(s.seal && !prev?.seal) return '壶口已合。用锁壶挥杖卸托。'
    if(s.released && !prev?.released) return '活板已打开。最后两秒全渠冰厚须保持 3 mm。'
    if(s.oil>0 && !prev?.peakOil) return '热油已入渠。选第 2 格护渠，冰层变薄时挥杖。'
    if(s.thickness<minimum && (prev?.thickness??0)>=minimum) return '薄处不足 3 mm，立即用护渠抽热。'
  }
}
