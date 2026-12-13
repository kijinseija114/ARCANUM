import { describe, expect, it } from 'vitest'
import { Trial, challenges, type TrialId } from '../../src/app/challenges'
import { createWorld } from '../../src/world'
import { createVM } from '../../src/vm'
import { compile } from '../../src/compiler'
import { emit } from '../../src/bytecode'
import { decode, encode } from '../../src/circle'

// Test programs live outside the engine. The trial observes only physics frames and metered cost.
const programs: Record<TrialId, string> = {
  far: `let a = summon(Light, vec3(0, 1.45, -1.2));
    set_velocity(a, vec3(-5.4, 0, -4.6) * 2.0);
    wait_ticks(80);
    destroy(a);`,
  gates: `let b = summon(Shard, vec3(0, 2, -1.2));
    set_velocity(b, vec3(1.5, 0, -9));
    wait_ticks(80);
    destroy(b);`,
  carry: `let cube = query_sphere(vec3(-4.25, 0.42, 0.65), 1.0)[0];
    for i in 0..180 {
      let delta = vec3(0, 0.42, 5) - cube.position;
      set_velocity(cube, delta * 2.8);
      wait_ticks(1);
    }`,
  intercept: `let a = summon(Light, vec3(0, 1.45, -1.3));
    let b = summon(Light, vec3(0, 1.45, -1.3));
    set_velocity(a, vec3(-5.4, 0, -4.5) * 2.0);
    set_velocity(b, vec3(6.25, 0, -4.5) * 2.0);
    wait_ticks(90);
    destroy(a);
    destroy(b);`,
  hover: `for i in 0..240 {
      set_velocity(target, vec3(0, 4.5 - target.position.y, 0) * 3.0);
      wait_ticks(1);
    }`,
  economy: 'apply_impulse(target, vec3(0, 7, 0));',
}

async function attempt(id: TrialId, source: string) {
  const world = await createWorld()
  try {
    const trial = new Trial(challenges.find(c => c.id === id)!, world.frame)
    const result = compile('spell Experiment(target: Entity) { ' + source + ' }')
    expect(result.diagnostics).toEqual([])
    const vm = createVM(emit(decode(encode(result.ir!))), world)
    vm.start(world.focus)
    for (let i = 0; i < 300 && !trial.progress.complete; i++) {
      if (vm.status === 'running') vm.tick(world.frame.collisions)
      const info = vm.inspect()
      expect(info.trap).toBeUndefined()
      trial.observe(world.step(), { mana: vm.budget.mana - info.mana, gas: vm.budget.gas - info.gas })
    }
    vm.stop()
    return trial.progress
  } finally { world.dispose() }
}
describe('六种试炼只按结果评分', () => {
  for (const challenge of challenges) {
    it(challenge.name + ' 可以用新程序完成，空程序不能完成', async () => {
      expect((await attempt(challenge.id, '')).complete).toBe(false)
      expect(await attempt(challenge.id, programs[challenge.id])).toMatchObject({ complete: true, value: 1 })
    })
  }
  it('效率试炼会拒绝达到高度但超出法力消耗的程序', async () => {
    const over = 'for i in 0..3 { apply_impulse(target, vec3(0, 4, 0)); }'
    expect((await attempt('economy', over)).complete).toBe(false)
  })
})
