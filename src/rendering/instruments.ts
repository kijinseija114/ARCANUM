import * as T from 'three'
import { batch, directLights, type Uniforms } from './shared'
import { surfaceAttributes, surfaceFragment, surfaceVertex } from './surface'

// The GLB carries flat PBR swatches. Bake them into vertex attributes so the
// six faces, moving dial, bolts and inlay of every target share one draw.
function pack(scene: T.Object3D, name: string) {
  const obj = scene.getObjectByName(name)
  if (!obj) throw new Error(`试验场模型缺少 ${name}`)
  obj.updateWorldMatrix(true, true)
  const positions: number[] = [], normals: number[] = [], indices: number[] = []
  const base: number[] = [], finish: number[] = []
  const v = new T.Vector3()
  obj.traverse(child => {
    if (!(child instanceof T.Mesh)) return
    const mat = child.material, geo: T.BufferGeometry = child.geometry
    if (!(mat instanceof T.MeshStandardMaterial)) throw new Error('仪器需要标准金属度与粗糙度材质')
    const p = geo.getAttribute('position'), n = geo.getAttribute('normal')
    const normal = new T.Matrix3().getNormalMatrix(child.matrixWorld)
    const start = positions.length / 3
    for (let i = 0; i < p.count; ++i) {
      v.fromBufferAttribute(p, i).applyMatrix4(child.matrixWorld).toArray(positions, positions.length)
      v.fromBufferAttribute(n, i).applyNormalMatrix(normal).toArray(normals, normals.length)
      base.push(mat.color.r, mat.color.g, mat.color.b)
      finish.push(mat.metalness, mat.roughness, mat.name === 'Pressure scale' ? -1 : mat.emissive.r)
    }
    for (let i = 0; i < (geo.index?.count ?? p.count); i++) indices.push(start + (geo.index?.getX(i) ?? i))
  })
  if (!indices.length) throw new Error(`仪器模型为空 ${name}`)
  const geometry = new T.BufferGeometry()
  geometry.setIndex(indices)
  geometry.setAttribute('position', new T.Float32BufferAttribute(positions, 3))
  geometry.setAttribute('normal', new T.Float32BufferAttribute(normals, 3))
  geometry.setAttribute('base', new T.Float32BufferAttribute(base, 3))
  geometry.setAttribute('finish', new T.Float32BufferAttribute(finish, 3))
  return geometry
}

export function instrumentGeometry(scene: T.Object3D) {
  return { dial: pack(scene, 'Dynamometer'), cradle: pack(scene, 'Meridian') }
}

export async function loadInstruments() {
  const { GLTFLoader } = await import('three/addons/loaders/GLTFLoader.js')
  const src = new URL('./assets/instruments.glb', import.meta.url)
  const { scene } = await new GLTFLoader().loadAsync(src.href)
  return instrumentGeometry(scene)
}

const vertexShader = /* glsl */`
  ${surfaceVertex}
  attribute vec3 base, finish;
  attribute float readings;
  varying vec3 vP, vN, vBase, vFinish, vTint, vLocal;
  varying float vReadings;
  void main(){
    readSurface();
    vP=(instanceMatrix*vec4(position,1.)).xyz;
    mat3 m=mat3(instanceMatrix);
    vec3 sq=vec3(dot(m[0],m[0]),dot(m[1],m[1]),dot(m[2],m[2]));
    vN=normalize(m*(normal/sq));
    vLocal=position;
    vBase=base;
    vFinish=finish;
    vTint=instanceColor;
    vReadings=readings;
    gl_Position=projectionMatrix*viewMatrix*vec4(vP,1.);
  }
`

// Linear-space GGX/Schlick key light. Approximate the blue horizon, stone
// floor and lit arcade with a few lobes, without allocating a reflection map.
const fragmentShader = /* glsl */`
  ${surfaceFragment}
  ${directLights}
  uniform sampler2D uNoise;
  varying vec3 vP, vN, vBase, vFinish, vTint, vLocal;
  varying float vReadings;
  void main(){
    vec3 N=normalize(vN), V=normalize(cameraPosition-vP);
    vec3 L=normalize(vec3(-.5,.83,.57)), H=normalize(L+V);
    float NV=max(.001,dot(N,V)), NL=max(0.,dot(N,L)), NH=max(0.,dot(N,H));
    float metal=vFinish.x;
    float patina=texture2D(uNoise,vLocal.xy+vLocal.zy*.51).r-.5;
    float rough=clamp(vFinish.y+.31*patina,.19,.65);
    float a2=pow(rough,4.);
    float d=NH*NH*(a2-1.)+1.;
    float D=a2/(3.14159*d*d);
    float k=(rough+1.)*(rough+1.)*.125;
    float vis=.25/(mix(NV,1.,k)*mix(NL,1.,k));
    vec3 f0=mix(vec3(.04),vBase,metal);
    vec3 F=f0+(1.-f0)*pow(1.-clamp(dot(H,V),0.,1.),5.);
    vec3 diffuse=(1.-F)*(1.-metal)*vBase;
    vec3 color=(diffuse*.31831+D*vis*F)*NL*vec3(2.9,2.5,2.1);
    vec3 R=reflect(-V,N);
    vec3 sky=mix(vec3(.115,.093,.08),vec3(.32,.48,.76),smoothstep(-.4,.56,R.y));
    sky+=vec3(.64,.78,1.)*exp(-abs(R.y+.09)*6.);
    sky+=vec3(1.3,.89,.43)*pow(abs(R.x),11.);
    color+=sky*(f0+(1.-f0)*pow(1.-NV,5.))*(1.-rough)+diffuse*.21;
    color+=illumination(vP,N,V)*(.25+f0);
    color*=1.+patina*.46;
    if(vFinish.z<0.){
      // One lit division for every eight damage received, capped at 128.
      vec3 q=abs(vLocal);
      vec2 st=q.z>.9?vLocal.xy:(q.y>.9?vLocal.xz:vLocal.zy);
      float angle=fract(.25-atan(st.y,st.x)/6.283185)*16.;
      float line=1.-smoothstep(.32,.47,abs(fract(angle)-.5));
      float on=step((floor(angle)+1.)*8.,vReadings);
      color=.032*color+line*mix(.12*vTint,vec3(1.8,.33,.07),on);
    }else{
      color+=vFinish.z*vTint*vTint*1.12;
      // Keep the workshop's amber and rose targets distinct at a distance.
      color+=smoothstep(.7,.95,vTint.r)*vTint*vTint*vec3(.28,.18,.44);
      color=surfaceColor(color,vLocal);
    }
    // The workshop bloom pass consumes display values.
    gl_FragColor=vec4(sqrt(max(color,vec3(0.))),1.);
  }
`

export function mountInstruments(scene: T.Scene, uniforms: Uniforms, assets: ReturnType<typeof instrumentGeometry>) {
  const material = new T.ShaderMaterial({ uniforms, vertexShader, fragmentShader })
  function mount(geometry: T.BufferGeometry, count: number) {
    const readings = new T.InstancedBufferAttribute(new Float32Array(count), 1).setUsage(T.DynamicDrawUsage)
    geometry.setAttribute('readings', readings)
    const mesh = batch(scene, geometry, material, count)
    surfaceAttributes(mesh)
    return { mesh, readings }
  }
  return { dial: mount(assets.dial, 5), cradle: mount(assets.cradle, 1) }
}
