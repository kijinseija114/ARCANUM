import assert from 'node:assert/strict'
import {createServer} from 'vite'
const server=await createServer({configFile:false,server:{middlewareMode:true,hmr:false,watch:null},optimizeDeps:{noDiscovery:true}})
try {
  const {measureTide,cases}=await server.ssrLoadModule('/src/app/tide.ts')
  for(const [mode,setup] of Object.entries(cases)) {
    const {frames,result,contact,crack,spill,peak,high,levelError,errorKg,mana,removed}=await measureTide(setup)
    const f=frames.at(-1),b=f.tank
    console.log(JSON.stringify({mode,result,contact,crack,spill,peak,high,levelError,errorKg,mana,removed,
      mm:b.meanLevel*1000,peakMm:frames[high].tank.meanLevel*1000,displacedL:f.displacement*1000,
      spilledKg:b.spilledKg,pending:b.pendingKg,outside:f.outside,iceMm:frames[1].tank.cells[27].iceM*1000,
      breaks:b.iceBreaks,loadN:f.load,maxN:Math.max(...frames.map(s=>s.load)),stress:frames[peak].peakPa,
      panelN:f.panelN,bendNm:f.bendNm},(k,v)=>typeof v==='number'?+v.toFixed(9):v))
    assert.ok(errorKg<1e-7&&levelError<1e-8)
    if(mode==='rise') assert.ok(spill<0 && b.meanLevel>.196 && b.meanLevel<.1964)
    if(mode==='spill') assert.ok(spill>contact && f.outside>0)
    if(mode==='carry') assert.ok(crack<0 && Math.abs(9.81-f.load)<.01)
    if(mode==='break') assert.ok(crack>0 && f.displacement>.002)
  }
  const {bridgeRig,bath}=await server.ssrLoadModule('/src/field/objectives/bridge.ts')
  const {createFieldWorld}=await server.ssrLoadModule('/src/world/index.ts')
  const {vec3}=await server.ssrLoadModule('/src/contracts/values.ts')
  for(const count of [0,1,2]) {
    const world=await createFieldWorld(bridgeRig)
    try {
      const {x,y,z}=bath.center
      const origin=vec3(x+.6,y+1,z+1.5)
      const cast=world.openCast({id:1,aim:origin,origin,ground:true,caster:()=>origin})
      const step=n=>{while(n-->0)world.step()}
      const tank=()=>world.frame.basins[0]
      step(75)
      for(let n=0;n<count;n++){
        for(const c of tank().cells.slice(24,40)) cast.call('chill_water',[vec3(c.x,c.level-.001,c.z),650n])
        step(55)
      }
      const mm=Math.min(...tank().cells.slice(24,40).map(c=>c.iceM))*1000
      cast.call('set_open',[world.frame.panels.find(p=>p.part==='window').center,true])
      let peakPa=0,crack=-1
      for(let i=1;i<=160;i++){
        step(1)
        peakPa=Math.max(peakPa,...tank().cells.map(c=>c.stressPa))
        if(tank().iceBreaks&&crack<0)crack=i
      }
      const load=tank().cells.reduce((s,c)=>s+c.loadN,0)
      console.log(JSON.stringify({count,mm,crack,breaks:tank().iceBreaks,peakPa,load,removed:world.frame.matter.extractedJ??0}))
      if(count===2) assert.ok(crack<0&&Math.abs(load-9.81)<.05)
      else if(count===1) assert.ok(crack>0)
      else assert.ok(world.frame.bodies[0].displacedM3>0)
    } finally {world.dispose()}
  }
} finally {await server.close()}
