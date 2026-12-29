import { vec3, type Vec3, type WorldFrame } from '../../contracts'
import type { BasinSpec } from '../../world/basin-spec'
import type { Landmark } from '../journey'

// A natural sheet with a recently thawed seam, four rows wide. All ice
// belongs to the initial thermal inventory. Spells must pay for any repair.
const nx=24, nz=32, dx=.125, bank=nz*dx/2, side=nx*dx/2
export const arrival={x:0,z:bank+.7,yaw:0}
export const ford:BasinSpec={
  center:vec3(0,0,0),nx,nz,dx,depthM:.165,rimM:.18,temperatureC:0,
  iceM:Array.from({length:nx*nz},(_,i)=>{
    const x=Math.abs(i%nx+.5-nx/2), z=Math.abs(Math.floor(i/nx)+.5-nz/2)
    if(x>=3 && z<Math.min(10,x+3)) return 0
    return z<2 ? .006 : .104
  }),
}
export type CrossingProgress={
  load:number; seam:number; peak:number; distance:number; seconds:number
  outcome?:'saved'|'cracked'|'timeout'
}
export class Crossing {
  private result:CrossingProgress={load:0,seam:.006,peak:0,distance:0,seconds:45}
  private onSheet=false
  private breach?:{tick:number;point:Vec3}
  get waterEntry(){return this.breach}
  get finished(){return !!this.result.outcome}
  landmarks():Landmark[] {
    if(this.breach || this.result.outcome==='timeout') return []
    return [{kind:'pad',mode:'staff',position:vec3(0,.04,-bank-1.45),
      done:this.result.outcome==='saved',primary:!this.finished,litRadius:1.91}]
  }
  read(){
    const p=this.result
    return {crossing:p,label:p.seconds+'s · 薄带 '+(p.seam*1000).toFixed(1)+' mm · 脚载 '+Math.round(p.load)+' N',
      marks:this.landmarks(),finished:this.finished,value:p.outcome==='saved'?1:p.distance/(2*bank)}
  }
  observe(f:WorldFrame,p:Vec3) {
    if(this.finished) return
    const b=f.basins![0], prev=this.result, load=b.footLoadN??0
    const seam=Math.min(...b.cells.filter(c=>Math.abs(c.z)<2*dx && Math.abs(c.x)<3*dx).map(c=>c.broken||c.flooded?0:c.iceM))
    const peak=Math.max(prev.peak,...b.cells.map(c=>c.stressPa))
    const seconds=Math.max(0,45-Math.floor(f.tick/60))
    const inside=Math.abs(p.x)<side && Math.abs(p.z)<bank
    if(!this.onSheet && inside && load>0 && p.z>bank-.17) this.onSheet=true
    // Only count travel supported by the ice. Walking round a side, flying
    // over the break or wading in the channel cannot earn a crossing.
    if(!this.breach && inside && (p.y<.1 || load<=0 && this.onSheet)) {
      this.breach={tick:f.tick,point:vec3(p.x,b.meanLevel,p.z)}
    }
    if(Math.abs(p.x)>=side || p.z>=bank) this.onSheet=false
    const distance=inside && this.onSheet && load>0 ? Math.max(prev.distance,bank-p.z) : prev.distance
    const outcome=this.breach ? f.tick-this.breach.tick>=18 ? 'cracked' : undefined :
      this.onSheet && distance>=2*bank-.17 && p.z<=-bank ? 'saved' : seconds===0 ? 'timeout' : undefined
    this.result={seam,peak,seconds,distance,load,outcome}
  }
}
