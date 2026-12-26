import { Matrix4, Quaternion, ShapeUtils, Vector2, Vector3 } from 'three'
import type { Triangles } from '../world/cavity'

export const meshBytes = 12*1024*1024
const maxFaces=120000
const text=new TextDecoder('utf-8',{fatal:true})

function check(valid:unknown,msg='模型文件结构不完整或格式不受支持'):asserts valid {
  if(!valid) throw new Error(msg)
}
function validateLength(n:number) {
  check(n<=maxFaces*9,'模型超过 120000 个三角面，请先简化')
}
function parseOBJ(source:string) {
  const vertices:Vector3[]=[],out:number[]=[]
  for(const raw of source.split(/\r?\n/)) {
    const row=raw.split('#',1)[0].trim()
    if(!/^[vf]\s/.test(row)) continue // Ignore materials, mtllib paths and texture coordinates.
    const tokens=row.split(/\s+/)
    if(tokens[0]==='v') {
      const xyz=tokens.slice(1,4).map(Number)
      check(xyz.length===3 && xyz.every(Number.isFinite) && vertices.length<360000)
      vertices.push(new Vector3(...xyz))
      continue
    }
    check(tokens.length>=4 && tokens.length<=1025)
    const points=tokens.slice(1).map(t=>{
      const i=Number(t.split('/',1)[0])
      const p=vertices[i<0?vertices.length+i:i-1]
      check(Number.isInteger(i) && p)
      return p
    })
    validateLength(out.length+9*(points.length-2))
    if(points.length===3) {
      for(const p of points) out.push(p.x,p.y,p.z)
      continue
    }
    // Drop the dominant normal axis, then triangulate in the face plane.
    // A simple fan would cap the notch of a concave OBJ polygon.
    const n=new Vector3(),cross=new Vector3()
    for(let i=0;i<points.length;i++) n.add(cross.crossVectors(points[i],points[(i+1)%points.length]))
    const m=Math.max(Math.abs(n.x),Math.abs(n.y),Math.abs(n.z))
    if(m===0) continue
    const contour=points.map(p=>Math.abs(n.z)===m ? new Vector2(p.x,p.y)
      : Math.abs(n.y)===m ? new Vector2(p.x,p.z) : new Vector2(p.y,p.z))
    for(const tri of ShapeUtils.triangulateShape(contour,[])) for(const i of tri) {
      const p=points[i]
      out.push(p.x,p.y,p.z)
    }
  }
  return new Float64Array(out)
}

function parseSTL(data:ArrayBuffer) {
  const v=new DataView(data)
  const count=data.byteLength>=84 ? v.getUint32(80,true) : 0
  if(count && data.byteLength===84+50*count) {
    validateLength(count*9)
    const out=new Float64Array(count*9)
    for(let i=0;i<count;i++) for(let j=0;j<9;j++) out[9*i+j]=v.getFloat32(96+50*i+4*j,true)
    return out
  }
  const out:number[]=[]
  for(const line of text.decode(data).split(/\r?\n/)) {
    const row=line.trim()
    if(!/^vertex\s/i.test(row)) continue
    const xyz=row.split(/\s+/).slice(1).map(Number)
    check(xyz.length===3 && xyz.every(Number.isFinite))
    validateLength(out.length+3)
    out.push(...xyz)
  }
  return new Float64Array(out)
}

interface GLB {
  asset:{version:string}
  buffers:{uri?:string;byteLength:number}[]
  bufferViews:{buffer:number;byteOffset?:number;byteStride?:number;byteLength:number;extensions?:unknown}[]
  accessors:{bufferView:number;type:string;count:number;byteOffset?:number;componentType:number;sparse?:unknown}[]
  meshes:{primitives:{attributes:{POSITION:number};indices?:number;mode?:number;extensions?:unknown}[]}[]
  nodes:{matrix?:number[];translation?:number[];rotation?:number[];scale?:number[];mesh?:number;children?:number[];skin?:number}[]
  scene?:number
  scenes:{nodes:number[]}[]
}

// Read only static triangle positions from the local BIN chunk. Never
// resolve an image, shader, extension decoder, texture, or external URI.
function parseGLB(data:ArrayBuffer) {
  const v=new DataView(data)
  const u32=(offset:number)=>v.getUint32(offset,true)
  check(data.byteLength>=28 && u32(0)===0x46546c67 && u32(4)===2 && u32(8)===data.byteLength && u32(16)===0x4e4f534a)
  const jsonSize=u32(12), start=28+jsonSize
  check(start<=data.byteLength && u32(start-4)===0x004e4942 && start+u32(start-8)<=data.byteLength)
  const glb=JSON.parse(text.decode(new Uint8Array(data,20,jsonSize))) as GLB
  check(glb.asset?.version==='2.0' && glb.buffers?.length===1 && glb.buffers[0].uri===undefined &&
    glb.buffers[0].byteLength<=u32(start-8),'仅支持使用内嵌二进制缓冲的 GLB 2.0 模型')
  const out:number[]=[]
  function read(id:number,position:boolean) {
    const a=glb.accessors?.[id], b=glb.bufferViews?.[a?.bufferView]
    check(a && b && !a.sparse && !b.extensions && b.buffer===0 && Number.isSafeInteger(a.count) && a.count>0)
    check(position ? a.type==='VEC3' && a.componentType===5126 :
      a.type==='SCALAR' && [5121,5123,5125].includes(a.componentType))
    const bytes=position ? 12 : a.componentType===5121 ? 1 : a.componentType===5123 ? 2 : 4
    const stride=b.byteStride??bytes, base=b.byteOffset??0, offset=a.byteOffset??0
    check([stride,offset,base,b.byteLength].every(i=>Number.isSafeInteger(i)&&i>=0) && stride>=bytes &&
      base+b.byteLength<=glb.buffers[0].byteLength && offset+(a.count-1)*stride+bytes<=b.byteLength)
    return {count:a.count,get:(i:number,c=0)=>{
      check(i>=0 && i<a.count)
      const p=start+base+offset+i*stride
      return position ? v.getFloat32(p+c*4,true) : bytes===1 ? v.getUint8(p) : bytes===2 ? v.getUint16(p,true) : u32(p)
    }}
  }
  const seen=new Set<number>()
  const p=new Vector3()
  function visit(id:number,parent:Matrix4,depth:number) {
    const node=glb.nodes?.[id]
    check(node && depth<128 && !seen.has(id) && node.skin===undefined,'请导出无蒙皮、无循环层级的静态 GLB 网格')
    seen.add(id)
    const local=node.matrix ? new Matrix4().fromArray(node.matrix) : new Matrix4().compose(
      new Vector3().fromArray(node.translation??[0,0,0]),
      new Quaternion().fromArray(node.rotation??[0,0,0,1]),
      new Vector3().fromArray(node.scale??[1,1,1]))
    const world=parent.clone().multiply(local)
    if(node.mesh!==undefined) {
      const mesh=glb.meshes?.[node.mesh]
      check(mesh && Array.isArray(mesh.primitives))
      for(const primitive of mesh.primitives) {
        if((primitive.mode??4)!==4) continue
        const pos=read(primitive.attributes.POSITION,true)
        const idx=primitive.indices===undefined ? undefined : read(primitive.indices,false)
        const count=idx?.count??pos.count
        check(count%3===0)
        validateLength(out.length+count*3)
        for(let i=0;i<count;i++) {
          const j=idx?.get(i)??i
          p.set(pos.get(j),pos.get(j,1),pos.get(j,2)).applyMatrix4(world)
          out.push(p.x,p.y,p.z)
        }
      }
    }
    for(const child of node.children??[]) visit(child,world,depth+1)
  }
  const scene=glb.scenes?.[glb.scene??0]
  check(Array.isArray(scene?.nodes))
  for(const id of scene.nodes) visit(id,new Matrix4(),0)
  return new Float64Array(out)
}

export function parseLocalMesh(name:string,data:ArrayBuffer):Triangles {
  check(data.byteLength>0 && data.byteLength<=meshBytes,'请选择 12 MiB 以内的本地模型')
  const format=name.split('.').at(-1)?.toLowerCase()
  check(format==='obj'||format==='stl'||format==='glb','支持 OBJ、STL 和 GLB 文件')
  try {
    const out=format==='glb'?parseGLB(data):format==='stl'?parseSTL(data):parseOBJ(text.decode(data))
    check(out.length && !(out.length%9) && out.every(Number.isFinite),'没有找到有效三角面')
    return out
  } catch(e) {
    if(e instanceof Error && e.constructor===Error) throw e
    throw new Error('模型无法解析，请检查文件格式和导出选项')
  }
}
