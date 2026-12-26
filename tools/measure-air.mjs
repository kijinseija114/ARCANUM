import assert from 'node:assert/strict'
import { createServer } from 'vite'

const modules = await createServer({
  configFile: false,
  server: { middlewareMode: true, hmr: false, watch: null },
  optimizeDeps: { noDiscovery: true },
})
const load = path => modules.ssrLoadModule('/src/' + path + '.ts')
const report = data => console.log(JSON.stringify(data, (_, v) => typeof v === 'number' ? +v.toFixed(6) : v))
const volume = c => 8 * c.half.x * c.half.y * c.half.z
try {
  const { createFieldWorld } = await load('world/index')
  const { vec3 } = await load('contracts/values')
  const { ATM } = await load('world/atmosphere')
  const { bathhouse } = await load('field/objectives/airplay')
  const { measureReignition, changeStep } = await load('app/reignite')
  const origin = vec3(0, 1, -1), window = vec3(.75, 1.32, .14), wall = vec3(.75, .39, .14)
  const water = { role: 'test', shape: 'Ice', position: vec3(-.65, .22, -1.6), heatJ: 490000 }
  for (const mode of ['closed', 'window', 'wall', 'weak']) {
    const obstacles = bathhouse.map(o => ({ ...o, open: false,
      strengthPa: mode === 'weak' && o.part === 'window' ? 500 : o.strengthPa }))
    const world = await createFieldWorld({ obstacles, props: [water] })
    try {
      const host = world.openCast({ id: 1, origin, aim: wall, ground: true, caster: () => origin })
      const size = world.frame.air.reduce((v,c) => v + volume(c), 0)
      const gauge = f => f.air.reduce((v,c) => v + volume(c) * (c.pressurePa - ATM), 0) / size
      let beforePa, peakJet = 0, firstOpening = 0, peakPa = 0
      for (let tick = 1; tick <= 210; tick++) {
        if (tick === 151) {
          beforePa = gauge(world.frame)
          if (mode === 'wall') host.call('breach', [wall, 400n])
          if (mode === 'window') host.call('set_open', [window, true])
        }
        const f = world.step()
        if (!firstOpening && !f.air[0].sealed) firstOpening = tick
        peakJet = Math.max(peakJet, ...f.jets.map(j => Math.abs(j.speed)))
        peakPa = Math.max(peakPa, gauge(f))
      }
      const f = world.frame, m = f.matter
      const steam = f.air.reduce((s,c) => s + c.steamKg, 0)
      const residualKg = m.evaporatedKg - steam - m.condensateKg - m.escapedSteamKg
      const residualJ = f.bodies.reduce((s,b) => s + b.thermalJ, 0) + m.gasJ + m.gasWorkJ +
        m.ambientJ + m.condensateKg * 438600 - m.impactJ - water.heatJ
      assert.ok(Math.abs(residualKg) < 1e-8 && Math.abs(residualJ) < .001)
      assert.ok(mode === 'closed' ? !firstOpening && gauge(f) > 1000 : firstOpening && Math.abs(gauge(f)) < 10)
      report({ mode, cells: f.air.length, volumeM3: size, firstOpening, peakPa, beforePa,
        finalPa: gauge(f), peakJet, steam, escapedKg: m.escapedSteamKg, residualKg, residualJ })
    } finally { world.dispose() }
  }
  for (const mode of ['closed', 'open', 'break', 'cool']) {
    const { frames, extinguished, opened, flash, reignited, pulsePa, transferJ } = await measureReignition(mode)
    const before = frames[changeStep - 1], end = frames[reignited] ?? frames.at(-1)
    assert.ok(extinguished > 0 && extinguished < changeStep)
    assert.ok(before.gasFuelJ > 100000 && before.burnedJ === 0)
    if (mode === 'closed' || mode === 'cool') assert.ok(flash === -1 && reignited === -1)
    else assert.ok(opened > 0 && flash > opened && reignited > flash && pulsePa > 0)
    if (mode !== 'closed') assert.ok(end.oxygen > before.oxygen)
    report({ mode, extinguished, opened, flash, reignited, pulsePa, transferJ, oxygenBefore: before.oxygen,
      oxygenAfter: end.oxygen, beforePa: before.gaugePa, afterPa: end.gaugePa, woodC: end.temperatureC,
      smokeKg:before.smokeKg, gasFuelJ:before.gasFuelJ, peakJ:Math.max(...frames.map(f=>f.releaseJ)),
      peakCells:Math.max(...frames.map(f=>f.front.filter(n=>n>0).length)), burnedJ:frames.at(-1).burnedJ })
  }
} finally { await modules.close() }
