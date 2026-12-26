import { readFile } from 'node:fs/promises'
import { createServer } from 'vite'

const modules = await createServer({
  configFile: false,
  server: { middlewareMode: true, hmr: false, watch: null },
  optimizeDeps: { noDiscovery: true },
})
const load = path => modules.ssrLoadModule('/src/' + path + '.ts')
const report = data => console.log(JSON.stringify(data, (_, v) => typeof v === 'number' ? +v.toFixed(4) : v))
try {
  const { presets, measureLab } = await load('app/materials')
  for (const recipe of [...Object.values(presets), { ...presets.Ice, heat: 3000 },
    { ...presets.Metal, contact: true, transfer: 0 }]) {
    const { mana, specimen, peak, fragments, sink, matter } = await measureLab(recipe)
    report({ ...recipe, mana, peak, temperature: specimen.temperatureC,
      melt: specimen.meltFraction, iceMelt: sink?.meltFraction, fragments,
      inputJ: matter.heatingJ, chemicalJ: matter.chemicalJ,
      contactJ: matter.contactJ, transferJ: matter.transferJ })
  }
  const { compile } = await load('compiler/index')
  const { encode, decode, serialize, deserialize } = await load('circle/index')
  const { emit } = await load('bytecode/index')
  const { createVM } = await load('vm/index')
  const { createWorld, createFieldWorld } = await load('world/index')
  const { stores } = await load('field/objectives/firewatch')
  const { vec3 } = await load('contracts/values')
  for (const [wind, rain, snow] of [[0, 0, 0], [1.52, 0, 0], [1.52, 1, 0], [1.52, 0, 1]]) {
    const outdoor = await createFieldWorld({ props: stores, obstacles: [] })
    try {
      outdoor.setWind(vec3(wind, 0, wind * .31))
      outdoor.setPrecipitation(rain, snow)
      while (outdoor.frame.tick < 1500 && outdoor.frame.matter.ignitions < 2) outdoor.step()
      const { tick, matter } = outdoor.frame
      report({ scene: 'firewatch', wind, rain, snow, secondIgnition: matter.ignitions >= 2 ? tick : null,
        precipitationJ: matter.precipitationJ })
    } finally { outdoor.dispose() }
  }
  const source = await readFile(new URL('../docs/examples/Foundry.arc', import.meta.url), 'utf8')
  const result = compile(source)
  if (!result.ir) throw new Error(JSON.stringify(result.diagnostics))
  const code = emit(decode(deserialize(serialize(encode(result.ir)))))
  const world = await createWorld()
  try {
    const vm = createVM(code, world)
    vm.start()
    const transitions = []
    for (let i = 0; i < 600 && vm.status === 'running'; i++) {
      vm.tick(world.frame.collisions)
      const frame = world.step()
      for (const e of frame.effects) {
        if (['ignite', 'melt', 'extinguish', 'impulse'].includes(e.type)) transitions.push([frame.tick, e.type])
      }
    }
    const { matter, magic } = world.frame
    const { trap, mana } = vm.inspect()
    report({ spell: 'Foundry', status: vm.status, mana: code.mana - mana, transitions, matter,
      ventedJ: magic.physics?.ventedJ, exhaust: magic.physics?.exhaust })
    if (trap || vm.status !== 'completed' || !matter.melts || !matter.ignitions || !magic.physics?.ventedJ) {
      throw new Error(trap?.message ?? 'Expected fuel, phase change and exhaust')
    }
  } finally { world.dispose() }
} finally { await modules.close() }
