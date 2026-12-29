import * as T from 'three'
import { RoundedBoxGeometry } from 'three/addons/geometries/RoundedBoxGeometry.js'
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js'
import type { SceneBody } from '../../contracts'
import { batch, commit, STEP, TAU } from '../../rendering/shared'
import { halfHeight, surfaceAttributes, surfaceFragment, surfaceVertex, writeSurface } from '../../rendering/surface'
import { linear, type Lighting } from './lighting'
import type { BodyTrace } from './trails'

// Octagonal girdle and split crown facets. The proportions of the full
// crystal follow the convex hull used by the physics world.
function crystal() {
  const xyz: number[] = [], bary: number[] = []
  function ring(i: number, h: number, r = 1) {
    return [Math.cos(i * TAU / 8) * r, h, Math.sin(i * TAU / 8) * r]
  }
  function face(a: number[], b: number[], c: number[]) {
    xyz.push(...a, ...b, ...c)
    bary.push(1, 0, 0, 0, 1, 0, 0, 0, 1)
  }
  for (let i = 0; i < 8; i++) {
    const a = ring(i, -.46), b = ring(i + 1, -.46)
    const c = ring(i, .46), d = ring(i + 1, .46)
    const e = ring(i + .34, .97, .66), f = ring(i + 1.34, .97, .66)
    face([0, -1.677, 0], a, b)
    face(a, c, b)
    face(b, c, d)
    face(c, e, d)
    face(d, e, f)
    face(e, [0, 1.677, 0], f)
  }
  const geometry = new T.BufferGeometry()
  geometry.setAttribute('position', new T.Float32BufferAttribute(xyz, 3))
  geometry.setAttribute('bary', new T.Float32BufferAttribute(bary, 3))
  geometry.computeVertexNormals()
  return geometry
}

// A 4 x 4 load splits in half along all three axes. Four half-length
// billets fit each fragment's original collision box. Batch all pieces.
function splitLogs(){
  const parts=Array.from({length:4},(_,i)=>{
    const r=[.45,.417,.452,.46][i]
    return new T.CylinderGeometry(r,r*.97,[1.85,1.96,1.89,1.82][i],8,1,false,Math.PI/8)
      .rotateX(Math.PI/2).translate((i & 1) ? .5 : -.5, (i & 2) ? .5 : -.5, 0)
  })
  const g=mergeGeometries(parts)
  for(const p of parts)p.dispose()
  return g
}

const vertexShader = /* glsl */`
  ${surfaceVertex}
  varying vec3 p, n, tint, eye;
  #ifdef GEM
    attribute vec3 bary;
    varying vec3 edge;
  #endif
  void main(){
    readSurface();
    p=position;
    tint=instanceColor;
    vec4 world=instanceMatrix*vec4(position,1.);
    mat3 m=mat3(instanceMatrix);
    vec3 sq=vec3(dot(m[0],m[0]),dot(m[1],m[1]),dot(m[2],m[2]));
    n=normalize(m*(normal/sq));
    eye=cameraPosition-world.xyz;
    #ifdef GEM
      edge=bary;
    #endif
    gl_Position=projectionMatrix*viewMatrix*world;
  }`

const fragmentShader = /* glsl */`
  ${surfaceFragment}
  uniform float clock;
  varying vec3 p, n, tint, eye;
  #ifdef GEM
    varying vec3 edge;
  #endif
  void main(){
    vec3 v=normalize(eye), N=normalize(n), r=reflect(-v,N);
    float f=clamp(dot(v,N),0.,1.);
    vec3 key=normalize(vec3(-.45,.81,.38));
    float sun=max(0.,dot(key,r));
    float rim=pow(1.-f,2.);
    vec3 rgb;
    #ifdef ORB
      float heart=pow(f,5.8);
      float belt=sin(p.y*7.4+p.x*3.+clock*4.+r.y*1.8);
      float arc=smoothstep(.88,.97,belt);
      rgb=tint*(.58+arc*.41+rim*.62)+vec3(.08,.09,.15)*arc;
      rgb+=vec3(.78,.89,1.)*heart+vec3(.35)*rim;
      rgb+=vec3(1.,.9,.7)*pow(sun,17.);
    #elif defined(GEM)
      vec3 width=edge/max(fwidth(edge),vec3(.00001));
      float seam=1.-smoothstep(.01,.6,min(width.x,min(width.y,width.z)));
      vec3 ray=refract(-v,N,.59);
      vec3 inside=p+ray*.58;
      float cut=sin(inside.y*6.1+ray.z*5.+N.x*2.2+inside.x*4.6);
      float gleam=smoothstep(.83,.98,sin(inside.y*5.3+inside.x*4.3+clock*1.33));
      float light=dot(N,key)*.5+.5;
      float frost=smoothstep(.08,.92,cut);
      vec3 deep=vec3(.018,.009,.086)+tint*tint*vec3(.24,.08,.19);
      vec3 top=mix(tint,tint.gbr,.036);
      float prism=clamp(light*.67+frost*.35+rim*.14,0.,1.);
      rgb=mix(deep,top,prism*prism);
      float reflected=smoothstep(.31,.78,r.y);
      rgb+=top*(.29*gleam+rim*.24)+vec3(.21,.14,.48)*frost*reflected;
      rgb+=(top*.54+.28)*(seam*(.19+.53*light)+pow(sun,12.));
      float core=exp(-dot(inside,inside)*4.);
      rgb+=core*(tint*.71+vec3(.41,.45,.5));
    #elif defined(LOG_PIECE)
      float light=.35+.65*max(0.,dot(N,key));
      float rings=sin(logRadius(p)*67.);
      rgb=mix(vec3(.22,.077,.048),vec3(.84,.48,.19)*(.84+.16*rings),smoothstep(.82,.91,abs(p.z)))*light;
    #else
      float light=dot(N,key)*.5+.5;
      float shade=.24+.35*step(.54,light)+.38*step(.79,light);
      rgb=tint*shade+vec3(.12,.2,.37)*(rim+.16);
      rgb+=vec3(.76,.71,.66)*pow(sun,24.)*.44;
      #ifdef BOX
        vec3 a=abs(p);
        float d=a.x+a.y+a.z-max(max(a.x,a.y),a.z);
        float frame=d-min(a.x,min(a.y,a.z));
        float inlay=1.-smoothstep(.02,.046,abs(frame-.78));
        inlay+=1.-smoothstep(.02,.05,abs(d-.58));
        inlay+=1.-smoothstep(.28,.33,d);
        if(vDetails.w<.5 && vDetails.x<2.5)
          rgb=rgb*.68+vec3(1.,.62,.24)*inlay*(.45+light*.48);
      #else
        float band=sin(p.y*5.+p.x*3.2+sin(p.z*4.2+p.y)*.89);
        rgb*=.61+.12*band;
        rgb+=tint*(1.-smoothstep(.06,.19,abs(band-.34)))*.36;
      #endif
    #endif
    #ifndef ORB
      rgb=surfaceColor(rgb,p);
    #endif
    #ifdef GEM
      gl_FragColor=vec4(rgb,.79+.16*rim+.05*seam);
    #else
      gl_FragColor=vec4(rgb,1.);
    #endif
    #include <colorspace_fragment>
  }`

export function createBodies(scene: T.Scene, low: boolean, lighting: Lighting) {
  const uniforms = { clock: { value: 0 }, simSeconds: { value: 0 } }
  function make(geometry: T.BufferGeometry, kind: string) {
    return batch(scene, geometry, new T.ShaderMaterial({
      uniforms, vertexShader, fragmentShader, defines: { [kind]: true },
    }))
  }
  const gem = make(crystal(), 'GEM')
  gem.material.transparent = true
  gem.renderOrder = 10
  const meshes = {
    Light: make(new T.SphereGeometry(1, low ? 12 : 20, low ? 8 : 13), 'ORB'),
    Cube: make(new RoundedBoxGeometry(2, 2, 2, 1, .105), 'BOX'),
    LogPiece: make(splitLogs(), 'LOG_PIECE'),
    Stone: make(new T.IcosahedronGeometry(1, 1), 'STONE'),
    Crystal: gem, Shard: gem,
  }
  const all = [gem, meshes.Light, meshes.Cube, meshes.Stone, meshes.LogPiece]
  for (const mesh of [gem, meshes.Cube, meshes.Stone, meshes.LogPiece]) surfaceAttributes(mesh)
  const fragmentTint = new T.Color()
  const matrix = new T.Matrix4(), scale = new T.Vector3(), pos = new T.Vector3()
  const rotation = new T.Quaternion()
  function reset() {
    for (const mesh of all) { mesh.count = 0; mesh.visible = false }
  }
  reset()
  return {
    reset,
    upload(traces: ReadonlyMap<number, BodyTrace>, tick: number, time: number, debris: readonly SceneBody[]) {
      uniforms.clock.value = time
      uniforms.simSeconds.value = tick * STEP
      reset()
      const count = traces.size
      const density = Math.min(1.22, Math.sqrt(42 / Math.max(1, count)))
      function draw(body: SceneBody, birth: number, tint: T.Color) {
        const { position, shape, rotation: q, size, handle } = body
        const plasma = shape === 'Plasma'
        const orb = shape === 'Light' || plasma, shard = shape === 'Shard'
        const mesh = orb ? meshes.Light : shard || shape === 'Crystal' ? gem
          : shape === 'Stone' ? meshes.Stone
          : body.fragment && body.packing==='logs' ? meshes.LogPiece : meshes.Cube
        if (mesh.count >= mesh.instanceMatrix.count) return
        const k = 1 - Math.pow(Math.max(0, 1 - (tick - birth + 1) / 8), 3)
        const growth = shape === 'Light' || shard ? .38 + .62 * k : 1
        const radius = size * growth
        if (shard) scale.set(.72, 1 / 1.677, .72).multiplyScalar(radius)
        else scale.set(radius, halfHeight(body) * growth, radius)
        matrix.compose(pos.copy(position), rotation.copy(q), scale)
        if (!orb) writeSurface(mesh, body)
        mesh.setMatrixAt(mesh.count, matrix)
        mesh.setColorAt(mesh.count++, tint)
        const h = Math.max(0, position.y - halfHeight(body))
        if (!orb && h < 3.5)
          lighting.pool(position, tint, radius * (2.4 + h * .8), -.78 / (1 + 2 * h))
        if (orb || mesh === gem) {
          const phase = 4.71 * time + handle.id * 7.33
          const r = plasma ? .26 + Math.min(1.2, Math.sqrt(body.thermalJ ?? 0) * .025)
            : radius * (orb ? 7.45 : shard ? 4.48 : 3.52)
          const gain = (orb ? 1 : .63) * density * (.94 + .14 * Math.sin(phase))
          lighting.flare(position, tint, r, gain, .25 * Math.sin(phase * .53))
          if (h < 7) lighting.pool(position, tint, r + .32 * h, gain * .35 / (1 + h * .84))
          if (mesh === gem) {
            pos.set(0, scale.y * 1.67, 0).applyQuaternion(rotation).add(position)
            lighting.flare(pos, tint, r * .46, gain * (.78 + .42 * Math.cos(phase)), .3)
          }
        }
      }
      for (const { body, birth, tint } of traces.values()) draw(body, birth, tint)
      for (const b of debris) draw(b, tick, linear(b.color, fragmentTint))
      for (const mesh of all) commit(mesh)
    },
    dispose() {
      for (const mesh of all) {
        mesh.removeFromParent()
        mesh.geometry.dispose()
        mesh.material.dispose()
        mesh.dispose()
      }
    },
  }
}
