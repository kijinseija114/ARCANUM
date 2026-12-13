import * as T from 'three'
import { additive, batch, commit, randomStream, stamp, TAU, type Uniforms } from './shared'

const vaultShader = /* glsl */`
  uniform sampler2D uNoise;
  uniform float uClock;
  varying vec3 vRay;
  void main(){
    vec3 d=normalize(vRay);
    vec2 p=vec2(atan(d.x,-d.z)*.15915494,asin(d.y)*.15915494);
    vec3 warp=texture2D(uNoise,p*3.+vec2(.28,.39)).rgb;
    vec3 cloud=texture2D(uNoise,p*5. + vec2(.06*warp.r,.18*warp.r-.02*warp.g+uClock*.0009)).rgb;
    vec3 mist=texture2D(uNoise,p*9.+vec2(.83,.44)+cloud.r*.117).rgb;
    float arm=d.y+.185-.11*sin(p.x*25.)-.46*(cloud.r-.5);
    float nebula=exp(-abs(arm)*7.)*(.36 +.64*warp.g);
    float horizon=exp(-abs(d.y+.28)*4.);
    vec3 col=mix(vec3(.017,.018,.071),vec3(.099,.087,.257),warp.r);
    col+=vec3(.063,.111,.23)*horizon;
    col+=mix(vec3(.061,.283,.557),vec3(.36,.143,.442),warp.r)
      *nebula*(.4+cloud.g*.92+mist.r*.6);
    col+=vec3(.069,.236,.37)*pow(horizon,2.)*(warp.g*.85+cloud.r*.85);
    col+=vec3(.16,.21,.29)*pow(nebula,3.)*mist.g;
    float glow=length(d.xy+vec2(.01,.26));
    col+=vec3(.092,.36,.52)*exp(-glow*6.2);
    col+=vec3(.25,.38,.47)*max(0.,cloud.r+mist.g-.68)*exp(-abs(arm)*15.);
    gl_FragColor=vec4(col*vec3(.85,.88,.943),1.);
  }
`

// Low draw count for the entire colonnade. All geometry and corner lighting
// are baked once, including the steps, brass caps and faceted lanterns.
type Tint = [number, number, number]
const STONE: Tint = [.071, .077, .146]
const SLATE: Tint = [.121, .147, .231]
const GOLD: Tint = [.42, .264, .123]
const LIT: Tint = [1.24, .825, .363]
const BLUE: Tint = [.37, .8, 1.2]
const SHADE: Tint = [.041, .051, .087]

class Masonry {
  vertices: number[] = []
  colors: number[] = []
  normals: number[] = []
  indices: number[] = []
  private x = 0
  private z = 0
  private c = 1
  private s = 0

  at(angle: number, radius: number) {
    this.s = Math.sin(angle)
    this.c = Math.cos(angle)
    this.x = this.s * radius
    this.z = -this.c * radius
  }

  // Widths and depths here are half extents in a local radial frame.
  block(x: number, z: number, y: number, h: number, w: number, d: number, color: Tint,
    taper = 1, cut = .22) {
    const bevel = Math.min(w, d) * cut
    const X = [-w + bevel, w - bevel, w, w, w - bevel, -w + bevel, -w, -w]
    const Z = [d, d, d - bevel, -d + bevel, -d, -d, -d + bevel, d - bevel]
    const base = this.vertices.length / 3
    const add = (a: number, b: number, t: number, nx: number, ny: number, nz: number) => {
      this.vertices.push(this.x + a * this.c - b * this.s, t, this.z + b * this.c + a * this.s)
      this.colors.push(...color)
      this.normals.push(nx * this.c - nz * this.s, ny, nz * this.c + nx * this.s)
    }
    for (let i = 0; i < 8; i++) {
      const j = (i + 1) % 8
      const dx = X[j] - X[i], dz = Z[j] - Z[i], k = 1 / Math.hypot(dx, dz)
      const nx = -dz * k, nz = dx * k, ny = (X[i] * nx + Z[i] * nz) * (1 - taper) / h
      add(x + X[i], z + Z[i], y, nx, ny, nz)
      add(x + X[j], z + Z[j], y, nx, ny, nz)
      add(x + X[j] * taper, z + Z[j] * taper, y + h, nx, ny, nz)
      add(x + X[i] * taper, z + Z[i] * taper, y + h, nx, ny, nz)
      const a = base + i * 4
      this.indices.push(a, a + 1, a + 2, a, a + 2, a + 3)
    }
    for (let i = 0; i < 8; i++) add(x + X[i] * taper, z + Z[i] * taper, y + h, 0, 1, 0)
    for (let i = 1; i < 7; i++) this.indices.push(base + 32, base + 32 + i, base + 33 + i)
  }

  tower(angle: number, distance: number, h: number, w: number, rnd: () => number) {
    this.at(angle, distance)
    const top = h - w * 2
    this.block(0, 0, -50, 50 + top, w, w * 1.09, SHADE, .67)
    this.block(0, 0, top, .27 * w, w * 1.16, w * 1.19, STONE)
    this.block(0, 0, top + .27 * w, 1.86 * w, w * .85, w * .93, STONE, .04)
    if (distance > 95) return
    this.block(0, 0, top + .51 * w, .07 * w, w * .98, w, SLATE)
    for (const sign of [-1, 1]) {
      const y = top - w * (.36 + rnd() * 1.36)
      this.block(w * .68 * sign, .37 * w, -50, 50 + y, w * .26, w * .31, STONE)
      this.block(w * .68 * sign, .37 * w, y, w * 1.35, w * .32, w * .37, STONE, .028)
      this.block(.54 * sign * w, 1.1 * w, y - 3 * w, w * 2, w * .023, w * .038,
        rnd() < .57 ? [.72, .48, .25] : [.115, .293, .456])
    }
  }

  arch(radius: number, spring: number, thickness: number, depth: number, z: number, color: Tint) {
    const slices = 40
    for (let face = 0; face < 4; face++) {
      for (let i = 0; i <= slices; i++) {
        const theta = i * Math.PI / slices, c = Math.cos(theta), s = Math.sin(theta)
        const front = face < 2
        const sign = face % 2 ? -1 : 1
        const a = this.vertices.length / 3
        for (const edge of [-1, 1]) {
          const r = radius + (front ? edge : sign) * thickness
          const d = z + depth * (front ? sign : edge)
          const x = c * r
          this.vertices.push(this.x + x * this.c - d * this.s, spring + s * r * .94, this.z + d * this.c + x * this.s)
          this.normals.push(front ? -sign * this.s : sign * c * this.c, front ? 0 : sign * s, front ? sign * this.c : sign * c * this.s)
          this.colors.push(...color)
        }
        if (i) this.indices.push(a - 2, a - 1, a, a, a + 1, a - 1)
      }
    }
  }

  pillar(angle: number, distance: number, h: number, w: number) {
    this.at(angle, distance)
    this.block(0, 0, -34, 33.7, w * 1.48, w * 1.39, SHADE, .81)
    this.block(0, 0, -.37, .48, w * 1.37, w * 1.26, SLATE, .92)
    this.block(0, 0, .11, .09, w * 1.26, w * 1.17, GOLD)
    this.block(0, 0, .2, .51, w * 1.26, w * 1.17, STONE, .84)
    this.block(0, 0, .71, .13, w * 1.1, w * 1.1, SLATE)
    this.block(0, 0, .84, .08, w * 1.1, w * 1.1, GOLD, .93)
    this.block(0, 0, .92, h - .92, w, w, STONE, .88)
    for (let j = 1; j < 4; j++) {
      this.block(0, 0, .88 + j * (h - .9) / 4, .043, w * 1.038, w * 1.038, SHADE)
      this.block(0, 0, .923 + j * (h - .9) / 4, .018, w * 1.01, w * 1.01, SLATE)
    }
    this.block(0, 0, h, .21, w * 1.05, w * 1.05, SLATE)
    this.block(0, 0, h + .21, .09, w * 1.08, w * 1.08, GOLD)
    this.block(0, 0, h + .3, .46, w, w, STONE, .69)
    this.block(0, 0, h + .76, .14, w * .79, w * .79, SLATE)
    this.block(0, 0, h + .9, 1.8 * w, w * .63, w * .63, SHADE, .022)
    for (const s of [-1, 1]) {
      this.block(s * w * .77, .64 * w, .85, h + .62, w * .16, w * .31, SLATE, .72)
      this.block(s * w * .77, .64 * w, h + 1.47, w * 1.1, w * .12, w * .27, GOLD, .02)
      this.block(s * w * .54, w, .92, h - .85, .031, .057, GOLD)
      this.block(s * w * .36, w, 1.21, h - 1.49, .018, .024, SLATE)
    }
    const diamondY = Math.min(h * .49 + .79, 3.73)
    this.block(0, w * .977, 1.18, h - 1.44, w * .29, .083, SHADE)
    this.block(0, w * 1.066, 1.35, h - 1.85, .014, .011, GOLD)
    for (const sign of [-1, 1]) {
      this.block(0, w * 1.09, diamondY, sign * w * .86, w * .26, .102, GOLD, .021, .76)
      this.block(0, w * 1.18, diamondY, sign * w * .59, w * .153, .093, LIT, .019, .76)
    }
    this.block(0, w * 1.074, 1.59, .63, .021, .014, LIT)
    for (const s of [-1, 1]) {
      this.block(s * w * .68, w * .96, 1.03, .31, w * .123, w * .16, GOLD, .73)
      this.block(s * w * .715, w * .915, 1.35, 1.89, w * .086, w * .099, SLATE, .53)
      this.block(s * w * .715, w * .915, 3.24, .62, w * .051, w * .089, GOLD, .02)
      this.block(s * w * .69, w * .997, 1.39, .97, w * .023, w * .036, BLUE, .23)
      this.block(s * w * .16, w * 1.053, diamondY - .122, .244, .016, .08, LIT)
    }
  }

  build() {
    const geometry = new T.BufferGeometry()
    geometry.setAttribute('position', new T.Float32BufferAttribute(this.vertices, 3))
    geometry.setAttribute('normal', new T.Float32BufferAttribute(this.normals, 3))
    geometry.setAttribute('tint', new T.Float32BufferAttribute(this.colors, 3))
    geometry.setIndex(this.indices)
    return geometry
  }
}

const ruinsShader =/* glsl */`
  uniform sampler2D uNoise;
  varying vec3 vP, vN, vC;
  void main(){
    vec3 N=normalize(vN);
    vec3 view=cameraPosition-vP;
    if(dot(vP.xz,cameraPosition.xz) > 50. && length(vP.xz)>14.1 && vP.y>-.1) discard;
    vec2 pos=vec2(vP.x+vP.z*.67,vP.y);
    vec3 grain=texture2D(uNoise,pos*.23).rgb;
    vec3 cloud=texture2D(uNoise,pos*.036).rgb;
    float key=max(0.,dot(normalize(vec3(-.7,.45,-.8)),N));
    float fresnel=pow(1.-abs(dot(N,normalize(view))),3.);
    vec3 col=vC*(.21+key*.98+grain.r*.469+grain.b*.28);
    col+=vec3(.059,.15,.26)*fresnel;
    col+=vec3(.043,.094,.16)*key*grain.g*grain.r;
    if(max(vC.r,vC.b)>.69) col=vC;
    float dist=length(view);
    float fog=clamp(1.-exp(-max(0.,dist-29.)*.027-max(-vP.y,0.)*.041),0.,1.);
    vec3 mist=mix(vec3(.136,.14,.331),vec3(.139,.387,.58),.5+.5*sin(vP.x*.099+1.));
    mist+=.115*(cloud.r-.5);
    mist+=vec3(.147,.279,.362)*exp(-abs(vP.x)*.08)*(.45+.55*cloud.r);
    col=mix(col,mist,fog*(.84+.12*cloud.g));
    if(dist>53.){
      vec2 blocks=fract(pos*vec2(.897,.68));
      float candle=step(.703,grain.r)*step(.963,blocks.x)*step(.61,blocks.y);
      col+=vec3(.51,.27,.083)*candle;
    }
    float edgeMist=exp(-abs(vP.y+1.66)*.36)*smoothstep(29.,47.,dist);
    col+=vec3(.056,.145,.216)*edgeMist*cloud.g;
    gl_FragColor=vec4(col,1.);
  }
`

function addStardust(scene: T.Scene, common: Uniforms) {
  const coords: number[] = [], colors: number[] = []
  const rng = randomStream(244)
  for (let i = 0; i < 6200; i++) {
    const r = 26 + rng() * 44, a = rng() * TAU, y = (rng() - .49) * 1.09 * r
    coords.push(r * Math.sin(a), y, r * Math.cos(a))
    const l = .38 + rng() * .79
    colors.push(l * (.69 + rng() * .37), l * .883, l)
  }
  const geo = new T.BufferGeometry()
  geo.setAttribute('position', new T.Float32BufferAttribute(coords, 3))
  geo.setAttribute('tint', new T.Float32BufferAttribute(colors, 3))
  const mat = new T.ShaderMaterial({
    uniforms: common, ...additive,
    vertexShader: `
      uniform float uClock,uScale;
      attribute vec3 tint;
      varying vec3 vC;
      void main(){
        vec4 p=modelViewMatrix*vec4(position,1.);
        gl_Position=projectionMatrix*p;
        gl_PointSize=clamp(uScale*(.093+.21*pow(tint.b,6.))/-p.z,1.4,8.);
        vC=tint*(.71+.29*sin(uClock*1.1+position.y*13.));
      }`,
    fragmentShader: `
      varying vec3 vC;
      void main(){
        vec2 q=gl_PointCoord-.5;
        gl_FragColor=vec4(vC*exp(-dot(q,q)*23.),1.);
      }`,
  })
  const particles = new T.Points(geo, mat)
  particles.renderOrder = 1
  scene.add(particles)
}

function addTempleLights(scene: T.Scene, common: Uniforms) {
  const glow = batch(scene, new T.PlaneGeometry(2, 2), new T.ShaderMaterial({
    ...additive, uniforms: common,
    vertexShader: `
      varying vec2 q;
      varying vec3 vC;
      varying float phase;
      void main(){
        vec3 p=instanceMatrix[3].xyz;
        vec4 eye=viewMatrix*vec4(p,1.);
        eye.xy+=position.xy*vec2(instanceMatrix[0][0],instanceMatrix[1][1]);
        eye.z+=.42;
        phase=p.x;
        vC=instanceColor;
        if(dot(p.xz,cameraPosition.xz)>50.)vC=vec3(0.);
        q=position.xy;
        gl_Position=projectionMatrix*eye;
      }`,
    fragmentShader: `
      varying vec2 q;
      varying vec3 vC;
      varying float phase;
      uniform float uClock;
      void main(){
        float r=dot(q,q);
        float intensity=.902+.098*sin(phase+uClock*3.24);
        float flare=exp(-abs(q.x)*55.-abs(q.y)*3.61);
        vec3 col=vC*(exp(-r*6.)*.47+exp(-r*79.)*.68+.36*flare)*intensity;
        gl_FragColor=vec4(col,1.);
      }`,
  }), 24, 3)
  const cool = new T.Color(.081, .617, 1)
  const warm = new T.Color(.634, .298, .061)
  for (let i = 0; i < 12; i++) {
    const a = (i + .5) * TAU / 12
    stamp(glow, { x: 14.58 * Math.sin(a), y: 1.281, z: -14.58 * Math.cos(a) }, cool, 1.21, 1.48, 1)
  }
  for (let i = 0; i < 8; i++) {
    const a = (i + .5) * TAU / 8
    stamp(glow, { x: 18.14 * Math.sin(a), y: 3.73, z: -18.14 * Math.cos(a) }, warm, 1.81, 2.51, 1)
  }
  commit(glow)
}

export function addTemple(scene: T.Scene, common: Uniforms) {
  const sky = new T.Mesh(new T.SphereGeometry(170, 48, 28),
    new T.ShaderMaterial({
      side: T.BackSide, depthWrite: false, uniforms: common,
      vertexShader: `
        varying vec3 vRay;
        void main(){
          vRay=position-cameraPosition;
          gl_Position=projectionMatrix*modelViewMatrix*vec4(position,1.);
        }`,
      fragmentShader: vaultShader,
    }))
  sky.renderOrder = 3
  scene.add(sky)
  const geo = new Masonry()
  const rng = randomStream(578)
  for (let i = 0; i < 195; i++) {
    const angle = (i + rng() * .81) * TAU / 195
    const r = 54 + rng() * 68
    const h = -24 + rng() * 18 + Math.cos(7 * angle) * 2.25
    geo.tower(angle, r, h, .64 + rng() * 1.88, rng)
  }
  for (let i = 0; i < 19; i++) {
    const a = (i + .5) * TAU / 19
    geo.pillar(a, 36 + rng() * 6, 1.65 + rng() * 4.57, .58 + rng() * .77)
  }
  for (let i = 0; i < 8; i++) {
    const a = (i + .5) * TAU / 8
    geo.pillar(a, 19.27, 8.9, .92)
    geo.at(i * TAU / 8, 17.81)
    geo.arch(7.39, 3.41, .43, .34, 0, STONE)
    geo.arch(7.39, 3.41, .27, .117, .422, SLATE)
    geo.arch(7.07, 3.41, .054, .127, .428, GOLD)
    geo.arch(6.61, 3.41, .084, .153, 0, GOLD)
    geo.arch(6.36, 3.41, .046, .072, 0, SLATE)
  }
  for (let i = 0; i < 12; i++) {
    const a = (i + .5) * TAU / 12
    geo.at(a, 14.58)
    geo.block(0, 0, -8, 8.23, .83, .985, STONE, .81)
    geo.block(0, 0, .23, .056, .724, .821, GOLD, .95)
    geo.block(0, 0, .286, .45, .677, .767, SLATE, .61)
    geo.block(0, 0, .736, .086, .51, .547, GOLD)
    geo.block(0, 0, .822, .15, .467, .52, STONE, .49)
    geo.block(0, 0, .972, .087, .266, .27, GOLD)
    geo.block(0, 0, 1.059, .43, .108, .108, BLUE, .016)
    for (const sign of [-1, 1]) geo.block(.246 * sign, 0, .972, .341, .049, .049, GOLD, .13)
    geo.at(a, 15.03)
    geo.block(0, 0, -.196, .39, 3.91, .41, STONE)
    geo.block(0, 0, .193, .031, 3.91, .43, GOLD)
    geo.block(0, 0, .224, .066, 3.91, .4, SLATE)
  }
  const ruins = new T.Mesh(geo.build(), new T.ShaderMaterial({
    uniforms: common, side: T.DoubleSide,
    vertexShader: `
      attribute vec3 tint;
      varying vec3 vP, vN, vC;
      void main(){
        vP=position; vC=tint; vN=normal;
        gl_Position=projectionMatrix*modelViewMatrix*vec4(position,1.);
      }`,
    fragmentShader: ruinsShader,
  }))
  scene.add(ruins)
  addTempleLights(scene, common)
  addStardust(scene, common)
}
