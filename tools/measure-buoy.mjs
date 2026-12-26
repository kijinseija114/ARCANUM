import assert from 'node:assert/strict'
import { createServer } from 'vite'

const modules = await createServer({
  configFile:false,
  server:{ middlewareMode:true, hmr:false, watch:null },
  optimizeDeps:{ noDiscovery:true },
})
try {
  const { measureBuoy } = await modules.ssrLoadModule('/src/app/buoy.ts')
  for (const [grams, brake] of [[500,false],[150,false],[150,true]]) {
    const { frames, contact, peak, bottom, mean, speed, outcome, mana } =
      await measureBuoy({grams, impulse:.18, brake})
    const max = frames[peak], first = frames[0], end = frames.at(-1)
    assert.ok(Math.abs(first.y-.34) < 1e-5)
    assert.ok(Math.abs(max.volume*.00981 - max.buoyancy) < .001)
    assert.ok(frames.every(f=>Math.abs(f.water.reduce((sum,c)=>sum+c.kg,0)-9) < .00001))
    assert.ok(grams === 500 ? bottom > 0 : bottom < 0)
    if (brake) assert.equal(outcome,'passed')
    console.log(JSON.stringify({grams,brake,contact,peak,bottom,meanMl:mean,peakMl:max.volume,
      peakN:max.buoyancy,speed,initialY:first.y,minC:end.coolest,maxC:end.warmest,outcome,mana},
      (_,v)=>typeof v==='number'? +v.toFixed(6):v))
  }
} finally { await modules.close() }
