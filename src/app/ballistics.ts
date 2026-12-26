import { emit } from '../bytecode'
import { compile } from '../compiler'
import { vec3, type Vec3 } from '../contracts'
import { createVM } from '../vm'
import { createWorld } from '../world'

export const materials = {
  Plasma: { title: '等离子体', mass: .008, max: 57.6, initial: 8.1 },
  Stone: { title: '岩石', mass: 1.4, max: 1612.8, initial: 280 },
  Cube: { title: '方块', mass: 1, max: 1152, initial: 200 },
}
export interface Recipe {
  material: keyof typeof materials
  energy: number
  charge: number
  pitch: number
  wind: number
  recover?: boolean
}
export const initialRecipe: Recipe = { material: 'Plasma', energy: 8.1, charge: 32, pitch: 0, wind: 0 }

export function compose(r: Recipe) {
  const recovery = r.recover ? `
        if is_dynamic(hit.other) && heat_of(hit.other) > 0.0 {
            let kick = vent(hit.other, -direction);
            emit_light(hit.point, color(0.3, 1, 0.76), kick);
        }` : ''
  return `// 试验场横风 ${r.wind} m/s，旅途中随当地天气变化。
spell Ballistics() {
    mana_limit(2048);
    var start = cast_origin();
    if ground_cast() { start += vec3(0, 0.45, 0); }
    let body = summon(${r.material}, start);
    let direction = normalize(cast_aim() - start);
    let lift = vec3(0, ${(r.pitch / 100).toFixed(2)}, 0);
    let reserve = ${r.charge};
    if reserve > 0 { charge(body, reserve); }
    launch(body, direction + lift, ${r.energy.toFixed(1)});
    body.on_collision(|hit| {
        if !is_alive(hit.entity) { return; }
        emit_particles(hit.point, color(1, 0.72, 0.34), 24);${recovery}
        destroy(hit.entity);
    });
    wait_ticks(121);
    if is_alive(body) { destroy(body); }
}
`
}

// Run the actual bytecode in an isolated Rapier arena. Preview never
// advances the current document or writes to the editor's language server.
export async function measure(recipe: Recipe) {
  const result = compile(compose(recipe))
  if (!result.ir) throw new Error(result.diagnostics[0]?.message ?? '装配失败')
  const world = await createWorld()
  try {
    world.setWind?.(vec3(recipe.wind, 0, 0))
    const vm = createVM(emit(result.ir), world)
    vm.start()
    const path: Vec3[] = [world.call('cast_origin', []) as Vec3]
    let contact = '未接触', speed = 0, elapsed = 0
    for (let i = 0; i < 125 && vm.status === 'running'; i++) {
      vm.tick(world.frame.collisions)
      const frame = world.step()
      const body = frame.bodies.find(b => b.role === 'summoned')
      if (!body || contact !== '未接触') continue
      const hit = frame.collisions.find(e => e.entity.id === body.handle.id)
      elapsed = frame.tick / 60
      path.push(hit?.point ?? body.position)
      if (hit) {
        speed = hit.speed
        contact = hit.other.id === world.focus.id ? '命中晶体' : hit.other.id === 0 ? '落地' : '触及其他物体'
      }
    }
    const state = vm.inspect()
    if (state.trap) throw new Error(state.trap.message)
    const physics = world.frame.magic!.physics!
    return { path, contact, speed, elapsed, physics, mana: vm.budget.mana - state.mana }
  } finally { world.dispose() }
}
