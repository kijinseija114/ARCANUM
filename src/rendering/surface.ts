import * as T from 'three'
import type { SceneBody } from '../contracts/world'
import { STEP } from './shared'

// These four channels drive appearance only. Temperature comes from the
// solver: total energy alone cannot distinguish hot filings from a cold anvil.
export function surfaceState(b: SceneBody, out: T.Vector4) {
  const celsius = b.temperatureC ?? 20
  const glow = T.MathUtils.clamp((celsius - 520) / 930, 0, 1)
  const wear = 1 - (b.integrity ?? 1)
  const char = b.material === 'Wood' ? 1 - (b.fuelFraction ?? 1) : 0
  return out.set(glow, wear, b.meltFraction ?? 0, char)
}

const materials = { Wood: 1, Rock: 2, Ice: 3, Glass: 4, Metal: 5, Plasma: 0, Field: 0 }
function materialCode(b: SceneBody) {
  return b.material ? materials[b.material] : 0
}

export function halfHeight(b: SceneBody) {
  return Math.max(.0001, b.halfHeight ?? b.size)
}

export function surfaceAttributes(mesh: T.InstancedMesh) {
  const count = mesh.instanceMatrix.count
  const state = new T.InstancedBufferAttribute(new Float32Array(count * 4), 4).setUsage(T.DynamicDrawUsage)
  const details = new T.InstancedBufferAttribute(new Float32Array(count * 4), 4).setUsage(T.DynamicDrawUsage)
  mesh.geometry.setAttribute('surfaceState', state)
  mesh.geometry.setAttribute('surfaceDetails', details)
}

const scratch = new T.Vector4()
export function writeSurface(mesh: T.InstancedMesh, b: SceneBody) {
  const i = mesh.count
  const state = mesh.geometry.getAttribute('surfaceState') as T.InstancedBufferAttribute
  const details = mesh.geometry.getAttribute('surfaceDetails') as T.InstancedBufferAttribute
  surfaceState(b, scratch)
  state.setXYZW(i, scratch.x, scratch.y, scratch.z, scratch.w)
  details.setXYZW(i, materialCode(b), b.burning ? 1 : 0, b.handle.id % 73, b.fragment || b.role === 'debris' ? 1 : 0)
  if (!i) state.needsUpdate = details.needsUpdate = true
}

export const surfaceVertex = /* glsl */`
  attribute vec4 surfaceState;
  attribute vec4 surfaceDetails;
  varying vec4 vSurface;
  varying vec4 vDetails;
  void readSurface(){
    vSurface=surfaceState;
    vDetails=surfaceDetails;
  }
`

export const surfaceFragment = /* glsl */`
  varying vec4 vSurface;
  varying vec4 vDetails;
  uniform float simSeconds;

  // Keep fractures in local space so a rolling stone never swims through
  // its texture. Three skewed planes give intersecting fracture branches.
  vec3 surfaceColor(vec3 base, vec3 p) {
    float glow=vSurface.x, wear=vSurface.y, melt=vSurface.z, soot=vSurface.w;
    float kind=vDetails.x, fire=vDetails.y;
    if(kind==0.) return base;
    vec3 q=p+vDetails.z*.237;
    float grain=sin(dot(q,vec3(4.,6.,3.))+sin(q.x*8.+q.z*9.));
    bool ice=kind==3.;
    if(kind==1.){
      float line=sin((q.x+.63*q.z)*42.+grain*1.7+sin(q.y*3.));
      base*=vec3(1.12,.9,.7)*(.95+.11*line);
    }
    if(ice){
      float vein=smoothstep(.72,.99,grain);
      base=mix(base,vec3(.15,.61,.94),.48)+vec3(.27,.29,.34)*vein*(1.-melt);
    }
    if(kind==4.) base+=vec3(.022,.04,.062)*(.55+.45*grain);
    if(kind==5.) base+=vec3(.07,.085,.11)*(.5+.5*grain);
    float seams=0.;
    if(wear>.002 || soot>0. || fire>0.){
      vec3 g=q*vec3(4.7,5.1,4.3);
      g+=.32*sin(g.yzx*2.2)+.125*sin(g.zxy*5.7);
      vec3 cut=abs(sin(g+g.yzx*.46));
      float dist=min(cut.x,min(cut.y,cut.z));
      float width=.019+.107*wear;
      float cover=smoothstep(.04,.92,wear+.29*grain);
      seams=(1.-smoothstep(width*.4,width+.045,dist))*cover;
      vec3 edge=ice || kind==4. ? vec3(.65,.97,1.2) : vec3(.017,.012,.011);
      base=mix(base,edge,seams);
      float burn=smoothstep(.04,.81,soot+sin(g.x+g.z)*.15+grain*.11+.17*fire);
      if(kind==1.) base=mix(base,vec3(.028,.019,.023)+.022*grain,burn);
      base+=fire*vec3(1.26,.21,.012)*(seams+.18*burn)*(.8+.2*sin(simSeconds*6.+g.z));
    }
    if(melt>0.){
      float ripples=sin(p.x*8.+p.z*6.+simSeconds*2.+grain*1.4);
      float crest=smoothstep(.62,.98,ripples);
      vec3 liquid=ice ? vec3(.026,.27,.52) : mix(base,vec3(.085,.091,.11),.6);
      base=mix(base,liquid+.32*crest,melt);
    }
    if(glow>0.){
      vec3 heat=vec3(1.54,smoothstep(.06,.87,glow)*.81,smoothstep(.55,1.,glow)*.35);
      // Red incandescence is first visible through the broken oxide skin.
      float oxide=abs(sin(8.*q.x+5.3*q.z+8.*q.y+grain*1.6+.31*sin(q.z*41.)));
      float hot=1.-smoothstep(.04,.24,oxide);
      base=base*(1.-.74*sqrt(glow))+heat*sqrt(glow)*(.67+.16*grain+seams+.35*melt);
      base+=vec3(1.9,.48,.058)*hot*smoothstep(0.,.47,glow);
    }
    return base;
  }
`

// The village's non-instanced crates and lamps keep their built-in lighting,
// fog and shadow paths. Apply the same object-space finish before tone mapping.
export function villageSurface(material: T.MeshStandardMaterial | T.MeshBasicMaterial) {
  const state = { value: new T.Vector4() }, details = { value: new T.Vector4() }, seconds = { value: 0 }
  material.onBeforeCompile = shader => {
    Object.assign(shader.uniforms, { cargoState: state, cargoDetails: details, simSeconds: seconds })
    shader.vertexShader = `uniform vec4 cargoState;
      uniform vec4 cargoDetails;
      varying vec4 vSurface;
      varying vec4 vDetails;
      varying vec3 cargoLocal;
    ` + shader.vertexShader.replace('#include <begin_vertex>', `#include <begin_vertex>
      vSurface=cargoState;
      vDetails=cargoDetails;
      cargoLocal=position*2.;`)
    shader.fragmentShader = surfaceFragment + '\nvarying vec3 cargoLocal;\n'
      + shader.fragmentShader.replace('#include <opaque_fragment>', `
        outgoingLight=surfaceColor(outgoingLight,cargoLocal);
        #include <opaque_fragment>`)
  }
  return (body: SceneBody, tick: number) => {
    surfaceState(body, state.value)
    details.value.set(materialCode(body), body.burning ? 1 : 0, body.handle.id % 73, 0)
    seconds.value = tick * STEP
  }
}
