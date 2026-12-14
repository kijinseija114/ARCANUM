import * as T from 'three'
import type { Halo } from '../village/geometry'

// One instanced draw for all window glows and the pools under lanterns.
// The first kind faces the camera. The second lies on the paved ground.
export function addLanterns(root: T.Group, lights: Halo[], clock: T.IUniform<number>, lamp: T.IUniform<number>) {
  if (!lights.length) return
  const offsets: number[] = [], colors: number[] = []
  for (const { point, radius, color, pool } of lights) {
    const tint = new T.Color(color)
    offsets.push(...point, radius)
    colors.push(tint.r,tint.g,tint.b)
    if (pool > 0) {
      offsets.push(point[0], .021, point[2], -pool)
      colors.push(tint.r,tint.g,tint.b)
    }
  }
  const geometry = new T.InstancedBufferGeometry()
  geometry.setAttribute('position', new T.Float32BufferAttribute([-1,-1,0, 1,-1,0, 1,1,0, -1,1,0],3))
  geometry.setIndex([0,1,2,0,2,3])
  geometry.setAttribute('centre', new T.InstancedBufferAttribute(new Float32Array(offsets),4))
  geometry.setAttribute('tint', new T.InstancedBufferAttribute(new Float32Array(colors),3))
  const material = new T.ShaderMaterial({
    uniforms: { clock, lamp }, depthWrite: false, transparent: true, blending: T.AdditiveBlending,
    vertexShader: /* glsl */`
      attribute vec4 centre;
      attribute vec3 tint;
      uniform float clock, lamp;
      varying vec2 local;
      varying vec4 light;
      void main() {
        local=position.xy;
        bool floorLight=centre.w<0.;
        float r=abs(centre.w);
        vec3 p=centre.xyz;
        if(floorLight) p.xz+=vec2(local.x,-local.y)*r;
        vec4 eye=modelViewMatrix*vec4(p,1.);
        if(!floorLight) {
          eye.xy+=local*r;
          eye.z+=min(.64,r*.31);
        }
        float fade=smoothstep(.9,2.6,-eye.z)*(1.-smoothstep(26.,45.,-eye.z));
        float shimmer=.96+.04*sin(2.7*clock+centre.x*5.+centre.z);
        light=vec4(tint,fade*(floorLight?.26:.55)*shimmer*(.04+.96*lamp));
        gl_Position=projectionMatrix*eye;
      }`,
    fragmentShader: /* glsl */`
      varying vec2 local;
      varying vec4 light;
      void main(){
        float d=dot(local,local);
        gl_FragColor=vec4(light.rgb,light.a*exp(-3.4*d)*max(0.,1.-d));
        #include <colorspace_fragment>
      }`,
  })
  const lightsMesh = new T.Mesh(geometry, material)
  lightsMesh.frustumCulled = false
  lightsMesh.renderOrder = 1
  root.add(lightsMesh)
}
