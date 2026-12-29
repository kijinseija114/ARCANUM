import * as T from 'three'
import type { Daylight } from './daylight'
import { Masonry, tint } from './geometry'
import type { Point } from './geometry'
import { dice, tau } from './paint'
import type { Glow } from './shops'

// The playable square remains level. Through the gap between the ridges,
// the north road continues over a bridge towards the floating observatory.
export function elevation(x: number, z: number) {
  const distance = Math.max(Math.abs(x), Math.abs(z)) - 23
  const channel = Math.min(1, Math.max(0, (Math.abs(x) - 4.8) / 12))
  const wave = .74 + .21 * Math.sin(.29 * x + .11 * z) + .22 * Math.cos(.38 * z - .13 * x)
  const rise = Math.min(10, Math.max(0, distance * .41)) * wave
  const ridge=z < 0 ? rise * channel - .48 * (1 - channel) - .16 : rise - .16
  // The first seven metres on the far bank now belong to the connected
  // district. Its terrain, instead of a decorative hill, closes the gap.
  if(Math.abs(x)<23&&Math.abs(z)>23)return Math.min(ridge,-.48+Math.max(0,Math.abs(z)-30)*.85)
  return ridge
}

function hills(m: Masonry) {
  const rand = dice(4567)
  const segments = m.low ? 88 : 144
  const radii = [22, 24.1, 26.5, 29.7, 34, 40, 47, 56, 69, 84]
  const colors = [0x405767, 0x4c695b, 0x6f8e71, 0x536e70, 0x43586a, 0x39546a, 0x3a5162, 0x4b567c, 0x45567b, 0x9484b1]
  const point = (i: number, r: number): Point => {
    const a = tau * i / segments
    const c = Math.cos(a), s = Math.sin(a)
    const t = r / Math.max(Math.abs(c), Math.abs(s))
    return [c * t, elevation(c * t, s * t), s * t]
  }
  for (let k = 1; k < radii.length; k++) {
    const a = radii[k - 1], b = radii[k]
    for (let j = 0; j < segments; j++) {
      const scale = .78 + rand() * .38
      m.quad(point(j, a), point(j + 1, a), point(j + 1, b), point(j, b), tint(colors[k - 1], scale), undefined, tint(colors[k], scale))
    }
  }
  for (let i = 0; i < (m.low ? 54 : 110); i++) {
    const t = rand() * tau
    const c = Math.cos(t), s = Math.sin(t), r = 23.4 + rand() * 4.7
    const x = r * c / Math.max(Math.abs(c), Math.abs(s)), z = r * s / Math.max(Math.abs(c), Math.abs(s))
    if (Math.abs(x) < 4.3||Math.abs(x)<23&&Math.abs(z)>23) continue
    const h = rand() * .74 + .45, y = elevation(x, z)
    m.beam([x, y - .29, z], [x + .33 * h, y + h * .69, z], h * 1.21, h * .67, 0x6a728a, 5, 0x9296a1)
    m.beam([x + .33 * h, y + h * .69, z], [x + .22 * h, y + h * .87, z], h * .67, 0, 0x697f73, 5)
  }
}

function bridge(m: Masonry, glows: Glow[]) {
  const span = 16, red = 0xc35452, navy = 0x35355a, gold = 0xffb95e
  const z = (i: number) => -25.7 - 1.48 * i
  const y = (i: number) => 1.56 * Math.sin(i * Math.PI / span)
  for (let i = 0; i < span; i++) {
    const f = z(i), b = z(i + 1), a = y(i), v = y(i + 1)
    for (let j = 0; j < 6; j++) {
      const d = j / 6, e = (j + 1) / 6
      const p = a + (v - a) * d, q = a + (v - a) * e, r = f + (b - f) * d, s = f + (b - f) * e
      m.quad([-2, p, r], [2, p, r], [2, q, s], [-2, q, s], j % 2 ? 0x71536b : 0x7f5d72, undefined, 0x966f77)
    }
    for (const s of [-1, 1]) {
      const x = s * 2
      m.quad([x, a - .45, f], [x, v - .45, b], [x, v, b], [x, a, f], navy)
      m.box(x, a + .31, f, .16, 1.35, .16, red)
      m.box(x, a + .99, f, .22, .12, .22, gold)
      for (const h of [.27, .83]) m.beam([x, a + h, f], [x, v + h, b], .089, .089, red, 4)
      if (i % 3 === 0) {
        m.box(x, a + .68, f, .21, 2.09, .21, navy)
        m.box(x, a + 1.76, f, .45, .112, .45, red)
        m.box(x, a + 2.04, f, .36, .49, .36, tint(0xffbf65, 2.14))
        for (const t of [-1, 1]) m.box(x + t * .183, a + 2.04, f + .17, .032, .51, .032, navy)
        m.beam([x, a + 2.29, f], [x, a + 2.54, f], .52, .014, navy, 4)
        glows.push([[x, a + 2.04, f], 1.89])
      }
    }
  }
}

function southernGate(m: Masonry, glows: Glow[]) {
  m.frame(0, 0, 25.2)
  for (const s of [-1, 1]) {
    const x = 2.07 * s
    m.box(x, 2.25, 0, .38, 4.82, .39, 0xc65351)
    m.box(x, .45, 0, .53, .96, .53, 0x343356)
    m.box(x, 4.41, 0, .77, .22, .67, 0xf9bc65)
    m.beam([x, 3.1, 0], [x + s * .8, 4.4, 0], .087, .089, 0x803653, 5)
    m.box(x * .77, 2.99, 0, .07, .93, .073, 0x4a2c4b)
    m.box(x * .77, 2.54, 0, .42, .53, .42, tint(0xffbc63, 2.21))
    glows.push([[x * .77, 2.54, 25.2], 2.76])
    m.beam([x, 4.58, 0], [3.76 * s, 4.84, 0], .23, .17, 0x3d3452, 6)
  }
  m.box(0, 4.58, 0, 4.38, .43, .47, 0x363657)
  m.box(0, 3.59, 0, 5.88, .19, .24, 0xc3534d)
  m.box(0, 4.05, 0, .76, .99, .26, 0xfec36b)
  m.box(0, 4.05, 0, .68, .94, .28, 0x453457)
  for (let j = 0; j < 21; j++) m.box(0, .14 * j, 1.12 + j * .398, 4.07, .23, .432, 0x89829a)
  m.frame()
}

function tower(m: Masonry, x: number, base: number, z: number, k: number) {
  const night = 0x494471, rose = 0x97678a, light = 0xffcc92
  const beam = (y: number, h: number, a: number, b: number, color: number) => {
    m.beam([x, base + k * y, z], [x, base + k * (y + h), z], a * k, b * k, color, 8, color, false)
  }
  for (let i = 0; i < 3; i++) {
    const y = i * 1.83, r = 1.58 - i * .247
    beam(y, 1.47, r, r, rose)
    beam(y + .14, .17, r * 1.07, r * 1.07, night)
    beam(y + 1.21, .13, r * 1.17, r * 1.17, night)
    for (let j = 0; j < 8; j++) {
      const a = tau * (j + .5) / 8
      const u = x + .94 * r * k * Math.cos(a), v = z + .94 * r * k * Math.sin(a)
      m.beam([u, base + k * (y + .37), v], [u, base + k * (y + 1.05), v], .18 * k, .094 * k, light, 4, light, false)
    }
    beam(y + 1.39, .14, r * 1.35, r * 1.48, night)
    beam(y + 1.53, .44, r * 1.48, r * .89, night)
    beam(y + 1.48, .045, r * 1.51, r * 1.51, 0xe5ae8e)
  }
  beam(5.41, .64, 1.3, 1.89, night)
  beam(6.05, 1.62, 1.89, .55, night)
  beam(7.67, 1.58, .55, .091, night)
  beam(9.25, 1.46, .092, 0, 0xf6c584)
  beam(8.78, .12, .38, .38, 0xf7af7c)
}

interface Stream { x: number; y: number; z: number; width: number; length: number }

function island(m: Masonry, x: number, y: number, z: number, k: number, streams: Stream[], withTower: boolean) {
  const rand = dice(Math.round(x * 143))
  const dark = 0x544f7d, blue = 0x6d678f
  m.beam([x, y - 4.87 * k, z], [x, y - .43 * k, z], .22 * k, 4.35 * k, dark, 9, blue, false)
  m.beam([x, y - .48 * k, z], [x, y, z], 4.32 * k, 4.19 * k, 0x607294, 9, 0x66989e, false)
  m.beam([x, y, z], [x, y + .18 * k, z], 4.19 * k, .05, 0x709ba8, 9, 0x998ca9, false)
  for (let i = 0; i < 13; i++) {
    const a = tau * i / 13, r = 3.51 * k
    const dx = x + Math.cos(a) * r, dz = z + Math.sin(a) * r
    const t = rand() * 3 + .74
    m.beam([dx, y - k * t, dz], [dx, y - .35 * k, dz], .13 * k, .91 * k, blue, 5, dark, false)
    if (i % 3 === 0 || !withTower) {
      m.beam([dx, y - .44 * k, dz], [dx, y + (.93 + rand() * 1.33) * k, dz], .63 * k, .01, 0x47496d, 5, 0x4c6c83, false)
    }
  }
  if (withTower) {
    tower(m, x, y, z, 1.01 * k)
    tower(m, x - 2.59 * k, y, z + .81 * k, .51 * k)
    tower(m, x + 2.71 * k, y, z + .23 * k, .68 * k)
    for (let j = 0; j < 4; j++) {
      const offset = rand() * 7 - 3.5
      m.box(x + k * offset, y + .36 * k, z + 2.35 * k, 1.8 * k, .79 * k, 1.15 * k, 0x92809d)
      m.box(x + k * offset, y + .81 * k, z + 2.35 * k, 1.96 * k, .18 * k, 1.24 * k, 0x363a6a)
    }
  }
  for (const s of [-1, 1]) streams.push({ x: x + s * k * 1.72, y, z: z + 4.16 * k, width: (s < 0 ? 1.02 : .65) * k, length: (6.77 + rand()) * k })
}

function waterfall(parent: T.Group, streams: Stream[], time: T.IUniform, mist: T.IUniform<number>) {
  const m = new Masonry()
  for (const { x, y, z, width, length } of streams) {
    m.quad([x - width * .91, y - length, z], [x + width * .92, y - length, z], [x + width * .51, y, z], [x - width * .51, y, z], 0xffffff, [0, 0, 2048, 1024])
  }
  m.add(parent, new T.ShaderMaterial({
    transparent: true, depthWrite: false, side: T.DoubleSide, forceSinglePass: true,
    uniforms: { uClock: time, uMist: mist },
    vertexShader:/* glsl */`
      varying vec2 vUv;
      void main(){
        vUv=uv;
        gl_Position=projectionMatrix*modelViewMatrix*vec4(position,1.);
      }
    `,
    fragmentShader:/* glsl */`
      uniform float uClock,uMist;
      varying vec2 vUv;
      void main() {
        float y=vUv.y,x=vUv.x;
        float wave=.5+.5*sin(x*51.+sin(8.*y+2.*uClock)*.4);
        float glint=pow(.5+.5*sin(13.*y+uClock*4.+wave*4.),5.);
        float a=smoothstep(0.,.17,min(x,1.-x))*smoothstep(0.,.78,y);
        gl_FragColor=vec4(vec3(.47,.85,1.)+glint*.46,a*(.56+.35*wave)*(1.-uMist*.9));
        #include <colorspace_fragment>
      }
    `,
  }))
}

export function addHorizon(parent: T.Group, time: T.IUniform, glows: Glow[], low: boolean, light: Daylight) {
  const m = new Masonry(low)
  hills(m)
  bridge(m, glows)
  southernGate(m, glows)
  m.add(parent, new T.MeshBasicMaterial({ vertexColors: true, side: T.DoubleSide }))
  const streams: Stream[] = []
  island(m, 4.04, 7.79, -56, 1.052, streams, true)
  island(m, -14.26, 17.36, -50, .46, streams, false)
  island(m, 26.83, 22.58, -64, .86, streams, false)
  // The observatories sit above the normal ground fog. Higher banks of
  // mist and precipitation obscure them, including their dark silhouettes.
  const distant = new T.ShaderMaterial({
    vertexColors: true, side: T.DoubleSide,
    uniforms: { uAmbient: light.uAmbient, uMist: light.uMist, uHaze: light.uHaze },
    vertexShader: /* glsl */`
      uniform vec3 uAmbient,uHaze;
      uniform float uMist;
      varying vec3 vColor;
      void main() {
        vColor=mix(color*uAmbient,uHaze,.04+.91*uMist);
        gl_Position=projectionMatrix*modelViewMatrix*vec4(position,1.);
      }
    `,
    fragmentShader: /* glsl */`
      varying vec3 vColor;
      void main() {
        gl_FragColor=vec4(vColor,1.);
        #include <colorspace_fragment>
      }
    `,
  })
  m.add(parent, distant)
  island(m, 52.7, 12, 10, .87, streams, true)
  m.add(parent, distant)
  island(m, -54.1, 14, 14, 1.27, streams, true)
  m.add(parent, distant)
  island(m, -12, 18, 54, 1.06, streams, false)
  m.add(parent, distant)
  waterfall(parent, streams, time, light.uMist)
}
