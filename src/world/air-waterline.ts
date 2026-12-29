import {airBand,airDepth,airLevels} from '../contracts/outdoors'
import type {OutdoorGrid} from './outdoor-grid'
import type {Overland} from './overland'

// The water solver and the atmospheric pressure mesh share a bed and
// one square metre of plan area. Thin films still wash out soot, but do
// not need to rebuild every atmospheric aperture for sub-mm movement.
export class AirWaterline {
  readonly depth:Float64Array
  readonly previous:Float64Array
  peak=0
  constructor(private grid:OutdoorGrid){
    this.previous=new Float64Array(grid.count)
    this.depth=new Float64Array(grid.count)
  }
  sample(water:Overland,initial=false){
    if(!this.peak&&!water.present){this.previous.fill(0);return false}
    let peak=0,changed=false
    for(let i=0;i<this.depth.length;i++){
      const old=this.depth[i]
      const d=this.grid.channel[i]?0:Math.min(10.999,water.depth(i))
      const h=d<.0005?0:d
      this.previous[i]=initial?h:old
      if(Math.abs(h-old)>.00049||airBand(h)!==airBand(old)||!h&&old){
        this.depth[i]=h
        changed=true
      }
      if(this.depth[i]>peak)peak=this.depth[i]
    }
    this.peak=peak
    return changed
  }
  settle(){this.previous.set(this.depth)}
  // A moving horizontal interface sweeps a fraction of the old donor
  // volume. Reserve that fraction before diffusion or advection; all
  // species and the disturbance momentum must move together. When a
  // column drains, the newly open space entrains the layer above it.
  sweep(i:number,b:number){
    const old=this.previous[i],h=this.depth[i]
    if(!old&&!h||this.grid.interior[i]&(1<<b))return
    const bottom=airLevels[b],top=airLevels[b+1]
    let to=b,fraction=0
    if(h>bottom&&(h>old||h>=top)){
      const start=Math.max(bottom,old)
      fraction=h>=top?1:(h-start)/(top-start)
      to=Math.max(b+1,airBand(h))
      if(to>=airDepth.length)return
    }else if(b>0&&old>h&&h<bottom&&old>airLevels[b-1]){
      to=b-1
      fraction=Math.min(1,(Math.min(bottom,old)-Math.max(airLevels[to],h))/airDepth[b])
    }
    if(fraction<=0)return
    // A registered room owns its own air. Never push a plume through
    // a ceiling, even if a bore fills an entire exterior layer at once.
    for(let k=Math.min(b,to);k<Math.max(b,to);k++){
      if(this.grid.ceiling[i]&(1<<k)||this.grid.interior[i]&(3<<k))return
    }
    return {to,fraction}
  }
}
