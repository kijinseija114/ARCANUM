import {chances,type VillageClock} from './calendar'
import type { FieldWorld } from '../world/field'

// One owner per free-roam address, including the active address. A challenge
// always owns its own world. The village keeps running while travelling. Other unloaded areas are paused.
export class TravelWorlds {
  private readonly regions = new Map<string,FieldWorld>()
  private closed=false

  async visit(address:string, fresh:()=>Promise<FieldWorld>, retry=false) {
    const old=this.regions.get(address)
    if (old && !retry) return old
    const next=await fresh()
    if (this.closed) { next.dispose(); throw new Error('旅途已经结束') }
    old?.dispose()
    this.regions.set(address,next)
    return next
  }

  advanceVillage(active:FieldWorld,clock:VillageClock) {
    const village=this.regions.get('village')
    if(!village || village===active)return
    const {wind,rain,snow}=clock.read(chances)
    village.setWind?.(wind)
    village.setPrecipitation?.(rain,snow)
    village.step()
  }

  dispose() {
    this.closed=true
    for(const world of this.regions.values()) world.dispose()
    this.regions.clear()
  }
}
