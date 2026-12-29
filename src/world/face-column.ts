// Occupied height intervals where a grid face meets solid geometry. A
// wall standing on a plinth closes both air and water up to its top, even
// if the two pieces were rasterised in reverse order. Disjoint spans
// leave a real gap beneath a sill or overhead beam.
export class FaceColumn {
  private spans:number[]
  constructor(fixed?:FaceColumn){
    this.spans=fixed?fixed.spans.slice():[]
  }

  add(lo:number,hi:number){
    if(hi<=lo)return
    const a=this.spans
    let i=0
    while(i<a.length&&a[i+1]<lo-1e-7)i+=2
    let j=i
    while(j<a.length&&a[j]<=hi+1e-7){
      lo=Math.min(lo,a[j])
      hi=Math.max(hi,a[j+1])
      j+=2
    }
    a.splice(i,j-i,lo,hi)
  }

  sill(bed:number){
    const a=this.spans
    for(let i=0;i<a.length;i+=2){
      if(a[i]>=bed+.09)break
      if(a[i+1]>bed)return a[i+1]
    }
    return -Infinity
  }

  open(bed:number){
    const a=this.spans
    let gap=2
    for(let i=0;i<a.length&&a[i]<bed+2;i+=2){
      gap-=Math.max(0,Math.min(bed+2,a[i+1])-Math.max(bed,a[i]))
    }
    return gap<1e-7?0:gap/2
  }
}
