import * as T from 'three'
import type { Color } from '../../contracts'
import { batch, commit, stamp } from '../../rendering/shared'

type Point = Pick<T.Vector3, 'x' | 'y' | 'z'>
export const linear = (c: Color, out = new T.Color()) => out.setRGB(c.r, c.g, c.b, T.SRGBColorSpace)

// Partial coverage preserves the hue where many luminous strands intersect.
// Three blends premultiplied colour as source + background * (1 - alpha).
// Convert for the current output target before applying that coverage.
export const luminous = { transparent: true, depthWrite: false, premultipliedAlpha: true }
export const emit = (coverage: number) => /* glsl */`
  #include <colorspace_fragment>
  float amount=clamp(gl_FragColor.a,0.,1.);
  gl_FragColor=vec4(gl_FragColor.rgb*amount,amount*${coverage});
`

// All light sources share two draw calls, including transient VM emissions.
// Radius, gain and diffraction angle occupy the diagonal of the instance matrix.
export function createLighting(scene: T.Scene) {
  const quad = new T.PlaneGeometry(2, 2)
  const flares = batch(scene, quad, new T.ShaderMaterial({
    ...luminous,
    vertexShader: /* glsl */`
      varying vec2 p;
      varying vec3 light;
      varying float gain;
      void main(){
        vec4 eye=viewMatrix*vec4(instanceMatrix[3].xyz,1.);
        float radius=instanceMatrix[0][0], turn=instanceMatrix[2][2];
        gain=instanceMatrix[1][1];
        light=instanceColor;
        p=position.xy;
        vec2 a=vec2(cos(turn),sin(turn));
        eye.xy+=mat2(a,-a.y,a.x)*p*radius;
        gl_Position=projectionMatrix*eye;
      }`,
    fragmentShader: /* glsl */`
      varying vec2 p;
      varying vec3 light;
      varying float gain;
      void main(){
        float r=dot(p,p);
        vec2 q=abs(p);
        float petals=exp(-q.x*3.6-q.y*109.)+exp(-q.y*5.6-q.x*122.);
        float haze=.14*exp(-r*4.8)+.42*exp(-r*24.);
        float point=exp(-r*154.);
        vec3 color=mix(light,vec3(1.),point*.48);
        gl_FragColor=vec4(color,(haze+point+.66*petals)*gain*(1.-smoothstep(.55,1.,r)));
        ${emit(.36)}
      }`,
  }), 2048, 16)
  const pools = batch(scene, quad, new T.ShaderMaterial({
    transparent: true, depthWrite: false, side: T.BackSide,
    vertexShader: /* glsl */`
      varying vec2 uvp;
      varying vec3 light;
      varying float gain;
      void main(){
        vec3 at=instanceMatrix[3].xyz;
        uvp=position.xy;
        vec2 radial=normalize(cameraPosition.xz-at.xz+vec2(.0001));
        mat2 basis=mat2(radial.y,-radial.x,radial.x,radial.y);
        gain=instanceMatrix[1][1];
        light=instanceColor;
        vec2 offset=basis*(uvp*vec2(instanceMatrix[0][0],instanceMatrix[2][2]));
        vec2 ground=at.xz+offset;
        gl_Position=projectionMatrix*viewMatrix*vec4(ground.x,.017,ground.y,1.);
      }`,
    fragmentShader: /* glsl */`
      varying vec2 uvp;
      varying vec3 light;
      varying float gain;
      void main(){
        float r=dot(uvp,uvp);
        float soft=exp(-r*5.);
        float pool=soft*.7+exp(-r*6.-abs(uvp.x)*6.)*.5;
        gl_FragColor=gain<0.?vec4(.012,.006,.038,-gain*soft):vec4(light*1.6,pool*gain);
        #include <colorspace_fragment>
      }`,
  }), 1472, 2)
  function reset() {
    flares.visible = pools.visible = false
    flares.count = pools.count = 0
  }
  reset()
  return {
    reset,
    flare(point: Point, color: T.Color, radius: number, gain: number, turn = 0) {
      stamp(flares, point, color, radius, gain, turn)
    },
    pool(point: Point, color: T.Color, radius: number, gain: number) {
      stamp(pools, point, color, radius, gain, radius * (gain < 0 ? 1.05 : 1.43))
    },
    upload() { commit(pools); commit(flares) },
    dispose() {
      for (const mesh of [flares, pools]) {
        mesh.removeFromParent()
        mesh.material.dispose()
        mesh.dispose()
      }
      quad.dispose()
    },
  }
}

export type Lighting = ReturnType<typeof createLighting>
