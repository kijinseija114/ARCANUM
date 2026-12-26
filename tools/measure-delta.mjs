import assert from 'node:assert/strict'
import {createServer} from 'vite'
const server=await createServer({configFile:false,server:{middlewareMode:true,hmr:false,watch:null},optimizeDeps:{noDiscovery:true}})
try {
  const {measureDelta,river}=await server.ssrLoadModule('/src/app/delta.ts')
  for(const temperature of [350,20]){
    const r=await measureDelta({...river,temperature})
    const {fire,arrived,drift,thaw,errorKg,frames}=r
    const last=frames.at(-1)
    const maxFloating=Math.max(...frames.map(s=>s.floating))
    const burningCells=Math.max(...frames.map(s=>s.burning))
    console.log(JSON.stringify({temperature,fire,drift,arrived,thaw,maxFloating,burningCells,errorKg,
      burnedKg:last.burned,iceM:last.iceM,boiledInVessel:last.v.evaporatedKg,spilledWaterKg:last.v.spilledKg,inBasinKg:last.inBasin}))
    assert.ok(drift>0 && drift<arrived && maxFloating>.025 && last.v.spilledKg>1)
    assert.ok(errorKg<1e-9 && last.inBasin>.03)
    assert.ok(frames.every(({v})=>Math.abs(v.oilKg+v.fuelVaporKg+v.escapedOilKg+v.burnedOilKg+v.spilledOilKg-.32)<1e-9))
    assert.ok(frames.every(({v})=>Math.abs(v.kg+v.evaporatedKg+v.spilledKg-v.capturedKg-1.9)<1e-9))
    assert.equal(last.frame.basins[0].iceBreaks,0)
    if(temperature>300) {
      assert.ok(fire>0 && fire<arrived && thaw>arrived && burningCells>=5)
      assert.ok(last.burned>.05 && last.frame.matter.oxygenUsedKg>0)
    }else{
      assert.equal(fire,-1)
      assert.equal(thaw,-1)
      assert.ok(last.iceM>.0048 && !burningCells && last.burned===0)
    }
  }
  for(const threshold of [15,35]){
    const {frames,opened,peak,mana}=await measureDelta({...river,mode:'freeze',threshold})
    const final=frames.at(-1)
    console.log(JSON.stringify({threshold,opened,peakPa:frames[peak].pressure,
      finalPa:final.pressure,iceKg:final.v.iceKg,workJ:final.frame.matter.compressionJ,mana}))
    assert.ok(frames[peak].pressure>15000 && frames[peak].pressure<35000)
    assert.equal(opened>0,threshold===15)
    assert.equal(final.pressure<1,threshold===15)
  }
}finally{await server.close()}
