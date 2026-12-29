import * as T from 'three'
import type {WorldFrame} from '../../contracts'
import { regionEdge, regions, type District } from '../atlas/routes'
import { Masonry } from '../village/geometry'
import { dice } from '../village/paint'
import type { Daylight } from '../village/daylight'
import type {Breeze} from '../village/breeze'
import { addLanterns } from './lanterns'
import {bindLivingMesh} from './livingMesh'
import type {Verge} from './verge'
import { addSurface,bindSoil } from './surface'
import { parquet } from './imperial/floor'
import type { ScenerySight } from './occlusion'
import type { RegionModel } from './types'

// A single particle layer per region. Windblown pollen, ice glitter, sand,
// falling petals and rising sparks travel in different directions.
const drift = {
  meadow: [0xffeea5, .53, .12, 220], snow: [0xecffff, .44, -.85, 420],
  desert: [0xffdeb0, 1.57, .06, 240], farm: [0xffe897, .39, -.18, 180],
  academy: [0x89efff, .12, .42, 260], sanctum: [0xffeaab, .09, -.37, 210],
  capital: [0xff965b, .33, -.46, 150], mine: [0xffb15b, .13, .42, 170],
} as const

function addModel(root: T.Group, model: RegionModel, low: boolean, breeze:Breeze, sight?: ScenerySight) {
  const m = new Masonry(low)
  const clock = { value: 0 }, lamp = { value: 0 }
  const material = new T.MeshBasicMaterial({ side: T.DoubleSide, vertexColors: true })
  const changed:((t:number,f?:WorldFrame)=>void)[]=[]
  for (const block of model.blocks ?? [model]) {
    m.frame()
    block.build(m)
    // The plant shader belongs only to this static world-space batch.
    // Keep mill sails and other moving parts on their own local transforms.
    const buildings = m.mesh(model.outdoors?.beds?.length?material.clone():material)
    const animate=bindLivingMesh(buildings.geometry,model.outdoors,{material:buildings.material,travel:breeze.travel})
    if(animate)changed.push(animate)
    sight?.add(buildings.geometry)
    buildings.castShadow = !model.room
    root.add(buildings)
  }
  const windows=addLanterns(root, m.halos, clock, lamp)
  if(windows)changed.push(windows)
  const parts = model.moving?.map(({ pivot, build, animate }) => {
    m.frame()
    build(m)
    const shaft = new T.Group()
    shaft.position.set(pivot.x, pivot.y, pivot.z)
    shaft.rotation.y = pivot.yaw ?? 0
    root.add(shaft)
    const mesh = m.mesh(material.clone())
    shaft.add(mesh)
    mesh.castShadow = !model.room
    return (t: number,frame?:WorldFrame) => animate(mesh,t,frame)
  })
  return { clock,lamp,parts:[...changed,...(parts??[])] }
}

export function addDistrict(root: T.Group, id: District, model: RegionModel, low: boolean, breeze:Breeze, sight?: ScenerySight) {
  if (model.room) {
    parquet(root,model,model.room,low)
    const { clock,lamp,parts } = addModel(root,model,low,breeze,sight)
    const warm = new T.Color(0xffe5cf)
    return (time: number, fog: T.FogExp2, reduced: boolean, light: Daylight,frame?:WorldFrame) => {
      clock.value = reduced ? 0 : time
      lamp.value = .48 + light.uLamp.value*.38
      parts?.forEach(update => update(clock.value,frame))
      light.uAmbient.value.lerp(warm,.68)
      fog.density = .006
      fog.color.set(0xa86f63)
    }
  }
  const radius = regionEdge(id)
  const floor = addSurface(root, id, model.obstacles, low)
  const regrade=bindSoil(floor)
  // Capture the actual silhouettes into a small directional shadow map.
  // ShadowMaterial keeps the painted palette on the terrain and buildings.
  const sun = new T.DirectionalLight(0xffffff, 0)
  sun.castShadow = true
  const { shadow } = sun
  shadow.mapSize.setScalar(low ? 768 : 1536)
  const coverage = Math.ceil(radius*1.5)
  Object.assign(shadow.camera, { left: -coverage, right: coverage, bottom: -coverage, top: coverage, near: .5, far: 145 })
  shadow.camera.updateProjectionMatrix()
  shadow.bias = -.00042
  shadow.autoUpdate = false
  const shade = new T.Mesh(floor, new T.ShadowMaterial({ color: 0x20214a, depthWrite: false }))
  shade.position.y = .008
  shade.receiveShadow = true
  shade.renderOrder = -2
  root.add(sun,shade)
  const { clock,lamp,parts } = addModel(root,model,low,breeze,sight)
  const [color, speed, rise, density] = drift[id]
  const count = Math.floor(density*(radius/22)**2)
  const rand = dice(101)
  const motes = new T.BufferGeometry()
  const seeds = Float32Array.from({ length: count*3 },rand)
  motes.setAttribute('position',new T.Float32BufferAttribute(seeds,3))
  const dust = new T.Points(motes, new T.ShaderMaterial({
    transparent: true, depthWrite: false,
    uniforms: {
      clock, travel:breeze.travel, radius: { value: radius }, color: { value: new T.Color(color) }, velocity: { value: new T.Vector2(speed,rise) },
    },
    vertexShader: /* glsl */`
      uniform float clock;
      uniform float radius;
      uniform vec2 velocity,travel;
      varying float alpha;
      void main() {
        float a=position.z*91.+clock*.81;
        vec3 p=position*vec3(2.*radius,9.,2.*radius)-vec3(radius,0.,radius);
        p.xz+=travel*min(1.,velocity.x*1.7);
        p.y+=clock*velocity.y*(.63+position.z*.74);
        p.xy+=vec2(sin(a)*.24,cos(a*.9)*.29);
        p.xz=mod(p.xz+radius,2.*radius)-radius;
        p.y=mod(p.y,9.);
        vec4 eye=modelViewMatrix*vec4(p,1.);
        gl_Position=projectionMatrix*eye;
        gl_PointSize=clamp(24./max(1.,-eye.z),1.5,5.);
        alpha=(.61+.32*cos(3.*a))*smoothstep(0.,1.7,min(p.y,9.-p.y))*(1.-smoothstep(15.,28.,-eye.z));
      }`,
    fragmentShader: /* glsl */`
      varying float alpha;
      uniform vec3 color;
      void main(){
        float a=1.-smoothstep(.12,.5,length(gl_PointCoord-.5));
        gl_FragColor=vec4(color,alpha*a);
        #include <colorspace_fragment>
      }`,
  }))
  dust.frustumCulled = false
  root.add(dust)
  const haze = new T.Color(regions[id].color)
  let last = -1
  const direction = new T.Vector3()
  return (time: number, fog: T.FogExp2, reduced: boolean, light: Daylight,frame?:WorldFrame,banks?:readonly Verge[]) => {
    clock.value = reduced ? 0 : time
    lamp.value = light.uLamp.value
    parts?.forEach(update => update(clock.value,frame))
    if(regrade(frame?.outdoors?.earth,banks))shadow.needsUpdate=true
    const daylight = light.uDay.value
    shade.material.opacity = .09 + .22 * light.uDirect.value
    direction.copy(light.uKey.value)
    direction.y = Math.max(.38, direction.y)
    direction.normalize()
    if (time < last || time - last >= (low ? .24 : .08) || direction.dot(sun.position) < 69.94) {
      last = time
      sun.position.copy(direction).multiplyScalar(70)
      shadow.needsUpdate = true
    }
    fog.color.lerp(haze, .07 + .12 * daylight)
    fog.density *= id === 'desert' ? .9 : id === 'mine' ? .94 : .77
  }
}
