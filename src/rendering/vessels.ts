import * as T from 'three'
import type { VesselFrame } from '../contracts/world'
import { batch, commit, type Batch } from './shared'

const vertex = /* glsl */`
  varying vec3 coord, lightN, P, data;
  varying vec3 ray;
  #if defined(LIQUID) || defined(VAPOR)
    attribute vec3 localUp;
    attribute vec2 phaseCut;
    attribute vec4 bottomCut, topCut;
    varying vec4 bottom, top;
    varying vec3 up;
    varying vec2 cuts;
  #endif
  void main(){
    coord=position;
    P=(instanceMatrix*vec4(position,1.)).xyz;
    mat3 basis=mat3(instanceMatrix);
    lightN=normalize(basis*normal);
    data=instanceColor;
    ray=(P-cameraPosition)*basis;
    #if defined(LIQUID) || defined(VAPOR)
      bottom=bottomCut;
      top=topCut;
      up=localUp;
      cuts=phaseCut;
    #endif
    gl_Position=projectionMatrix*viewMatrix*vec4(P,1.);
  }
`

// Clip the view ray inside each wet voxel. Absorption depends on the actual
// water chord, so a fully submerged internal voxel face has no extra tint.
const fragment = /* glsl */`
  uniform float seconds;
  varying vec3 coord, lightN, P, data, ray;
  #if defined(LIQUID) || defined(VAPOR)
    varying vec4 bottom, top;
    varying vec3 up;
    varying vec2 cuts;
    float wet(vec3 p){
      vec3 t=clamp(.5+p,0.,1.);
      vec4 h=mix(bottom,top,t.y);
      return mix(mix(h.x,h.y,t.x),mix(h.z,h.w,t.x),t.z);
    }
    // Front-to-back transmission along the visible chord.
    void absorb(inout vec4 c,vec3 color,float tau){
      float a=1.-exp(-max(0.,tau));
      c+=vec4(color,1.)*a*(1.-c.a);
    }
  #endif
  void main(){
    vec3 v=normalize(cameraPosition-P);
    vec3 l=normalize(vec3(-.47,.89,.29));
    float fresnel=pow(1.-max(dot(lightN,v),0.),2.);
    float spec=pow(max(0.,dot(normalize(v+l),lightN)),35.);
    vec3 rgb;
    float alpha;
    #if defined(LIQUID) || defined(VAPOR)
      vec3 d=normalize(ray);
      vec3 far=(.5-sign(d)*coord)/max(abs(d),vec3(.000001));
      float start=0., end=min(far.x,min(far.y,far.z));
      float head=wet(coord), tail=wet(coord+end*d);
      float crest=0.;
      if(head < 0. && tail < 0.) discard;
      if(head < 0.){
        start=end*head/(head-tail);
        crest=smoothstep(.0,.35,(tail-head)/max(.0001,end));
      }else if(tail<0.) end*=head/(head-tail);
      if(end<=start) discard;
    #endif
    #ifdef VAPOR
      // Gas uses the opposite signed distances of the same liquid surface.
      // Sample the gas chord only. The swirl follows local effective gravity.
      vec3 p=coord+.5*(start+end)*d;
      float axial=dot(p,up);
      vec3 radial=p-axial*up;
      float ripple=sin(dot(radial,vec3(8.,3.,6.))+seconds*1.8);
      float wisp=.78+.22*sin(axial*10.-seconds*3.2+ripple*2.);
      float steam=data.x, oil=data.y, pressure=abs(data.z);
      float flame=cuts.y*(.5+.5*wisp);
      vec3 tint=data.z<0. ? vec3(.27,.46,.92) : vec3(.09,.83,.92);
      float density=steam+oil+pressure+flame*4.;
      rgb=(steam*vec3(.74,.9,1.)+oil*vec3(.93,.46,.08)+pressure*tint+
        flame*vec3(7.,1.,.1))/max(.0001,density);
      rgb=mix(rgb,vec3(1.6,.09+wisp*.14,.012),smoothstep(.04,.62,flame));
      alpha=min(.34,1.-exp(-density*cuts.x*(end-start)*wisp));
    #elif defined(LIQUID)
      vec3 p=P-v*start*data.y;
      float wave=sin(27.*p.x+38.*p.z+1.63*seconds);
      float swell=sin(13.*p.x-47.*p.z-1.15*seconds+wave);
      float glint=smoothstep(1.26,1.95,wave+swell);
      float depth=(end-start)*data.y;
      float a=dot(coord+start*d,up), b=dot(coord+end*d,up);
      vec2 below=clamp((cuts-min(a,b))/max(abs(b-a),.000001),0.,1.);
      float water=below.x*depth, ice=(below.y-below.x)*depth, oil=(1.-below.y)*depth;
      vec3 blue=vec3(.008,.209,.364);
      float grain=sin(dot(coord,vec3(11.,-8.,7.))+.71*sin(coord.x*13.));
      vec3 crystal=vec3(.35,.79,.95)+.26*(1.-smoothstep(.02,.12,abs(grain)))+.33*spec;
      vec3 amber=mix(vec3(.39,.085,.014),vec3(.95,.36,.041),.5+.26*(swell+wave));
      vec4 c=vec4(0.);
      if(a>=b){
        absorb(c,amber,oil*42.);
        absorb(c,crystal,ice*25.);
        absorb(c,blue,water*7.4);
      }else{
        absorb(c,blue,water*7.4);
        absorb(c,crystal,ice*25.);
        absorb(c,amber,oil*42.);
      }
      rgb=c.rgb/max(.00001,c.a);
      vec3 face=cuts.y<.999 ? amber+glint*.6 : cuts.x<.999 ? crystal :
        blue+vec3(.013,.31,.28)+glint*vec3(.61,.87,.96);
      rgb=mix(rgb,face,crest);
      alpha=mix(c.a,.82,crest);
    #else
      // Metal only along real discontinuities in the compound shell.
      vec2 q=data.x<.5 ? coord.zy : data.x<1.5 ? coord.xz : coord.xy;
      vec4 enabled=mod(floor(data.y/vec4(1.,2.,4.,8.)),2.);
      vec4 dist=vec4(.5+q.x,.5-q.x,.5+q.y,.5-q.y)+1.-enabled;
      float edge=min(min(dist.x,dist.y),min(dist.z,dist.w));
      float frame=1.-smoothstep(.067,.101,edge);
      float gold=1.-smoothstep(.034,.058,edge);
      vec3 enamel=mix(vec3(.74,.36,.079),vec3(.071,.27,.32),data.z);
      vec3 trim=mix(vec3(.025,.044,.065),enamel,gold);
      trim*=.62+.45*max(0.,dot(lightN,l));
      vec3 glass=mix(vec3(.096,.33,.45),vec3(.76,.90,1.),fresnel);
      rgb=mix(glass,trim,frame)+.46*spec;
      alpha=mix(.064+.16*fresnel+.32*spec,.98,frame);
    #endif
    #ifdef WORKSHOP
      rgb=sqrt(max(rgb,vec3(0.)));
    #endif
    gl_FragColor=vec4(rgb,alpha);
    #include <colorspace_fragment>
  }
`

// An opening has no wall at all. On coplanar panels eliminate the shared
// seams so the brass lands on lips, external corners and actual apertures.
function trim(v: VesselFrame) {
  const faces = v.walls.map(w=>{
    const normal = w.half.x < v.dx*.25 ? 0 : w.half.y < v.dx*.25 ? 1 : 2
    const q = new T.Vector3().copy(w.center).multiplyScalar(1/v.dx)
    const plane = normal + ':' + Math.round(1000*q.getComponent(normal)) + ':'
    const u = Math.round(2*(normal===0?q.z:q.x)), t = Math.round(2*(normal===1?q.z:q.y))
    return {normal, u, t, plane}
  })
  const present = new Set(faces.map(f=>f.plane+f.u+':'+f.t))
  return faces.map(({normal,u,t,plane})=>{
    const gap = (i:number,j:number) => Number(!present.has(plane+i+':'+j))
    return {normal,mask:gap(u-2,t)+2*gap(u+2,t)+4*gap(u,t-2)+8*gap(u,t+2)}
  })
}

// A plane normal to "up" cuts a unit cube. The projected coordinate is a
// sum of 1–3 uniform variables. Invert its CDF to retain the volume fractions
// even in a tilted vessel. Only evaluate the lower half by reflection.
export function cutHeight(up:T.Vector3) {
  const [a,b,c] = [Math.abs(up.x),Math.abs(up.y),Math.abs(up.z)].sort((x,y)=>y-x)
  if (b < 1e-5) return (v:number)=>(v-.5)*a
  const square = (x:number)=>Math.max(0,x)**2
  const cube = (x:number)=>Math.max(0,x)**3
  const half = (a+b+c)*.5
  const volume = c < 1e-5
    ? (h:number)=>(h*h-square(h-a)-square(h-b))/(2*a*b)
    : (h:number)=>(h**3-cube(h-a)-cube(h-b)-cube(h-c)
      +cube(h-a-b)+cube(h-b-c)+cube(h-a-c))/(6*a*b*c)
  return (v:number)=>{
    if (v===.5) return 0
    const target = Math.min(v,1-v)
    let lo = 0, hi = half
    for (let n=0;n<18;n++) {
      const h = .5*(lo+hi)
      if (volume(h)<target) lo=h
      else hi=h
    }
    return Math.sign(v-.5)*(half-.5*(lo+hi))
  }
}

/**
 * 气相可视化以当前格的 pocket 索引为准。水蒸气为白雾，油气为琥珀色，
 * 正负表压分别为青色和蓝色，橙光仅来自当前步燃烧放热。颜色是诊断叠层，
 * 读数请用原始气室快照。旧快照没有分腔索引时只绘制液体和外壳。
 *
 * Concentrations are kg/m³, gauge pressure is relative to 101325 Pa and
 * combustion uses J/m³ for this step only. Optical coefficients and the
 * 1.5 kPa dead zone affect display only. Never assign gas by proximity to
 * a centroid: a U-shaped pocket can have its centre inside a solid wall.
 */
export function createVessels(scene:T.Scene, workshop:boolean, seconds:T.IUniform<number>) {
  let glass:Batch|undefined, water:Batch|undefined, gas:Batch|undefined
  const clips = new WeakMap<VesselFrame['walls'],ReturnType<typeof trim>>()
  const scale = new T.Vector3(), translation = new T.Vector3(), q = new T.Quaternion(), m = new T.Matrix4()
  const up = new T.Vector3(), inverse = new T.Quaternion(), rgb = new T.Color()
  let directions:T.InstancedBufferAttribute, phases:T.InstancedBufferAttribute
  let bottom:T.InstancedBufferAttribute, top:T.InstancedBufferAttribute
  let gasUp:T.InstancedBufferAttribute, gasOptics:T.InstancedBufferAttribute
  let gasBottom:T.InstancedBufferAttribute, gasTop:T.InstancedBufferAttribute
  const sums = new Float32Array(25**3), weights = new Float32Array(25**3)
  const slots = [0,1,25,26,625,626,650,651]
  const offsets = new Float32Array(8)
  const address = (c:VesselFrame['cells'][number], dx:number) =>
    Math.floor(12+c.center.x/dx+1e-6) + 25*Math.floor(12+c.center.z/dx+1e-6) +
      625*Math.floor(12+c.center.y/dx+1e-6)
  function make(kind:'glass'|'water'|'gas') {
    const liquid=kind==='water', vapor=kind==='gas'
    const material = new T.ShaderMaterial({
      vertexShader:vertex, fragmentShader:fragment, uniforms:{seconds}, transparent:true,
      depthWrite:false, side:T.FrontSide,
      defines:{...(liquid ? {LIQUID:1}:vapor ? {VAPOR:1}:{}),...(workshop ? {WORKSHOP:1}:{})},
    })
    const geometry = new T.BoxGeometry(1,1,1)
    if (liquid || vapor) {
      const attr=(name:string,size:number)=>{
        const a=new T.InstancedBufferAttribute(new Float32Array(2048*size),size).setUsage(T.DynamicDrawUsage)
        geometry.setAttribute(name,a)
        return a
      }
      const attrs=[attr('localUp',3),attr('phaseCut',2),attr('bottomCut',4),attr('topCut',4)]
      if (liquid) [directions,phases,bottom,top]=attrs
      else [gasUp,gasOptics,gasBottom,gasTop]=attrs
    }
    // Composite gas behind the water/ice and shell, never into the depth buffer.
    const b = batch(scene,geometry,material,kind==='glass'?7200:2048,vapor?3:liquid?4:10)
    b.name = vapor?'Vessel gas':liquid?'Vessel water':'Vessel glass'
    return b
  }
  function reset() {
    if (glass) { glass.count = 0; glass.visible = false }
    if (water) { water.count = 0; water.visible = false }
    if (gas) { gas.count = 0; gas.visible = false }
  }
  function upload(vessels: readonly VesselFrame[],commons=false) {
    reset()
    for (const v of vessels) {
      q.copy(v.rotation)
      const local = v.up
      if (local) up.copy(local).normalize()
      else up.set(0,1,0).applyQuaternion(inverse.copy(q).invert())
      const cut = cutHeight(up)
      let masks = clips.get(v.walls)
      if (!masks) { masks = trim(v); clips.set(v.walls,masks) }
      for (let i=0;i<v.walls.length;i++) {
        glass ??= make('glass')
        if (glass.count >= glass.instanceMatrix.count) break
        const wall = v.walls[i]
        translation.copy(wall.center).applyQuaternion(q).add(v.center)
        scale.copy(wall.half).multiplyScalar(2)
        glass.setMatrixAt(glass.count,m.compose(translation,q,scale))
        // The bathhouse pressure vessel has blue enamel pipes, not a
        // golden recess matching the width of cargo on the canal.
        glass.setColorAt(glass.count++,rgb.setRGB(masks[i].normal,masks[i].mask,Number(commons && v.dx>.1)))
      }
      scale.setScalar(v.dx)
      // Match neighbouring partial surfaces at the same lattice corner.
      // Fully wet and empty cells do not supply invented cutting planes.
      sums.fill(0)
      weights.fill(0)
      for (let j=0;j<8;j++) offsets[j] = .5*(
        (j&1?-up.x:up.x) + (j&2?-up.z:up.z) + (j&4?-up.y:up.y))
      for (const c of v.cells) {
        if (c.fraction < 1e-8 || c.fraction >= 1-1e-8) continue
        const at = address(c,v.dx), height = cut(c.fraction)
        for (let j=0;j<8;j++) {
          const k = at+slots[j]
          sums[k] += height + offsets[j]
          weights[k]++
        }
      }
      for (const c of v.cells) {
        let gasIndex=-1
        const pocket=c.pocket===undefined ? undefined : v.pockets?.[c.pocket]
        if (pocket && c.fraction<1-1e-8 && pocket.volumeM3>0) {
          const volume=pocket.volumeM3
          const steam=Math.min(4,pocket.steamKg*20/volume)
          const oil=Math.min(2.5,pocket.fuelVaporKg*42/volume)
          const gauge=pocket.pressurePa-101325
          const pressure=Math.sign(gauge)*Math.min(1.8,Math.max(0,Math.abs(gauge)-1500)/38000)
          const flame=pocket.gasBurnJ>0 ? 1-Math.exp(-pocket.gasBurnJ/(volume*16000)) : 0
          if (steam+oil+Math.abs(pressure)+flame>.015) {
            gas ??= make('gas')
            const i=gas.count
            if(i<gas.instanceMatrix.count){
              translation.copy(c.center).applyQuaternion(q).add(v.center)
              gas.setMatrixAt(i,m.compose(translation,q,scale))
              gas.setColorAt(i,rgb.setRGB(steam,oil,pressure))
              gasUp.setXYZ(i,up.x,up.y,up.z)
              gasOptics.setXY(i,v.dx,flame)
              // Initially dry. A partly filled cell copies the exact smoothed
              // interface once the liquid instance has been built below.
              if (c.fraction<1e-8) {
                gasBottom.setXYZW(i,1,1,1,1)
                gasTop.setXYZW(i,1,1,1,1)
              }
              gasIndex=i
              gas.count++
            }
          }
        }
        if (c.fraction < 1e-8) continue
        water ??= make('water')
        if (water.count >= water.instanceMatrix.count) break
        if (gasIndex<0) {
          translation.copy(c.center).applyQuaternion(q).add(v.center)
          m.compose(translation,q,scale)
        }
        water.setMatrixAt(water.count,m)
        const height = c.fraction >= 1-1e-8 ? 1 : cut(c.fraction)
        const lower = Math.max(0,c.fraction-(c.oilFraction ?? 0))
        const waterFraction = Math.max(0,lower-(c.iceFraction ?? 0))
        const limit = (f:number)=>f<1e-8 ? -1 : f>=c.fraction-1e-8 ? 1 : cut(f)
        phases.setXY(water.count,limit(waterFraction),limit(lower))
        const at = address(c,v.dx)
        for (let j=0;j<8;j++) {
          const k = at+slots[j]
          const dst = j < 4 ? bottom : top
          // Keep a measured surface film even when a neighbouring empty
          // voxel would smooth the free surface below the interface.
          const h = height===1 ? 1 :
            lower<c.fraction || waterFraction<lower ? height+offsets[j] : sums[k]/weights[k]
          dst.array[water.count*4+(j%4)] = h
          if(gasIndex>=0) (j<4?gasBottom:gasTop).array[gasIndex*4+(j%4)]=-h
        }
        directions.setXYZ(water.count,up.x,up.y,up.z)
        water.setColorAt(water.count++,rgb.setRGB(height,v.dx,c.fraction))
      }
    }
    if (glass) commit(glass)
    for (const phase of [water,gas]) if (phase) {
      if (phase.count) {
        for (const attr of Object.values(phase.geometry.attributes)) {
          if (!(attr instanceof T.InstancedBufferAttribute)) continue
          attr.clearUpdateRanges()
          attr.addUpdateRange(0,attr.itemSize*phase.count)
          attr.needsUpdate = true
        }
      }
      commit(phase)
    }
  }
  return { upload, reset, dispose() {
    for (const b of [glass,water,gas]) if (b) {
      b.removeFromParent()
      b.geometry.dispose()
      b.material.dispose()
      b.dispose()
    }
  } }
}
