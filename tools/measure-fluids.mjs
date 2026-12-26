import { createServer } from 'vite'

const modules = await createServer({
  configFile: false,
  server: { middlewareMode: true, hmr: false, watch: null },
  optimizeDeps: { noDiscovery: true },
})
const load = path => modules.ssrLoadModule('/src/' + path + '.ts')
const report = data => console.log(JSON.stringify(data, (_, v) => typeof v === 'number' ? +v.toFixed(6) : v))
try {
  const { createFieldWorld } = await load('world/index')
  const { vec3 } = await load('contracts/values')
  const center = vec3(0, .5, 0)
  const box = { center, half: vec3(.5, .5, .5), burstPa: 18000 }
  const water = heatJ => ({ role: 'test', shape: 'Ice', position: vec3(0, .22, 0), heatJ })
  const wood = { role: 'test', shape: 'Cube', position: vec3(0, .42, 0), heatJ: 500000 }
  const setup = (props, chambers = [], elevation) => createFieldWorld({ props, chambers, elevation, obstacles: [] })
  const step = (w, n) => { for (let i = 0; i < n; i++) w.step(); return w.frame }
  for (const [name, chambers, energy] of [
    ['open', [], 460000],
    ['confined', [box], 460000],
    ['more-room', [{ ...box, center: vec3(0, 1, 0), half: vec3(1, 1, 1) }], 460000],
    ['sealed', [box], 307000],
    ['vented', [{ ...box, valve: 1 }], 307000],
  ]) {
    const w = await setup([water(energy)], chambers)
    try {
      const f = w.step(), c = f.chambers[0]
      const end = step(w, 119)
      const s = end.matter
      const liquid = end.bodies.filter(b => b.material === 'Ice').reduce((sum, b) => sum + b.massKg, 0)
      const kg = liquid + (end.chambers[0]?.steamKg ?? 0) + s.condensateKg + s.escapedSteamKg
      const J = end.bodies.reduce((sum, b) => sum + b.thermalJ, 0)
        + s.gasJ + s.gasWorkJ + s.ambientJ + s.condensateKg * 438600 - s.impactJ
      report({ name, initialJ: energy, peakPa: f.effects.find(e => e.type === 'rupture')?.strength ?? (c ? c.pressurePa - 101325 : 0),
        after2sPa: (end.chambers[0]?.pressurePa ?? 101325) - 101325, liquid, evaporated: s.evaporatedKg,
        steam: end.chambers[0]?.steamKg ?? 0, escaped: s.escapedSteamKg, film: s.condensateKg,
        ruptured: !!s.ruptures, workJ: s.gasWorkJ, balanceKg: kg - .25, balanceJ: J - energy })
      if (Math.abs(kg - .25) > 1e-8 || Math.abs(J - energy) > .01) throw Error('Fluid inventory mismatch')
    } finally { w.dispose() }
  }
  const w = await setup([wood], [{ ...box, burstPa: 1e6, portArea: .18 }])
  try {
    const h = w.openCast({ id: 1, origin: center, aim: center, caster: () => center, ground: true })
    const events = []
    for (let i = 0; i < 680; i++) {
      if (i === 550) h.call('set_valve', [center, 1])
      const frame = w.step()
      for (const event of frame.effects) if (event.type === 'ignite' || event.type === 'extinguish') {
        events.push({ tick: frame.tick, type: event.type, oxygen: frame.chambers[0].oxygen,
          fuelJ: frame.matter.chemicalJ, usedO2: frame.matter.oxygenUsedKg })
      }
    }
    report({ name: 'oxygen', events })
    if (events.length < 3) throw Error('Expected re-ignition')
  } finally { w.dispose() }
  for (const incline of [0, .2, -.2]) {
    const d = 45 * incline
    const slope = new Float32Array([d, d, -d, -d])
    const hot = { ...wood, role: 'fixed', material: 'Wood', position: vec3(2.5, .64 - 2.5 * incline, 0) }
    const stream = await setup([water(98000), hot], [], slope)
    try {
      const end = step(stream, 285)
      report({ name: 'runoff', incline, x: end.bodies[0].position.x, contactJ: end.matter.contactJ,
        waterKg: end.water.reduce((m, p) => m + p.kg, 0), temperatureC: end.bodies[1].temperatureC,
        steamKg: end.matter.evaporatedKg, burning: end.bodies[1].burning })
    } finally { stream.dispose() }
  }
  // Measure exactly the same compiled spell and transient world as the workshop.
  const { cases, measureCascade } = await load('app/cascade')
  for (const setup of cases) {
    const frames = await measureCascade(setup)
    const { incline, mana, valve } = setup
    const { peakPa, contact, vapor, workJ } = frames.at(-1)
    report({ name: 'cascade', incline, mana, valve, peakPa,
      contactAt: frames.find(f => f.contact > 0)?.tick, vaporAt: frames.find(f => f.vapor > 1e-6)?.tick,
      failedAt: frames.find(f => f.broken)?.tick, contactJ: contact, evaporated: vapor, workJ })
  }
  // Use the live expedition, spell compiler and scoring rules for each route.
  const { Expedition } = await load('field/expedition')
  const { chapters, fieldOptions } = await load('field/journey')
  const { assemble } = await load('app/program')
  const { compile } = await load('compiler/index')
  const { packBook, packSteam } = await load('field/grimoire')
  const { default: pulse } = await modules.ssrLoadModule('/src/field/spells/SteamPulse.arc?raw')
  const client = { build: async text => assemble(compile(text), text) }
  const source = pulse.replace('SteamPulse', 'Gentle').replace('3000', '1500')
  const book = await packSteam(client, await packBook(client, { name: 'Gentle', source, prefer: true }))
  const index = chapters.findIndex(c => c.id === 'steam')
  const view = { pose: p => vec3(p.x + .61, 1.72, p.z - .53), release() {}, tick() {}, reset() {} }
  for (const route of ['regulator', 'manual', 'gentle']) {
    const game = new Expedition(await createFieldWorld(fieldOptions(chapters[index])), index, book, view)
    try {
      function step(n) { for (let i = 0; i < n; i++) game.step() }
      function cast(slot, ground = false) {
        if (!game.select(slot) || !game.cast(ground, game.autoAim(0, ground))) throw Error('Failed cast')
        step(ground ? 55 : 45)
      }
      step(30)
      if (route === 'manual') {
        cast(1)
        cast(0)
        cast(0)
        cast(1, true)
      } else {
        const slot = route === 'gentle' ? 5 : 0
        cast(slot, true)
        for (let i = 0; i < (slot ? 6 : 3); i++) cast(slot)
      }
      step(420)
      const { gaugePa, mana, score, chamber, outcome } = game.journey.read(game.frame).steam
      report({ name: route, gaugePa, steamKg: chamber.steamKg, mana, score, outcome })
      if (outcome !== 'saved') throw Error('Failed pressure challenge')
    } finally { game.dispose() }
  }
} finally { await modules.close() }
