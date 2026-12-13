import * as T from 'three'
import { dynamicBuffer, randomStream, TAU } from '../../rendering/shared'
import { emit, luminous } from './lighting'

type Point = Pick<T.Vector3, 'x' | 'y' | 'z'>

/** A cyclic vertex buffer. Birth, drift and lifetime are immutable after
 * emission, so a physics step only uploads the newly written range. */
export function createSparks(scene: T.Scene, low: boolean) {
  const capacity = low ? 4096 : 8192
  const geometry = new T.BufferGeometry()
  const origin = dynamicBuffer(capacity, 3), velocity = dynamicBuffer(capacity, 3)
  const rgb = dynamicBuffer(capacity, 3), params = dynamicBuffer(capacity, 4)
  geometry.setAttribute('position', origin)
  geometry.setAttribute('drift', velocity)
  geometry.setAttribute('tint', rgb)
  geometry.setAttribute('parameters', params)
  const uniforms = { seconds: { value: 0 }, height: { value: 0 } }
  const points = new T.Points(geometry, new T.ShaderMaterial({
    ...luminous, uniforms,
    vertexShader: /* glsl */`
      uniform float seconds, height;
      attribute vec3 drift, tint;
      attribute vec4 parameters;
      varying vec3 color;
      varying vec2 spin;
      varying float fade, ray;
      void main(){
        float s=seconds-parameters.x;
        float t=s/parameters.y;
        if(t<0.||t>=1.){
          gl_Position=vec4(-2.,-2.,-2.,1.);
          gl_PointSize=1.;
          return;
        }
        vec3 p=position+drift*s*(1.-.29*t);
        p.y-=parameters.w*s*s;
        vec4 eye=viewMatrix*vec4(p,1.);
        gl_Position=projectionMatrix*eye;
        float angle=5.*s+drift.y;
        spin=vec2(cos(angle),sin(angle));
        ray=smoothstep(.12,.24,parameters.z);
        gl_PointSize=clamp(parameters.z*(1.-.42*t)*height/max(-eye.z,.05),2.,44.);
        float w=.5+.5*sin(7.*angle);
        color=tint;
        fade=(1.-t*t)*(.67+.33*w);
      }`,
    fragmentShader: /* glsl */`
      varying vec3 color;
      varying vec2 spin;
      varying float fade, ray;
      void main(){
        vec2 p=gl_PointCoord*2.-1.;
        float r=dot(p,p);
        vec2 q=abs(mat2(spin,-spin.y,spin.x)*p);
        float star=exp(-4.*(q.x+q.y)-34.*q.x*q.y);
        float core=exp(-r*13.);
        float gain=(1.27*core+.27*exp(-r*4.)+2.4*ray*star)*fade;
        gl_FragColor=vec4(color+vec3(.31,.29,.22)*core,gain);
        ${emit(.53)}
      }`,
  }))
  points.frustumCulled = points.visible = false
  points.renderOrder = 17
  scene.add(points)
  let cursor = 0, count = 0, changed = 0, end = 0
  // An update does not guarantee a render (catch-up frames, hidden tabs).
  // Retain the dirty span until WebGL actually consumes this attribute.
  origin.onUpload(() => { changed = 0 })
  const random = randomStream(82773)
  function burst(p: Point, tint: T.Color, now: number, n: number, speed: number, lifetime: number, gravity: number, size: number) {
    n = Math.min(capacity, Math.floor(n))
    if (n <= 0) return
    end = Math.max(end, now + lifetime)
    for (let i = 0; i < n; i++) {
      const a = TAU * random(), h = random() * 2 - 1
      const force = speed * (.22 + .78 * random())
      const flat = force * Math.sqrt(1 - h * h)
      const y = h * force + (p.y < .4 ? speed * .6 : 0) + Math.max(0, gravity) * .28
      origin.setXYZ(cursor, p.x, p.y, p.z)
      velocity.setXYZ(cursor, Math.cos(a) * flat, y, Math.sin(a) * flat)
      rgb.setXYZ(cursor, tint.r, tint.g, tint.b)
      params.setXYZW(cursor, now, lifetime * (.45 + .55 * random()), size * (.38 + random()), gravity)
      cursor = (cursor + 1) % capacity
    }
    changed = Math.min(capacity, changed + n)
    count = Math.min(capacity, count + n)
  }
  function reset() {
    cursor = count = changed = end = 0
    points.visible = false
  }
  return {
    burst, reset,
    upload(now: number, height: number) {
      if (now >= end) { reset(); return }
      uniforms.seconds.value = now
      uniforms.height.value = height
      if (!changed) return
      for (const a of [origin, velocity, rgb, params]) {
        a.clearUpdateRanges()
        const start = cursor - changed
        if (start < 0) a.addUpdateRange((capacity + start) * a.itemSize, -start * a.itemSize)
        if (cursor > 0) a.addUpdateRange(Math.max(start, 0) * a.itemSize, Math.min(cursor, changed) * a.itemSize)
        a.needsUpdate = true
      }
      points.visible = count > 0
      geometry.setDrawRange(0, count)
    },
    dispose() {
      points.removeFromParent()
      geometry.dispose()
      points.material.dispose()
    },
  }
}
