import * as T from 'three'
import { riverHeight } from './objectives/river'

// Cover the local heightfield up to the channel lip. Use the same half-
// metre lattice and diagonals as the liquid contact and terrain colliders.
export function createRiverRamp(scene:T.Scene) {
  const root=new T.Group()
  root.name='流火救冰 · 导流坡'
  const position:number[]=[],colors:number[]=[]
  for(let i=-3;i<0;i++) for(let j=-2;j<2;j++) {
    const color=new T.Color(Math.abs(i+j)%2 ? 0x52606d : 0x667582)
    for(const corner of [0,2,1,1,2,3]) {
      const x=(i+(corner&1))/2,z=(j+(corner>>1))/2
      position.push(x,riverHeight(x,z),z)
      colors.push(color.r,color.g,color.b)
    }
  }
  const geometry=new T.BufferGeometry()
  geometry.setAttribute('position',new T.Float32BufferAttribute(position,3))
  geometry.setAttribute('color',new T.Float32BufferAttribute(colors,3))
  geometry.computeVertexNormals()
  const surface=new T.MeshStandardMaterial({vertexColors:true,roughness:.68,metalness:.22})
  const apron=new T.Mesh(geometry,surface)
  apron.receiveShadow=true
  root.add(apron)
  const trim=new T.BoxGeometry(1.016,.006,.022)
  const brass=new T.MeshStandardMaterial({color:0xe4b878,metalness:.48,roughness:.46})
  for(const z of [-.34,.34]) {
    const strip=new T.Mesh(trim,brass)
    strip.rotation.z=-Math.atan(.18)
    strip.position.set(-.5,riverHeight(-.5,z)+.001,z)
    root.add(strip)
  }
  root.visible=false
  scene.add(root)
  return {root,dispose(){
    root.removeFromParent()
    geometry.dispose()
    trim.dispose()
    surface.dispose()
    brass.dispose()
  }}
}
