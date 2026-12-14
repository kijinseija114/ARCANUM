import * as T from 'three'

const size = 1.5
const cell = (x: number) => Math.floor(x/size)
const key = (x: number,z: number) => x + z*4096
type Batch = { positions: T.TypedArray; indices: T.TypedArray; offsets: Uint32Array }

// The walkable footprint of a shelf or a stall need not cover its decorations.
// Index static, world-space triangles once. A camera ray only visits the cells
// between the traveller and the lens. Keep references to the original buffers.
export class ScenerySight {
  private cells = new Map<number,Batch[]>()
  private ray = new T.Ray()
  private a = new T.Vector3()
  private b = new T.Vector3()
  private c = new T.Vector3()
  private hit = new T.Vector3()

  add(geometry: T.BufferGeometry) {
    if (!geometry.index) return
    const positions=geometry.attributes.position.array, indices=geometry.index.array
    const bins=new Map<number,number[]>()
    for (let i=0;i<indices.length;i+=3) {
      const a=indices[i]*3, b=indices[i+1]*3, c=indices[i+2]*3
      const left=cell(Math.min(positions[a],positions[b],positions[c]))
      const right=cell(Math.max(positions[a],positions[b],positions[c]))
      const north=cell(Math.min(positions[a+2],positions[b+2],positions[c+2]))
      const south=cell(Math.max(positions[a+2],positions[b+2],positions[c+2]))
      for (let z=north;z<=south;z++) for (let x=left;x<=right;x++) {
        const id=key(x,z)
        const bin=bins.get(id)
        if (bin) bin.push(i)
        else bins.set(id,[i])
      }
    }
    for (const [id,bin] of bins) {
      const batch={ positions,indices,offsets:Uint32Array.from(bin) }
      const list=this.cells.get(id)
      if (list) list.push(batch)
      else this.cells.set(id,[batch])
    }
  }

  // Same segment fraction convention as sight(). Walk consecutive strips of
  // the grid so a diagonal view never scans a whole rectangle of city blocks.
  fraction(from: T.Vector3,to: T.Vector3) {
    const {ray,a,b,c,hit}=this
    const dx=to.x-from.x, dz=to.z-from.z
    const length2=from.distanceToSquared(to)
    if (!Number.isFinite(length2) || length2<1e-8) return 1
    ray.origin.copy(from)
    ray.direction.subVectors(to,from).normalize()
    const low=Math.min(from.y,to.y), high=Math.max(from.y,to.y)
    let closest=length2
    const end=cell(to.z), step=dz<0 ? -1 : 1
    let x0=cell(from.x)
    for (let z=cell(from.z);;z+=step) {
      const edge=(step>0 ? z+1 : z)*size
      const x1=z===end ? cell(to.x) : cell(from.x+dx*(edge-from.z)/dz)
      for (let x=Math.min(x0,x1);x<=Math.max(x0,x1);x++) {
        const batches=this.cells.get(key(x,z))
        if (!batches) continue
        for (const {positions:p,indices,offsets} of batches) {
          for (let k=0;k<offsets.length;k++) {
            const i=offsets[k],u=indices[i]*3,v=indices[i+1]*3,w=indices[i+2]*3
            if (p[u+1]<low && p[v+1]<low && p[w+1]<low) continue
            if (p[u+1]>high && p[v+1]>high && p[w+1]>high) continue
            a.fromArray(p,u)
            b.fromArray(p,v)
            c.fromArray(p,w)
            if (ray.intersectTriangle(a,b,c,false,hit)) closest=Math.min(closest,from.distanceToSquared(hit))
          }
        }
      }
      if (z===end) break
      x0=x1
    }
    return Math.sqrt(closest/length2)
  }
}
