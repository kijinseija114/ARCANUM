import * as T from 'three'
import type { AirFrame, ChamberFrame, PanelFrame, WaterCell, WorldFrame } from '../contracts/world'
import { chamberFragment, chamberGeometry, chamberVertex, glassFragment, glassVertex } from './chamber'
import { createBuildings } from './building'
import { createAir } from './air'
import { createBasins } from './basins'
import {createSurfaceSigns} from './surfaceSigns'
import { createVessels } from './vessels'
import { createGroundOil } from './groundOil'
import { batch, commit, reducedMotion, stamp, STEP, type Batch } from './shared'

const WATER_CAP = 4096
const NEIGHBORS = 4

// Evaluate a short-range kernel over the nearest cells. A parcel alone has its
// reported radius at the 4/9 isoline. Adjacent parcels share one waterline.
// A uniform spatial index avoids an all-pairs search across the arena.
function neighborhood(geometry: T.BufferGeometry) {
  const neighbors = new T.InstancedInterleavedBuffer(new Float32Array(WATER_CAP * NEIGHBORS * 3), NEIGHBORS * 3)
    .setUsage(T.DynamicDrawUsage)
  for (let j = 0; j < NEIGHBORS; j++)
    geometry.setAttribute('near' + j, new T.InterleavedBufferAttribute(neighbors, 3, j * 3))
  const grid = new Map<number, number>()
  const next = new Int32Array(WATER_CAP), best = new Float32Array(NEIGHBORS), ids = new Int32Array(NEIGHBORS)
  return (water: Batch) => {
    const m = water.instanceMatrix.array, n = water.count
    grid.clear()
    let scale = .01
    for (let i = 0; i < n; i++) scale = Math.max(scale, m[16 * i] * 3.47)
    const key = (i: number) => Math.floor(m[i * 16 + 12] / scale) + Math.floor(m[i * 16 + 14] / scale) * 65536
    for (let i = 0; i < n; i++) {
      const k = key(i)
      next[i] = grid.get(k) ?? -1
      grid.set(k, i)
    }
    let offset = 0
    for (let i = 0; i < n; i++) {
      const k = key(i), x = m[i * 16 + 12], z = m[i * 16 + 14]
      best.fill(Infinity)
      ids.fill(-1)
      for (let a = -1; a <= 1; a++) for (let b = -1; b <= 1; b++) {
        let examined = 0
        for (let j = grid.get(k + a + 65536 * b) ?? -1; j >= 0 && examined++ < 48; j = next[j]) {
          if (j === i) continue
          // Floors above one another and water on a ledge must not join.
          if (Math.abs(m[j * 16 + 13] - m[i * 16 + 13]) > .01 + (m[j * 16 + 5] + m[i * 16 + 5]) * .5) continue
          const d = (x - m[j * 16 + 12]) ** 2 + (z - m[j * 16 + 14]) ** 2
          if (d >= best[NEIGHBORS - 1]) continue
          let t = NEIGHBORS - 1
          while (t && best[t - 1] > d) { best[t] = best[t - 1]; ids[t] = ids[t - 1]; t-- }
          best[t] = d
          ids[t] = j
        }
      }
      for (const id of ids) {
        neighbors.array[offset++] = id < 0 ? 0 : m[id * 16 + 12] - x
        neighbors.array[offset++] = id < 0 ? 0 : m[id * 16 + 14] - z
        neighbors.array[offset++] = id < 0 ? 0 : m[id * 16]
      }
    }
    neighbors.clearUpdateRanges()
    if (offset) neighbors.addUpdateRange(0, offset)
    neighbors.needsUpdate = true
  }
}

const waterVertex = /* glsl */`
  attribute vec3 near0, near1, near2, near3;
  varying vec3 adj0, adj1, adj2, adj3;
  varying vec3 current, world;
  varying vec2 local;
  varying float depth;
  void main(){
    current=instanceColor;
    float rad=instanceMatrix[0][0];
    adj0=near0/rad; adj1=near1/rad; adj2=near2/rad; adj3=near3/rad;
    local=position.xy*1.732051;
    depth=instanceMatrix[1][1];
    world=instanceMatrix[3].xyz;
    world.y+=.5*depth;
    world.xz+=local*rad;
    gl_Position=projectionMatrix*viewMatrix*vec4(world,1.);
  }
`

// Falling packets have real vertical extent. The highlights are displaced
// by the local flow, but the centre and radii come directly from the solver.
const dropVertex = /* glsl */`
  attribute vec2 fluid;
  varying vec3 P, N, motion;
  varying vec2 data;
  void main(){
    vec3 scale=vec3(instanceMatrix[0][0],instanceMatrix[1][1],instanceMatrix[2][2]);
    P=instanceMatrix[3].xyz+scale*position;
    N=normalize(normal/scale);
    motion=vec3(instanceColor.x,fluid.x,instanceColor.y);
    data=vec2(instanceColor.z,fluid.y);
    gl_Position=projectionMatrix*viewMatrix*vec4(P,1.);
  }
`
const dropFragment = /* glsl */`
  uniform float seconds;
  varying vec3 P, N, motion;
  varying vec2 data;
  void main(){
    vec3 V=normalize(cameraPosition-P);
    float speed=length(motion);
    vec3 ripple=sin(P.yzx*74.-motion.yzx*seconds*.42);
    vec3 n=normalize(N+ripple*.065);
    float facing=clamp(dot(n,V),0.,1.);
    vec3 R=reflect(-V,n);
    float spec=pow(max(0.,dot(R,normalize(vec3(-.58,.8,.38)))),22.);
    float fresnel=pow(1.-facing,2.);
    float foam=clamp((1.-data.y)*.51+speed*.034,0.,.6);
    vec3 sky=mix(vec3(.009,.117,.23),vec3(.046,.56,.69),.5+.5*R.y);
    vec3 color=mix(sky,vec3(.67,.93,.99),fresnel+.33*foam)+spec;
    color+=smoothstep(80.,100.,data.x)*.18*max(0.,ripple.x*ripple.y);
    #ifdef WORKSHOP
      color=sqrt(color);
    #endif
    gl_FragColor=vec4(color,.58+.27*fresnel+.17*foam);
    #include <colorspace_fragment>
  }
`

export const volumetricWater = (c: WaterCell) => c.grounded === false || (c.grounded && c.depth > .7 * c.radius)
const waterFragment = /* glsl */`
  varying vec3 adj0, adj1, adj2, adj3;
  varying vec3 current, world;
  varying vec2 local;
  varying float depth;
  uniform float seconds;
  float weight(vec3 adj,float own){
    if(adj.z<=0.) return 0.;
    vec2 d=(adj.xy-local)/adj.z;
    float rr=dot(d,d);
    if(rr<min(.76,own-.0001)) discard;
    float w=max(0.,1.-rr/3.);
    return w*w;
  }
  void main(){
    vec2 q=world.xz;
    float r=dot(local,local);
    float speed=min(2.,length(current.xy));
    if(r>3.) discard;
    float edge=(1.-r/3.)*(1.-r/3.)+weight(adj0,r)+weight(adj1,r)+weight(adj2,r)+weight(adj3,r);
    edge+=.052*sin(32.*q.y+21.*q.x+seconds*1.3);
    if(edge<.28) discard;
    float phase=seconds*2.3-dot(q,current.xy)*1.4;
    float a=sin(22.*q.x+15.*q.y+phase);
    float b=sin(37.*q.y-18.*q.x-1.31*phase+.8*a);
    float c=sin(51.*q.x+14.*q.y+phase*.61+b);
    float caustic=pow(max(0.,.55*a+.31*b+.14*c),5.);
    vec3 v=normalize(cameraPosition-world);
    vec3 n=normalize(vec3(.101*a,1.,.093*b));
    float rim=pow(1.-clamp(dot(n,v),0.,1.),3.);
    float spec=pow(max(0.,dot(reflect(-v,n),normalize(vec3(-.3,.66,-.72)))),29.);
    float wave=smoothstep(.79,.95,sin(18.*q.x+27.*q.y+1.4*a-phase*1.8));
    float hot=smoothstep(80.,100.,current.z);
    float fizz=pow(max(0.,a*b),7.)*hot;
    float thick=clamp(depth*85.,0.,1.);
    vec3 color=mix(vec3(.008,.35,.51),vec3(.009,.135,.32),thick);
    color+=vec3(.32,.77,1.)*(.55*caustic+.54*rim+.14*wave*(.45+speed)+.47*fizz);
    color+=vec3(.88,.97,1.)*(spec+.39*(1.-smoothstep(.36,.55,edge)));
    float opacity=(.71+.18*thick+.14*rim)*smoothstep(.28,.45,edge);
    #ifdef WORKSHOP
      color=sqrt(color);
    #endif
    gl_FragColor=vec4(color,opacity);
    #include <colorspace_fragment>
  }
`

export function pressureReading(c: ChamberFrame) {
  return T.MathUtils.clamp((c.pressurePa - 101325) / Math.max(1, c.burstPa), 0, 1)
}

export function createFlow(scene: T.Scene, workshop = false, structure?:(mat:T.Material)=>void) {
  const seconds = { value: 0 }
  const defines = workshop ? { WORKSHOP: 1 } : {}
  const color = new T.Color()
  const pos = new T.Vector3()
  const architecture = createBuildings(scene, workshop, seconds, structure)
  const atmosphere = createAir(scene, workshop, seconds)
  const containers = createBasins(scene, workshop, seconds)
  const moving = createVessels(scene, workshop, seconds)
  const films = createGroundOil(scene, workshop, seconds)
  let surface:ReturnType<typeof createSurfaceSigns>|undefined
  const meshes: Batch[] = []
  let water: Batch | undefined, drops: Batch | undefined, housing: Batch | undefined, glass: Batch | undefined
  let fluid: T.InstancedBufferAttribute | undefined
  let connect: ReturnType<typeof neighborhood> | undefined
  let cells: readonly WaterCell[] = [], chambers: readonly ChamberFrame[] = []
  let panels: readonly PanelFrame[] = [], air: readonly AirFrame[] = []
  let jets: WorldFrame['jets']
  let basins: WorldFrame['basins'], pools: WorldFrame['fuelPools']
  let vessels: WorldFrame['vessels']
  let groundOil: WorldFrame['groundOil']
  let wind: WorldFrame['wind']
  let dirty = false
  function make(name: string, geometry: T.BufferGeometry, vertexShader: string, fragmentShader: string,
    limit: number, order: number, transparent = false) {
    const material = new T.ShaderMaterial({
      vertexShader, fragmentShader, uniforms: { seconds }, defines, transparent, depthWrite: !transparent,
      side: transparent ? T.DoubleSide : T.FrontSide, forceSinglePass: true,
    })
    const mesh = batch(scene, geometry, material, limit, order)
    mesh.name = name
    meshes.push(mesh)
    return mesh
  }
  function tick(frame: WorldFrame) {
    if(frame.basins?.length) surface??=createSurfaceSigns(scene)
    surface?.tick(frame)
    seconds.value = reducedMotion?.matches ? 0 : frame.tick * STEP
    dirty ||= !!(cells.length || chambers.length || frame.water?.length || frame.chambers?.length)
    dirty ||= !!(panels.length || air.length || frame.panels?.length || frame.air?.length)
    dirty ||= !!(jets?.length || frame.jets?.length)
    dirty ||= !!(basins?.length || pools?.length || frame.basins?.length || frame.fuelPools?.length)
    dirty ||= !!(vessels?.length || frame.vessels?.length)
    vessels = frame.vessels
    wind=frame.wind
    dirty ||= !!(groundOil?.length || frame.groundOil?.length)
    groundOil = frame.groundOil
    basins = frame.basins
    pools = frame.fuelPools
    jets = frame.jets
    cells = frame.water ?? []
    chambers = frame.chambers ?? []
    panels = frame.panels ?? []
    air = frame.air ?? []
  }
  function upload(commons=false) {
    if (!dirty) return
    dirty = false
    architecture.upload(containers.upload(basins ?? [], pools ?? [], panels, commons))
    moving.upload(vessels ?? [],commons)
    films.upload(groundOil ?? [], basins,wind)
    surface?.upload(commons)
    atmosphere.upload(air, jets)
    for (const mesh of meshes) mesh.count = 0
    if (cells.length) {
      let count = 0
      for (const c of cells) {
        if (count >= WATER_CAP) break
        if (c.kg <= 0 || c.depth <= 0 || c.radius <= 0) continue
        count++
        color.setRGB(c.velocity.x, c.velocity.z, c.temperatureC)
        if (volumetricWater(c)) {
          if (!drops) {
            const geometry = new T.SphereGeometry(1, 10, 7)
            fluid = new T.InstancedBufferAttribute(new Float32Array(WATER_CAP * 2), 2).setUsage(T.DynamicDrawUsage)
            geometry.setAttribute('fluid', fluid)
            drops = make('Water volume', geometry, dropVertex, dropFragment, WATER_CAP, 4, true)
            drops.material.side = T.FrontSide
          }
          fluid!.setXY(drops.count, c.velocity.y, (c.densityKgM3 ?? 1000) / 1000)
          stamp(drops, c.position, color, c.radius, .5 * c.depth, c.radius)
          continue
        }
        water ??= make('Water surface', new T.PlaneGeometry(2, 2), waterVertex, waterFragment, WATER_CAP, 3, true)
        connect ??= neighborhood(water.geometry)
        pos.copy(c.position)
        // Pre-3D snapshots contained a top surface rather than a centroid.
        if (c.grounded === undefined) pos.y += .013
        stamp(water, pos, color, c.radius, c.depth, c.radius)
      }
      if (water?.count) connect!(water)
      if (fluid && drops?.count) {
        fluid.clearUpdateRanges()
        fluid.addUpdateRange(0, drops.count * 2)
        fluid.needsUpdate = true
      }
    }
    if (chambers.length) {
      housing ??= make('Pressure fittings', chamberGeometry(), chamberVertex, chamberFragment, 16, 0)
      glass ??= make('Pressure glass', new T.BoxGeometry(2, 2, 2), glassVertex, glassFragment, 16, 12, true)
      for (const c of chambers) {
        const { x, y, z } = c.half
        const broken = c.ruptured ? 1 : 0
        stamp(housing, c.center, color.setRGB(pressureReading(c), c.valve, broken), x, y, z)
        const density = c.steamKg / Math.max(.0001, 8 * x * y * z)
        const haze = 1 - Math.exp(-density * 18)
        // Wall stress and gauge pressure are distinct quantities. Compare
        // against the rated gauge pressure, never against tensile stress.
        const stress = Math.max(1 - c.integrity, T.MathUtils.smoothstep(pressureReading(c), .85, 1))
        stamp(glass, c.center, color.setRGB(haze, broken || stress, broken), x, y, z)
      }
    }
    for (const mesh of meshes) commit(mesh)
  }
  function reset() {
    cells = []
    chambers = []
    air = []
    panels = []
    jets = undefined
    basins = pools = undefined
    vessels = undefined
    groundOil = undefined
    wind=undefined
    architecture.reset()
    atmosphere.reset()
    containers.reset()
    moving.reset()
    films.reset()
    surface?.reset()
    dirty = false
    for (const mesh of meshes) { mesh.count = 0; mesh.visible = false }
  }
  return { tick, upload, reset, dispose() {
    reset()
    architecture.dispose()
    atmosphere.dispose()
    containers.dispose()
    moving.dispose()
    films.dispose()
    surface?.dispose()
    for (const mesh of meshes) {
      mesh.removeFromParent()
      mesh.geometry.dispose()
      mesh.material.dispose()
      mesh.dispose()
    }
    meshes.length = 0
  } }
}
