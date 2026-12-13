import { color, vec3, type ArenaMarker, type SceneBody, type Vec3, type WorldFrame } from '../contracts'

export const challenges = [
  { id: 'far', name: '远距命中', detail: '让一个物体从至少 6 米外出发，碰到左后方的固定靶。', hint: '固定靶位于 (−5.4, 1.45, −5.8)。试试用方向向量设置初速度。' },
  { id: 'gates', name: '穿越星门', detail: '让同一物体从前向后依次穿过两道圆门。', hint: '门心依次为 (0, 2, −3)、(1, 2, −6)，半径均为 1.4 米。' },
  { id: 'carry', name: '物体运输', detail: '把任意一块地面测试物送入前方金环，连续停留 1 秒。', hint: '目标区域的中心为 (0, 0, 5)，半径 1.6 米。可用 query_sphere 选择附近物体。' },
  { id: 'intercept', name: '双靶拦截', detail: '在同一次施法中碰到左侧固定靶和右侧移动靶。', hint: '两靶的 Z 坐标都是 −5.8。右靶中心沿 X 轴在 3.6 到 7.2 米之间往返。' },
  { id: 'hover', name: '稳定悬浮', detail: '让中心晶体在 4.5 米高度稳定悬浮 2 秒，速度低于 0.35 米/秒。', hint: '晶体质量为 2，初始高度为 1.65 米。允许高度误差为 0.25 米。' },
  { id: 'economy', name: '法力效率', detail: '以不超过 8 MP 和 120 Gas 的消耗，将中心晶体升到 4 米。', hint: '中心晶体初始不受重力影响，单次冲量只消耗 4 MP。' },
] as const
export type Challenge = typeof challenges[number]
export type TrialId = Challenge['id']
export interface Progress { value: number; label: string; complete: boolean }

const gold = color(1, .72, .27)
const blue = color(.25, .8, 1)
const zone = vec3(0, 0, 5)
const fixed = vec3(-5.4, 1.45, -5.8)
const gates = [vec3(0, 2, -3), vec3(1, 2, -6)]
const distance = (a: Vec3, b: Vec3) => Math.hypot(a.x - b.x, a.y - b.y, a.z - b.z)
const free = (b: SceneBody) => b.role !== 'fixed' && b.role !== 'moving'
const length = (v: Vec3) => Math.hypot(v.x, v.y, v.z)

// A gate counts a crossing, not a body materializing inside a trigger volume.
function crossed(from: Vec3, to: Vec3, center: Vec3) {
  if (from.z <= center.z || to.z > center.z || distance(from, to) > 1) return false
  const t = (center.z - from.z) / (to.z - from.z)
  return Math.hypot(from.x + t * (to.x - from.x) - center.x, from.y + t * (to.y - from.y) - center.y) <= 1.4
}

export class Trial {
  private previous = new Map<number, Vec3>()
  private origin = new Map<number, Vec3>()
  private first = new Set<number>()
  private hit = new Set<string>()
  private dwell = new Map<number, number>()
  private stable = 0
  progress: Progress = { value: 0, label: '等待施法', complete: false }

  constructor(readonly challenge: Challenge, frame: WorldFrame) {
    for (const b of frame.bodies) this.origin.set(b.handle.id, b.position)
    this.previous = new Map(this.origin)
  }

  get markers(): ArenaMarker[] {
    switch (this.challenge.id) {
      case 'gates': return gates.map((position, i) => ({ type: 'gate', position, radius: 1.4, color: i ? gold : blue }))
      case 'carry': return [{ type: 'zone', position: zone, radius: 1.6, color: gold }]
      case 'hover': case 'economy': return [{ type: 'zone', position: vec3(0, this.challenge.id === 'hover' ? 4.5 : 4, 0), radius: 1.8, color: gold }]
      default: return [{ type: 'target', position: vec3(fixed.x, 0, fixed.z), radius: 1.4, color: gold }]
    }
  }

  private score(value: number, label: string) {
    if (this.progress.complete) return
    this.progress = { value: Math.max(0, Math.min(1, value)), label, complete: value >= 1 }
  }

  observe(frame: WorldFrame, spent: { mana: number; gas: number }) {
    if (this.progress.complete) return
    const byId = new Map(frame.bodies.map(b => [b.handle.id, b]))
    const focus = frame.bodies.find(b => b.role === 'focus')!
    for (const b of frame.bodies) if (!this.origin.has(b.handle.id)) this.origin.set(b.handle.id, b.position)
    switch (this.challenge.id) {
      case 'far': case 'intercept': {
        for (const e of frame.collisions) {
          const body = byId.get(e.entity.id), target = byId.get(e.other.id)
          if (!body || !free(body) || !target || free(target)) continue
          const start = this.origin.get(body.handle.id)
          if (!start || distance(start, target.position) < (this.challenge.id === 'far' ? 6 : 1.5)) continue
          this.hit.add(target.role)
        }
        const far = this.challenge.id === 'far'
        const n = far ? Number(this.hit.has('fixed')) : this.hit.size
        const total = far ? 1 : 2
        this.score(n / total, '命中 ' + n + ' / ' + total)
        break
      }
      case 'gates': {
        for (const body of frame.bodies) {
          const id = body.handle.id
          const from = this.previous.get(id)
          if (!free(body) || !from) continue
          const passed = this.first.has(id)
          if (crossed(from, body.position, gates[passed ? 1 : 0])) {
            if (passed) this.score(1, '穿过 2 / 2')
            else this.first.add(id)
          }
        }
        this.previous = new Map(frame.bodies.map(b => [b.handle.id, b.position]))
        this.score(this.first.size ? .5 : 0, '穿过 ' + (this.first.size ? 1 : 0) + ' / 2')
        break
      }
      case 'carry': {
        for (const b of frame.bodies) if (b.role === 'test') {
          const p = b.position
          const inside = p.y >= 0 && p.y <= 1.4 && Math.hypot(p.x, p.z - zone.z) <= 1.6
          this.dwell.set(b.handle.id, inside ? (this.dwell.get(b.handle.id) ?? 0) + 1 : 0)
        }
        const frames = Math.max(0, ...this.dwell.values())
        this.score(frames / 60, '停留 ' + (frames / 60).toFixed(1) + ' / 1 s')
        break
      }
      case 'hover': {
        const y = focus.position.y
        this.stable = Math.abs(y - 4.5) <= .25 && length(focus.velocity) < .35 ? this.stable + 1 : 0
        this.score(this.stable / 120, y.toFixed(2) + ' m · 稳定 ' + (this.stable / 60).toFixed(1) + ' s')
        break
      }
      case 'economy': {
        const within = spent.mana <= 8 && spent.gas <= 120
        this.score(within ? (focus.position.y - 1.65) / 2.35 : 0,
          (within ? '' : '超出预算 · ') + spent.mana + ' MP · ' + spent.gas + ' Gas')
        break
      }
    }
  }
}
