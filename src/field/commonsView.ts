import * as T from 'three'
import {andiron,commonsHeight,commonsSites} from './commons'

// The live water, glass, apertures and moving bodies come from createFlow
// and the regular field props. Only the fixed instrument hardware lives here.
export function createCommonsView(scene:T.Scene) {
  const root=new T.Group()
  root.name='星灯广场 · 冰渠与铜管'
  const {drop,ice,jar,left,right}=commonsSites
  const position:number[]=[],normal:number[]=[],colors:number[]=[]
  const brass=0xe9b66c, slate=0x334359, iron=0x212940, bronze=0x9b683f, jade=0x48babe
  const point=new T.Vector3(), direction=new T.Vector3(), colour=new T.Color()
  const box=new T.BoxGeometry(), cylinder=new T.CylinderGeometry(1,1,1,12)
  const circle=new T.TorusGeometry(1,.038,7,36)
  const matrix=new T.Matrix4(), rotation=new T.Quaternion(), yAxis=new T.Vector3(0,1,0)
  function stamp(mesh:T.BufferGeometry,centre:T.Vector3,q:T.Quaternion,size:T.Vector3,tint:number) {
    matrix.compose(centre,q,size)
    colour.setHex(tint)
    const n=new T.Matrix3().getNormalMatrix(matrix)
    for(let i=0;i<mesh.index!.count;i++) {
      const k=mesh.index!.getX(i)
      point.fromBufferAttribute(mesh.attributes.position,k).applyMatrix4(matrix)
      direction.fromBufferAttribute(mesh.attributes.normal,k).applyNormalMatrix(n)
      position.push(point.x,point.y,point.z)
      normal.push(direction.x,direction.y,direction.z)
      colors.push(colour.r,colour.g,colour.b)
    }
  }
  type P=[number,number,number]
  const bar=(a:P,b:P,r:number,tint:number,round=false)=>{
    const p=new T.Vector3(...a),v=new T.Vector3(...b).sub(p)
    const length=v.length()
    stamp(round?cylinder:box,p.addScaledVector(v,.5),rotation.setFromUnitVectors(yAxis,v.normalize()),
      new T.Vector3(r,length,r),tint)
  }
  function ring(x:number,y:number,z:number,r:number,tint:number,flat=true) {
    stamp(circle,new T.Vector3(x,y,z),rotation.setFromAxisAngle(new T.Vector3(1,0,0),flat?-Math.PI/2:0),
      new T.Vector3(r,r,r),tint)
  }

  // The rendered apron uses the same half-metre samples as the heightfield.
  for(let i=-3;i<0;i++) for(let j=-2;j<2;j++){
    colour.setHex((i+j)%2===0?0x556475:0x47556a)
    for(const corners of [[0,2,1],[1,2,3]]){
      const vertices=corners.map(c=>{
        const x=-3+(i+(c&1))/2,z=jar.z+(j+(c>>1))/2
        return new T.Vector3(x,commonsHeight(x,z)+.003,z)
      })
      const n=new T.Triangle(vertices[0],vertices[1],vertices[2]).getNormal(direction)
      for(const p of vertices) {
        position.push(p.x,p.y,p.z)
        normal.push(n.x,n.y,n.z)
        colors.push(colour.r,colour.g,colour.b)
      }
    }
  }
  for(const z of [jar.z-.47,jar.z+.47])
    bar([-4,.307,z],[-3,.127,z],.014,brass)
  for(let i=0;i<3;i++){
    const x=-3.51+.16*i,y=commonsHeight(x,jar.z)+.007
    for(const sign of [-1,1])bar([x,y,jar.z],[x-.09,y+.0162,jar.z+.075*sign],.011,jade)
  }

  // Warm-water feed, rear return elbow and handwheel. The real pipe seat
  // is on the +X wall of the upper tank and feeds the first channel column.
  const line:P[]=[[-5.185,.475,2.05],[-5.02,.475,2.05],[-5.02,.475,1.24],
    [-4.86,.41,1.12],[-3.25,.055,1.12],[-2.95,.055,1.23],[-2.95,.055,1.5]]
  for(let i=1;i<line.length;i++){
    const a=line[i-1],b=line[i]
    bar(a,b,.025,bronze,true)
    for(const ratio of [.08,.92]){
      const c=(t:number):P=>[a[0]+t*(b[0]-a[0]),a[1]+t*(b[1]-a[1]),a[2]+t*(b[2]-a[2])]
      bar(c(ratio-.03),c(ratio+.03),.031,brass,true)
    }
  }
  for(const x of [-5.03,-4.28,-3.6]){
    const h=x< -5?.475:.41-(x+4.86)*.355/1.61
    const z=x< -5?1.36:1.12
    bar([x,0,z],[x,h,z],.026,iron)
    bar([x,0,z],[x,.038,z],.082,brass)
  }
  // The wheel and release pins follow the live hydraulic controls.
  const back=ice.z-.514
  bar([drop.x,0,back],[drop.x,.67,back],.041,slate)
  bar([drop.x,.645,back],[drop.x,.645,drop.z],.019,brass)
  bar([drop.x-.076,.66,back],[drop.x+.076,.66,back],.032,bronze)
  bar([drop.x,.625,back],[drop.x,.76,back],.016,brass)
  for(const x of [drop.x-.073,drop.x+.073])
    bar([x,.12,drop.z],[x,.645,drop.z],.004,brass,true)
  bar([drop.x-.085,.645,drop.z],[drop.x+.085,.645,drop.z],.015,brass)
  for(const x of [jar.x-.10,jar.x+.10])
    bar([x,commonsHeight(x,jar.z),jar.z],[x,.315,jar.z],.015,brass)
  // Inlaid morning star in the paving under the two glass necks. The
  // vessel can tip away, so all of this stonework stays below the sole.
  const mid=(left.x+right.x)/2,z0=left.z
  bar([mid,-.024,z0],[mid,.008,z0],.69,0x363449,true)
  bar([mid,-.011,z0],[mid,.009,z0],.609,0x27545b,true)
  ring(mid,.012,z0,.641,bronze)
  ring(mid,.012,z0,.562,brass)
  const at=(a:number,r:number):P=>[mid+r*Math.cos(a),.011,z0+r*Math.sin(a)]
  for(let i=0;i<8;i++) {
    const a=i*Math.PI/4
    const tip=at(a,.529)
    for(const s of [-1,1]) bar(at(a+s*.34,.211),tip,.013,brass)
    bar(at(a+.394,.37),at(a+.394,.419),.019,jade)
    const c=at(a,.652)
    bar(c,[c[0],.037,c[2]],.028,brass,true)
  }
  for(const port of [left,right]){
    ring(port.x,.014,port.z,.177,slate)
    ring(port.x,.019,port.z,.151,port===left?brass:jade)
  }

  // The bathers keep their hot stones on an ash-black bed. Its cool,
  // empty ring stays behind if a visitor moves or shatters a stone.
  const hearth=commonsSites.hearth
  const coal=(a:number,r:number,y:number):P=>[hearth.x+r*Math.sin(a),y,hearth.z+r*Math.cos(a)]
  bar(coal(0,0,-.01),coal(0,0,.012),.344,0x342433,true)
  ring(hearth.x,.019,hearth.z,.296,bronze)
  for(let i=0;i<14;i++) {
    const a=i*Math.PI/7
    const base=coal(a,.314,.023)
    bar(base,coal(a,.332,.046+.036*Math.cos(i*27)),.073,i%2?0x665364:0x454352,true)
    const t=a+.13,h=.017+Math.sin(11*a)*.003
    bar(coal(t,.238,h),coal(t+.38,.221,h),.036,i%2?0x271c27:0x5b4350)
  }

  // A soot bed and one iron lip hold the fuel behind the door. It can
  // still turn, tip, or slide out through either end under a stronger push.
  const g=andiron
  for(let i=-3;i<=3;i++) {
    const x=g.x+i*.152
    bar([x,-.063,g.z-.075],[x,-.063,g.z-1.074],.145,i%2?0x412c37:0x312334)
    bar([x,.014,g.z],[x,g.height-.03,g.z],.041,iron)
    bar([x,.134,g.z+.047],[x,.134,g.z+.059],.012,brass,true)
  }
  for(const h of [.048,g.height-.046]) {
    bar([g.x-g.halfX,h,g.z],[g.x+g.halfX,h,g.z],2*g.halfZ,slate)
  }
  bar([g.x-g.halfX,g.height,g.z+.027],[g.x+g.halfX,g.height,g.z+.027],.013,bronze)
  box.dispose();cylinder.dispose();circle.dispose()
  const geometry=new T.BufferGeometry()
  geometry.setAttribute('position',new T.Float32BufferAttribute(position,3))
  geometry.setAttribute('normal',new T.Float32BufferAttribute(normal,3))
  geometry.setAttribute('color',new T.Float32BufferAttribute(colors,3))
  const material=new T.MeshStandardMaterial({vertexColors:true,metalness:.29,roughness:.58})
  const hardware=new T.Mesh(geometry,material)
  hardware.receiveShadow=true
  root.add(hardware)
  root.visible=false
  scene.add(root)
  return {root,dispose(){
    root.removeFromParent()
    geometry.dispose()
    material.dispose()
  }}
}
