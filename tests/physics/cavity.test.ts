import {describe,expect,it} from 'vitest'
import {BoxGeometry,CylinderGeometry,SphereGeometry,TorusGeometry,type BufferGeometry} from 'three'
import {vec3} from '../../src/contracts'
import {createFieldWorld} from '../../src/world'
import {copyVessels} from '../../src/world/vessel'
import {ATM} from '../../src/world/atmosphere'
import {detectCavity} from '../../src/world/cavity'
import {meshSample} from '../../src/app/cavity-samples'
import {parseLocalMesh} from '../../src/app/local-mesh'

const points=(g:BufferGeometry)=>Array.from(g.toNonIndexed().getAttribute('position').array)
const ball=(r:number)=>points(new SphereGeometry(r,24,24))

describe('三角面内腔分区',()=>{
  it('实心球、旋转方块、封闭单层皮和无蓄水区的通孔都不产生虚构空腔',()=>{
    for(const solid of [meshSample('solid'),ball(1),points(new BoxGeometry().rotateZ(.41)),
      points(new CylinderGeometry(.5,.5,1,16,6,true)),points(new TorusGeometry(.7,.3,16,36))]) {
      expect(()=>detectCavity(new Float64Array(solid))).toThrow(/未识别/)
    }
  })
  it('双层空心球以交点奇偶判别封闭气隙，敞口薄壁半球碗找到向上开口',()=>{
    const shell=detectCavity(new Float64Array([...ball(1),...ball(.65)]))
    expect(shell.sealed).toBe(1)
    expect(shell.openings).toBe(0)
    expect(shell.count).toBeGreaterThan(100)
    const bowl=detectCavity(new Float64Array(points(new SphereGeometry(.6,32,26,0,2*Math.PI,Math.PI/2,Math.PI/2))))
    expect(bowl.vented).toBe(1)
    expect(bowl.layers.at(-1)!.join('').replaceAll('.','')).toMatch(/^\^+$/)
    expect(bowl.count).toBeLessThanOrEqual(256)
  })
  it('凹形腔保留折角与侧口，尺寸缩半后容量按比例缩至八分之一',()=>{
    const model=meshSample('side')
    const full=detectCavity(model,.4,'Y',8),half=detectCavity(model,.2,'Y',8)
    expect(full.layers[0]).toContain('####...')
    expect(full.count).toBe(184)
    expect(full.openings).toBe(4)
    expect(full.layers.flat().join('').replace(/[.#]/g,'')).toBe('>>>>')
    expect(full.capacityL).toBeCloseTo(23)
    expect(half.capacityL*8).toBeCloseTo(full.capacityL)
    const turned=detectCavity(model,.4,'X',8)
    expect(turned.layers.flat().join('').replace(/[.#]/g,'')).toBe('^^^^')
  })
  it('亚格薄隔板把相邻两列分为独立腔室，单侧抽热不改变另一侧的气压',async()=>{
    // Open 30 cm box with a zero thickness partition, between sample centres.
    const quad=(a:number[],b:number[],c:number[],d:number[])=>[...a,...b,...c,...a,...c,...d]
    const wall=(x:number)=>quad([x,0,0],[x,1,0],[x,1,1],[x,0,1])
    const end=(z:number)=>quad([0,0,z],[0,1,z],[1,1,z],[1,0,z])
    const r=detectCavity(new Float64Array([...wall(0),...wall(1),...end(0),...end(1),
      ...quad([0,0,0],[1,0,0],[1,0,1],[0,0,1]),...wall(.5)]),.3,'Y',6)
    expect(r.vented).toBe(2)
    expect(r.baffles).toHaveLength(36)
    const center=vec3(0,.16,0),left=vec3(-.025,.135,.025),right=vec3(.025,.135,.025)
    const spec={...r,waterKg:18,dryKg:1,temperatureC:0,lid:0,center}
    expect(()=>copyVessels([{...spec,baffles:[...r.baffles,r.baffles[0]]}])).toThrow(/隔板/)
    expect(()=>copyVessels([{...spec,baffles:[{x:5,y:3,z:0,axis:0}]}])).toThrow(/隔板/)
    const w=await createFieldWorld({vessels:[spec],props:[],obstacles:[]})
    try {
      const h=w.openCast({id:1,ground:true,origin:center,aim:left,caster:()=>center})
      h.call('chill_water',[left,400n])
      const v=w.step().vessels![0]
      expect(v.walls.length).toBe(216)
      expect(h.call('vessel_pressure_at',[left])).toBeGreaterThan(ATM+100)
      expect(h.call('vessel_pressure_at',[right])).toBeCloseTo(ATM,6)
    } finally{w.dispose()}
  })
  it('分开放置的密闭罐和敞口杯得到两个不串流的独立区域',()=>{
    const both=new Float64Array([...meshSample('sealed'),...meshSample('cup').map((v,i)=>i%3?v:v+10)])
    const r=detectCavity(both,.6,'Y',12)
    expect([r.sealed,r.vented]).toEqual([1,1])
    expect(r.layers[0][0]).toBe('####..####')
    expect(r.layers.at(-1)![0]).toBe('......^^^^')
  })
})

const encode=(s:string)=>new TextEncoder().encode(s).buffer
const obj=`mtllib https://cavity.invalid/material.mtl
v 0 0 0
v 1 0 0
v 1 0 1
v 0 0 1
v 0 1 0
v 1 1 0
v 1 1 1
v 0 1 1
f 1 2 3 4
f 1 2 6 5
f 2 3 7 6
f 3 4 8 7
f -5//1 -8//1 -4//1 -1//1
`

function binarySTL(mesh:Float64Array) {
  const bytes=new ArrayBuffer(84+50*mesh.length/9)
  const view=new DataView(bytes)
  view.setUint32(80,mesh.length/9,true)
  mesh.forEach((p,i)=>view.setFloat32(96+50*Math.floor(i/9)+(i%9)*4,p,true))
  return bytes
}

function glb(external=false) {
  const packed=new Float32Array(parseLocalMesh('cup.obj',encode(obj)))
  const indices=Uint16Array.from({length:packed.length/3},(_,i)=>i)
  const byteLength=packed.byteLength+indices.byteLength
  const json=JSON.stringify({
    asset:{version:'2.0'},buffers:[{byteLength,uri:external?'external.bin':undefined}],
    images:[{uri:'https://cavity.invalid/texture.png'}],
    bufferViews:[{buffer:0,byteLength:packed.byteLength},{buffer:0,byteOffset:packed.byteLength,byteLength:indices.byteLength}],
    accessors:[{type:'VEC3',componentType:5126,bufferView:0,count:packed.length/3},
      {type:'SCALAR',componentType:5123,bufferView:1,count:indices.length}],
    meshes:[{primitives:[{attributes:{POSITION:0},indices:1}]}],
    nodes:[{translation:[2,3,4],children:[1]},{mesh:0,scale:[2,2,2]}],scenes:[{nodes:[0]}]
  })
  const body=encode(json.padEnd(Math.ceil(json.length/4)*4))
  const data=new ArrayBuffer(28+body.byteLength+byteLength)
  const view=new DataView(data)
  const header=[0x46546c67,2,data.byteLength,body.byteLength,0x4e4f534a]
  header.forEach((v,i)=>view.setUint32(4*i,v,true))
  new Uint8Array(data,20,body.byteLength).set(new Uint8Array(body))
  view.setUint32(20+body.byteLength,byteLength,true)
  view.setUint32(24+body.byteLength,0x004e4942,true)
  new Float32Array(data,28+body.byteLength,packed.length).set(packed)
  new Uint16Array(data,28+body.byteLength+packed.byteLength).set(indices)
  return data
}

describe('仅从内存解码模型几何',()=>{
  it('OBJ 四边形、相对索引、ASCII 和二进制 STL 都能直接采样',()=>{
    const mesh=parseLocalMesh('model.OBJ',encode(obj))
    expect(detectCavity(mesh).openings).toBe(36)
    const ascii='solid cup\n'+Array.from(mesh).reduce((s,p,i)=>s+(i%3?' ':'vertex ')+p+(i%3===2?'\n':''),'')+'endsolid cup'
    expect(parseLocalMesh('cup.stl',encode(ascii))).toEqual(mesh)
    expect(parseLocalMesh('cup.STL',binarySTL(mesh))).toEqual(mesh)
  })
  it('GLB 按层级变换索引面，跳过贴图，拒绝外部几何和异常文件',()=>{
    const mesh=parseLocalMesh('cup.glb',glb())
    expect(mesh).toEqual(parseLocalMesh('cup.obj',encode(obj)).map((p,i)=>2*p+2+i%3))
    expect(detectCavity(mesh).openings).toBe(36)
    expect(()=>parseLocalMesh('cup.glb',glb(true))).toThrow(/内嵌/)
    expect(()=>parseLocalMesh('broken.glb',glb().slice(0,64))).toThrow()
    expect(()=>parseLocalMesh('bad.obj',encode('v NaN 0 0'))).toThrow()
    expect(()=>parseLocalMesh('bad.obj',encode('v 0 0 0\nf 1 2 3'))).toThrow()
    expect(()=>detectCavity(new Float64Array(9))).toThrow()
  })
})
