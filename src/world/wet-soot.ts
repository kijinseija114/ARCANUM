// Particulate tracer, separate from oxygen, gaseous fuel and mineral
// grains. Liquid and retained pore water share a concentration. A dry
// deposit stays put until the same patch is wet again. Evaporation and
// percolation through the soil do not release a second cloud of smoke.
export class WetSoot {
  readonly kg:Float64Array
  private readonly change:Float64Array
  outKg=0
  constructor(n:number){
    this.kg=new Float64Array(n)
    this.change=new Float64Array(n)
  }
  // Interior faces see the unmodified donor concentration. In a wave
  // the boundary pass instead sees the remaining stock after these faces.
  move(from:number,to:number,mass:number,water:number,staged=false){
    const available=this.kg[from]+(staged?this.change[from]:0)
    if(available<=0||mass<=0||water<=0)return 0
    const q=available*Math.min(1,mass/water)
    this.change[from]-=q
    if(to>=0)this.change[to]+=q
    return q
  }
  commit(i:number){
    this.kg[i]=Math.max(0,this.kg[i]+this.change[i])
    this.change[i]=0
  }
  wake(i:number,j:number,mass:number,water:number){
    const q=this.kg[i]*(mass/water)
    this.kg[i]-=q
    this.kg[j]+=q
  }
}
