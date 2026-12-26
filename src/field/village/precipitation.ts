import * as T from 'three'
import type {Breeze} from './breeze'
import { dice } from './paint'

// Each layer uses one instanced quad. Wrap the field around the camera in
// world coordinates, so the drops stay in place as the traveller moves.
export function addPrecipitation(parent: T.Group, low: boolean,breeze:Breeze) {
  const rand = dice(7483)
  const time = { value: 0 }
  function layer(flakes: boolean, count: number) {
    const geometry = new T.InstancedBufferGeometry()
    geometry.setAttribute('position', new T.Float32BufferAttribute([
      -1, -1, 0, 1, -1, 0, 1, 1, 0, -1, 1, 0,
    ], 3))
    geometry.setIndex([0, 1, 2, 0, 2, 3])
    const seeds = Float32Array.from({ length: count * 4 }, rand)
    geometry.setAttribute('seed', new T.InstancedBufferAttribute(seeds, 4))
    const opacity = { value: 0 }
    const material = new T.ShaderMaterial({
      transparent: true, depthWrite: false,
      uniforms: { uTime: time, uWind:breeze.speed, uTravel:breeze.travel, uSnow: { value: flakes }, uOpacity: opacity },
      vertexShader: /* glsl */`
        uniform float uTime,uOpacity;
        uniform vec2 uWind,uTravel;
        uniform bool uSnow;
        attribute vec4 seed;
        varying vec2 vP;
        varying float vAlpha;
        void main(){
          vP=position.xy;
          const vec3 span=vec3(34.,18.,34.);
          vec3 centre=modelMatrix[3].xyz;
          vec3 p=seed.xyz*span;
          vec3 velocity=vec3(uWind.x,-8.-3.1*seed.w,uWind.y);
          p.xz+=uTravel;
          if(uSnow) {
            float phase=uTime*(1.2+.7*seed.w)+seed.x*41.;
            p.y+=(-.74-.75*seed.w)*uTime;
            p.xz+=vec2(.44*sin(phase),.31*cos(.74*phase));
          } else {
            p.y+=velocity.y*uTime;
          }
          p=mod(p-centre+span*.5,span)-span*.5;
          vec4 eye=modelViewMatrix*vec4(p,1.);
          float depth=-eye.z;
          float fade=smoothstep(2.4,6.,depth)*(1.-smoothstep(11.,17.,length(p.xz)));
          fade*=smoothstep(0.,.42,p.y+9.)*(1.-smoothstep(7.,9.,p.y));
          vAlpha=fade*uOpacity;
          if(uSnow) {
            eye.xy+=vP*(.021+.042*seed.w);
          } else {
            // Project the trajectory onto the image plane. Looking down
            // shortens a streak, and orbiting turns it with the wind.
            vec3 travel=mat3(viewMatrix)*velocity;
            vec2 tail=-travel.xy-travel.z*eye.xy/max(1.,depth);
            vec2 side=vec2(tail.y,-tail.x)/max(.001,length(tail));
            eye.xy+=tail*vP.y*.018+side*vP.x*max(.012,depth*.0015);
          }
          gl_Position=projectionMatrix*eye;
        }
      `,
      fragmentShader: /* glsl */`
        uniform bool uSnow;
        varying vec2 vP;
        varying float vAlpha;
        void main(){
          float soft=1.-smoothstep(.09,1.,dot(vP,vP));
          vec4 tint=uSnow ? vec4(.91,.96,1.,.84) : vec4(.61,.8,1.,.4-.24*vP.y);
          gl_FragColor=vec4(tint.rgb,tint.a*soft*vAlpha);
          #include <colorspace_fragment>
        }
      `,
    })
    const mesh = new T.Mesh(geometry, material)
    mesh.frustumCulled = mesh.visible = false
    mesh.renderOrder = 2
    parent.add(mesh)
    return (eye: T.Vector3, amount: number, reduced: boolean) => {
      mesh.visible = amount > .001
      if (!mesh.visible) return
      mesh.position.set(eye.x, Math.max(9, eye.y - 5), eye.z)
      geometry.instanceCount = reduced ? Math.floor(count / 3) : count
      opacity.value = amount
    }
  }
  const drops = layer(false, low ? 2400 : 4600)
  const flakes = layer(true, low ? 1600 : 3200)
  return (elapsed: number, camera: T.PerspectiveCamera, rain: number, snow: number, reduced: boolean) => {
    time.value = elapsed * (reduced ? .28 : 1)
    drops(camera.position, rain, reduced)
    flakes(camera.position, snow, reduced)
  }
}
