/** Manifold sample solids. Only boundary triangles are passed to the
 * recogniser, using the same packed coordinates as local files. */
export type SampleShape='side'|'sealed'|'solid'|'cup'
export function meshSample(kind:SampleShape) {
  function material(x:number,y:number,z:number) {
    if(Math.min(x,y,z)<0 || Math.max(x,y,z)>7) return false
    if(kind==='solid') return true
    if(kind==='side' && x===7 && y>=4 && y<=5 && z>=2 && z<=3) return false
    return x===0 || x===7 || z===0 || z===7 || y===0 || (kind!=='cup' && y===7)
      || (kind==='side' && x>=5 && z>=4)
  }
  const faces:number[]=[]
  for(let x=0;x<8;x++) for(let y=0;y<8;y++) for(let z=0;z<8;z++) {
    if(!material(x,y,z)) continue
    for(let a=0;a<3;a++) for(const sign of [-1,1]) {
      const q=[x,y,z]
      q[a]+=sign
      if(material(q[0],q[1],q[2])) continue
      for(const k of sign>0?[0,1,3,0,3,2]:[0,3,1,0,2,3]) {
        const p=[x,y,z]
        if(sign>0) p[a]++
        p[(a+1)%3]+=k&1
        p[(a+2)%3]+=k>>1
        faces.push(...p)
      }
    }
  }
  return new Float64Array(faces)
}
