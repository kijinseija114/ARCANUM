// Run the workbench sampler through Vite's module loader without opening a port.
import { createServer } from 'vite'

const server = await createServer({
  configFile: false,
  server: { middlewareMode: true, hmr: false, watch: null },
  optimizeDeps: { noDiscovery: true },
})
try {
  const { initialRecipe, measure, materials } = await server.ssrLoadModule('/src/app/ballistics.ts')
  const cases = [
    {}, { charge: 0 }, { recover: true }, { wind: 12 }, { energy: 1, wind: 12 },
    { material: 'Stone', energy: 8.1 }, { material: 'Cube', energy: 8.1 },
    { material: 'Stone', energy: 280 }, { material: 'Cube', energy: 200 },
    { material: 'Stone', energy: 1120 },
  ]
  for (const delta of cases) {
    const r = { ...initialRecipe, ...delta }
    const { path, physics: p, ...flight } = await measure(r)
    const magnitude = v => Math.hypot(v.x, v.y, v.z)
    const closed = p.injectedJ - p.deliveredJ - p.pressureJ - p.dissipatedJ
    if (Math.abs(closed) > 1e-5 || Math.abs(p.workJ - r.energy) > 1e-3) {
      throw new Error('Unexpected energy balance for ' + JSON.stringify(r))
    }
    console.log(JSON.stringify({
      ...r, ...flight, massKg: materials[r.material].mass,
      muzzleSpeed: Math.sqrt(2 * p.workJ / materials[r.material].mass),
      recoilNs: magnitude(p.recoil), end: path.at(-1), workJ: p.workJ,
      dragJ: p.dragJ, injectedJ: p.injectedJ, deliveredJ: p.deliveredJ,
      pressureJ: p.pressureJ, dissipatedJ: p.dissipatedJ,
      ventedJ: p.ventedJ, jetNs: magnitude(p.exhaust),
    }, (_, v) => typeof v === 'number' ? +v.toFixed(4) : v))
  }
} finally {
  await server.close()
}
