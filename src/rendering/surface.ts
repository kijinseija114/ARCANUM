import * as T from 'three'
import type { BasinFrame, SceneBody } from '../contracts/world'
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

// A rolling log can cross the waterline at any angle. Look up the current
// column, not the previous pose or the original position of the stack.
export function wetLine(b:SceneBody,basins?:readonly BasinFrame[]) {
  if(b.riverContact)return b.riverContact.level
  if(!basins || !((b.airFraction??1)<1 || b.displacedM3))return
  for(const basin of basins){
    const {center,nx,nz,dx}=basin
    const x=Math.floor((b.position.x-center.x)/dx+nx*.5)
    const z=Math.floor((b.position.z-center.z)/dx+nz*.5)
    if(x<0||x>=nx||z<0||z>=nz)continue
    const c=basin.cells[z*nx+x]
    if(c?.kg && b.position.y>=(c.bedY??center.y))return c.level
  }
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

  #if defined(VILLAGE_CARGO) || defined(LOG_PIECE)
  // Match the cut ends in woodLoad and in each of its eight pieces.
  float logRadius(vec3 p) {
    #ifdef LOG_PIECE
    return length(fract(p.xy)-.5)*.475;
    #else
    vec2 pitch=vec2(.476,.474);
    return length(mod(p.xy,pitch)-pitch*.5);
    #endif
  }
  #endif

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
      if(kind==1.){
        vec3 coal=vec3(.028,.019,.023)+.022*grain;
        #if defined(VILLAGE_CARGO) || defined(LOG_PIECE)
        // Soot changes the wood's colour, not its silhouette, bindings
        // or the light falling on each cut. Leave ash on the exposed ends.
        if(vDetails.w>.5){
          float light=max(0.,dot(base,vec3(.30,.60,.10)));
          float r=logRadius(p);
          float end=smoothstep(.80,.855,abs(p.z))*(1.-smoothstep(.173,.208,r));
          float ash=end*(.45+.55*smoothstep(.02,.35,light))*(.83+.17*cos(r*61.));
          coal=vec3(.86,.82,.81)*(.009+.071*sqrt(light)+.082*ash);
          coal*=1.-.61*seams;
        }
        #endif
        base=mix(base,coal,burn);
      }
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
  const temperature = { value: 20 }
  const water = {value:-200}
  material.onBeforeCompile = shader => {
    Object.assign(shader.uniforms, { cargoState: state, cargoDetails: details, simSeconds: seconds, cargoCelsius:temperature, cargoLine:water })
    shader.vertexShader = `uniform vec4 cargoState;
      uniform vec4 cargoDetails;
      varying vec4 vSurface;
      varying vec4 vDetails;
      varying vec3 cargoLocal;
      varying float cargoHeight;
    ` + shader.vertexShader.replace('#include <begin_vertex>', `#include <begin_vertex>
      vSurface=cargoState;
      vDetails=cargoDetails;
      cargoLocal=position*2.;
      cargoHeight=(modelMatrix*vec4(transformed,1.)).y;`)
    shader.fragmentShader = '#define VILLAGE_CARGO\n' + surfaceFragment + '\nvarying vec3 cargoLocal;\nvarying float cargoHeight;\nuniform float cargoLine, cargoCelsius;\n'
      + shader.fragmentShader.replace('#include <opaque_fragment>', `
        outgoingLight=surfaceColor(outgoingLight,cargoLocal);
        // Dry timber turns honey-coloured, then darkens along the grain.
        // This reversible temperature tint is independent of lost fuel.
        if(vDetails.x==1. && vDetails.y<.5 && cargoCelsius>24.){
          vec3 p=cargoLocal;
          float warm=smoothstep(24.,62.,cargoCelsius);
          float hot=smoothstep(58.,300.,cargoCelsius);
          float heat=.38*warm+.62*hot;
          float grain=sin(p.y*33.+.72*sin(p.z*5.+p.x*6.));
          if(vDetails.w>.5){
            // End grain follows the 4 x 4 stack in woodLoad, even when rolled.
            float radius=logRadius(p);
            grain=mix(sin(radius*73.),cos(radius*56.),smoothstep(.78,.83,abs(p.z)));
          }
          float veins=smoothstep(.14,.94,grain);
          outgoingLight*=mix(vec3(1.),vec3(.41,.10,.06),hot);
          outgoingLight+=vec3(.83,.16,.009)*heat*(.56+veins*.74)*(1.-vSurface.w);
        }
        if(vDetails.x==2. && cargoCelsius>95.){
          // Heat retreats into the fissures before the last red tint fades.
          float warmth=smoothstep(95.,580.,cargoCelsius);
          // A small drop at the incandescent end narrows the glowing
          // veins first. The dimmer red rock remains a visible heat source.
          float core=smoothstep(485.,589.,cargoCelsius);
          float vein=abs(sin(dot(cargoLocal,vec3(3.9,7.,5.3))+1.52*sin(5.1*cargoLocal.x+3.3*cargoLocal.z)));
          float edge=1.-smoothstep(.028,.088+.206*core*core,vein);
          outgoingLight=mix(outgoingLight,outgoingLight*vec3(1.2,.41,.28)+vec3(.12,.016,.002),warmth);
          outgoingLight+=vec3(.68,.16,.013)*core*core*core;
          outgoingLight+=vec3(1.82,.64,.052)*smoothstep(190.,570.,cargoCelsius)*(.22+.78*core)*edge;
        }
        if((vDetails.x==1. || vDetails.x==2. || vDetails.x==5.) && cargoCelsius<12.){
          float cold=smoothstep(-12.,10.,-cargoCelsius);
          float frost=sin(dot(cargoLocal,vec3(23.,14.,17.))+sin(cargoLocal.y*22.));
          outgoingLight=mix(outgoingLight,vec3(.36,.83,1.12),cold*(.28+.42*smoothstep(.32,.88,frost)));
        }
        if(cargoLine> -150.){
          float d=cargoHeight-cargoLine;
          float grain=.008*sin(dot(cargoLocal,vec3(38.,7.,25.)));
          float wet=1.-smoothstep(.005,.065,d+grain);
          vec3 stain=diffuseColor.rgb*vec3(.19,.39,.54)+vec3(.016,.048,.068);
          outgoingLight=mix(outgoingLight,stain,wet);
          outgoingLight+=vec3(.28,.81,.93)*(1.-smoothstep(.001,.018,abs(d-.012+grain*.37)));
        }
        #include <opaque_fragment>`)
  }
  return (body: SceneBody, tick: number, basins?:readonly BasinFrame[]) => {
    surfaceState(body, state.value)
    temperature.value=body.temperatureC??20
    water.value=wetLine(body,basins)??-200
    details.value.set(materialCode(body), body.burning ? 1 : 0, body.handle.id % 73, body.packing==='logs' ? 1 : 0)
    seconds.value = tick * STEP
  }
}
