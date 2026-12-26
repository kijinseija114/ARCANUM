import assert from 'node:assert/strict'
import {createServer} from 'vite'
const server=await createServer({configFile:false,server:{middlewareMode:true,hmr:false,watch:null},optimizeDeps:{noDiscovery:true}})
try {
  const load=path=>server.ssrLoadModule('/src/'+path+'.ts')
  const {createFieldWorld}=await load('world/index')
  const {fieldOptions,chapters,freeIndex}=await load('field/journey')
  const {commonsSites:s}=await load('field/commons')
  const {vec3}=await load('contracts/values')
  for(const mode of ['rest','tube','burn','impact','gate','oil','fire','combined']) {
    if(process.env.ONLY && mode!==process.env.ONLY) continue
    const world=await createFieldWorld(fieldOptions(chapters[freeIndex]))
    const origin=vec3(.55,1.65,5.5)
    const h=world.openCast({id:1,origin,aim:s.left,ground:false,caster:()=>origin})
    const together=mode==='combined'
    const door=vec3(s.door.x,1.65,-2.5)
    const room=world.openCast({id:2,origin:door,aim:s.wood,ground:false,caster:()=>door})
    let firstBurn=0,roll=0,pMin=Infinity,pMax=0,peakThermal=0,peakMechanical=0,peakOil=0,peakError=0,firstThaw=0
    let arrival=0,filmFire=0,peakSurge=0,vented=false,peakPa=0
    for(let step=-119; step<=240;step++) {
      if(step===1) {
        if(together) {
          const wood=world.frame.bodies.find(b=>b.material==='Wood'&&b.position.z< -4)
          room.call('heat',[wood.handle,32000n])
          room.call('set_open',[s.door,false])
        }
        if(mode==='tube'||mode==='burn'||together) h.call('heat_air',[s.left,mode==='tube'?170n:320n])
        if(mode==='impact'||together) h.call('set_open',[s.drop,true])
        if(mode==='gate') h.call('set_gate',[s.gate,1])
        if(mode==='fire'||mode==='oil'||together) {
          if(mode==='fire'||together) for(const x of [-3.6475,-3.5925]) for(const z of [1.9725,2.0275])
            h.call('heat_fuel',[vec3(x,.52,z),2450n])
          h.call('set_open',[s.tray,true])
        }
      }
      if(together&&step===50) h.call('set_gate',[s.gate,1])
      if(together&&step===90) room.call('set_open',[s.window,true])
      if(step===100 && (mode==='gate'||together)) h.call('set_gate',[s.gate,0])
      const frame=world.step(),e=frame.energy,b=frame.basins[0],v=frame.vessels[1]
      const th=Math.abs(e.thermalErrorJ),me=Math.abs(e.mechanicalErrorJ)
      peakThermal=Math.max(peakThermal,th)
      peakMechanical=Math.max(peakMechanical,me)
      peakError=Math.max(peakError,Math.abs(e.errorJ))
      if(step>0) {
        if(together) {
          for(const c of frame.air)peakPa=Math.max(peakPa,c.pressurePa-101325)
          if(step>=90&&frame.jets?.length)vented=true
        }
        if(!firstBurn&&v.gasBurnJ>0)firstBurn=step
        if(!firstThaw&&b.cells.some(c=>!c.broken && c.iceM===0))firstThaw=step
        if(!arrival&&b.cells.some(c=>c.oilKg>0))arrival=step
        if(!filmFire&&b.cells.some(c=>c.oilBurning))filmFire=step
        peakSurge=Math.max(peakSurge,Math.abs(frame.basins[1].pipe.surgePa))
        pMax=Math.max(pMax,v.pockets.length)
        pMin=Math.min(pMin,v.pockets.length)
        peakOil=Math.max(peakOil,b.cells.reduce((t,c)=>t+(c.oilKg??0),0))
        for(const {angularVelocity:w} of b.floes)roll=Math.max(roll,Math.hypot(w.x,w.z))
      }
      if(process.env.BALL && mode==='impact' && step>=14 && step<50) {
        const ball=frame.bodies.find(b=>Math.abs(b.position.x-s.drop.x)<.01&&Math.abs(b.position.z-s.drop.z)<.01)
        console.log([step,ball?.position.y,ball?.velocity.y,e.solverLossJ,e.mechanicalErrorJ,b.dissipatedJ].map(n=>n?.toFixed(4)).join(' '))
      }
      if(process.env.DETAIL===mode && [0,1,2,5,15,40,100,200,240].includes(step))
        console.log({step,e,m:frame.matter})
      assert.ok(Math.abs(e.totalJ-e.initialJ-e.inputJ+e.outputJ-e.errorJ)<.00001)
    }
    const breaks=world.frame.basins[0].floeBreaks
    console.log(JSON.stringify({mode,firstBurn,arrival,filmFire,firstThaw,pMin,pMax,roll,peakOil,peakSurge,peakThermal,peakMechanical,peakError,breaks,...(together?{vented,peakPa}:{})}))
    world.dispose()
    assert.ok(peakThermal<1e-5)
    assert.ok(peakError<(['oil','fire','combined'].includes(mode) ? .75 : .15))
    if(mode==='impact')assert.ok(breaks>0 && roll>1)
    if(mode==='gate')assert.ok(firstThaw>0 && peakSurge>1000)
    if(mode==='burn'||mode==='tube')assert.ok(pMin===1 && pMax===2)
    assert.equal(firstBurn>0,mode==='burn'||together)
    if(together)assert.ok(peakPa>500 && vented && breaks>0 && roll>1 && arrival && peakSurge>1000)
    if(mode==='oil')assert.ok(arrival>0 && !filmFire && !firstThaw)
    if(mode==='fire')assert.ok(arrival>0 && filmFire>=arrival && firstThaw>filmFire)
  }
} finally {await server.close()}
