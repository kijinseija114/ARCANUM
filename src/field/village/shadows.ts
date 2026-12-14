import * as T from 'three'
import { houses, lanterns, stalls, trees } from './map'

// Sweep each footprint from its bottom to its top along the sun's projection.
// One quad per volume covers the swept area, including its soft edge.
export function addSunShadows(parent: T.Group, sun: T.IUniform<T.Vector3>, direct: T.IUniform<number>) {
  const casters: number[] = [], shapes: number[] = [], edges: number[] = []
  function cast(x: number, z: number, bottom: number, top: number, w: number, d: number, yaw: number,
    softness: number, opacity: number, round = false) {
    casters.push(x, z, bottom, top)
    shapes.push(w, d, Math.cos(yaw), Math.sin(yaw))
    edges.push(softness, opacity, round ? 1 : 0)
  }
  for (const { x, z, halfX, halfZ, height, yaw } of [...houses, ...stalls]) {
    cast(x, z, 0, height * .81, halfX + .16, halfZ + .16, yaw, .24, .24)
  }
  for (const [x, z, h] of trees) {
    cast(x, z, 0, h * .61, .21, .21, 0, .14, .21, true)
    // Overlapping clumps leave softer, irregular shadows around the crown.
    for (let i = 0; i < 6; i++) {
      const angle = i * 2.4 + x, r = h * .094 * Math.sqrt(i), size = h * (.27 - .017 * i)
      cast(x + r * Math.cos(angle), z + r * Math.sin(angle), h * .56, h * (.99 - .048 * i),
        size, size, 0, .49, .068, true)
    }
  }
  for (const [x, z] of lanterns) {
    const k = 1 - .64 / Math.hypot(x, z)
    cast(x, z, 0, 3.1, .088, .088, 0, .082, .24, true)
    cast(x * k, z * k, 1.92, 2.59, .21, .21, 0, .13, .19, true)
  }
  const geometry = new T.InstancedBufferGeometry()
  geometry.setAttribute('position', new T.Float32BufferAttribute([
    -1, 0, 1, 1, 0, 1, 1, 0, -1, -1, 0, -1,
  ], 3))
  geometry.setIndex([0, 1, 2, 0, 2, 3])
  geometry.setAttribute('caster', new T.InstancedBufferAttribute(new Float32Array(casters), 4))
  geometry.setAttribute('shape', new T.InstancedBufferAttribute(new Float32Array(shapes), 4))
  geometry.setAttribute('edge', new T.InstancedBufferAttribute(new Float32Array(edges), 3))
  geometry.instanceCount = casters.length / 4
  const material = new T.ShaderMaterial({
    uniforms: { uSun: sun, uDirect: direct }, transparent: true, depthWrite: false,
    vertexShader: /* glsl */`
      attribute vec4 caster, shape;
      attribute vec3 edge;
      uniform vec3 uSun;
      uniform float uDirect;
      varying vec2 vPoint,vHalfCast,vSize,vWorld;
      varying vec3 vEdge;
      void main(){
        if(uDirect<.001 || uSun.y<=0.){
          gl_Position=vec4(2.,2.,2.,1.);
          return;
        }
        mat2 frame=mat2(shape.z,-shape.w,shape.w,shape.z);
        vec2 slope=-uSun.xz/max(uSun.y,.6);
        vHalfCast=(slope*frame)*(.5*(caster.w-caster.z));
        vSize=shape.xy;
        vEdge=edge;
        vEdge.y*=uDirect;
        vPoint=position.xz*(vSize+abs(vHalfCast)+edge.x);
        vWorld=caster.xy+slope*(.5*(caster.z+caster.w))+frame*vPoint;
        vec4 eye=modelViewMatrix*vec4(vWorld.x,.004,vWorld.y,1.);
        vEdge.y*=1.-smoothstep(20.,43.,-eye.z);
        gl_Position=projectionMatrix*eye;
      }
    `,
    fragmentShader: /* glsl */`
      varying vec2 vPoint,vHalfCast,vSize,vWorld;
      varying vec3 vEdge;
      void main(){
        float d;
        float len2=max(.000001,dot(vHalfCast,vHalfCast));
        if(vEdge.z>.5){
          float t=clamp(dot(vPoint,vHalfCast)/len2,-1.,1.);
          d=length(vPoint-t*vHalfCast)-vSize.x;
        } else {
          // The projected box is bounded by the two local axes and
          // the normal to the pair of sloping edges between its ends.
          vec2 bounds=abs(vPoint)-vSize-abs(vHalfCast);
          vec2 n=vec2(-vHalfCast.y,vHalfCast.x)*inversesqrt(len2);
          d=max(bounds.x,bounds.y);
          if(len2>.000001)d=max(d,abs(dot(n,vPoint))-dot(abs(n),vSize));
        }
        float fade=1.-smoothstep(25.,27.,max(abs(vWorld.x),abs(vWorld.y)));
        float alpha=vEdge.y*fade*(1.-smoothstep(-vEdge.x,vEdge.x,d));
        gl_FragColor=vec4(.022,.02,.073,alpha);
        #include <colorspace_fragment>
      }
    `,
  })
  const mesh = new T.Mesh(geometry, material)
  mesh.frustumCulled = false
  mesh.renderOrder = -2
  parent.add(mesh)
}
