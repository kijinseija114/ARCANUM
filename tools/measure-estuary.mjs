import assert from 'node:assert/strict'
import {createServer} from 'vite'
const server=await createServer({configFile:false,server:{middlewareMode:true,hmr:false,watch:null},optimizeDeps:{noDiscovery:true}})
const log=data=>console.log(JSON.stringify(data))
try {
  const {measurePour,shapes}=await server.ssrLoadModule('/src/app/pouring.ts')
  for(const shape of Object.keys(shapes)) for(const impulse of [0,1.8]) {
    const r=await measurePour({shape,fill:68,impulse})
    const first=r.frames[0].v, end=r.frames.at(-1), v=end.v
    log({shape,impulse,workJ:r.work,first:r.first,initialKg:first.kg,retained:r.retained,
      finalKg:v.kg,outsideKg:end.outside,pendingKg:v.pendingKg,returnedKg:v.capturedKg,
      releasedKg:v.spilledKg,maxErrorKg:r.errorKg})
    assert.ok(r.errorKg<1e-8 && Math.abs(first.kg-v.kg-v.spilledKg+v.capturedKg)<1e-8)
    assert.ok(impulse ? r.first>0 && r.work>0 && r.work<=64 : r.first<0)
  }
  const {measureHydro}=await server.ssrLoadModule('/src/app/hydraulic.ts')
  for(const steps of [1,60,120]) {
    const r=await measureHydro('gate',steps)
    log({steps,peakPa:r.frames[r.peak].pressure,loadPa:r.frames[r.load].structural,
      drainedKg:r.frames.at(-1).drained,open:r.open,mana:r.mana})
    assert.equal(r.open>0,steps===1)
  }
  const kept=await measureHydro('lid',45,undefined,true), vent=await measureHydro('lid',45)
  for(const r of [kept,vent]) {
    const t=r.frames.at(-1)
    log({open:r.open,receivedKg:t.received,pressurePa:t.pressure,volumeM3:t.volume,compressionJ:t.work})
    assert.ok(r.frames.every(f=>Math.abs(f.received-f.drained)<1e-7))
  }
  assert.ok(kept.frames.at(-1).received<vent.frames.at(-1).received)
  assert.ok(Math.abs(vent.frames.at(-1).pressure)<1)
  const {measureFilm,initialFilm}=await server.ssrLoadModule('/src/app/oil.ts')
  for(const oilMP of [0,1250]) {
    const r=await measureFilm({...initialFilm,oilMP})
    log({oilMP,outcome:r.outcome,peakRightKg:r.frames[r.peak].right,firstBurn:r.first,heatJ:r.frames.at(-1).heat})
    assert.equal(r.outcome,oilMP?'burn':'passed')
  }
} finally {await server.close()}
