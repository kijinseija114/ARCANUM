import * as T from 'three'
import type { PanelFrame } from '../contracts/world'
import { batch, commit, type Batch } from './shared'
import { glassFragment, glassVertex } from './chamber'

// Bake repeated architectural parts once. Only the transforms and the
// condition of panels are uploaded when the air solver advances.
const timber = 0x553545, oak = 0x98523a, brass = 0xedb259, iron = 0x483947
const blue = 0x296979, amber = 0xffdf89
const sides = [-1, 1]

class Joinery {
  private xyz: number[] = []
  private normals: number[] = []
  private finish: number[] = []
  private index: number[] = []
  private v = new T.Vector3()
  private color = new T.Color()
  private matrix = new T.Matrix4()
  add(g: T.BufferGeometry, rgb: number, x: number, y: number, z: number, angle = 0, style = 0) {
    const p = g.getAttribute('position'), n = g.getAttribute('normal'), start = this.xyz.length / 3
    this.matrix.makeRotationZ(angle).setPosition(x, y, z)
    this.color.setHex(rgb)
    for (let i = 0; i < p.count; i++) {
      this.v.fromBufferAttribute(p, i).applyMatrix4(this.matrix).toArray(this.xyz, this.xyz.length)
      this.v.fromBufferAttribute(n, i).transformDirection(this.matrix).toArray(this.normals, this.normals.length)
      this.finish.push(this.color.r, this.color.g, this.color.b, style)
    }
    for (let i = 0; i < (g.index?.count ?? p.count); i++) this.index.push(start + (g.index?.getX(i) ?? i))
    g.dispose()
  }
  box(x: number, y: number, z: number, w: number, h: number, d: number, color: number, angle = 0, style = 0) {
    this.add(new T.BoxGeometry(w, h, d), color, x, y, z, angle, style)
  }
  build() {
    const g = new T.BufferGeometry()
    g.setIndex(this.index)
    g.setAttribute('position', new T.Float32BufferAttribute(this.xyz, 3))
    g.setAttribute('normal', new T.Float32BufferAttribute(this.normals, 3))
    g.setAttribute('finish', new T.Float32BufferAttribute(this.finish, 4))
    return g
  }
}

function gable() {
  const a = new Joinery()
  a.box(0, 0, 0, 2.02, .12, 2.03, timber)
  // Gable heights are metres. The plan follows the structural roof plate.
  const height = (x: number) => .048 + .94 * Math.pow(Math.max(0, 1 - Math.abs(x) / 1.17), 1.41)
  for (const side of sides) {
    for (const end of sides) {
      // Braced corner posts and footings frame the plaster courses.
      a.box(.98 * side, -1.016, .971 * end, .099, 1.996, .127, timber)
      a.box(.984 * side, -2.158, .975 * end, .127, .604, .163, 0x69505d)
      a.box(.984 * side, -1.898, .975 * end, .132, .037, .168, brass, 0, 3)
      a.box(.926 * side, -.158, 1.012 * end, .046, .42, .051, timber, -.66 * side)
    }
    for (let i = 0; i < 8; i++) {
      const l = side * i * .146, r = side * (i + 1) * .146
      const x = (l + r) / 2, y = (height(l) + height(r)) / 2
      const angle = Math.atan((height(r) - height(l)) / (r - l))
      const span = Math.hypot(r - l, height(r) - height(l))
      a.box(x, y, 0, span + .023, .106, 2.32, i % 2 ? 0x276375 : 0x367f90, angle, 2)
      for (const end of sides) {
        if (i < 7) a.box(x, y * .45, end * .97, .147, y * 1.01, .06, i % 2 ? oak : 0xaa6246)
        a.box(x, y, end * 1.17, span + .03, .161, .06, timber, angle)
        a.box(x, y + .049, end * 1.204, span + .017, .031, .013, brass, angle, 3)
      }
    }
    a.box(0, .016, side * 1.019, 2.1, .163, .12, timber)
    a.box(0, .076, side * 1.09, 2.14, .025, .036, brass, 0, 3)
    for (const end of sides) a.box(.48 * end, .261, side * 1.012, .055, .63, .069, timber, .66 * end)
    // A warm inset four-point star echoes the village clock towers.
    a.add(new T.CylinderGeometry(.19, .19, .056, 16).rotateX(Math.PI / 2), iron, 0, .438, side * 1.029)
    a.add(new T.TorusGeometry(.174, .012, 5, 24), brass, 0, .438, side * 1.064, 0, 3)
    a.add(new T.CylinderGeometry(.157, .157, .011, 24).rotateX(Math.PI / 2), amber, 0, .438, side * 1.065, 0, 4)
    a.box(0, .438, side * 1.075, .115, .115, .012, timber, Math.PI / 4)
    a.box(0, .438, side * 1.08, .025, .312, .012, timber)
    a.box(0, .438, side * 1.08, .205, .025, .012, timber)
    a.box(side * 1.136, 0, 0, .106, .146, 2.38, timber)
    a.box(side * 1.166, .076, 0, .056, .056, 2.42, brass, 0, 3)
  }
  a.box(0, 1, 0, .108, .136, 2.47, timber)
  a.box(0, 1.078, 0, .067, .036, 2.48, brass, 0, 3)
  return a.build()
}

function panelGeometry(kind: string) {
  if (kind === 'roof') return gable()
  const a = new Joinery()
  if (kind === 'wall') {
    a.box(0, 0, 0, 2, 2, 2, 0xefd3ab, 0, 1)
  } else if (kind === 'jamb') {
    for (const s of sides) {
      a.box(s * 1.017, 0, 0, .153, 2.094, 2.92, timber)
      a.box(s * .965, 0, 0, .042, 2.01, 3.1, oak)
      a.box(0, s * 1.026, 0, 2.31, .089, 3.64, timber)
      a.box(0, s * 1.011, 0, 2.23, .033, 3.76, brass, 0, 3)
    }
  } else if (kind === 'door') {
    a.box(0, 0, 0, 1.87, 1.962, 1.59, timber)
    for (const s of sides) {
      for (let i = -3; i <= 3; i++)
        a.box(i * .244, 0, s * .826, .238, 1.81, .082, i % 2 ? blue : 0x326575)
      a.box(.794 * s, 0, 0, .111, 1.88, 1.86, oak)
      a.box(0, s * .878, 0, 1.72, .079, 1.89, oak)
      for (const y of [-.648, .648]) {
        a.box(-.36, y, s * .954, 1.08, .078, .10, iron)
        for (const x of [-.81, -.54, -.26, .05]) a.box(x, y, s * 1.02, .051, .031, .04, brass, .55, 3)
      }
      a.box(.589, .013, s, .137, .212, .14, brass, 0, 3)
      a.add(new T.SphereGeometry(.088, 8, 6), iron, .589, .013, s * 1.16)
      for (const sign of sides) {
        a.box(.159 * sign, .339, s * .93, .038, .384, .065, brass, .97 * sign, 3)
        a.box(.159 * sign, .125, s * .93, .038, .384, .065, brass, -.97 * sign, 3)
      }
    }
  } else {
    for (const sign of sides) {
      a.box(.876 * sign, 0, 0, .106, 1.854, 1.56, oak)
      a.box(0, .876 * sign, 0, 1.85, .105, 1.56, oak)
    }
    a.box(0, 0, 0, .061, 1.77, .72, iron)
    a.box(0, .38, 0, 1.77, .057, .72, iron)
    a.box(0, -.84, 0, .28, .077, 1.77, brass, 0, 3)
  }
  return a.build()
}

const vertex = /* glsl */`
  attribute vec4 finish;
  varying vec3 N, P, local, state;
  varying vec4 coat;
  void main(){
    mat3 m=mat3(instanceMatrix);
    vec3 lengths=vec3(dot(m[0],m[0]),dot(m[1],m[1]),dot(m[2],m[2]));
    N=normalize(m*(normal/lengths));
    P=(instanceMatrix*vec4(position,1.)).xyz;
    local=position;
    state=instanceColor;
    coat=finish;
    gl_Position=projectionMatrix*viewMatrix*vec4(P,1.);
  }
`

const fragment = /* glsl */`
  varying vec3 N, P, local, state;
  varying vec4 coat;
  void main(){
    vec3 n=normalize(N), v=normalize(cameraPosition-P);
    vec3 l=normalize(vec3(.48,.84,.62));
    float sunlight=max(0.,dot(l,n));
    float shine=pow(max(0.,dot(n,normalize(v+l))),32.);
    vec3 color=coat.rgb;
    float x=P.x+P.z, h=P.y;
    float grain=sin(19.*h+x*53.+sin(x*8.+4.7*h)*2.);
    if(coat.a==1.){
      // Rubble courses, timber sill and pale plaster share seams across
      // separate structural panels, including the breakable window apron.
      if(h<.54){
        float pitch=h*5.8;
        vec2 brick=fract(vec2(x*2.49+.5*floor(pitch),pitch));
        vec2 edge=min(brick,1.-brick);
        float face=smoothstep(.016,.058,min(edge.x,edge.y));
        color=mix(vec3(.08,.057,.084),vec3(.23,.162,.18)+grain*.028,face);
      }else if(h<.644 || h>2.276) color=vec3(.116,.043,.046);
      else color*=.92+.009*grain+.034*sin(h*17.+sin(x*8.))+.021*sin(74.*x+58.*h+grain);
      color*=1.-.35*smoothstep(1.84,2.43,h);
      if(state.y>.5){
        float cut=abs(local.y)+.094*sin(18.*x)+.06*grain;
        if(cut<.869) discard;
        color*=.51;
      }
    }else if(coat.a==2.){
      float tile=fract(local.z*6.6+floor(local.y*8.)*.5);
      color*=.59+.44*sin(tile*3.14159);
    }else color*=.94+.056*grain;
    if(state.x>.002){
      float a=abs(sin(x*9.+h*3.3+.8*sin(h*17.+x*5.)+.164*grain));
      float b=abs(sin(x*5.1-h*7.8+.4*sin(x*15.+h*12.)));
      float crack=1.-smoothstep(.0,.018+.143*state.x,min(a,b));
      color*=1.-crack*smoothstep(.01,.48,state.x)*.91;
    }
    vec3 light=mix(vec3(.37,.38,.52),vec3(1.11,1.03,.92),sunlight);
    light*=1.-.25*abs(n.x);
    color*=light;
    if(coat.a==3.) color+=vec3(.53,.42,.32)*shine;
    if(coat.a==4.) color+=coat.rgb*.68;
    #ifdef WORKSHOP
      color=sqrt(max(color,vec3(0.)));
    #endif
    gl_FragColor=vec4(color,1.);
    #include <colorspace_fragment>
  }
`

// Input pivots are measured in the panel frame. Rotate first, then apply
// the building yaw. The opening remains clear on both sides of the wall.
const vertical = new T.Vector3(0, 1, 0), horizontal = new T.Vector3(1, 0, 0)
const center = new T.Vector3(), size = new T.Vector3(), pivot = new T.Vector3()
const orient = new T.Quaternion(), turn = new T.Quaternion(), matrix = new T.Matrix4()
export function panelPose(p: PanelFrame, fixed = false) {
  orient.setFromAxisAngle(vertical, p.yaw)
  center.copy(p.center)
  size.copy(p.half)
  if (p.part === 'roof') size.y = 1
  if (!fixed && p.open && (p.part === 'door' || p.part === 'window')) {
    const door = p.part === 'door'
    pivot.set(door ? -p.half.x : 0, door ? 0 : p.half.y, 0)
    turn.setFromAxisAngle(door ? vertical : horizontal, -Math.PI / 2)
    center.copy(pivot).negate().applyQuaternion(turn).add(pivot).applyQuaternion(orient).add(p.center)
    orient.multiply(turn)
  }
  return matrix.compose(center, orient, size)
}

export function createBuildings(scene: T.Scene, workshop: boolean, seconds: T.IUniform<number>, structure?:(mat:T.Material)=>void) {
  const meshes = new Map<string, Batch>()
  const tint = new T.Color()
  function draw(kind: string, p: PanelFrame) {
    let mesh = meshes.get(kind)
    const glass = kind === 'glass'
    if (!mesh) {
      const material = new T.ShaderMaterial({
        vertexShader: glass ? glassVertex : vertex, fragmentShader: glass ? glassFragment : fragment,
        uniforms: { seconds }, defines: workshop ? { WORKSHOP: 1 } : {},
        transparent: glass, depthWrite: !glass, side: glass ? T.DoubleSide : T.FrontSide, forceSinglePass: true,
      })
      structure?.(material)
      mesh = batch(scene, glass ? new T.PlaneGeometry(1.72, 1.72) : panelGeometry(kind), material, 256, glass ? 12 : 0)
      mesh.name = 'Building ' + kind
      meshes.set(kind, mesh)
    }
    if (mesh.count >= mesh.instanceMatrix.count) return
    mesh.setMatrixAt(mesh.count, panelPose(p, kind === 'jamb'))
    const load=p.open || p.broken || !p.ratingPa?0:Math.min(1,p.stressPa/Math.max(.001,p.ratingPa*p.integrity))
    if (glass) tint.setRGB(0, 1 - p.integrity, -load)
    else tint.setRGB(1 - p.integrity, p.broken ? 1 : 0, load)
    mesh.setColorAt(mesh.count++, tint)
  }
  function reset() {
    for (const m of meshes.values()) { m.count = 0; m.visible = false }
  }
  function upload(panels: readonly PanelFrame[]) {
    reset()
    for (const p of panels) {
      if (p.hidden) continue
      if (p.part === 'door' || p.part === 'window') draw('jamb', p)
      if (p.broken && p.part !== 'wall') continue
      draw(p.part, p)
      if (p.part === 'window') draw('glass', p)
    }
    for (const m of meshes.values()) commit(m)
  }
  return { reset, upload, dispose() {
    for (const m of meshes.values()) {
      m.removeFromParent()
      m.geometry.dispose()
      m.material.dispose()
      m.dispose()
    }
    meshes.clear()
  } }
}
