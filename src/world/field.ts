import type { OutdoorSpec } from '../contracts/outdoors'
import { copyOutdoors } from './outdoor-spec'
import { copyFuelPools, type FuelPoolSpec } from './fuel'
import { basinGeometry, type BasinSpec } from './basin-spec'
import { copyVessels, type VesselSpec } from './vessel'
import type { BodyKind, Color, EntityHandle, Vec3 } from '../contracts/values'
import type { HeatExhaust, HostAPI, PanelFrame, SceneBody, SceneRole, WorldFrame } from '../contracts/world'
import { MATTER, type Substance } from '../contracts/materials'
import { scalar, shape, tint, vector } from './guards'

// The movement controller and Rapier use the same footprint and height.
export const CHARACTER_RADIUS = .32
export const CHARACTER_HEIGHT = 1.9

export interface FieldCharacter {
  readonly massKg?: number
  velocity?(): Vec3
  impulse?(impulse: Vec3): void
  /** Flow drag should not trigger the wand's recoil indicator. */
  waterImpulse?(impulse:Vec3):void
  feet(): Vec3
  footfall?(): { yaw:number; impactSpeed?:number }
  /** Apply one impact, including any splash, and return the HP actually lost. */
  hurt(direct: number, blast: number, source?:'debris'): number
}

export interface ChamberSpec {
  center: Vec3
  half: Vec3
  /** Design gauge pressure, Pa. Port area in m². */
  burstPa: number
  portArea?: number
  valve?: number
}

export interface FieldOptions {
  outdoors?:OutdoorSpec
  facade?:import('./facade').FacadeSpec
  vessels?: readonly VesselSpec[]
  fuelPools?: readonly FuelPoolSpec[]
  basins?: readonly BasinSpec[]
  chambers?: readonly ChamberSpec[]
  /** Optional 90 m square floor, samples indexed by X then Z, both increasing. */
  elevation?: Float32Array
  /** Keep sharp edges on a surveyed ramp sharing this terrain. */
  sharpEdges?:boolean
  obstacles: readonly {
    x: number
    z: number
    halfX: number
    halfZ: number
    height: number
    yaw?: number
    /** Absolute bottom and top elevations. Grounded walls default to base zero. */
    base?: number
    part?: PanelFrame['part']
    open?: boolean
    strengthPa?: number
    hidden?: boolean
    /** Furniture collides with liquids and solids but never seals a room. */
    furnishing?: boolean
  }[]
  props: readonly {
    role: Exclude<SceneRole, 'summoned' | 'debris'>
    shape: BodyKind
    position: Vec3
    color?: Color
    material?: Substance
    heatJ?: number
    packing?: SceneBody['packing']
    /** Water fills the gaps of an open stack. The contact envelope still
     * spans the full set of timbers, independent of the chosen mesh. */
    openStack?: boolean
    /** Test props and glass lanterns. Size is half width or radius in metres. */
    size?: number
    massKg?: number
    /** Drop-tower carriage. Lateral reaction is carried by the fixed frame. */
    verticalGuide?: boolean
  }[]
}

export interface FieldCastContext {
  id: number
  origin: Vec3
  aim: Vec3
  stroke?: readonly { point: Vec3; mana: number }[]
  strokeImpulse?: Vec3
  caster: () => Vec3
  ground: boolean
}

export interface FieldWorld {
  /** Local simulation seam, never exposed to spell code. */
  readonly frontier?:import('./frontier').Frontier
  readonly facade?:import('./facade').Facade
  readonly street?:import('./facade').Street
  publishAir?():void
  /** Notify the travel owner after replacing a local solver in place. */
  onRebuilt?:(before:WorldFrame)=>void
  /** Same visibility test as a heat quote, including small curbs and closed lids. */
  canTouch?(origin:Vec3,point:Vec3,panel?:boolean,land?:boolean|'pair'):boolean
  /** Manual operation from the inside of a building, using the character's reach. */
  canSwing?(point:Vec3):boolean
  canVent?(point:Vec3):boolean
  planTip?(point:Vec3,axis:Vec3,strength:number):Vec3|undefined
  previewFurrow?(point:Vec3,axis:Vec3):Vec3[]|undefined
  previewShower?(points:Vec3[]):{points:Vec3[];impact?:Vec3}
  previewFlight?(target:EntityHandle,impulse:Vec3):{points:Vec3[];impact?:Vec3}|undefined
  previewCooling?(target:EntityHandle,mana:number):HeatExhaust|undefined
  operatePanel?(point: Vec3): boolean
  setWind?(velocity: Vec3): void
  setPrecipitation?(rain: number, snow: number): void
  readonly frame: WorldFrame
  readonly entityCount: number
  attachCharacter(character: FieldCharacter): void
  detachCharacter?(): void
  step(): WorldFrame
  reset(): void
  dispose(): void
  openCast(context: FieldCastContext): HostAPI
}

// Copy once, before creating any WASM objects. Reset uses these same spawn points.
export function copyFieldOptions(options: FieldOptions): FieldOptions {
  if ((options.chambers?.length ?? 0) > 16) throw new RangeError('密闭舱上限为 16 个')
  const chambers: ChamberSpec[] = []
  for (const spec of options.chambers ?? []) {
    const center = vector(spec.center, 90), half = vector(spec.half, 12)
    if (Math.min(half.x, half.y, half.z) < .15) throw new RangeError('密闭舱半尺寸过小')
    if (chambers.some(c => Math.abs(c.center.x - center.x) < half.x + c.half.x &&
      Math.abs(c.center.y - center.y) < half.y + c.half.y &&
      Math.abs(c.center.z - center.z) < half.z + c.half.z)) throw new RangeError('密闭舱不能重叠')
    chambers.push({ center, half, burstPa: scalar(spec.burstPa, '破裂表压', 100, 1e7),
      valve: scalar(spec.valve ?? 0, '阀门开度', 0, 1),
      portArea: scalar(spec.portArea ?? .001, '阀口面积', .000001, 4 * half.x * half.z) })
  }
  const { basins, walls } = basinGeometry(options.basins)
  const elevation = options.elevation?.slice()??(options.outdoors?.soil?new Float32Array(181**2):undefined)
  if(options.outdoors?.soil&&elevation?.length!==181**2)throw new Error('可移动表土需要 0.5 m 高度网格')
  if (elevation) {
    const side = Math.sqrt(elevation.length)
    if (!Number.isInteger(side) || side < 2 || side > 257) throw new Error('无效的地形网格')
    for (const value of elevation) scalar(value, '地形高度', -45, 45)
  }
  return {
    outdoors:copyOutdoors(options.outdoors),
    facade:options.facade&&{
      x:scalar(options.facade.x,'门面 X',-96,96),z:scalar(options.facade.z,'门面 Z',-96,96),
      yaw:scalar(options.facade.yaw,'门面朝向',-100,100),scale:scalar(options.facade.scale,'门面比例',.05,4),
      windows:options.facade.windows?.length===2?options.facade.windows.map(({u,half})=>({
        u:scalar(u,'窗格偏移',-32,32),half:scalar(half,'窗格半宽',.01,32),
      })):undefined,
    },
    vessels:copyVessels(options.vessels),
    chambers,
    elevation,sharpEdges:!!options.sharpEdges,
    basins,
    fuelPools: copyFuelPools(options.fuelPools),
    obstacles: [...options.obstacles, ...walls].map(o => {
      const base = scalar(o.base ?? 0, '底面标高', -45, 96)
      if (base >= o.height) throw new RangeError('障碍物顶面必须高于底面')
      if (o.part && !['window', 'door', 'wall', 'roof'].includes(o.part)) throw new Error('无效的建筑构件')
      if (o.open && o.part !== 'window' && o.part !== 'door') throw new Error('只能开启门窗')
      return {
        base, part: o.part, open: !!o.open, hidden: !!o.hidden, furnishing: !!o.furnishing,
        strengthPa: o.strengthPa === undefined ? undefined : scalar(o.strengthPa, '构件承压', 1, 1e8),
        x: scalar(o.x, '建筑 X 坐标', -96, 96),
        z: scalar(o.z, '建筑 Z 坐标', -96, 96),
        halfX: scalar(o.halfX, '建筑半宽', 0.001, 96),
        halfZ: scalar(o.halfZ, '建筑半长', 0.001, 96),
        height: scalar(o.height, '建筑高度', 0.001, 96),
        yaw: scalar(o.yaw ?? 0, '建筑朝向', -1e6, 1e6),
      }
    }),
    props: options.props.map(p => {
      if (!['focus', 'test', 'moving', 'fixed'].includes(p.role)) throw new Error('未知的场景实体类型')
      if (p.material !== undefined && !MATTER.includes(p.material)) throw new Error('未知材料')
      if ((p.massKg !== undefined || p.verticalGuide) && p.role !== 'test') throw new Error('仅试件允许指定质量或导轨')
      if(p.size!==undefined && p.role!=='test' && !(p.role==='focus' && p.shape==='Crystal'))
        throw new Error('仅试件和浮晶允许指定尺寸')
      if(p.packing && (p.shape!=='Cube' || (p.material && p.material!=='Wood') || !['slats','logs','straw'].includes(p.packing)))
        throw new Error('木料外观与实体不符')
      if(p.openStack && (p.role!=='test'||p.shape!=='Cube'||p.material && p.material!=='Wood'))
        throw new Error('透水堆料仅支持木料试件')
      return { role: p.role, packing:p.packing, openStack:!!p.openStack, shape: shape(p.shape), position: vector(p.position, 96), color: p.color && tint(p.color),
        verticalGuide: !!p.verticalGuide,
        size: p.size === undefined ? undefined : scalar(p.size, '试件半尺寸', .005, 4),
        massKg: p.massKg === undefined ? undefined : scalar(p.massKg, '试件质量', .0001, 10000),
        material: p.material, heatJ: scalar(p.heatJ ?? 0, '初始热量', 0, 1e8) }
    }),
  }
}
