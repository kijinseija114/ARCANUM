import * as T from 'three'
import type { GroundOilFrame, BasinFrame, WorldFrame } from '../contracts/world'
import { batch, commit, stamp, type Batch } from './shared'

const vertex = /* glsl */`
  varying vec3 p, q, state;
  uniform vec2 breeze;
  void main(){
    q=position;
    state=instanceColor;
    #ifdef FLAME
      vec3 right=vec3(viewMatrix[0][0],viewMatrix[1][0],viewMatrix[2][0]);
      q.z=dot(instanceMatrix[3].xz,vec2(13.78,6.41));
      p=instanceMatrix[3].xyz+right*position.x*instanceMatrix[0].x;
      p.y+=(position.y+.5)*instanceMatrix[1].y;
      p.xz+=breeze*instanceMatrix[1].y*pow(position.y+.5,2.);
    #else
      p=(instanceMatrix*vec4(position,1.)).xyz;
    #endif
    gl_Position=projectionMatrix*viewMatrix*vec4(p,1.);
  }
`
const fragment = /* glsl */`
  uniform float seconds;
  varying vec3 p, q, state;
  #ifdef FLAME
    float spark(vec2 x) {
      vec3 s=fract(x.xyx*vec3(.1031,.103,.0973));
      s+=dot(s,s.yzx+33.33);
      return fract((s.x+s.y)*s.z);
    }
    float eddy(vec2 x){
      vec2 i=floor(x),f=fract(x);
      f=f*f*(3.-2.*f);
      return mix(mix(spark(i),spark(i+vec2(1.,0.)),f.x),
        mix(spark(i+vec2(0.,1.)),spark(i+1.),f.x),f.y);
    }
  #endif
  void main(){
    float phase=dot(p.xz,vec2(24.,39.));
    float u=sin(phase+1.42*seconds);
    float w=sin(dot(p.xz,vec2(-18.,53.))-.87*seconds+.8*u);
    vec3 rgb;
    float alpha;
    #ifdef FLAME
      float t=q.y+.5;
      // Advect the hot core upwards; neighbouring tongues vary smoothly
      // across their width, instead of drawing a cone for each grid cell.
      vec2 tex=vec2(q.z+q.x*2.25,t*3.15-seconds*3.38);
      float turn=eddy(vec2(q.z+t*1.3,tex.y*.9))-.5;
      float f=eddy(tex+turn)-.5;
      float g=eddy(tex*2.21+f*1.77)-.5;
      float x=abs(q.x+(.92*turn+.43*f)*t+.061*sin(q.z+t*8.-seconds*5.));
      float heat=.68-.81*x-.53*t-.37*t*t+(.44+.45*t)*f+.26*g;
      float fade=(1.-smoothstep(.69,1.,t))*(1.-smoothstep(.68,.996,abs(q.x)));
      float bloom=exp(-5.*(q.x*q.x+t*t));
      alpha=fade*(.91*smoothstep(-.064,.197,heat)+.17*bloom)*smoothstep(.003,.064,t);
      rgb=mix(vec3(.89,.039,.001),vec3(1.83,.36,.011),smoothstep(.03,.31,heat));
      rgb=mix(rgb,vec3(2.1,1.29,.36),smoothstep(.31,.68,heat));
      rgb+=.25*bloom*vec3(1.,.33,.025);
    #else
      vec3 normal=normalize(cross(dFdx(p),dFdy(p)));
      normal=normalize(normal+vec3(.06*u,0.,.06*w));
      vec3 viewDir=normalize(cameraPosition-p);
      float rim=pow(1.-max(0.,dot(viewDir,normal)),2.);
      float spec=pow(max(0.,dot(reflect(-viewDir,normal),normalize(vec3(-.42,.86,.31)))),36.);
      float fringe=.5+.5*sin(phase*.26+.9*u+1.5*w);
      float edge=smoothstep(.77,1.,length(q.xz));
      rgb=mix(vec3(.107,.032,.078),vec3(.76,.22,.023),.42+.45*fringe);
      rgb+=vec3(.31,.22,.12)*(edge+smoothstep(34.,118.,state.r)*.43);
      rgb+=vec3(.24,.39,.61)*rim+.75*spec;
      rgb+=state.b*vec3(.36,.051,.002)*(1.+.27*u+.16*w);
      alpha=(.86-.18*state.g+.09*rim)*(1.-.39*edge);
    #endif
    #if defined(WORKSHOP) && !defined(FLAME)
      rgb=pow(max(rgb,vec3(0.)),vec3(.83));
    #endif
    gl_FragColor=vec4(rgb,alpha);
    #include <colorspace_fragment>
  }
`

// Scale by the local heat release per unit area. Older recordings and
// finite chambers have no per-patch rate; use the remaining film there.
export function flameStrength(power:number|undefined,area:number,depth:number) {
  const film=Math.min(1,Math.sqrt(depth*1600))
  if(power===undefined) return film
  return Math.min(1.16,.22*film+.87*Math.sqrt(Math.max(0,power)/(2.2e6*area)))
}

/** The spill solver supplies parcel centres, including the height of any
 * supporting water. Draw one instanced film and only the active flames. */
export function createGroundOil(scene:T.Scene, workshop:boolean, seconds:T.IUniform<number>) {
  let oil:Batch|undefined, fire:Batch|undefined
  const breeze={value:new T.Vector2()}
  const color = new T.Color(), position = new T.Vector3()
  function make(flame:boolean) {
    const material = new T.ShaderMaterial({
      vertexShader:vertex, fragmentShader:fragment, uniforms:{seconds,breeze}, transparent:true, depthWrite:false,
      defines:{...(workshop?{WORKSHOP:1}:{}),...(flame?{FLAME:1}:{})},
      side:flame?T.DoubleSide:T.FrontSide, forceSinglePass:true,
      blending:T.NormalBlending,
    })
    const geometry = flame ? new T.PlaneGeometry(2,1,1,5) : new T.SphereGeometry(1,20,10)
    const b = batch(scene,geometry,material,flame?1536:384,flame?11:8)
    b.name = flame ? 'Ground oil flame' : 'Ground oil'
    return b
  }
  function reset() {
    for (const b of [oil,fire]) if (b) { b.count = 0; b.visible = false }
  }
  function upload(patches:readonly GroundOilFrame[],basins:readonly BasinFrame[]=[],wind?:WorldFrame['wind']) {
    reset()
    breeze.value.set(wind?.x??0,wind?.z??0).multiplyScalar(.31).clampLength(0,.84)
    for (const p of patches) {
      if (p.kg<=0 || p.radius<=0 || p.depth<=0) continue
      oil ??= make(false)
      color.setRGB(p.temperatureC, Number(p.floating), Number(p.burning))
      stamp(oil,p.position,color,p.radius,p.depth*.5,p.radius)
      if (!p.burning) continue
      fire ??= make(true)
      position.copy(p.position).y += p.depth*.5
      const intensity=flameStrength(p.oilPowerW,Math.PI*p.radius**2,p.depth)
      const amplitude=.87+.23*Math.sin(p.position.x*58+p.position.z*73+seconds.value*5)
      stamp(fire,position,color,p.radius*1.62,Math.min(.62,3.72*p.radius*amplitude)*intensity,1)
    }
    // Continue the same flame front over the receiving water surface.
    // Tiny residual films should glow without a full-height flame.
    for(const basin of basins) for(const c of basin.cells) {
      if(!c.oilBurning || !c.oilM || c.oilM<1e-6) continue
      fire ??= make(true)
      if(fire.count>=fire.instanceMatrix.count) break
      const x=c.x+.18*basin.dx*Math.cos(91*c.z+46*c.x)
      const z=c.z+.18*basin.dx*Math.sin(57*c.x-80*c.z)
      position.set(x,c.level+(c.broken?0:.083*c.iceM)+c.oilM,z)
      const intensity=flameStrength(c.oilPowerW,basin.dx**2,c.oilM)
      const height=Math.sqrt(basin.dx*.2)*intensity*(3.24+.86*Math.sin(x*72+z*33+seconds.value*5))
      stamp(fire,position,color.setRGB(c.oilTemperatureC??20,1,1),basin.dx*1.3*Math.sqrt(intensity),height,1)
    }
    if (oil) commit(oil)
    if (fire) commit(fire)
  }
  return {upload,reset,dispose(){
    for (const b of [oil,fire]) if (b) {
      b.removeFromParent()
      b.geometry.dispose()
      b.material.dispose()
      b.dispose()
    }
  }}
}
