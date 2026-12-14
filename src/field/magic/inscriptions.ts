import * as T from 'three'
import type { Color, Vec3 } from '../../contracts'
import { batch, commit, stamp, TAU } from '../../rendering/shared'
import { contour } from '../regions/contour'
import { flat, type Height } from '../regions/height'
import { emit, linear, luminous, type Lighting } from './lighting'

export interface FieldSeal {
  id: number
  origin: Vec3
  radius: number
  tint: Color
  svg: string
  positions: readonly [string, number, number][]
  active: readonly string[]
  energy: number
}

// Keep the compiled diagram stationary. Only the illumination and the thin
// outer chapter ring move, so the executing node coordinates stay registered.
const engraving = /* glsl */`
  uniform float age, power, reveal;
  uniform vec3 tint;
  uniform sampler2D graph;
  varying vec2 uvp;
  const vec3 gold=vec3(1.,.54,.135);
  float line(float d,float w){
    float aa=max(fwidth(d),.0001);
    return (1.-smoothstep(.0,w+aa*.77,abs(d)))*min(1.,2.4*w/aa);
  }
  void main(){
    vec2 p=(uvp-.5)*vec2(2.32,-2.32);
    float r=length(p), a=atan(p.y,p.x);
    vec4 ink=texture2D(graph,.5*p+.5);
    // The source uses dark blue discs behind glyphs. Read premultiplied
    // channel coverage, preserving both thin wires and transparent gaps.
    float blue=smoothstep(.0,.24,ink.b-ink.r);
    float trace=max(.0,max(ink.r,ink.b*.82)-ink.a*.138);
    float flash=.5+.5*cos(17.*r-age*4.);
    float band=pow(.5+.5*cos(3.*a+2.7*age),4.);
    vec3 copper=mix(gold,vec3(1.,.87,.54),.18+band*.47);
    vec3 wiring=mix(vec3(.09,.7,1.),tint,.48);
    vec3 inkColor=mix(copper,wiring,blue);
    float lines=trace*(1.31+.49*flash+.38*band);
    float outer=line(r-.951,.004)+.72*line(r-.806,.0032)+.71*line(r-.202,.0038);
    float orbit=a-age*.16;
    float wedge=mod(orbit+.2617994,.5235988)-.2617994;
    float rim=line(r-1.028,.0036)*smoothstep(.036,.075,abs(wedge));
    float diamond=line(abs(wedge)+abs(r-1.028)*.69-.046,.0039);
    float bell=exp(-abs(r-.876)*19.)*(.062+.1*band);
    float rays=exp(-abs(r-.91)*9.)*pow(.5+.5*cos(a*12.),24.)*.29;
    float scan=exp(-abs(r-1.33*reveal)*42.)*(1.-reveal)*1.4;
    float glow=bell+rays+scan+.16*exp(-r*r*8.);
    float frame=.88*outer+(.38+.62*power)*(rim+diamond);
    float alpha=lines+frame+glow;
    vec3 radiance=inkColor*lines+copper*frame+mix(tint,gold,.24)*glow;
    float draw=1.-smoothstep(1.33*reveal,1.33*reveal+.11,r);
    gl_FragColor=vec4(radiance/max(alpha,.0001),alpha*draw*reveal*(.94+.21*power));
    ${emit(.78)}
  }`

const crown = /* glsl */`
  uniform float age, power, reveal;
  uniform vec3 tint;
  varying vec2 uvp;
  void main(){
    float h=uvp.y, x=uvp.x*12.;
    float taper=1.-h;
    float sector=abs(fract(x+.5)-.5);
    float strand=abs(fract(x*5.+sin(x*6.+age)*.29+h*.25)-.5);
    float ripple=.5+.5*cos(x*2.09+age*2.);
    float light=exp(-sector*19.)+exp(-strand*26.)*.55;
    float shaft=exp(-sector*112.)*(.22+.64*ripple);
    float filament=(.38*light+shaft)*pow(taper,3.4);
    float vapor=exp(-h*11.)*.095;
    // The twelve marks float just above the hour seals of the actual bezel.
    float lift=.12+.064*ripple+.052*sin(age*2.8+x*1.57);
    float kite=abs(h-lift)+sector*.83;
    float jewel=1.-smoothstep(0.,.006+fwidth(kite),abs(kite-.061));
    float star=exp(-kite*72.);
    float strandY=h-.109+.077*cos(x*6.283+age*.8);
    float thread=1.-smoothstep(0.,.005+fwidth(strandY),abs(strandY));
    float lace=(jewel*.53+star+thread*.28)*power*power;
    float opacity=(filament+vapor+lace)*(.24+.76*power)*smoothstep(.6,.96,reveal);
    gl_FragColor=vec4(mix(tint,vec3(1.,.64,.23),min(1.,.28+shaft*.51+lace)),opacity);
    ${emit(.36)}
  }`

function rasterize(svg: string, low: boolean) {
  const texture = new T.Texture()
  texture.flipY = false
  texture.premultiplyAlpha = true
  texture.anisotropy = low ? 2 : 4
  const image = new Image()
  const source = low ? svg.replace('width="2048" height="2048"', 'width="1024" height="1024"') : svg
  let url = URL.createObjectURL(new Blob([source], { type: 'image/svg+xml;charset=utf-8' }))
  function close() {
    image.onload = image.onerror = null
    if (url) URL.revokeObjectURL(url)
    url = ''
  }
  image.onload = () => {
    texture.image = image
    texture.needsUpdate = true
    close()
  }
  image.onerror = close
  image.src = url
  return {
    texture, references: 0,
    dispose() { close(); texture.dispose() },
  }
}

function createHighlights(scene: T.Scene) {
  const mesh = batch(scene, new T.PlaneGeometry(2, 2), new T.ShaderMaterial({
    ...luminous, side: T.BackSide,
    vertexShader: /* glsl */`
      varying vec3 light;
      varying vec2 p;
      varying float gain;
      void main(){
        gain=instanceMatrix[1][1];
        p=position.xy;
        light=instanceColor;
        vec3 at=instanceMatrix[3].xyz;
        at.xz+=instanceMatrix[0][0]*p;
        gl_Position=projectionMatrix*viewMatrix*vec4(at,1.);
      }`,
    fragmentShader: /* glsl */`
      varying vec3 light;
      varying vec2 p;
      varying float gain;
      void main(){
        float d=length(p);
        float wave=1.-smoothstep(.0,.066+fwidth(d),abs(d-.61));
        float pulse=.74*wave+exp(-d*d*5.);
        gl_FragColor=vec4(light+.13*wave,gain*pulse);
        ${emit(.62)}
      }`,
  }), 192, 8)
  mesh.visible = false
  return mesh
}

const MAX_SEALS = 8 // four in use and room for four simultaneous fade-outs
const GOLD = new T.Color(1, .57, .22)

export function createInscriptions(scene: T.Scene, low: boolean, lighting: Lighting) {
  const disc = new T.PlaneGeometry(2.32, 2.32)
  const pillars = new T.CylinderGeometry(1, 1, 1, 96, 1, true)
  const highlights = createHighlights(scene)
  const atlas = new Map<string, ReturnType<typeof rasterize>>()
  const seals = new Map<number, ReturnType<typeof create>>()
  const at = new T.Vector3()
  function create(spec: FieldSeal, height: Height) {
    const { svg } = spec
    let image = atlas.get(svg)
    if (!image) atlas.set(svg, image = rasterize(svg, low))
    image.references++
    const nodes = new Map<string, T.Vector2>()
    for (const [id, x, y] of spec.positions) {
      nodes.set(id, new T.Vector2((x - 500) / 500, (y - 500) / 500))
    }
    const uniforms = {
      age: { value: 0 }, reveal: { value: .01 }, power: { value: 0 },
      tint: { value: linear(spec.tint) }, graph: { value: image.texture },
    }
    const vertexShader = /* glsl */`
      varying vec2 uvp;
      void main(){
        uvp=uv;
        gl_Position=projectionMatrix*modelViewMatrix*vec4(position,1.);
      }`
    const surface = height === flat ? disc : new T.PlaneGeometry(2.32, 2.32, 36, 36)
    if (surface !== disc) contour(surface, spec.origin, spec.radius, height)
    const ground = new T.Mesh(surface, new T.ShaderMaterial({
      ...luminous, uniforms, vertexShader, fragmentShader: engraving,
    }))
    ground.rotation.x = -Math.PI / 2
    ground.renderOrder = 6
    const veil = new T.Mesh(pillars, new T.ShaderMaterial({
      ...luminous, side: T.DoubleSide, forceSinglePass: true,
      uniforms, vertexShader, fragmentShader: crown,
    }))
    veil.renderOrder = 7
    ground.visible = veil.visible = false
    scene.add(ground, veil)
    const pulses = new Map<string, number>()
    return {
      spec, ground, veil, uniforms, nodes, pulses, height, live: true,
      dispose() {
        ground.removeFromParent()
        veil.removeFromParent()
        ground.material.dispose()
        veil.material.dispose()
        if (surface !== disc) surface.dispose()
        if (--image.references === 0) { image.dispose(); atlas.delete(svg) }
      },
    }
  }
  function setCircles(list: readonly FieldSeal[], height = flat) {
    for (const state of seals.values()) state.live = false
    for (const spec of list) {
      let state = seals.get(spec.id)
      if (state && state.spec.svg !== spec.svg) {
        state.dispose()
        seals.delete(spec.id)
        state = undefined
      }
      if (!state) {
        if (seals.size >= MAX_SEALS) {
          const old = Array.from(seals.values()).find(s => !list.some(c => c.id === s.spec.id))
          if (!old) continue
          old.dispose()
          seals.delete(old.spec.id)
        }
        seals.set(spec.id, state = create(spec, height))
      }
      state.live = true
      state.spec = spec
      const { nodes, pulses, uniforms } = state
      for (let i = Math.max(0, spec.active.length - 24); i < spec.active.length; i++) {
        const id = spec.active[i]
        if (!nodes.has(id)) continue
        const start = pulses.get(id) ?? uniforms.age.value
        pulses.delete(id)
        pulses.set(id, uniforms.age.value - start > .42 ? uniforms.age.value : start)
        if (pulses.size > 24) pulses.delete(pulses.keys().next().value!)
      }
    }
  }
  function update(dt: number) {
    highlights.count = 0
    for (const [id, s] of seals) {
      const { ground, veil, spec, uniforms: u } = s
      const { x, z } = spec.origin, r = spec.radius
      const age = u.age.value += dt
      const raw = u.reveal.value + dt * (s.live ? 2.35 : -1.87)
      if (raw <= 0) {
        s.dispose()
        seals.delete(id)
        continue
      }
      const opacity = u.reveal.value = Math.min(1, raw)
      const power = u.power.value = T.MathUtils.clamp(spec.energy, 0, 1)
      const tint = linear(spec.tint, u.tint.value)
      ground.position.set(x, .038, z)
      ground.scale.setScalar(r)
      ground.visible = !!u.graph.value.image
      const h = (.47 + 2.78 * power * power) * opacity
      veil.position.set(x, s.height(x, z) + h * .5 + .038, z)
      veil.scale.set(.862 * r, h, .862 * r)
      veil.visible = opacity > .6
      lighting.pool(ground.position, tint, r * 1.46, -.49 * opacity)
      lighting.pool(ground.position, tint, r * .67, .11 * opacity)
      for (let i = 0; i < 12; i++) {
        const a = i * TAU / 12
        const lit = .5 + .5 * Math.sin(age * 3.34 + a * 3)
        at.set(x + Math.cos(a) * r * .862, .064, z + Math.sin(a) * r * .862)
        at.y += s.height(at.x, at.z)
        lighting.flare(at, GOLD, r * (.09 + lit * .12), (.36 + .51 * lit) * Math.max(0, 2 * opacity - 1), .04)
      }
      for (const [nodeId, start] of s.pulses) {
        const t = (age - start) / .45
        if (t >= 1) { s.pulses.delete(nodeId); continue }
        const point = s.nodes.get(nodeId)!
        const fade = opacity * (1 - t)
        at.set(x + r * point.x, .056, z + r * point.y)
        at.y += s.height(at.x, at.z)
        stamp(highlights, at, tint, r * (.046 + .073 * t), fade * .69, 1)
        lighting.flare(at, tint, .107 * r, .37 * fade, age * .64)
      }
    }
    commit(highlights)
  }
  function reset() {
    for (const state of seals.values()) state.dispose()
    seals.clear()
    highlights.count = 0
    highlights.visible = false
  }
  return {
    setCircles, update, reset,
    dispose() {
      reset()
      highlights.removeFromParent()
      highlights.material.dispose()
      highlights.geometry.dispose()
      highlights.dispose()
      disc.dispose()
      pillars.dispose()
    },
  }
}
