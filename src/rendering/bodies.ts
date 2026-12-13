import * as T from 'three'
import { RoundedBoxGeometry } from 'three/addons/geometries/RoundedBoxGeometry.js'
import type { SceneBody } from '../contracts/world'
import type { EntityHandle } from '../contracts/values'
import { sameEntity } from '../contracts/values'
import { additive, addLight, batch, commit, directLights, MAX_BODIES, stamp, TAU, type Uniforms } from './shared'

function crystalCut() {
  const positions: number[] = [], bary: number[] = []
  function ring(i: number, h: number, r: number, offset: number) {
    const a = TAU * (i + offset) / 6
    return [Math.sin(a) * r, h, Math.cos(a) * r]
  }
  function triangle(a: number[], b: number[], c: number[]) {
    positions.push(...a, ...b, ...c)
    bary.push(1, 0, 0, 0, 1, 0, 0, 0, 1)
  }
  for (let i = 0; i < 6; i++) {
    const a = ring(i, -.78, .86, .04), b = ring(i + 1, -.78, .86, .04)
    const c = ring(i, .61, 1, .29), d = ring(i + 1, .61, 1, .29)
    const e = ring(i, 1.15, .598, .041), f = ring(i + 1, 1.15, .598, .041)
    triangle([0, -1.678, 0], b, a)
    triangle(a, b, c)
    triangle(b, d, c)
    triangle(c, d, f)
    triangle(c, f, e)
    triangle(e, f, [0, 1.678, 0])
  }
  const geometry = new T.BufferGeometry()
  geometry.setAttribute('position', new T.Float32BufferAttribute(positions, 3))
  geometry.setAttribute('bary', new T.Float32BufferAttribute(bary, 3))
  geometry.computeVertexNormals()
  return geometry
}

const bodyVS =/* glsl */`
  varying vec3 vC, vP, vN, vLocal, vNorm;
  #ifdef FACET
    attribute vec3 bary;
    varying vec3 vBary;
  #endif
  void main(){
    #ifdef FACET
      vBary=bary;
    #endif
    vec4 world=instanceMatrix*vec4(position,1.);
    vP=world.xyz;
    vN=normalize(mat3(instanceMatrix)*normal);
    vLocal=position;
    vNorm=normal;
    vC=instanceColor;
    gl_Position=projectionMatrix*viewMatrix*world;
  }
`

const gemFS =/* glsl */`
  uniform sampler2D uNoise;
  uniform float uTime, uCast;
  varying vec3 vC, vP, vN, vLocal, vBary;
  void main(){
    vec3 V=normalize(cameraPosition-vP);
    vec3 N=normalize(vN);
    vec3 R=reflect(-V,N);
    vec3 T=refract(-V,N,.595);
    vec3 p=vLocal+T*.54;
    vec3 b=vBary/max(fwidth(vBary),vec3(.00001));
    float edge=1.-smoothstep(.0,.95,min(b.x,min(b.y,b.z)));
    float fresnel=pow(1.-max(0.,dot(V,N)),2.);
    float fracture=texture2D(uNoise,p.xy*.68+T.zy*.31).r;
    float plane=abs(fract(sin(dot(N,vec3(31.67,19.34,23.9)))*83.17));
    float light=.12+plane*.95+.38*sin(3.4*p.y+R.x*3.5);
    vec2 center=(vLocal.xy+vec2(.04,.05))*vec2(1.94,.96);
    float core=exp(-dot(center,center)*2.65);
    float flare=pow(max(0.,dot(R,normalize(vec3(-.46,.73,.21)))),18.);
    float cut=fract(p.y*.68+p.x*1.22+T.y +fracture*.14);
    float glint=smoothstep(.93,1.,cut)*pow(plane,.66);
    vec3 deep=vec3(.035,.015,.266)*vC.b;
    vec3 cool=vC*vec3(.75,.77,1.);
    vec3 col=mix(deep,cool,clamp(light*.81+fracture-.55,0.,1.));
    col+=vec3(.21,.036,.34)*vC.b*(1.-smoothstep(-1.5,-.3,p.y));
    col+=vC*(core*.85+fresnel*.32+glint*.48);
    col+=vec3(plane*.083+flare*.89)*max(light,0.);
    col+=edge*(vC*.76+.23)+core*core*.68;
    col+=vC*.21*(.5+.5*sin(p.y*7.+uTime*2.8+R.x*4.))*(.21+uCast);
    gl_FragColor=vec4(col,1.);
  }
`

const solidFS =/* glsl */`
  ${directLights}
  uniform sampler2D uNoise;
  varying vec3 vC, vP, vN, vLocal, vNorm;
  float border(float x,float w) {
    return 1.-smoothstep(w-fwidth(x)*.34,w+fwidth(x)*.78,abs(x));
  }
  void main(){
    vec3 V=normalize(cameraPosition-vP), N=normalize(vN);
    vec3 key=normalize(vec3(-.44,.92,.47));
    float lit=max(0.,dot(N,key));
    float rim=pow(1.-max(dot(N,V),0.),3.);
    float fresnel=pow(max(dot(normalize(V+key),N),0.),18.);
    vec3 map=texture2D(uNoise,vLocal.xy*.57+vLocal.zy*.72).rgb;
    vec3 col=vC*(.095+lit*.36+map.r*.102+map.b*.065);
    col+=vec3(.068,.21,.35)*rim+vec3(.63,.75,.96)*fresnel*.23;
    col+=vec3(.073,.23,.337)*max(dot(N,normalize(vec3(.17,.52,-.91))),0.);
    #ifdef BOX
      vec3 axis=abs(vNorm);
      vec2 face=axis.x>.62?vLocal.zy:(axis.z>.62?vLocal.xy:vLocal.xz);
      vec2 q=abs(face);
      float box=max(q.x,q.y);
      float diamond=q.x+q.y;
      float accent=smoothstep(.67,.89,max(vC.r,vC.b));
      float filigree=border(box-.752,.025)+border(diamond-.51,.042)
          +border(diamond-.372,.019)+1.-smoothstep(.205,.24,diamond);
      float corners=step(1.28,diamond)*border(box-.65,.061);
      vec3 trim=mix(vec3(.79,.58,.306),vC,accent*.85);
      col*=.58+smoothstep(.77,.89,box)*.39;
      col+=trim*(.22+lit*.34+fresnel*.42)*border(box-.886,.044);
      col+=(filigree+corners)*trim*(.38+accent*.62);
    #else
      col*=.69+map.r*.62;
      col+=vec3(.106,.139,.19)*(1.-smoothstep(.0,.044,abs(map.r-.48)));
    #endif
    col+=illumination(vP,N,V);
    gl_FragColor=vec4(col,1.);
  }
`

export const billVS =/* glsl */`
  varying vec2 vUV;
  varying vec3 vC;
  void main(){
    vec4 center=viewMatrix*vec4(instanceMatrix[3].xyz,1.);
    center.xy+=position.xy*vec2(instanceMatrix[0][0],instanceMatrix[1][1]);
    center.z+=instanceMatrix[2][2];
    vC=instanceColor;
    vUV=position.xy;
    gl_Position=projectionMatrix*center;
  }
`

export const auraFS =/* glsl */`
  varying vec2 vUV;
  varying vec3 vC;
  void main(){
    float r=dot(vUV,vUV);
    float haze=exp(-r*5.4)*.238+exp(-r*31.)*.29+exp(-r*158.)*.9;
    vec2 uv=abs(vUV);
    float star=exp(-uv.y*117.-uv.x*3.7)+exp(-uv.x*142.-uv.y*6.5);
    gl_FragColor=vec4(vC*vC*(haze+.49*star)*(1.-smoothstep(.56,1.,r)),1.);
  }
`

const poolVS =/* glsl */`
  varying vec2 vUV;
  varying vec3 vC;
  varying vec2 vWorld;
  varying float vIntensity;
  void main(){
    vec3 p=instanceMatrix[3].xyz;
    vIntensity=instanceMatrix[1][1];
    vec2 dir=normalize(cameraPosition.xz-p.xz+vec2(.001));
    vec2 side=vec2(dir.y,-dir.x);
    vec2 offset=side*position.x*instanceMatrix[0][0]+dir*position.y*instanceMatrix[2][2];
    vUV=position.xy;
    vWorld=p.xz+offset;
    vC=instanceColor;
    gl_Position=projectionMatrix*viewMatrix*vec4(vWorld.x,.009,vWorld.y,1.);
  }
`
const poolFS =/* glsl */`
  uniform sampler2D uNoise;
  varying vec2 vUV;
  varying vec2 vWorld;
  varying float vIntensity;
  varying vec3 vC;
  void main(){
    if(dot(vWorld,vWorld)>196.) discard;
    float r=dot(vUV,vUV);
    #ifdef SHADOW
      gl_FragColor=vec4(.009,.014,.025,exp(-r*4.91)*vIntensity);
    #else
      vec3 grain=texture2D(uNoise,vWorld*.49).rgb;
      float narrow=abs(vUV.x+grain.r*.193-.09);
      float pool=exp(-r*4.84)*.57+exp(-r*11.-narrow*7.18)*.64;
      pool*=.52+grain.g*.58+grain.b*.32;
      gl_FragColor=vec4(vC*vC*pool*vIntensity,1.);
    #endif
  }
`

export function createBodies(scene: T.Scene, common: Uniforms) {
  const crystal = batch(scene, crystalCut(), new T.ShaderMaterial({
    uniforms: common, defines: { FACET: 1 }, vertexShader: bodyVS, fragmentShader: gemFS,
  }))
  const cube = batch(scene, new RoundedBoxGeometry(2, 2, 2, 1, .145), new T.ShaderMaterial({
    uniforms: common, defines: { BOX: 1 }, vertexShader: bodyVS, fragmentShader: solidFS,
  }))
  const rockGeo = new T.DodecahedronGeometry(1, 1)
  const pos = rockGeo.getAttribute('position')
  for (let i = 0; i < pos.count; i++) {
    const x = pos.getX(i), y = pos.getY(i), z = pos.getZ(i)
    const v = .977 + .057 * Math.sin(x * 8.19 + y * 11.89 + z * .74)
    pos.setXYZ(i, x * v, y * v, z * v)
  }
  rockGeo.computeVertexNormals()
  const stone = batch(scene, rockGeo, new T.ShaderMaterial({
    uniforms: common, vertexShader: bodyVS, fragmentShader: solidFS,
  }))
  const light = batch(scene, new T.SphereGeometry(1, 16, 12), new T.ShaderMaterial({
    uniforms: common, vertexShader: bodyVS, fragmentShader: `
      varying vec3 vP,vN,vC;
      void main(){
        vec3 V=normalize(cameraPosition-vP);
        float f=max(0.,dot(normalize(vN),V));
        gl_FragColor=vec4(mix(vC*vC,vec3(1.15),f*f*f*.91)+vC*.28,1.);
      }`,
  }))
  const quad = new T.PlaneGeometry(2, 2)
  const glow = batch(scene, quad, new T.ShaderMaterial({
    ...additive, uniforms: common, vertexShader: billVS, fragmentShader: auraFS,
  }), MAX_BODIES + 128, 6)
  const shadow = batch(scene, quad, new T.ShaderMaterial({
    transparent: true, depthWrite: false, side: T.BackSide, defines: { SHADOW: 1 },
    uniforms: common, vertexShader: poolVS, fragmentShader: poolFS,
  }), MAX_BODIES, 1)
  const pool = batch(scene, quad, new T.ShaderMaterial({
    ...additive, side: T.BackSide, uniforms: common, vertexShader: poolVS, fragmentShader: poolFS,
  }), MAX_BODIES + 128, 2)
  const selection = batch(scene, quad, new T.ShaderMaterial({
    ...additive, vertexShader: billVS, fragmentShader: `
      varying vec2 vUV;
      void main(){
        float r=length(vUV);
        float ring=1.-smoothstep(.004,.01+fwidth(r),abs(r-.82));
        float angle=atan(vUV.y,vUV.x);
        float ticks=smoothstep(.92,.97,cos(angle*4.));
        float val=ring*(.32+.68*ticks)+ticks*(1.-smoothstep(.79,.98,r))*step(.86,r);
        gl_FragColor=vec4(vec3(1.,.875,.577)*val,1.);
      }`,
  }), 1, 10)
  const all = [crystal, cube, stone, light, glow, shadow, pool, selection]
  const transform = new T.Matrix4(), rgb = new T.Color()
  const scale = new T.Vector3(), quat = new T.Quaternion(), p = new T.Vector3()
  const white = new T.Color(1, 1, 1)
  const emitters: SceneBody[] = []
  function update(list: readonly SceneBody[], chosen: EntityHandle | null) {
    common.uLightCount.value = 0
    emitters.length = 0
    for (const b of all) b.count = 0
    for (const b of list) {
      const { position, rotation, size, color, shape } = b
      const gem = shape === 'Crystal' || shape === 'Shard'
      const batch = gem ? crystal : shape === 'Light' ? light : shape === 'Cube' ? cube : stone
      if (batch.count >= MAX_BODIES) continue
      p.copy(position)
      quat.copy(rotation)
      scale.setScalar(size)
      if (shape === 'Shard') scale.set(size * .77, size * .90, size * .77)
      transform.compose(p, quat, scale)
      batch.setMatrixAt(batch.count, transform)
      batch.setColorAt(batch.count++, rgb.setRGB(color.r, color.g, color.b))
      if (chosen && sameEntity(b.handle, chosen))
        stamp(selection, p, white, Math.max(.47, size * (gem ? 2.14 : 1.98)), Math.max(.47, size * (gem ? 2.14 : 1.98)), 0)
      const h = Math.max(position.y - size, 0)
      const rad = size * (2.23 + Math.min(h, 6) * .42)
      if (h < 6) stamp(shadow, p, white, rad, (shape === 'Light' ? .29 : .924) / (1 + h), rad * 1.16)
      if (gem || shape === 'Light') {
        if (b.role === 'focus') addLight(common, p, color, 1.8)
        else emitters.push(b)
        const radius = shape === 'Light' ? size * 7.92 : size * 3.04
        stamp(glow, p, rgb, radius, radius, shape === 'Light' ? size * .61 : 0)
        if (h < 8) stamp(pool, p, rgb, radius * 1.04, (gem ? .854 : .59) / (1 + h * .54), radius * 1.84)
      } else if (b.role === 'moving' || b.role === 'fixed') {
        stamp(pool, p, rgb, 1.42, .243, 2.19)
      }
    }
    const n = Math.min(5, emitters.length)
    for (let i = 0; i < n; i++) {
      const body = emitters[Math.floor((i + .37) * emitters.length / n)]
      addLight(common, body.position, body.color, .61)
    }
  }
  return { update, glow, pool, commit() { for (const mesh of all) commit(mesh) } }
}
