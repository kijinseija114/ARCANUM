import * as T from 'three'
import type { Color, Vec3 } from '../contracts/values'
import type { WorldEffect, WorldFrame } from '../contracts/world'
import {
  additive, addLight, batch, commit, dynamicBuffer, explosionScale, randomStream, reducedMotion,
  stamp, STEP, TAU, type Batch, type Uniforms,
} from './shared'

const SPARKS = 3072
const FLASHES = 72
const RIPPLES = 42

/** GPU ballistic sprites. Clocked in simulated seconds, so a frame-step
 * advances every effect by exactly the same amount as the rigid bodies. */
function sparkPool(scene: T.Scene, common: Uniforms) {
  const origin = dynamicBuffer(SPARKS, 3), velocity = dynamicBuffer(SPARKS, 3)
  const tint = dynamicBuffer(SPARKS, 3), param = dynamicBuffer(SPARKS, 4)
  const buffer = new T.BufferGeometry()
  buffer.setAttribute('position', origin)
  buffer.setAttribute('drift', velocity)
  buffer.setAttribute('tint', tint)
  buffer.setAttribute('param', param)
  buffer.setDrawRange(0, 0)
  const points = new T.Points(buffer, new T.ShaderMaterial({
    ...additive, uniforms: common,
    vertexShader: `
      attribute vec3 drift,tint;
      attribute vec4 param;
      varying vec3 vC;
      uniform float uTime, uScale;
      void main(){
        float time=uTime-param.x;
        float t=time/param.y;
        if(t>=1.||t<0.){
          gl_Position=vec4(-2.,-2.,-2.,1.);
          gl_PointSize=1.;
          vC=vec3(0.);
          return;
        }
        vec3 world=position+drift*time*(1.-.26*t);
        world.y-=param.w*time*time;
        vec4 eye=viewMatrix*vec4(world,1.);
        gl_Position=projectionMatrix*eye;
        gl_PointSize=clamp(param.z*(1.-.576*t)*uScale/max(.1,-eye.z),1.6,31.);
        vC=tint*(1.-t*t);
      }`,
    fragmentShader: `
      varying vec3 vC;
      void main(){
        vec2 p=gl_PointCoord-.5;
        float r=dot(p,p);
        float star=exp(-r*95.)+exp(-r*12.)*.27;
        gl_FragColor=vec4(star*(vC+.25*vC*vC),1.);
      }`,
  }))
  points.frustumCulled = false
  points.renderOrder = 7
  scene.add(points)
  let head = 0, count = 0, dirty = false
  const rng = randomStream(27671)
  function burst(p: Vec3, c: Color, now: number, num: number, speed: number, ttl: number, gravity: number, scale: number) {
    for (let i = 0; i < num; i++) {
      const a = TAU * rng(), h = rng() * 2 - 1, v = speed * (.23 + .77 * rng())
      const radial = Math.sqrt(Math.max(0, 1 - h * h)) * v
      origin.setXYZ(head, p.x, p.y, p.z)
      velocity.setXYZ(head, Math.cos(a) * radial, v * h + .5 * gravity, Math.sin(a) * radial)
      tint.setXYZ(head, c.r, c.g, c.b)
      param.setXYZW(head, now, ttl * (.5 + .5 * rng()), scale * (.41 + .94 * rng()), gravity)
      head = (head + 1) % SPARKS
    }
    count = Math.min(SPARKS, count + num)
    dirty = true
  }
  return {
    burst,
    reset() { count = head = 0; dirty = true },
    upload() {
      if (!dirty) return
      dirty = false
      for (const a of [origin, velocity, tint, param]) {
        a.clearUpdateRanges()
        if (count) a.addUpdateRange(0, count * a.itemSize)
        a.needsUpdate = true
      }
      points.visible = count > 0
      buffer.setDrawRange(0, count)
    },
  }
}

function ripplePool(scene: T.Scene) {
  const mesh = batch(scene, new T.PlaneGeometry(2, 2), new T.ShaderMaterial({
    ...additive, side: T.BackSide,
    vertexShader: `
      varying vec2 vUV;
      varying vec3 vC;
      varying float vFade;
      void main(){
        vec3 p=instanceMatrix[3].xyz;
        p.xz+=position.xy*instanceMatrix[0][0];
        vUV=position.xy;
        vC=instanceColor;
        vFade=instanceMatrix[1][1];
        gl_Position=projectionMatrix*viewMatrix*vec4(p,1.);
      }`,
    fragmentShader: `
      varying vec2 vUV;
      varying vec3 vC;
      varying float vFade;
      void main(){
        float r=length(vUV);
        float arc=abs(r-.86);
        float line=exp(-arc*51.)+.32*exp(-arc*9.)+.31*exp(-abs(r-.73)*98.);
        gl_FragColor=vec4(vC*line*vFade,1.);
      }`,
  }), RIPPLES, 7)
  return mesh
}

interface Flash {
  start: number
  duration: number
  power: number
  radius: number
  wave: number
  explosion: boolean
  pulse: number
  position: T.Vector3
  color: T.Color
}

export function createEffects(scene: T.Scene, common: Uniforms, impact: T.Vector4) {
  const sparks = sparkPool(scene, common)
  const rings = ripplePool(scene)
  const flashes: Flash[] = Array.from({ length: FLASHES }, () => ({
    start: -10, duration: 1, power: 0, radius: 0, wave: 0, explosion: false, pulse: 0, position: new T.Vector3(), color: new T.Color(),
  }))
  const screen = new T.Vector3(), center = new T.Vector3(), tint = new T.Color()
  const random = randomStream(634)
  let cursor = 0, impulse: Flash | null = null
  function flash(effect: WorldEffect, now: number, duration: number, power: number, radius: number, wave: number, pulse: number) {
    const f = flashes[cursor++ % FLASHES]
    f.start = now
    f.duration = duration
    f.power = power
    f.radius = radius
    f.wave = wave
    f.explosion = effect.type === 'explosion'
    f.pulse = pulse
    f.position.copy(effect.position)
    f.color.setRGB(effect.color.r, effect.color.g, effect.color.b)
    if (pulse > 0 && (!impulse || impulse.start < now || pulse > impulse.pulse)) impulse = f
  }
  function sync(frame: WorldFrame) {
    const now = frame.tick * STEP
    let remaining = 520, lights = 0, summon = 0
    for (const effect of frame.effects) {
      const { type, color, position, strength } = effect
      const q = Math.max(0, strength)
      let count = 0, speed = 1, ttl = .74, gravity = 1.2, size = .13
      switch (type) {
        case 'particles':
          count = Math.floor(q)
          speed = 3.1
          ttl = 1.18
          size = .184
          break
        case 'light':
          if (q > 0 && lights++ < 24) flash(effect, now, .43, Math.min(1.2, q * .13), Math.min(4, .73 + .49 * Math.sqrt(q)), 0, 0)
          break
        case 'summon':
          summon++
          count = 11
          speed = 1.63 + q * .9
          size = .14
          gravity = .2
          if (lights++ < 44) flash(effect, now, .51, .57, .74 + q, q * 3.5 + .34, .064)
          break
        case 'destroy':
          count = 27
          speed = 1.75 + q * 2.19
          if (lights++ < 44) flash(effect, now, .48, .78, 1 + q, q * 3.4 + .4, .23)
          break
        case 'explosion': {
          const reach = effect.radius ?? 0
          count = reducedMotion?.matches ? 0 : Math.round(26 + 10 * reach)
          speed = reach * 1.4
          ttl = 1.1
          size = .21
          // The impact already supplies the core flash and screen pulse.
          if (lights++ < 44) flash(effect, now, .96, 1.14, .85 + .44 * reach, reach / .86, 0)
          break
        }
        case 'impact':
        case 'impulse': {
          const force = Math.min(1.34, Math.sqrt(q) * .31)
          if (force < .16) continue
          count = Math.round(force * 22)
          speed = 1.26 + force * 3.76
          size = .15
          if (lights++ < 38) flash(effect, now, .3 + .234 * force, force * .78, .54 + force, force * 2.1, force * .83)
          break
        }
      }
      if (count > 0 && remaining > 0) {
        count = Math.min(remaining, count)
        sparks.burst(position, color, now, count, speed, ttl, gravity, size)
        remaining -= count
      }
    }
    if (summon) common.uCast.value = Math.max(common.uCast.value, Math.min(1, .29 + summon * .051))
    for (const b of frame.bodies) {
      if (remaining <= 0) break
      const light = b.shape === 'Light' || b.shape === 'Shard'
      if (!light && b.role !== 'focus') continue
      const v = b.velocity
      const speed = Math.abs(v.x) + Math.abs(v.y) + Math.abs(v.z)
      if (light && random() > Math.min(.59, .077 + .06 * speed)) continue
      sparks.burst(b.position, b.color, now, 1, light ? .57 : 1.42, light ? .66 : 1.09, -.16, light ? .096 : .138)
      remaining--
    }
  }
  function upload(glow: Batch, pool: Batch) {
    const now = common.uTime.value
    sparks.upload()
    rings.count = 0
    for (const f of flashes) {
      const t = (now - f.start) / f.duration
      if (t < 0 || t >= 1) continue
      const power = f.power * (1 - t) * (1 - t)
      addLight(common, f.position, f.color, power * 1.56)
      const r = f.radius * (.75 + t * .51)
      tint.copy(f.color).multiplyScalar(Math.sqrt(power))
      stamp(glow, f.position, tint, r, r, .11)
      if (f.position.y < 7) stamp(pool, f.position, f.color, r, power * .7, r * 1.29)
      if (f.wave > 0) {
        center.copy(f.position)
        center.y = Math.max(.029, center.y)
        const scale = f.explosion ? explosionScale(t) * f.wave : (1 - Math.pow(1 - t, 3)) * f.wave + .13
        stamp(rings, center, f.color, scale, power, 1)
      }
    }
    commit(rings)
  }
  function project(camera: T.Camera) {
    impact.w = 0
    if (!impulse) return
    const t = (common.uTime.value - impulse.start) / impulse.duration
    if (t < 0 || t >= 1) { impulse = null; return }
    screen.copy(impulse.position).project(camera)
    if (screen.z < 1 && screen.z > -1)
      impact.set(screen.x * .5 + .5, screen.y * .5 + .5, .04 + .42 * t, impulse.pulse * (1 - t) * (1 - t))
  }
  return {
    sync, upload, project, reset() {
      for (const f of flashes) f.start = -10
      sparks.reset()
      cursor = 0
      impulse = null
      impact.w = 0
    }
  }
}
