import * as T from 'three'
import type { Color, Vec3, WorldFrame } from '../../contracts'
import { batch, commit, explosionScale, randomStream, reducedMotion } from '../../rendering/shared'
import { emit, linear, luminous, type Lighting } from './lighting'
import { createSparks } from './sparks'
import type { BodyTrace } from './trails'

const NORMAL = new T.Vector3(0, 0, 1)
const UP = new T.Vector3(0, 1, 0)
const HORIZONTAL = new T.Quaternion().setFromUnitVectors(NORMAL, UP)

function createWaves(scene: T.Scene, capacity: number) {
  const ring = new T.RingGeometry(.19, 1, 64)
  const pulse = new T.InstancedBufferAttribute(new Float32Array(capacity * 3), 3).setUsage(T.DynamicDrawUsage)
  ring.setAttribute('pulse', pulse)
  const mesh = batch(scene, ring, new T.ShaderMaterial({
    ...luminous, side: T.DoubleSide, forceSinglePass: true,
    vertexShader: /* glsl */`
      attribute vec3 pulse;
      varying vec3 light, wave;
      varying vec2 p;
      void main(){
        light=instanceColor;
        wave=pulse;
        p=position.xy;
        gl_Position=projectionMatrix*viewMatrix*instanceMatrix*vec4(position,1.);
      }`,
    fragmentShader: /* glsl */`
      varying vec3 light, wave;
      varying vec2 p;
      float line(float d,float w){return 1.-smoothstep(0.,w+fwidth(d)*.78,abs(d));}
      void main(){
        float r=length(p), a=atan(p.y,p.x)+wave.y*1.3;
        float width=.031-.022*wave.y;
        float edge=line(r-.87,width);
        float glow=exp(-abs(r-.87)*19.);
        float inner=line(r-.74,width*.7);
        float broken=smoothstep(-.25,.26,cos(a*6.));
        float strength=edge+.31*glow+.57*inner*broken;
        vec3 color=light+edge*.13;
        if(wave.z>.5){
          float sector=mod(a+.3927,.7854)-.3927;
          float square=abs(r*cos(mod(a+.7854,1.5708)-.7854)-.472);
          float glyph=line(abs(sector)*1.4+abs(r-.76)-.165,.017);
          float spokes=line(sector,.015)*smoothstep(.69,.74,r)*(1.-smoothstep(.89,.98,r));
          float lace=line(r-.47,.014)+line(r-.35,.024)+line(square,.014);
          strength+=.72*lace+glyph+spokes;
          color=mix(color,vec3(1.,.68,.24),.58*glyph+.26*spokes);
        }
        gl_FragColor=vec4(color,strength*wave.x);
        ${emit(.59)}
      }`,
  }), capacity, 14)
  mesh.visible = false
  const transform = new T.Matrix4(), scale = new T.Vector3()
  return {
    reset() { mesh.count = 0; mesh.visible = false },
    add(at: T.Vector3, direction: T.Quaternion, color: T.Color, radius: number, power: number, t: number, sigil: boolean) {
      const i = mesh.count++
      transform.compose(at, direction, scale.setScalar(radius))
      mesh.setMatrixAt(i, transform)
      mesh.setColorAt(i, color)
      pulse.setXYZ(i, power, t, sigil ? 1 : 0)
    },
    upload() { pulse.needsUpdate = true; commit(mesh) },
    dispose() {
      mesh.removeFromParent()
      mesh.material.dispose()
      mesh.dispose()
      ring.dispose()
    },
  }
}

export function createEffects(scene: T.Scene, low: boolean, lighting: Lighting) {
  const capacity = low ? 168 : 288
  const waves = createWaves(scene, capacity)
  const sparks = createSparks(scene, low)
  const random = randomStream(197)
  const pool = Array.from({ length: capacity }, () => ({
    origin: new T.Vector3(), rotation: new T.Quaternion(), color: new T.Color(),
    start: -1, life: 1, gain: 1, halo: 1, wave: 0, sigil: false, explosion: false,
  }))
  const rgb = new T.Color(), direction = new T.Vector3()
  const sigils = 4
  let next = 0, nextSigil = 0
  function pulse(pos: Vec3, color: T.Color, now: number, life: number, gain: number, halo: number, wave: number, sigil = false) {
    // A simultaneous wave of summons cannot evict the staff's release mark.
    const p = pool[sigil ? nextSigil++ % sigils : sigils + next++ % (capacity - sigils)]
    p.origin.copy(pos)
    p.origin.y = Math.max(.04, p.origin.y)
    p.rotation.copy(HORIZONTAL)
    p.color.copy(color)
    p.start = now
    p.life = life
    p.gain = gain
    p.halo = halo
    p.wave = wave
    p.sigil = sigil
    p.explosion = false
    return p
  }
  function release(origin: Vec3, aim: Vec3, ground: boolean, tint: Color, now: number) {
    linear(tint, rgb)
    const p = pulse(origin, rgb, now, .65, 1.38, ground ? 2.95 : 1.72, ground ? 1.85 : .85, true)
    if (!ground) {
      direction.subVectors(aim, origin)
      if (direction.lengthSq() < 1e-6) direction.set(0, 0, -1)
      p.rotation.setFromUnitVectors(NORMAL, direction.normalize())
    }
    sparks.burst(origin, rgb, now, ground ? 58 : 34, 3.2, .93, .64, .19)
  }
  function tick(frame: WorldFrame, traces: ReadonlyMap<number, BodyTrace>, now: number) {
    let pending = frame.effects.length
    let budget = Math.max(pending, low ? 640 : 1250)
    const density = Math.min(1, Math.sqrt(12 / Math.max(1, frame.effects.length)))
    for (const { type, position, color, strength, radius, surfaceNormal } of frame.effects) {
      pending--
      if (strength <= 0) continue
      const q = strength
      linear(color, rgb)
      let n = 0, speed = 1, gravity = 1.3, ttl = .8, size = .16
      if (type === 'particles') {
        n = q
        speed = 2.87 + Math.min(1.6, .018 * q)
        gravity = 1.8
        ttl = 1.24
        size = .205
      } else if (type === 'light') {
        const gain = Math.min(1.74, q * .154) * density
        pulse(position, rgb, now, .46, gain, .98 + Math.sqrt(q) * .47, 0)
        if (frame.effects.length > capacity - sigils) {
          n = 1
          speed = gravity = 0
          size = .12 + Math.sqrt(q) * .06
          ttl = .46
        }
      } else if (type === 'summon' || type === 'destroy') {
        const start = type === 'summon'
        // A 45 mm packet already has a luminous trail and a contact flash.
        // Avoid five extra overlapping rings at the staff and at impact.
        if (q < .1) continue
        n = Math.ceil((start ? 12 : 24) * density)
        speed = (start ? 1.24 : 2.65) + q
        gravity = start ? -.66 : .38
        pulse(position, rgb, now, .55, (start ? .57 : .91) * density, .94 + q, .43 + q * 2.94)
      } else if (type === 'explosion') {
        const reach = radius ?? 0
        const gain = surfaceNormal ? Math.min(1, Math.sqrt(q / 128)) : 1
        n = reducedMotion?.matches ? 0 : Math.ceil((26 + 10 * reach) * density * (low ? .5 : 1) * gain)
        speed = reach * 1.4
        ttl = 1.1
        size = .21
        const wave = pulse(position, rgb, now, .96, 1.14 * density * gain, .85 + .44 * reach, reach / .87)
        wave.explosion = true
        if (surfaceNormal) wave.rotation.setFromUnitVectors(NORMAL, direction.copy(surfaceNormal).normalize())
      } else if (type === 'impact' || type === 'impulse') {
        const weight = Math.min(1.65, .32 * Math.sqrt(q))
        n = Math.ceil(weight * 22 * density)
        speed = 1.4 + weight * 3.4
        gravity = 2.3
        size = .195
        pulse(position, rgb, now, .29 + weight * .25, weight * density, .83 + weight, weight * 2.34)
      }
      if (n > 0) {
        // Give every emission a visible sample before spending the rest on
        // larger bursts, including any explosions at the end of the queue.
        n = Math.min(budget - pending, n)
        sparks.burst(position, rgb, now, n, speed, ttl, gravity, size)
        budget -= n
      }
    }
    for (const { body, tint } of traces.values()) {
      if (budget <= 0) break
      if (body.shape === 'Cube' || body.shape === 'Stone') continue
      const v = body.velocity
      const speed = Math.hypot(v.x, v.y, v.z)
      if (random() < Math.min(.73, .115 + speed * .071)) {
        sparks.burst(body.position, tint, now, 1, .76, .84, -.28, .134)
        budget--
      }
    }
  }
  function upload(now: number, height: number) {
    sparks.upload(now, height)
    waves.reset()
    for (const p of pool) {
      if (p.start < 0) continue
      const t = (now - p.start) / p.life
      if (t >= 1) { p.start = -1; continue }
      const power = p.gain * (1 - t)
      const r = p.halo * (.73 + t * .59)
      lighting.flare(p.origin, p.color, r, power * (1 - t), t * .46)
      if (p.origin.y < 6) lighting.pool(p.origin, p.color, r, .38 * power / (1 + p.origin.y))
      if (p.wave) {
        const radius = p.explosion ? p.wave * explosionScale(t) : .09 + p.wave * (1 - Math.pow(1 - t, 3))
        waves.add(p.origin, p.rotation, p.color, radius, power, t, p.sigil)
      }
    }
    waves.upload()
  }
  return {
    release, tick, upload,
    reset() {
      for (const p of pool) p.start = -1
      next = nextSigil = 0
      sparks.reset()
      waves.reset()
    },
    dispose() { sparks.dispose(); waves.dispose() },
  }
}
