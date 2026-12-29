import { vec3, type WorldFrame } from '../../contracts'
import type { FieldOptions } from '../../world/field'
import type { Landmark } from '../journey'

export const bath = {center:vec3(0,.42,-1.2),nx:8,nz:8,dx:.08,rimM:.23,depthM:.21,temperatureC:2}
const tray = bath.center.y+bath.depthM+.0825
export const bridgeRig:FieldOptions = {
  basins:[bath],
  obstacles:[{x:0,z:-1.2,part:'window',halfX:.05,halfZ:.03,height:tray,base:tray-.013,strengthPa:50000}],
  props:[{role:'test',shape:'Stone',material:'Metal',size:.085,massKg:1,verticalGuide:true,
    color:{kind:'Color',r:1,g:.68,b:.23},position:vec3(0,tray+.085,-1.2)}],
}
export interface BridgeProgress {
  seconds:number
  thickness:number
  stress:number
  load:number
  open:boolean
  stable:number
  score:number
  spilled:number
  outcome?: 'saved'|'cracked'|'sank'|'timeout'
}
function sample(f:WorldFrame) {
  const b=f.basins![0]
  const strip=b.cells.slice(24,40)
  const thickness=Math.min(...strip.map(c=>c.broken||c.flooded?0:c.iceM))
  const load=b.cells.reduce((s,c)=>s+c.loadN,0)
  const open=!!f.panels?.some(p=>p.part==='window' && (p.open||p.broken))
  const stress=Math.max(...b.cells.map(c=>c.stressPa))
  return {thickness,load,stress,open,spilled:b.spilledKg}
}
export class Bridge {
  private run?:BridgeProgress
  private last=-1
  private brokenAt?:number
  get finished(){return !!this.run?.outcome}
  landmarks(f:WorldFrame):Landmark[] {
    const done=this.run?.outcome==='saved', prop=f.bodies[0]
    if(!prop || this.finished && !done) return []
    const b=f.basins![0]
    const position=done ? vec3(b.center.x,b.meanLevel+.016,b.center.z) : prop.position
    return [{kind:'cargo',mode:'staff',prop:done?undefined:prop,position,
      done,primary:!done,litRadius:b.nx*b.dx*.5}]
  }
  read(f:WorldFrame) {
    const bridge:BridgeProgress=this.run??{...sample(f),stable:0,score:0,seconds:40}
    const label=bridge.seconds+'s · 冰厚 '+(bridge.thickness*1000).toFixed(1)+' mm · 承重 '+bridge.load.toFixed(1)+' N'
    return {label,bridge,value:bridge.stable/90,finished:this.finished,marks:this.landmarks(f)}
  }
  observe(f:WorldFrame,spent:number) {
    if (this.finished || this.last>=f.tick) return
    this.last=f.tick
    const b=f.basins![0], ball=f.bodies[0], m=sample(f)
    if(b.iceBreaks) this.brokenAt ??=f.tick
    const balanced=ball && Math.abs(ball.velocity.y)<.04 && m.load>8 && m.load<12 && m.open &&
      ball.position.y>b.meanLevel+.077 && !b.iceBreaks
    const stable=balanced ? (this.run?.stable??0)+1:0
    const seconds=Math.max(0,40-Math.floor(f.tick/60))
    const outcome=this.brokenAt && f.tick-this.brokenAt>=36 ? 'cracked'
      : !this.brokenAt && m.open && ball && ball.position.y<b.meanLevel+.02 ? 'sank'
      : stable>=90 ? 'saved' : seconds===0 ? 'timeout' : undefined
    const score=outcome==='saved'?Math.round(500+seconds*5+300/(1+spent/20000)):0
    this.run={...m,stable,seconds,score,outcome,stress:Math.max(this.run?.stress??0,m.stress)}
  }
}
