// Run with "node docs/delivery/b3/verify.mjs" after installing the project dependencies.
// Use the installed Vite transforms for TypeScript and .arc?raw, without a listening port.
import assert from 'node:assert/strict'
import { fileURLToPath } from 'node:url'
import { createServer } from 'vite'

const vite = await createServer({
  root: fileURLToPath(new URL('../../../', import.meta.url)),
  configFile: false, appType: 'custom', cacheDir: '.local/b3-matrix', logLevel: 'error',
  server: { middlewareMode: true, hmr: false, watch: null },
  optimizeDeps: { noDiscovery: true },
})

try {
  const load = path => vite.ssrLoadModule('/src/' + path + '.ts')
  const { compile } = await load('compiler/index')
  const { assemble, importCircle, linkCircle, indexProgram } = await load('app/program')
  const { editTravelSource, predictTravelStars } = await load('app/travelParameters')
  const { fieldSpells } = await load('field/spells/index')
  const { packBook } = await load('field/grimoire')
  const { Expedition } = await load('field/expedition')
  const { chapters, fieldOptions } = await load('field/journey')
  const { createFieldWorld, createWorld } = await load('world/index')
  const { vec3 } = await load('contracts/index')
  const { Experiment } = await load('app/experiment')
  const { momentumExample } = await load('examples/index')

  const build = source => assemble(compile(source), source)
  const presets = new Map(fieldSpells.map(s => [s.source, build(s.source)]))
  const client = { build: async source => presets.get(source) ?? build(source) }
  const twins = chapters.findIndex(c => c.id === 'twins')

  async function measurePair(work) {
    const book = await packBook(client, { ...work, name: work.built.name, prefer: true })
    const world = await createFieldWorld(fieldOptions(chapters[twins]))
    const game = new Expedition(world, twins, book, {
      pose: () => vec3(0, 1, 0), release() {}, tick() {}, reset() {},
    }, 5)
    try {
      for (let side = 0; side < 2; side++) {
        assert.ok(game.cast(true, game.autoAim(0, true), true))
        for (let t = 0; t < 50; t++) game.step()
      }
      const pads = game.journey.landmarks(world.frame).filter(p => p.kind === 'pad')
      const pair = game.prepared.map(({ id, spell }, i) => {
        assert.equal(spell.workRef.kind, work.kind)
        return { id, pad: pads[i].position }
      })
      assert.equal(pair.length, 2)
      assert.notEqual(pair[0].id, pair[1].id)
      assert.ok(game.select(0))
      assert.ok(game.ignite())
      const peak = [0, 0]
      let longest = 0, streak = 0, firstCost
      for (let t = 0; t < 600; t++) {
        game.step()
        const counts = pair.map(({ id, pad }) => world.frame.bodies.filter(({ role, castId, position: p }) =>
          role === 'summoned' && castId === id && Math.hypot(p.x - pad.x, p.y - pad.y, p.z - pad.z) <= 5.75).length)
        counts.forEach((n, i) => { peak[i] = Math.max(peak[i], n) })
        // Observe a reference interval. Leave the actual chapter logic untouched.
        streak = counts.every(n => n >= 8 && n <= 12) ? streak + 1 : 0
        longest = Math.max(longest, streak)
        if (streak === 60) firstCost ??= game.spent
      }
      assert.equal(world.entityCount, 0)
      return { peak, longest, firstCost, finalCost: game.spent }
    } finally { game.dispose() }
  }

  const travel = []
  for (const spec of fieldSpells) {
    const original = presets.get(spec.source).program
    const parameter = original.travelParameter
    if (!parameter) continue
    const start = importCircle(original.svg)
    assert.equal(start.travelParameter.sourceSpan, undefined)
    for (let value = parameter.min; value <= parameter.max; value++) {
      const source = editTravelSource(spec.source, parameter, value)
      const built = build(source).program
      const linked = linkCircle(start.graph, { id: parameter.nodeId, literal: String(value) })
      const diagram = importCircle(linked.svg)
      assert.deepEqual(diagram.listing, built.listing)
      const result = await measurePair({ kind: 'source', source, builtSource: source, built })
      const replay = await measurePair({ kind: 'graph', source: '', built: diagram })
      assert.deepEqual(replay, result)
      const stars = predictTravelStars(parameter, value)
      assert.deepEqual(result.peak, [stars, stars])
      travel.push({ 法术: spec.name, 参数: value, 每侧峰值: stars, 连续步数: result.longest,
        首次满60步MP: result.firstCost ?? '—', 最终MP: result.finalCost })
    }
  }
  assert.equal(travel.length, 15)
  console.table(travel)

  let current
  const trial = new Experiment(await createWorld(), {
    sync() {}, render() {}, setCircle() {}, highlight() {}, select() {},
    setMarkers() {}, resetCamera() {}, suspend() {}, dispose() {},
  }, session => { current = session })

  function measureBurst(program) {
    trial.load(indexProgram(program))
    trial.cast()
    for (let i = 0; i < 24 && current.phase === 'running'; i++) trial.animate(.1)
    assert.equal(current.phase, 'completed')
    const { frame, runtime, budget } = current
    const focus = frame.bodies.find(b => b.role === 'focus')
    return { ...frame.magic, spent: budget.mana - runtime.mana,
      focus: focus.damage, damage: frame.bodies.map(b => b.damage) }
  }

  const measurements = [], prior = new Map()
  try {
    for (const speed of [8, 16, 24, 32, 40, 48]) {
      let lower
      for (const energy of [0, 64, 256, 400, 1024]) {
        const source = momentumExample.source
          .replace('let speed = 24.0;', 'let speed = ' + speed + '.0;')
          .replace('let energy = 400;', 'let energy = ' + energy + ';')
        const program = build(source).program
        const stats = measureBurst(program)
        assert.deepEqual(measureBurst(importCircle(program.svg)), stats)
        assert.equal(stats.explosions, energy ? 1 : 0)
        assert.equal(stats.chargedMana, energy)
        assert.equal(stats.lastRadius, energy ? 1 + Math.sqrt(energy) / 4 : 0)
        assert.ok(Math.abs(stats.peakMomentum - speed / 4) < 1e-4)
        if (lower) {
          assert.equal(stats.spent - lower.spent, energy - lower.chargedMana)
          assert.ok(stats.focus > lower.focus && stats.totalDamage > lower.totalDamage)
        }
        const slower = prior.get(energy)
        if (slower) assert.ok(stats.spent > slower.spent && stats.focus > slower.focus)
        prior.set(energy, stats)
        lower = stats
        measurements.push({ 初速: speed, 注能: energy, 耗魔: stats.spent, 半径: stats.lastRadius,
          目标数: stats.damage.filter(n => n > 0).length, 中心承伤: stats.focus.toFixed(2), 总伤害: stats.totalDamage.toFixed(2) })
      }
    }
    console.table(measurements)
  } finally { trial.dispose() }
} finally { await vite.close() }
