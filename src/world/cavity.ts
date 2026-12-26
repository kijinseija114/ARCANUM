/** Packed XYZ triples, three vertices per triangle. No material or winding required. */
export type Triangles = Float64Array
export type UpAxis = 'Y' | 'Z' | 'X'
/** Internal face from (x,y,z) to its positive-axis neighbour. */
export type Baffle = {x:number;y:number;z:number;axis:0|1|2}
export interface Cavity {
  layers: string[][]
  baffles:Baffle[]
  dx: number
  resolution: number
  count: number
  openings: number
  sealed: number
  vented: number
  capacityL: number
}

const arrows='<>v^fb'
const jitter=[.500017,.500031,.500047]
const eps=1e-7

// Project triangles onto columns of rays. A hit between cell centres blocks
// exchange even when the wall itself is too thin to contain a cell centre.
function crossings(mesh:Triangles,n:number,axis:number) {
  const u=(axis+1)%3,v=(axis+2)%3
  const columns=Array.from({length:n*n},()=>[] as number[])
  let hits=0
  for(let k=0;k<mesh.length;k+=9) {
    const x=mesh[k+u],y=mesh[k+v],z=mesh[k+axis]
    const ax=mesh[k+u+3]-x,ay=mesh[k+v+3]-y,az=mesh[k+axis+3]-z
    const bx=mesh[k+u+6]-x,by=mesh[k+v+6]-y,bz=mesh[k+axis+6]-z
    const det=ax*by-ay*bx
    if(Math.abs(det)<1e-12) continue
    const minI=Math.ceil(x+Math.min(0,ax,bx)-jitter[u]-eps)
    const maxI=Math.floor(x+Math.max(0,ax,bx)-jitter[u]+eps)
    const minJ=Math.ceil(y+Math.min(0,ay,by)-jitter[v]-eps)
    const maxJ=Math.floor(y+Math.max(0,ay,by)-jitter[v]+eps)
    for(let j=minJ;j<=maxJ;j++) for(let i=minI;i<=maxI;i++) {
      const du=i+jitter[u]-x,dv=j+jitter[v]-y
      const a=(du*by-dv*bx)/det,b=(dv*ax-du*ay)/det
      if(a< -eps || b< -eps || a+b>1+eps) continue
      if(++hits>400000) throw new Error('网格重叠过多，请先简化模型')
      columns[i+n*j].push(z+az*a+bz*b)
    }
  }
  // Coincident edges are shared by two triangles and represent one crossing.
  for(const row of columns) {
    row.sort((a,b)=>a-b)
    let count=0
    for(const h of row) if(!count || h-row[count-1]>eps) row[count++]=h
    row.length=count
  }
  return columns
}

function sample(mesh:Triangles,resolution:number,dx:number):Cavity|undefined {
  const n=resolution+2,size=n**3
  const step=[-1,1,-n,n,-n*n,n*n]
  const coord=(i:number,a:number)=>Math.floor(i/n**a)%n
  const odd=new Uint8Array(size),view=new Uint8Array(size),blocked=new Uint8Array(size)
  for(let a=0;a<3;a++) {
    const hits=crossings(mesh,n,a),u=(a+1)%3,v=(a+2)%3
    const lo=1<<(a*2),hi=lo*2
    for(let i=0;i<size;i++) {
      const row=hits[coord(i,u)+n*coord(i,v)]
      const p=coord(i,a)+jitter[a]
      let before=0
      while(before<row.length && row[before]<p) before++
      if(!before) view[i]|=lo
      if(before===row.length) view[i]|=hi
      if(row[before-1]>p-1) blocked[i]|=lo
      if(row[before]<p+1) blocked[i]|=hi
      if((before&1) && ((row.length-before)&1)) odd[i]++
    }
  }
  // A closed single skin bounds solid material. Nested skins leave even
  // parity inside the void. A sheet cup has no hit above the open mouth.
  function flood(omit=-1) {
    const reached=new Uint8Array(size),queue:number[]=[]
    // Seed a corner on the low side. Padded exterior cells let the search
    // reach every boundary without ever needing the omitted direction.
    const seed=omit>=0 && omit%2 ? (n-1)*step[omit] : 0
    reached[seed]=1;queue.push(seed)
    for(let i=0;i<queue.length;i++) {
      const k=queue[i]
      for(let j=0;j<6;j++) {
        if(j===omit || coord(k,j>>1)===(j%2?n-1:0) || blocked[k]&(1<<j)) continue
        const h=k+step[j]
        if(!reached[h]) {reached[h]=1;queue.push(h)}
      }
    }
    return reached
  }
  const outside=flood()
  const inside=new Uint8Array(size)
  let count=0
  const min=[n,n,n],max=[0,0,0]
  for(let k=0;k<size;k++) {
    // Retain enclosed air and open recesses seeing sky in at most one
    // cardinal direction. A straight through-bore cannot retain a pool.
    if(outside[k] ? (view[k]&(view[k]-1)) : odd[k]>=2) continue
    inside[k]=1
  }
  const seen=new Uint8Array(size),port=new Uint8Array(size)
  const drains:Uint8Array[]=[]
  let openings=0,vented=0,sealed=0,walls=0
  for(let seed=0;seed<size;seed++) if(inside[seed] && !seen[seed]) {
    const region=[seed]
    let mouths=0,fallback=-1,dir=0
    seen[seed]=1
    for(let i=0;i<region.length;i++) {
      const k=region[i]
      for(let j=0;j<6;j++) {
        const h=k+step[j],face=1<<j
        if(inside[h]) {
          // A sub-cell wall needs its own face even when the two
          // adjoining cells are both fillable.
          if(blocked[k]&face) continue
          if(!seen[h]) {seen[h]=1;region.push(h)}
        } else if(outside[h] && !(blocked[k]&face)) {
          fallback=k;dir=j
          if(view[k]&face) {port[k]=j+1;mouths++}
        }
      }
    }
    if(outside[seed]) {
      // An open recess must hold a pool in some orientation. A reverse
      // flood from outside, never descending, finds all freely draining
      // cells for that choice of gravity. This rejects rings and handles.
      const pool=step.some((_,j)=>{
        const drained=drains[j]??=flood(j)
        return region.some(k=>!drained[k])
      })
      if(!pool) {
        for(const k of region) inside[k]=0
        continue
      }
      // A bent duct can connect to outside without direct line of sight.
      if(!mouths && fallback>=0) {port[fallback]=dir+1;mouths=1}
      if(!mouths) return
      vented++
      openings+=mouths
    } else sealed++
    count+=region.length
    for(const k of region) for(const d of step) if(!inside[k+d]) walls++
    if(count>256 || walls-openings>1200) return
    for(const k of region) for(let a=0;a<3;a++) {
      min[a]=Math.min(min[a],coord(k,a))
      max[a]=Math.max(max[a],coord(k,a))
    }
  }
  if(!count) return
  const layers:string[][]=[]
  const baffles:Baffle[]=[]
  for(let y=min[1];y<=max[1];y++) {
    const rows:string[]=[]
    for(let z=min[2];z<=max[2];z++) {
      let row=''
      for(let x=min[0];x<=max[0];x++) {
        const k=x+n*(y+n*z)
        if(inside[k]) for(const axis of [0,1,2] as const) {
          const dir=axis*2+1
          if((blocked[k]&(1<<dir)) && inside[k+step[dir]])
            baffles.push({x:x-min[0],y:y-min[1],z:z-min[2],axis})
        }
        row+=inside[k] ? port[k] ? arrows[port[k]-1] : '#' : '.'
      }
      rows.push(row)
    }
    layers.push(rows)
  }
  if(walls-openings+baffles.length>1200)return
  return {layers,baffles,dx,resolution,count,openings,sealed,vented,capacityL:count*1000*dx**3}
}

/** Fit the source's longest side to a physical length in metres. Reduce
 * resolution only as needed to keep the workshop's cell budget. */
export function detectCavity(source:Triangles,length=.4,up:UpAxis='Y',maxResolution=10):Cavity {
  if(!source.length || source.length%9 || source.length>120000*9) throw new Error('模型需要 1 至 120000 个三角面')
  if(!Number.isFinite(length) || length<.2 || length>1.2 || !Number.isInteger(maxResolution) ||
     maxResolution<5 || maxResolution>12) throw new Error('模型尺寸或分辨率无效')
  const mesh=new Float64Array(source.length)
  const min=[Infinity,Infinity,Infinity],max=[-Infinity,-Infinity,-Infinity]
  for(let i=0;i<mesh.length;i+=3) {
    const x=source[i],y=source[i+1],z=source[i+2]
    mesh[i]=up==='X'?-y:x
    mesh[i+1]=up==='X'?x:up==='Z'?z:y
    mesh[i+2]=up==='Z'?-y:z
    for(let a=0;a<3;a++) {
      min[a]=Math.min(min[a],mesh[i+a])
      max[a]=Math.max(max[a],mesh[i+a])
    }
  }
  const extent=max.map((m,a)=>m-min[a]),span=Math.max(...extent)
  if(!Number.isFinite(span) || Math.min(...extent)<=0) throw new Error('需要有体积的三维网格')
  const normalized=mesh.map((v,i)=>(v-min[i%3]-extent[i%3]/2)/span)
  for(let r=Math.min(Math.floor(length*40),maxResolution);r>=5;r--) {
    for(let i=0;i<mesh.length;i++) mesh[i]=normalized[i]*r+(r+2)/2
    const result=sample(mesh,r,Math.max(.025,length/r))
    if(result) return result
  }
  throw new Error('未识别出可用内腔。请检查是否为实心模型，或调整分辨率和壁厚。')
}
