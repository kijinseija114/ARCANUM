import * as T from 'three'
import { directLights, TAU, type Uniforms } from './shared'

// Each voussoir has a separate top and a chamfer which catches the backlight.
function buildPaving() {
  const vertices: number[] = [], normals: number[] = [], patina: number[] = []
  const indices: number[] = []
  const courses = [
    [.001, 1.74, 1], [1.74, 3.96, 12], [3.96, 5.37, 24],
    [5.37, 6.41, 36], [6.41, 6.97, 24], [6.97, 8.87, 24],
    [8.87, 10.44, 36], [10.44, 12.92, 36], [12.92, 13.67, 48], [13.67, 14, 48],
  ]
  function vertex(a: number, r: number, y: number, nr: number, na: number, shade: number) {
    const x = Math.sin(a), z = -Math.cos(a)
    vertices.push(x * r, y, z * r)
    normals.push(x * nr - z * na, 1, z * nr + x * na)
    patina.push(shade)
  }
  for (const [j, [inner, outer, count]] of courses.entries()) {
    const n = Math.max(5, Math.ceil(200 / count))
    const bevel = .032
    for (let i = 0; i < count; i++) {
      const angle = (i + (j % 2 ? .5 : 0)) * TAU / count
      const share = TAU / count
      const variation = 1 + Math.sin(i * 78.345 + j * 12.543) * (j < 4 ? .05 : .114)
      let base = vertices.length / 3
      for (let k = 0; k < n + 3; k++) {
        const end = !k || k === n + 2, t = Math.min(1, Math.max(0, (k - 1) / n))
        for (let q = 0; q < 4; q++) {
          const edge = !q || q === 3
          const r = q < 2 ? inner + (q ? bevel : .004) : outer - (q === 2 ? bevel : .004)
          const a = angle + share * t + (1 - 2 * t) * (end ? .004 : bevel) / r * (count > 1 ? 1 : 0)
          const nd = (edge || end) ? -.033 : 0
          vertex(a, r, nd, edge ? (q ? 2 : -2) : 0, end && count > 1 ? (k ? 2 : -2) : 0,
            variation * (edge || end ? .17 : 1))
        }
        if (k) {
          for (let k2 = base; k2 < base + 3; k2++)
            indices.push(k2, k2 + 5, k2 + 1, k2, k2 + 4, k2 + 5)
          base += 4
        }
      }
    }
  }
  const geo = new T.BufferGeometry()
  geo.setIndex(indices)
  geo.setAttribute('position', new T.Float32BufferAttribute(vertices, 3))
  geo.setAttribute('normal', new T.Float32BufferAttribute(normals, 3))
  geo.setAttribute('shade', new T.Float32BufferAttribute(patina, 1))
  return geo
}

// Compass-rose brass inlays outside the programmable seal. The red and green
// channels describe metal coverage and luminous enamel separately.
function makeInlays() {
  const canvas = document.createElement('canvas')
  canvas.width = canvas.height = 2048
  const g = canvas.getContext('2d')!
  g.translate(1024, 1024)
  g.scale(2048 / 28, 2048 / 28)
  g.fillStyle = '#000'
  g.fillRect(-14, -14, 28, 28)
  g.strokeStyle = '#f00'
  g.fillStyle = '#f00'
  function circle(radius: number, thickness: number, x = 0, y = 0) {
    g.beginPath()
    g.arc(x, y, radius, 0, TAU)
    g.lineWidth = thickness
    g.stroke()
  }
  function path(width: number, ...p: number[]) {
    g.beginPath()
    g.moveTo(p[0], p[1])
    for (let i = 2; i < p.length; i += 2) g.lineTo(p[i], p[i + 1])
    if (!width) g.fill()
    else {
      g.lineWidth = width
      g.stroke()
    }
  }
  for (const [r, w] of [[1.67, .018], [5.32, .018], [6.33, .038], [6.51, .018],
  [6.82, .025], [6.91, .057], [7.05, .018], [8.81, .018], [10.36, .03],
  [10.51, .032], [12.86, .04], [13.08, .016], [13.5, .088], [13.91, .027]]) circle(r, w)
  for (let i = 0; i < 240; i++) {
    g.rotate(TAU / 240)
    path(i % 5 ? .015 : .04, 0, -6.55, 0, i % 5 ? -6.64 : -6.78)
    if (!(i % 2)) path(.035, 0, -13.43, 0, -13.31)
  }
  for (let i = 0; i < 24; i++) {
    g.rotate(TAU / 24)
    for (const sign of [-1, 1]) {
      g.save()
      g.scale(sign, 1)
      path(.02, 0, -8.72, .17, -8.29, .17, -7.49, .49, -7.1, .87, -7.02)
      path(.024, .11, -8.78, .38, -8.21, .38, -7.55, .62, -7.26)
      path(0, 0, -7.86, .09, -7.47, 0, -7.26)
      path(.03, .045, -10.57, .39, -11.26, .39, -12.27, .77, -12.8)
      path(0, 0, -10.97, .105, -11.27, 0, -12.42)
      g.restore()
    }
    if (i % 2) continue
    circle(.285, .032, 0, -9.65)
    circle(.353, .014, 0, -9.65)
    path(.025, 0, -8.97, .44, -9.65, 0, -10.32, -.44, -9.65, 0, -8.97)
    g.fillStyle = '#0f0'
    path(0, 0, -9.89, .127, -9.65, 0, -9.41, -.127, -9.65)
    g.fillStyle = '#f00'
  }
  const texture = new T.CanvasTexture(canvas)
  texture.flipY = false
  texture.anisotropy = 4
  return texture
}

const vertexShader = /* glsl */`
  attribute float shade;
  varying float vShade;
  varying vec3 vP, vN;
  void main(){
    vP = position;
    vN = normal;
    vShade = shade;
    gl_Position = projectionMatrix*modelViewMatrix*vec4(position,1.);
  }
`

const fragmentShader = /* glsl */`
  ${directLights}
  uniform sampler2D uNoise, uInlay;
  varying float vShade;
  varying vec3 vP, vN;
  void main(){
    vec2 st = vP.xz;
    vec3 V = normalize(cameraPosition - vP);
    vec3 stone = texture2D(uNoise,st*.148).rgb;
    vec3 grit = texture2D(uNoise,st*.587).rgb;
    vec2 uv = st/28. + .5;
    vec2 brass = texture2D(uInlay,uv).rg;
    float vein = texture2D(uNoise,st*vec2(.038,.112) + stone.r*.114 + grit.g*.015).r;
    float line = 1.-smoothstep(.0,.024,abs(vein - .38));
    vec3 N = normalize(vN+vec3(grit.g-.5,0.,grit.b-.5)*.13);
    vec3 L = normalize(vec3(-.48,.87,-1.));
    vec3 H = normalize(V+L);
    float specular = pow(max(dot(N,H),0.),34.);
    float rim = pow(1.-abs(dot(V,N)),3.);
    vec3 albedo = vec3(.062,.085,.149) * (.28 + stone.r*.64 + grit.g*.3 + stone.b*.22);
    albedo += (.016+grit.r*.038)*line*stone.b;
    float fresnel = smoothstep(-1.,1.,dot(N,L));
    float diffuse = .41 + fresnel*.61;
    vec3 col = (albedo * diffuse + vec3(.066,.145,.214)*specular*(.6+grit.g*.74)
      + vec3(.05,.12,.21)*rim) * vShade;
    vec3 gold = vec3(.77,.557,.283) * (.42 + .61*stone.g + .55*specular + .25*grit.b);
    col = mix(col,gold,brass.r*.69*vShade);
    col += brass.g * vec3(.89,.70,.34);
    #ifndef REDUCED
      col += illumination(vP,N,V)*vShade*.26;
    #endif
    float r = length(st);
    col += vec3(.03,.045,.063) * smoothstep(10.,14.,r);
    gl_FragColor=vec4(col,1.);
  }
`

export function addPlatform(scene: T.Scene, common: Uniforms, software: boolean) {
  const texture = makeInlays()
  const mat = new T.ShaderMaterial({
    defines: software ? { REDUCED: 1 } : {},
    uniforms: { ...common, uInlay: { value: texture } },
    vertexShader, fragmentShader,
  })
  const paving = new T.Mesh(buildPaving(), mat)
  scene.add(paving)
  const plinth = new T.Mesh(new T.CylinderGeometry(14, 13.8, .8, 176),
    new T.MeshBasicMaterial({ color: new T.Color(.026, .038, .064) }))
  plinth.position.y = -.45
  scene.add(plinth)
  return texture
}
