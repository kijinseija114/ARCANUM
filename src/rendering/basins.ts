import * as T from 'three'
import type { BasinFrame, ColumnFrame, FuelPoolFrame, PanelFrame } from '../contracts/world'
import { batch, commit, stamp, type Batch } from './shared'

const COLUMN_LIMIT = 2048
const solid = (c: ColumnFrame) => !c.broken && !c.flooded && c.iceM >= .001
const corners = [[-1,-1], [-1,1], [1,1], [1,-1]]

// One tapered sector. Three sectors form a fractured slab in the floe's
// own reference frame. The rim and underside are visible when it rolls.
function iceFacet() {
  // An angular wedge cut from the parent plate. The two torn edges meet
  // near the centre, with a long, uneven chord along the exposed rim.
  const outline=[[-.083,-.92],[-.282,-.65],[-.82,-.27],[-.99,.069],[-.58,.67],
    [-.136,.99],[.55,.71],[.923,.06],[.58,-.41],[.421,-.38]]
  const p=[0,1,0,0,-1,0],indices:number[]=[]
  for(const [i,[x,z]] of outline.entries()) {
    const a=i*3+2,b=(i+1)%outline.length*3+2
    p.push(x*.913,1,z*.912,x,.57+.23*Math.sin(i*9.3),z,x*.93,-1,z*.98)
    indices.push(0,a,b,1,b+2,a+2)
    for(let j=0;j<2;j++) indices.push(a+j,a+j+1,b+j,b+j,a+j+1,b+j+1)
  }
  const g=new T.BufferGeometry()
  g.setAttribute('position',new T.Float32BufferAttribute(p,3))
  g.setIndex(indices)
  return g
}

const surfaceVertex = /* glsl */`
  attribute vec3 state;
  attribute vec2 boundary;
  attribute vec4 dynamics;
  varying vec4 drift;
  varying vec2 distanceToEdge;
  varying vec3 P, data;
  void main(){
    P=position; data=state; distanceToEdge=boundary; drift=dynamics;
    gl_Position=projectionMatrix*viewMatrix*vec4(P,1.);
  }
`

const instanceVertex = /* glsl */`
  varying vec3 P, data, coord;
  void main(){
    coord=position;
    data=instanceColor;
    #ifdef CHIPS
      // Small, deterministic cleavages. Both sides of each edge share
      // their distortion, independent of time or camera position.
      coord.xz*=vec2(.945+.12*sin(21.*data.y+coord.z*4.),.96+.085*cos(data.z*19.+coord.x*3.));
      coord.x+=(.5-data.z)*.43*coord.z;
      coord.z+=(.5-data.y)*.32*coord.x;
    #endif
    P=(instanceMatrix*vec4(coord,1.)).xyz;
    gl_Position=projectionMatrix*viewMatrix*vec4(P,1.);
  }
`

// World-space shading crosses every lattice edge. Only the reflection ripple
// is time-driven. Neither the geometry nor ice cracks animate on a still tank.
const fragment = /* glsl */`
  uniform float seconds;
  uniform bool commons;
  varying vec3 P, data;
  #ifdef RIGID
    varying vec3 coord;
  #else
    varying vec2 distanceToEdge;
    varying vec4 drift;
  #endif
  vec2 seed(vec2 p){
    vec3 v=fract(p.xyx*vec3(.1031,.11369,.13787));
    v+=dot(v,v.yzx+19.19);
    return fract((v.xx+v.yz)*v.zy);
  }
  // A jagged cell-boundary distance, stable in the ice sheet. No clock
  // term: a crack cannot creep when the ice isn't under changing load.
  float fault(vec2 p){
    vec2 ix=floor(p), f=fract(p);
    float first=4.,second=4.;
    for(int i=-1;i<=1;i++)for(int j=-1;j<=1;j++){
      vec2 d=vec2(float(i),float(j));
      vec2 a=d+.13+.74*seed(d+ix)-f;
      float h=dot(a,a);
      second=min(second,max(h,first)); first=min(h,first);
    }
    return sqrt(second)-sqrt(first);
  }
  void main(){
    vec3 n=normalize(cross(dFdx(P),dFdy(P)));
    vec3 v=normalize(cameraPosition-P);
    vec3 l=normalize(vec3(-.42,.86,.31));
    vec2 bend=vec2(sin(P.x*5.3+P.z*3.4+seconds*.39),sin(P.z*6.3-P.x*3.2-seconds*.43));
    float wave=sin(P.x*17.+P.z*12.+seconds*.92+2.7*bend.y+.93*bend.x);
    float swell=sin(P.z*31.-P.x*11.-seconds*1.12+wave+.89*bend.y+2.7*bend.x);
    #if defined(WATER) || defined(FUEL) || defined(OIL)
      float breeze=.048;
      #ifdef WATER
        breeze+=min(.065,length(drift.xy)*.12+data.z*.024);
      #endif
      n=normalize(n+vec3(wave,0.,swell)*breeze*n.y);
    #endif
    float shine=pow(max(dot(normalize(l+v),n),0.),48.);
    float rim=pow(1.-clamp(dot(n,v),0.,1.),2.);
    vec3 sky=mix(vec3(.029,.094,.23),vec3(.69,.88,1.),.5+.5*reflect(-v,n).y);
    float alpha=1.;
    vec3 rgb=vec3(0.);
    #if defined(WATER)
      float deep=1.-exp(-data.x*7.);
      float crest=smoothstep(.15,.9,abs(n.y));
      float speed=length(drift.xy);
      vec2 dir=drift.xy/max(.0001,speed);
      vec2 line=vec2(dot(P.xz,dir),dot(P.xz,vec2(-dir.y,dir.x)));
      float froth=smoothstep(.015,.52,speed);
      float streak=sin(74.*line.y+sin(19.*line.x+line.y*13.)+.65*swell);
      float tail=sin(19.*line.x-9.*seconds+2.*sin(line.y*61.));
      float foam=clamp(data.z*2.2+froth*.6+drift.w*.22,0.,1.)*smoothstep(.22,1.4,wave+swell);
      foam+=froth*smoothstep(1.05,1.98,streak+tail);
      float waterline=1.-smoothstep(.004,.025,distanceToEdge.x);
      float edge=smoothstep(.91,1.,distanceToEdge.y);
      float ripple=sin(P.x*29.+P.z*21.+seconds*1.4+wave*1.9+bend.x*7.)+swell;
      float glint=smoothstep(1.48,1.94,ripple)*crest;
      float caustic=smoothstep(1.34,1.91,cos(P.y*28.+wave*2.)+sin((P.x+P.z)*37.-swell));
      rgb=mix(vec3(.009,.46,.51),vec3(.003,.054,.174),deep);
      rgb*=.76+.22*crest+.084*wave+.045*swell+.061*bend.y;
      rgb=mix(rgb,vec3(.17,.46,.395),.18+.115*bend.x);
      rgb=mix(rgb,sky,.035+.22*rim)+shine*.74+foam*vec3(.52,.76,.85);
      rgb+=vec3(.02,.115,.145)*(crest*(.88+wave*.26)+.9*caustic);
      rgb+=vec3(.42,.75,.87)*(max(waterline*(1.-crest),edge*crest)*.8+.28*glint);
      rgb*=1.-.47*distanceToEdge.x;
      rgb+=smoothstep(20.,98.,data.y)*vec3(.15,.036,.014);
      alpha=.61+.17*deep+.12*rim+.1*crest;
      if(commons){
        // Broken water is an opening in the sheet. Keep it legible even
        // with a moving sky reflection, streaks and foam on top of it.
        rgb=mix(rgb,vec3(.004,.071,.16)+.14*glint+.12*shine,.42+.43*drift.w);
        // Warm, clear shallows take on a pale jade reflection. Use the
        // column's own temperature, leaving the oil film iridescent.
        float warmth=smoothstep(5.,55.,data.y);
        rgb=mix(rgb,vec3(.095,.54,.41)+vec3(.46,.41,.26)*(.32+caustic*.45+glint*.45),warmth*.88);
        alpha=max(alpha,.88);
      }
    #elif defined(ICE)
      vec2 q=P.xz+vec2(.43,-.61)*P.y;
      #ifdef CHIPS
        // Anchor ice grain in the spinning fragment's own coordinates.
        q=coord.xz*.061+vec2(.038,-.027)*coord.y+data.yz;
      #endif
      vec2 jag=.011*sin(q.yx*39.+q.xy*23.)+.003*cos(q.xy*124.+q.yx*178.);
      float vein=fault((q+jag)*vec2(2.4,2.9));
      float glint=.5+.5*sin(5.*q.y+q.x*7.+sin(q.y*14.));
      float crystal=1.-smoothstep(.0,.023+min(.055,fwidth(vein))*.57,vein);
      float top=smoothstep(.1,.94,n.y);
      // Keep intermediate repairs visibly translucent. Mottling is fixed
      // in world space, and recedes as the actual sheet grows thicker.
      float thick=.31*smoothstep(.001,.014,data.x)+.69*smoothstep(.014,.034,data.x);
      #ifdef CHIPS
        thick=.33+.44*data.y;
      #endif
      float stress=smoothstep(.12,.83,data.z);
      float edge=0.;
      #ifndef CHIPS
        // Thin, uneven frost at the free edge. Its grain lives on the
        // sheet, independent of the animated reflection on the water.
        float rime=distanceToEdge.y+.076*sin(63.*q.x+42.*q.y)+.066*cos(q.y*137.-q.x*27.);
        edge=smoothstep(.55,.99,rime)*(.38+.26*glint+.36*crystal);
        stress=max(stress,smoothstep(.09,.69,drift.z));
      #endif
      rgb=mix(vec3(.034,.28,.45),vec3(.12,.52,.71),top);
      rgb=mix(rgb,vec3(.52,.86,.98),thick*(.77+glint*.23));
      rgb+=vec3(.18,.125,.105)*(glint*.45+rim)+.48*shine;
      rgb+=crystal*(.054+.08*thick+.08*glint+.25*stress)+edge*vec3(.34,.30,.28);
      rgb=mix(rgb,vec3(.009,.039,.085),stress*(1.-smoothstep(.01,.092,vein)));
      alpha=.54+.28*thick+.08*rim+.15*crystal+.16*edge+.17*stress;
      #ifndef CHIPS
        float clearIce=1.-smoothstep(.009,.032,data.x);
        float flaws=1.-smoothstep(.006,.066,vein);
        rgb=mix(rgb,vec3(.007,.061,.139),clearIce*top*(.24+.59*flaws));
        rgb+=vec3(.15,.24,.29)*smoothstep(.024,.035,data.x)*top*crystal;
        alpha+=.1*clearIce*top;
        if(commons){
          // A continuous frosted lip, never repeated on loose fragments.
          rgb=mix(rgb,vec3(.68,.91,1.08),(.27+.32*thick)*top*(1.-stress));
          rgb+=vec3(.44,.52,.61)*edge;
          alpha=max(alpha,.79+.19*thick);
        }
      #endif
      #ifdef CHIPS
        float bevel=smoothstep(.44,.95,coord.y)*(1.-smoothstep(.69,.99,n.y));
        rgb=mix(rgb,sky,.12)+vec3(.25,.37,.42)*bevel;
        rgb*=.72+data.z*.43;
        alpha=.77+.2*data.y-data.x*.28;
        if(commons){
          rgb=vec3(.009,.121,.224)+.21*rgb+vec3(.13,.52,.58)*bevel;
          alpha=.52+.18*data.y-.24*data.x;
        }
      #endif
    #elif defined(TANK)
      float across=mix(coord.x,coord.z,data.y);
      float border=max(abs(across),abs(coord.y));
      float gear=smoothstep(.86,.89,border);
      float tick=(1.-smoothstep(.025,.065,abs(fract(coord.y*5.+.5)-.5))) *
        smoothstep(.64,.67,across)*(1.-smoothstep(.86,.89,across));
      float crack=1.-smoothstep(0.,.09,abs(sin(dot(P,vec3(21.,15.,17.))+.4*sin(P.y*68.))));
      float damage=crack*smoothstep(.04,.8,data.x);
      float gold=smoothstep(.91,.96,border)+tick;
      vec3 rail=mix(vec3(.023,.074,.12),vec3(.66,.337,.083),gold);
      rgb=mix(sky*.69,rail,max(gear,tick))+shine*.52+damage*vec3(.7,.1,.02);
      alpha=clamp(.094+rim*.13+.9*max(gear,tick)+damage,0.,1.);
      // Rear glazing is behind both the waterline and the test piece.
      if(mix(n.z,n.x,data.y)*data.z<-.5 && coord.y<.88) alpha*=.14;
    #elif defined(BASE)
      float edge=max(abs(coord.x*coord.z),abs(coord.y)*max(abs(coord.x),abs(coord.z)));
      float accent=smoothstep(.86,.94,edge);
      float brass=max(accent,data.x);
      rgb=mix(vec3(.019,.048,.075),vec3(.75,.41,.098),brass)
        *(.56+.44*max(0.,dot(n,l)))+shine*.36;
    #elif defined(FUEL)
      float edge=smoothstep(.9,.995,length(coord.xz));
      float band=.5+.5*sin(P.x*25.+P.z*16.+swell*.9);
      rgb=mix(vec3(.15,.04,.027),vec3(.43,.116,.018),band);
      rgb=mix(rgb,vec3(.063,.061,.16),wave*.27+.27);
      rgb+=vec3(.32,.19,.051)*edge+shine*.72+rim*sky*.46;
      rgb+=vec3(1.,.32,.02)*data.z*(.91+.33*wave+.11*swell);
      alpha=.88+.1*rim;
    #elif defined(OIL)
      // A thin amber film reveals the water below. Iridescence and opacity
      // vary with the measured film thickness. Only burning oil glows.
      float film=clamp(data.x*850.,0.,1.);
      float heat=smoothstep(24.,135.,data.y);
      float fringe=.5+.5*sin(2400.*data.x+wave*1.5+swell+P.x*7.-P.z*9.);
      float edge=smoothstep(.87,.99,distanceToEdge.y);
      rgb=mix(vec3(.13,.046,.155),vec3(.99,.28,.019),.34*fringe+.58*film);
      rgb+=.19*(.5+.5*cos(5500.*data.x+wave*1.7+swell+vec3(1.,2.1,4.4)));
      rgb+=vec3(.39,.25,.099)*(heat*.38+edge)+shine*.83+sky*.31*rim;
      rgb+=vec3(.65,.123,.009)*data.z*(.62+.34*wave+.12*swell);
      rgb=mix(rgb,vec3(1.09,.21,.018),smoothstep(.12,1.,data.z)*.37);
      alpha=clamp(.43+.45*film+.08*rim+.15*data.z,0.,.98)*smoothstep(.000002,.000065,data.x);
    #endif
    #if defined(WORKSHOP) && !defined(OIL)
      rgb=sqrt(max(rgb,vec3(0.)));
    #endif
    gl_FragColor=vec4(rgb,alpha);
    #include <colorspace_fragment>
  }
`

// A triangle fan preserves each measured centre. Adjacent fans meet at
// identical averaged corner heights. Add vertical skirts only on open edges.
class Surface {
  private dynamics = new T.BufferAttribute(new Float32Array(COLUMN_LIMIT * 9 * 4), 4).setUsage(T.DynamicDrawUsage)
  private position = new T.BufferAttribute(new Float32Array(COLUMN_LIMIT * 9 * 3), 3).setUsage(T.DynamicDrawUsage)
  private data = new T.BufferAttribute(new Float32Array(COLUMN_LIMIT * 9 * 3), 3).setUsage(T.DynamicDrawUsage)
  private edge = new T.BufferAttribute(new Float32Array(COLUMN_LIMIT * 9 * 2), 2).setUsage(T.DynamicDrawUsage)
  private index = new T.BufferAttribute(new Uint16Array(COLUMN_LIMIT * 36), 1).setUsage(T.DynamicDrawUsage)
  private geometry = new T.BufferGeometry()
  private mesh: T.Mesh
  private corners = new Float64Array(41 * 41)
  private counts = new Uint8Array(41 * 41)
  private fields = new Float32Array(41 * 41 * 4)
  constructor(scene: T.Scene, private readonly material: T.ShaderMaterial, private readonly layer: 'water'|'ice'|'oil') {
    this.geometry.setAttribute('position', this.position)
    this.geometry.setAttribute('state', this.data)
    this.geometry.setAttribute('dynamics',this.dynamics)
    this.geometry.setAttribute('boundary', this.edge)
    this.geometry.setIndex(this.index)
    this.mesh = new T.Mesh(this.geometry, material)
    this.mesh.name = 'Basin ' + layer
    this.mesh.frustumCulled = false
    this.mesh.renderOrder = layer === 'oil' ? 8 : layer === 'ice' ? 6 : 3
    scene.add(this.mesh)
  }
  reset() { this.mesh.visible = false }
  dispose() {
    this.mesh.removeFromParent()
    this.material.dispose()
    this.geometry.dispose()
  }
  upload(basins: readonly BasinFrame[]) {
    let v = 0, k = 0
    for (const basin of basins) {
      const { cells, nx, nz, dx } = basin
      const stride = nx + 1, offsets = [0, stride, stride + 1, 1]
      const oil = this.layer === 'oil', ice = this.layer === 'ice'
      const active = (c: ColumnFrame) => oil ? (c.oilM ?? 0) > 0 : c.kg > 0 && (!ice || solid(c))
      const base = (c: ColumnFrame) => c.level + (solid(c) ? .083 * c.iceM : 0)
      const height = (c: ColumnFrame) => oil ? base(c) + (c.oilM ?? 0) : ice ? base(c) : c.level
      this.corners.fill(0)
      this.counts.fill(0)
      this.fields.fill(0)
      for (let i = 0; i < cells.length; i++) {
        const c = cells[i]
        if (!active(c)) continue
        const start = i + Math.floor(i / nx)
        for (const offset of offsets) {
          this.corners[start + offset] += height(c)
          this.counts[start + offset]++
          const j=(start+offset)*4
          this.fields[j]+=oil?(c.oilTemperatureC??20):c.velocity?.x??0
          this.fields[j+1]+=c.velocity?.z??0
          if(oil) this.fields[j+2]+=Number(!!c.oilBurning)
          else this.fields[j+2]=Math.max(this.fields[j+2],c.stressPa/1.2e6)
          this.fields[j+3]+=oil?c.oilM??0:ice?c.iceM:Number(c.broken || !!c.flooded)
        }
      }
      for (let i = 0; i < cells.length && v < COLUMN_LIMIT * 9; i++) {
        const c = cells[i]
        if (!active(c)) continue
        const row = Math.floor(i / nx), col = i % nx, start = i + row
        const bottom = oil ? base(c) : ice ? c.level - .917 * c.iceM : c.bedY ?? basin.center.y
        const depth = height(c) - bottom
        const stress = oil ? Number(!!c.oilBurning) : ice ? c.stressPa / 1.2e6 : c.displacedM3 / Math.max(1e-8, dx * dx * depth)
        const temperature = oil ? c.oilTemperatureC ?? c.temperatureC : c.temperatureC
        const neighbors = [col > 0 && cells[i-1], row + 1 < nz && cells[i+nx],
          col + 1 < nx && cells[i+1], row > 0 && cells[i-nx]]
        this.position.setXYZ(v, c.x, height(c), c.z)
        this.edge.setXY(v, 0, 0)
        this.data.setXYZ(v,depth,temperature,stress)
        this.dynamics.setXYZW(v,c.velocity?.x??0,c.velocity?.z??0,c.stressPa/1.2e6,Number(c.broken || !!c.flooded))
        for (let j = 0; j < 4; j++) {
          let x = c.x + corners[j][0] * dx / 2, z = c.z + corners[j][1] * dx / 2
          const a = v + j + 1, b = v + (j + 1) % 4 + 1
          const s = start + offsets[j]
          const n=this.counts[s], f=4*s
          // Relax exposed banks and ice corners. Neighbouring fans read the
          // same grid vertex, keeping the edge watertight and preserving
          // every measured centre, bank contact and collision footprint.
          if((ice || oil || basin.bank==='shore' || basin.bank==='garden') && n<4 && s%stride && s%stride<nx && s>=stride && s<stride*nz) {
            const u=s-Math.floor(s/stride)
            const tl=Number(active(cells[u-nx-1])),tr=Number(active(cells[u-nx]))
            const bl=Number(active(cells[u-1])),br=Number(active(cells[u]))
            // The occupancy gradient reverses on a re-entrant corner.
            // Keep the turn halfway between its neighbouring edges in
            // both cases, without shrinking a whole narrow channel.
            const turn=n===2?0:n===1?.212:-.212
            const grain=ice?.058:.035
            x+=dx*((tr+br-tl-bl)*turn+grain*Math.sin(s*84.9))
            z+=dx*((bl+br-tr-tl)*turn+grain*Math.cos(s*64.3))
          }
          const d=oil?this.fields[f+3]*.25:ice?this.fields[f+3]/n:depth
          for(const at of [a,a+4]) {
            this.dynamics.setXYZW(at,this.fields[f]/n,this.fields[f+1]/n,this.fields[f+2],this.fields[f+3]/n)
            this.data.setXYZ(at,d,oil?this.fields[f]/n:temperature,oil?this.fields[f+2]/4:stress)
          }
          this.position.setXYZ(a, x, this.corners[s] / this.counts[s], z)
          this.position.setXYZ(a + 4, x, bottom, z)
          this.edge.setXY(a, 0, this.counts[s] < 4 ? 1 : 0)
          this.edge.setXY(a + 4, 1, 0)
          this.index.setXYZ(k, v, a, b)
          k += 3
          const other = neighbors[j]
          if (other && active(other)) continue
          this.index.setXYZ(k, a, a + 4, b + 4)
          this.index.setXYZ(k + 3, a, b + 4, b)
          k += 6
        }
        v += 9
      }
    }
    this.geometry.setDrawRange(0, k)
    this.mesh.visible = k > 0
    if (!k) return
    for (const a of [this.position, this.data, this.edge, this.index,this.dynamics]) {
      a.clearUpdateRanges()
      a.addUpdateRange(0, a === this.index ? k : a.itemSize * v)
      a.needsUpdate = true
    }
  }
}

// Keep ordinary architectural walls in their original renderer. A transparent
// observation panel must coincide with a generated tank face in all three axes.
export function belongs(p: PanelFrame, b: BasinFrame) {
  const { center: a, half: h } = p
  const x = Math.abs(a.x - b.center.x), z = Math.abs(a.z - b.center.z)
  const close = (d: number) => Math.abs(d) < 1e-5
  if (p.part !== 'wall' || p.yaw || !close(a.y - h.y - b.center.y) || !close(2 * h.y - b.rimM)) return false
  const hx = .5 * b.nx * b.dx, hz = .5 * b.nz * b.dx
  return (close(x - h.x - hx) && z + h.z <= hz + 1e-5) ||
    (close(z - h.z - hz) && x + h.x <= hx + 2*h.z + 1e-5)
}

// The tray, its visible release lever, and the pick ray must agree on
// which vessel carries this support. A pot on a slope has no test stand.
export function trayBasin(p:PanelFrame,basins?:readonly BasinFrame[]) {
  if(p.part!=='window' || p.yaw || p.half.y>=Math.min(p.half.x,p.half.z)) return
  return basins?.find(t=>Math.abs(p.center.x-t.center.x)<1e-5 && Math.abs(p.center.z-t.center.z)<1e-5 &&
    p.center.y>t.center.y+t.rimM && p.center.y<t.center.y+t.rimM+.5 &&
    p.half.x<t.dx*t.nx*.5 && p.half.z<t.dx*t.nz*.5)
}

export function createBasins(scene: T.Scene, workshop: boolean, seconds: T.IUniform<number>) {
  const commons={value:false}
  let water: Surface | undefined, ice: Surface | undefined, oil: Surface | undefined
  let sides: Batch | undefined, bases: Batch | undefined, chips: Batch | undefined, fuel: Batch | undefined
  const batches: Batch[] = []
  const pos = new T.Vector3(), tint = new T.Color()
  const chip = new T.Matrix4(), size = new T.Vector3()
  const pose = new T.Matrix4(), rotation = new T.Quaternion()
  function shader(kind: string, instanced: boolean) {
    return new T.ShaderMaterial({
      defines: { [kind]: 1, ...(kind === 'CHIPS' ? { ICE:1 } : {}), ...(instanced ? { RIGID:1 } : {}),
        ...(workshop ? { WORKSHOP:1 } : {}) },
      uniforms:{ seconds, commons }, vertexShader: instanced ? instanceVertex : surfaceVertex, fragmentShader: fragment,
      transparent: kind !== 'BASE', depthWrite: kind === 'BASE', side: T.FrontSide,
    })
  }
  function make(name: string, kind: string, g: T.BufferGeometry, limit: number, order: number) {
    const m = batch(scene, g, shader(kind, true), limit, order)
    m.name = name
    batches.push(m)
    return m
  }
  function reset() {
    for (const b of batches) { b.visible = false; b.count = 0 }
    water?.reset()
    ice?.reset()
    oil?.reset()
  }
  function box(x: number, y: number, z: number, rx: number, ry: number, rz: number, brass = 0) {
    bases ??= make('Basin base', 'BASE', new T.BoxGeometry(2,2,2), 12 * 24, 0)
    stamp(bases, pos.set(x,y,z), tint.setRGB(brass,0,0), rx, ry, rz)
  }
  function stand(b: BasinFrame) {
    if(b.bank && !workshop) return
    const { x, y, z } = b.center
    const w = .5*b.nx*b.dx, d = .5*b.nz*b.dx
    box(x,y-.0125,z,w+.025,.0125,d+.025)
    if (y <= .06) return
    const r = Math.min(w*.24,d*.24,.036)
    for (const [a, c] of corners) {
      const u = x + a*(w-r), v = z + c*(d-r)
      box(u,y*.5,v,r,y*.5-.01,r)
      box(u,.014,v,r*1.26,.014,r*1.26,1)
      box(u,y-.043,v,r*1.18,.017,r*1.18,1)
    }
    for (const s of [-1,1]) box(x,y*.18,z+s*(d-r),w-r,r*.52,r*.53)
  }
  // A small horizontal window centred over a vessel acts as a retractable
  // test tray. Leave vertical windows and all unrelated buildings alone.
  function support(p: PanelFrame, b: BasinFrame) {
    const { x, y, z } = p.center
    const h = p.half, back = z - .5*b.nz*b.dx - .014, floor = b.center.y
    box(x,(floor+y)/2,back,.021,(y-floor)/2+.014,.019)
    box(x,y,back,.051,.021,.028,1)
    // Guide the falling carriage on either side of the 85 mm radius
    // specimen. The retaining frame stays in place after opening the tray.
    const top=y+.205
    for (const side of [-1,1]) {
      box(x+side*.092,(top+floor)/2,z,.005,(top-floor)/2,.005,1)
      box(x+side*.092,top,z,.012,.014,.012)
    }
    box(x,top,z,.097,.007,.007,1)
    if (p.broken) return
    const tip = p.open ? back+h.z+.026 : z
    box(x,y,tip,h.x,h.y,h.z)
    box(x,y,(tip+back)/2,h.x*.28,h.y,(tip-back)/2,1)
  }
  function upload(basins: readonly BasinFrame[], pools: readonly FuelPoolFrame[], panels: readonly PanelFrame[], village=false) {
    reset()
    commons.value=village
    for (const b of basins) {
      stand(b)
      for (const c of b.cells) {
        if (c.kg > 0) water ??= new Surface(scene, shader('WATER', false), 'water')
        if (solid(c)) ice ??= new Surface(scene, shader('ICE', false), 'ice')
        if ((c.oilM ?? 0) > 0) oil ??= new Surface(scene, shader('OIL', false), 'oil')
        // Historical recordings do not carry moving fragment poses.
        if (b.floes || !(c.broken || c.flooded) || c.iceM < .001) continue
        chips ??= make('Basin ice chips', 'CHIPS', iceFacet(), COLUMN_LIMIT * 6, 7)
        const d = b.dx, h = c.iceM
        // Three separated facets per failed tile, with open water between.
        const angle = c.x * 41 + c.z * 97
        for (let j = 0; j < 3; j++) {
          const phi = angle + j * 2.094395
          pos.set(c.x + .25*d*Math.sin(phi), c.level - h*(c.flooded ? .53 : .25), c.z + .25*d*Math.cos(phi))
          stamp(chips, pos, tint.setRGB(Number(!!c.flooded), 0, 0), .23*d, .46*h, .18*d)
        }
      }
      for (const p of b.floes ?? []) {
        if (p.kg <= 0 || p.thickness <= 0 || p.radius <= 0) continue
        chips ??= make('Basin ice chips', 'CHIPS', iceFacet(), COLUMN_LIMIT * 6, 7)
        const { x,y,z } = p.position
        if(p.rotation)pose.makeRotationFromQuaternion(rotation.copy(p.rotation))
        else pose.makeRotationY(p.yaw??0)
        pose.setPosition(x,y,z)
        // Keeping these irregularities in body space lets the eye follow
        // the same shard after a collision, a roll, or a change of cell.
        const bias=.144*Math.sin(p.id*14.61),skew=.123*Math.cos(p.id*45.9)
        const thick=Math.min(1,p.thickness/.029)
        for (let j = 0; j < 3; j++) {
          if (chips.count >= chips.instanceMatrix.count) break
          const seed=p.id*138.21+j*17.67
          const angle = p.id*2.39996 + j*2.094395+.13*Math.cos(seed)
          const reach=.451+.108*Math.sin(seed*3.13)
          pos.set(p.radius*(reach*Math.sin(angle)+bias),0,p.radius*(reach*Math.cos(angle)+skew))
          size.set(p.radius*(.74+.147*Math.sin(seed)),.5*p.thickness,p.radius*(.476+.081*Math.cos(seed)))
          chips.setMatrixAt(chips.count,chip.makeRotationY(angle).scale(size).setPosition(pos).premultiply(pose))
          chips.setColorAt(chips.count++,tint.setRGB(Number(p.flooded),
            .27+.27*Math.sin(seed)+.46*thick,.5+.5*Math.cos(seed*.71)))
        }
      }
    }
    water?.upload(basins)
    ice?.upload(basins)
    oil?.upload(basins)
    for (const pool of pools) {
      if (!pool.kg || !pool.depth || !pool.radius) continue
      fuel ??= make('Fuel surface', 'FUEL', new T.CylinderGeometry(1,1,2,48), 16, 5)
      pos.copy(pool.center).y += pool.depth * .5
      stamp(fuel, pos, tint.setRGB(pool.temperatureC, pool.kg, Number(pool.burning)),
        pool.radius, pool.depth * .5, pool.radius)
    }
    const remaining = basins.length ? panels.filter(p => {
      const tray = trayBasin(p,basins)
      if (tray) {
        if (!p.hidden) support(p, tray)
        return false
      }
      const basin = basins.find(b => belongs(p,b))
      if (!basin) return true
      if (basin.bank && !workshop) return false
      if (!p.hidden && !p.broken) {
        sides ??= make('Basin glass', 'TANK', new T.BoxGeometry(2,2,2), 48, 9)
        const h = p.half
        const sign = Math.sign(h.x < h.z ? p.center.x - basin.center.x : p.center.z - basin.center.z)
        stamp(sides, p.center, tint.setRGB(1 - p.integrity, Number(h.x < h.z), sign), h.x, h.y, h.z)
      }
      return false
    }) : panels
    for (const m of batches) commit(m)
    return remaining
  }
  return { upload, reset, dispose() {
    water?.dispose()
    ice?.dispose()
    oil?.dispose()
    for (const m of batches) {
      m.removeFromParent()
      m.geometry.dispose()
      m.material.dispose()
      m.dispose()
    }
  } }
}
