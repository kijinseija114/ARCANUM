import * as T from 'three'
import type { AirFrame, WorldFrame } from '../contracts/world'
import { batch, commit, reducedMotion, type Batch } from './shared'

// Each cube is the actual gas volume, including a sloping view of a rotated
// room. Integrate extinction along the ray segment inside it so vapour
// cannot protrude through a closed window or a solid wall.
const fogVertex = /* glsl */`
  varying vec3 ray0, ray1, P, flow;
  varying vec4 gas;
  void main(){
    P=(instanceMatrix*vec4(position,1.)).xyz;
    mat3 basis=mat3(instanceMatrix);
    vec3 size=vec3(length(basis[0]),length(basis[1]),length(basis[2]));
    vec3 origin=cameraPosition-instanceMatrix[3].xyz;
    ray0=(origin*basis)/(size*size);
    ray1=position;
    flow=instanceColor;
    gas=vec4(instanceMatrix[0].w,instanceMatrix[1].w,instanceMatrix[2].w,instanceMatrix[3].w-1.);
    gl_Position=projectionMatrix*viewMatrix*vec4(P,1.);
  }
`
const fogFragment = /* glsl */`
  uniform float seconds;
  varying vec3 ray0, ray1, P, flow;
  varying vec4 gas;
  void main(){
    bool inside=all(lessThan(abs(ray0),vec3(1.)));
    if(inside==gl_FrontFacing) discard;
    vec3 d=ray1-ray0;
    vec3 farPlane=(sign(d)-ray0)/(d+vec3(1e-8));
    farPlane=mix(farPlane,vec3(1e6),lessThan(abs(d),vec3(1e-6)));
    float end=min(farPlane.x,min(farPlane.y,farPlane.z));
    float start=inside?0.:1.;
    float lengthM=max(0.,end-start)*length(P-cameraPosition);
    vec3 q=mix(cameraPosition,P,.5*(end+start))-.08*seconds*clamp(flow,vec3(-1.),vec3(1.));
    q.y-=seconds*.064;
    float a=sin(q.x*7.+q.y*6.+sin(q.z*5.));
    float b=sin(16.*q.y+13.*q.z+2.*a+sin(10.*q.x));
    float f=.8+.28*a+.17*b+.08*sin(q.x*34.+18.*q.z+b);
    float opacity=1.-exp(-gas.x*lengthM*f);
    vec3 color=mix(vec3(.58,.79,.96),vec3(1.,.93,.84),gas.y)*(.86+.12*f);
    color=mix(color,vec3(.064,.041,.032)*(.6+f),gas.z);
    color=mix(color,vec3(1.,.16+.22*f,.024)*(1.1+f),gas.w);
    #ifdef WORKSHOP
      color=sqrt(color);
    #endif
    gl_FragColor=vec4(color,opacity);
    #include <colorspace_fragment>
  }
`

// The solver supplies two speeds: slow bulk transport through cells, and
// much faster local jets at opening faces. Draw both in one pass.
const windVertex = /* glsl */`
  varying vec2 q;
  varying vec3 trail;
  uniform float seconds;
  void main(){
    vec3 origin=instanceMatrix[3].xyz;
    float seed=instanceMatrix[0].w;
    float mist=instanceMatrix[1].w;
    float extent=instanceMatrix[1].y;
    float strength=instanceMatrix[2].z;
    float speed=max(.001,length(instanceColor));
    vec3 dir=instanceColor/speed;
    float phase=fract(seed+seconds*min(3.4,speed/extent));
    vec3 path=origin+extent*dir*(phase-.5);
    vec3 v=normalize(cameraPosition-path);
    vec3 side=cross(dir,v);
    if(length(side)<.03) side=vec3(1.,0.,0.);
    else side=normalize(side);
    vec3 up=normalize(cross(v,side));
    float width=instanceMatrix[0].x;
    q=position.xy;
    if(mist>.5) {
      path+=width*(1.+phase)*(side*q.x+up*q.y);
      path.y+=.11*phase*phase;
    }else{
      path+=width*side*q.x+mix(dir,up,.056)*q.y*extent*.18;
    }
    trail=vec3(strength*sin(phase*3.14159),mist,seed+phase);
    gl_Position=projectionMatrix*viewMatrix*vec4(path,1.);
  }
`
const windFragment = /* glsl */`
  varying vec2 q;
  varying vec3 trail;
  void main(){
    float a=trail.x;
    if(trail.y>.5){
      float f=sin(q.x*7.+trail.z+sin(q.y*8.));
      a*=max(0.,1.-dot(q,q))*(.67+.23*f+.09*sin(17.*q.y+3.*f));
    }else{
      float k=1.-smoothstep(.07,.92,abs(q.x));
      a*=k*(1.-smoothstep(.47,1.,abs(q.y)))*(.57+.41*q.y);
    }
    vec3 color=mix(vec3(.73,.93,1.),vec3(.11,.072,.058),clamp(trail.y-1.,0.,1.));
    #ifdef WORKSHOP
      color=sqrt(color);
    #endif
    gl_FragColor=vec4(color,a);
    #include <colorspace_fragment>
  }
`

const fogCap = 256, trailCap = 512
const gasVolume=(a:AirFrame)=>Math.max(.00001,a.volumeM3??8*a.half.x*a.half.y*a.half.z)
const concentration = (a: AirFrame) => a.steamKg / gasVolume(a)

export function createAir(scene: T.Scene, workshop: boolean, seconds: T.IUniform<number>) {
  let fog: Batch | undefined, trails: Batch | undefined
  const m = new T.Matrix4(), color = new T.Color(), dir = new T.Vector3(), pos = new T.Vector3()
  const normal = new T.Vector3(), tangent = new T.Vector3(), bitangent = new T.Vector3()
  const uniforms = { seconds }, defines = workshop ? { WORKSHOP: 1 } : {}
  function make(volume: boolean) {
    const material = new T.ShaderMaterial({
      vertexShader: volume ? fogVertex : windVertex, fragmentShader: volume ? fogFragment : windFragment,
      transparent: true, side: T.DoubleSide, depthWrite: false, forceSinglePass: true, uniforms, defines,
    })
    const mesh = batch(scene, volume ? new T.BoxGeometry(2, 2, 2) : new T.PlaneGeometry(2, 2),
      material, volume ? fogCap : trailCap, volume ? 9 : 10)
    mesh.name = volume ? 'Room vapour' : 'Air currents'
    return mesh
  }
  function streak(width: number, length: number, alpha: number, seed: number, mist = 0) {
    trails ??= make(false)
    if (trails.count >= trailCap) return
    m.makeScale(width, length, alpha).setPosition(pos)
    m.elements[3] = seed
    m.elements[7] = mist
    trails.setMatrixAt(trails.count, m)
    trails.setColorAt(trails.count++, color.setRGB(dir.x, dir.y, dir.z))
  }
  function reset() {
    if (fog) { fog.count = 0; fog.visible = false }
    if (trails) { trails.count = 0; trails.visible = false }
  }
  function upload(air: readonly AirFrame[], jets: WorldFrame['jets']) {
    reset()
    let wet = 0, moving = 0
    for (const cell of air) {
      if (cell.steamKg > 0 || cell.smokeKg || cell.gasBurnJ) wet++
      if (dir.copy(cell.velocity).lengthSq() > .01) moving++
    }
    let f = 0, w = 0
    for (let i = 0; i < air.length; i++) {
      const a = air[i], h = a.half
      const speed = dir.copy(a.velocity).length()
      if ((a.steamKg > 0 || a.smokeKg || a.gasBurnJ) && f++ % Math.ceil(wet / fogCap) === 0) {
        fog ??= make(true)
        m.makeRotationY(a.yaw ?? 0).scale(pos.copy(h)).setPosition(pos.copy(a.center))
        const volume=gasVolume(a)
        const soot=(a.smokeKg??0)*3950/volume
        const glow = Math.min(1, (a.gasBurnJ ?? 0) / (volume * 7500))
        const density = concentration(a) * 67 + soot
        m.elements[3] = Math.min(4.2, density + glow*3)
        m.elements[7] = T.MathUtils.smoothstep(a.temperatureC, 25, 100)
        m.elements[11] = soot / Math.max(1e-9,density)
        m.elements[15] = 1 + glow
        fog.setMatrixAt(fog.count, m)
        fog.setColorAt(fog.count++, color.setRGB(dir.x, dir.y, dir.z))
      }
      if (speed <= .1 || w++ % Math.ceil(moving / 96) || reducedMotion?.matches) continue
      pos.copy(a.center)
      const extent = Math.min(h.x,h.y,h.z)
      streak(.012, extent * 1.37, Math.min(.38, speed * .27), i * .618)
    }
    if (!reducedMotion?.matches) for (const jet of jets ?? []) {
      if (Math.abs(jet.speed) < .02) continue
      if (trails && trails.count >= trailCap) break
      let nearby: AirFrame | undefined, best = Infinity
      if (wet && jet.speed > 0) for (const cell of air) {
        const d = pos.copy(cell.center).distanceToSquared(jet.center)
        if (d < best) { best = d; nearby = cell }
      }
      const soot=nearby?(nearby.smokeKg??0)*5150/gasVolume(nearby):0
      const total = (nearby ? concentration(nearby) * 185 : 0) + soot
      const density = Math.min(1,total)
      const gain = Math.min(1, Math.sqrt(Math.abs(jet.speed) * .28))
      const extent = .23 + gain * 1.51
      normal.copy(jet.normal)
      tangent.set(0, 1, 0)
      if (Math.abs(normal.y) > .9) tangent.set(1, 0, 0)
      tangent.cross(normal).normalize()
      bitangent.crossVectors(normal, tangent)
      dir.copy(normal).multiplyScalar(jet.speed)
      for (let i = 0; i < (density > .001 ? 13 : 6); i++) {
        const angle = i * 2.4, radius = jet.radius * Math.sqrt(i % 7) * .234
        pos.copy(jet.center).addScaledVector(tangent,Math.cos(angle)*radius)
          .addScaledVector(bitangent,Math.sin(angle)*radius)
          .addScaledVector(normal, .34 * extent)
        const mist = i >= 6
        streak(mist ? .34*jet.radius : .019, extent, mist ? .59*density*gain : .83*gain, i*.618, mist ? 1+soot/total : 0)
      }
    }
    if (fog) commit(fog)
    if (trails) commit(trails)
  }
  return { upload, reset, dispose() {
    for (const mesh of [fog, trails]) if (mesh) {
      mesh.removeFromParent()
      mesh.geometry.dispose()
      mesh.material.dispose()
      mesh.dispose()
    }
    fog = trails = undefined
  } }
}
