import * as T from 'three'
import type { Daylight } from './daylight'
import type {Breeze} from './breeze'
import type { Point } from './geometry'
import { trees } from './map'
import { dice, tau } from './paint'
import type { WorldFrame } from '../../contracts/world'
import type { Glow } from './shops'

// The warm halos share a batch with fireflies and sakura petals. Animation
// is in world space so the motes keep drifting as the player turns around.
export function addLanternLight(parent: T.Group, time: T.IUniform, glows: Glow[], low: boolean, light: Daylight,breeze:Breeze) {
  const rand = dice(228)
  const pos: number[] = [], data: number[] = [], indices: number[] = [], uv: number[] = []
  function mote([x, y, z]: Point, kind: number, size: number) {
    const base = pos.length / 3, seed = rand()
    for (let j = 0; j < 4; j++) {
      pos.push(x, y, z)
      uv.push(j === 1 || j === 2 ? 1 : -1, j >= 2 ? 1 : -1)
      data.push(kind, size, seed)
    }
    indices.push(base, base + 1, base + 2, base, base + 2, base + 3)
  }
  const lamps:{i:number;key:string;size:number;lit:boolean}[]=[]
  for (const [p,s,key] of glows){
    if(key)lamps.push({i:pos.length/3,key,size:s,lit:true})
    mote(p,0,s)
  }
  for (let i = 0; i < (low ? 86 : 135); i++) {
    const a = tau * rand(), r = rand() * 16 + 2
    mote([Math.cos(a) * r, rand() * 2.8 + .2, Math.sin(a) * r], 1, .066 + rand() * .134)
  }
  trees.forEach(([x, z, h], i) => {
    if (i % 4 === 2) return
    for (let j = 0; j < (low ? 21 : 37); j++) {
      const a = tau * rand(), r = rand() * 5
      mote([x + Math.cos(a) * r, h * (.67 + rand() * .42), z + Math.sin(a) * r], 2, rand() * .073 + .063)
    }
  })
  const geometry = new T.BufferGeometry()
  geometry.setAttribute('position', new T.Float32BufferAttribute(pos, 3))
  geometry.setAttribute('uv', new T.Float32BufferAttribute(uv, 2))
  geometry.setAttribute('effect', new T.Float32BufferAttribute(data, 3))
  geometry.setIndex(indices)
  const material = new T.ShaderMaterial({
    uniforms: { uTime: time, uWind:breeze.speed, uLamp: light.uLamp, uCover: light.uCover, uLeaves: light.uLeaves },
    transparent: true, blending: T.AdditiveBlending, depthWrite: false,
    vertexShader:/* glsl */`
      uniform float uTime,uLamp,uCover;
      uniform vec2 uWind;
      uniform vec4 uLeaves;
      attribute vec3 effect;
      varying vec2 vP;
      varying vec4 vColor;
      varying float vKind;
      void main() {
        vP=uv;
        vKind=effect.x;
        float time=uTime+effect.z*31.;
        float size=effect.y;
        vec3 p=position;
        vec2 q=uv;
        if(effect.x<.5) {
          vColor=vec4(1.,.31,.042,(.48+.058*sin(time*2.9))*(.08+uLamp));
        } else if(effect.x<1.5) {
          p+=vec3(.68*sin(time*.52),.36*sin(time*.71),.65*cos(time*.39));
          vColor=vec4(1.,.49,.09,(.33+.32*sin(time*1.73))*uLamp*(1.-uCover));
        } else {
          float t=fract(effect.z+uTime*(.081+effect.z*.047));
          p.y*=1.-t;
          p.xz+=vec2(sin(time*1.5),cos(time*1.46))*.26+uWind*t*(5.4+effect.z);
          vec3 leaf=mix(vec3(1.,.38,.52),uLeaves.rgb,uLeaves.a);
          float drift=(1.-smoothstep(.25,.55,uLeaves.b)*uLeaves.a)*(1.-.86*uCover);
          vColor=vec4(leaf,.79*drift*smoothstep(0.,.15,t)*(1.-smoothstep(.81,1.,t)));
          q.y*=.29+.44*abs(sin(time*2.9));
          float a=sin(2.34*time)*1.61;
          q=mat2(cos(a),sin(a),-sin(a),cos(a))*q;
        }
        vec4 eye=modelViewMatrix*vec4(p,1.);
        vColor.a*=smoothstep(.49,1.9,-eye.z)*(1.-smoothstep(24.,53.,-eye.z));
        if(effect.x>.5)vColor.a*=smoothstep(1.5,4.,-eye.z);
        eye.xy+=q*.5*size;
        if(effect.x<.5)eye.z+=.13*size;
        gl_Position=projectionMatrix*eye;
      }
    `,
    fragmentShader:/* glsl */`
      varying vec2 vP;
      varying vec4 vColor;
      varying float vKind;
      void main(){
        float r=dot(vP,vP);
        float light=exp(-5.1*r)*max(1.-r,0.);
        if(vKind>.5)light+=1.72*exp(-44.*r);
        if(vKind>1.5)light=(1.-smoothstep(.39,.83,r))*.77;
        gl_FragColor=vec4(vColor.rgb,vColor.a*light);
        #include <colorspace_fragment>
      }
    `,
  })
  const mesh = new T.Mesh(geometry, material)
  mesh.renderOrder = 1
  parent.add(mesh)
  const effect=geometry.getAttribute('effect')
  const ids=new Map<string,number>()
  return (f?:WorldFrame)=>{
    const list=f?.outdoors?.members
    if(list&&ids.size!==list.length){
      ids.clear()
      list.forEach((m,i)=>ids.set(m.key,i))
    }
    for(const lamp of lamps){
      const m=list?.[ids.get(lamp.key)??-1]
      const lit=!m||!m.detached&&!m.broken&&m.strength>.22
      if(lamp.lit===lit)continue
      lamp.lit=lit
      for(let j=0;j<4;j++)effect.setY(j+lamp.i,lit?lamp.size:0)
      effect.needsUpdate=true
    }
  }
}
