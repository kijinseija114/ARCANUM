import assert from 'node:assert/strict'
import {createServer} from 'vite'

// The same route, weather and fixed clock as free roam. Weigh every
// resident address directly, including fields woken by incoming mail.
const server=await createServer({configFile:false,server:{middlewareMode:true,hmr:false,ws:false,watch:null},optimizeDeps:{noDiscovery:true}})
const load=path=>server.ssrLoadModule('/src/'+path+'.ts')
const add=(list,quantity)=>list?.reduce((s,c)=>s+(quantity(c)??0),0)??0

// Keep source/sink terms explicit. In particular, wet soot is no
// longer airborne and sediment changes the signed bed elevation.
function weigh(f){
  const a=f.outdoors,m=f.matter
  const cells=[...(f.air??[]),...(f.chambers??[])]
  let water=a.waterKg+a.soilKg+a.waterOutKg+(a.steamKg??0)+m.condensateKg+m.escapedSteamKg-a.precipitationKg+
    add(a.members,c=>c.moistureKg)+add(a.cover,c=>c.moistureKg)+add(cells,c=>c.steamKg)
  water+=add(f.basins,c=>c.pendingKg+add(c.cells,s=>s.kg))+add(f.vessels,c=>c.kg+c.pendingKg+c.vaporKg)+
    add(f.bodies,b=>b.material==='Ice'?b.massKg:0)
  const soot=a.smokeKg+a.smokeOutKg+(a.wetSootKg??0)+(a.sootOutKg??0)+add(cells,c=>c.smokeKg)+
    add(f.vessels,v=>add(v.pockets,p=>p.smokeKg))+(m.escapedSmokeKg??0)-(m.smokeProducedKg??0)
  const rho=a.earth?.bulkDensityKgM3
  const soil=add(a.earth?.heights,h=>h*rho)+(a.sedimentKg??0)+(a.sedimentOutKg??0)
  const q=a.oxygenBalance
  const missing=q.missingKg+q.escapedKg+q.dilutedKg-q.consumedKg-q.displacedKg-q.roomsKg
  const fuel=f.energy.chemicalJ+(m.escapedFuelJ??0)+m.chemicalJ
  const oil=(a.fuelVaporKg??0)+add(cells,c=>c.fuelVaporKg)+add(f.basins,b=>add(b.cells,c=>c.oilKg))+
    add(f.vessels,v=>(v.oilKg??0)+(v.fuelVaporKg??0))+add(f.groundOil,c=>c.kg)+add(f.fuelPools,c=>c.kg)+(m.fuelBurnedKg??0)+(m.escapedFuelKg??0)
  const cargo=add(f.bodies,b=>b.material==='Wood'?b.massKg:0)
  return {water,soot,soil,missing,fuel,oil,cargo}
}
const empty={water:0,soot:0,soil:0,missing:0,fuel:0,oil:0,cargo:0}

// Losses charged to the surroundings are not heat deposited in a wet
// or gaseous cell. Keep both visible. The solver column includes both
// unresolved physical losses and numerical wave/contact dissipation.
function workLedger(){
  return {currentMixJ:0,reservedJ:0,spentJ:0,heldJ:0,releasedJ:0,solverLossJ:0,basinLossJ:0,limiterJ:0,characterWorkJ:0,unresolvedJ:0,otherWorkJ:0,
    pipeResistanceJ:0,pipeValveJ:0,pipeDiffusionJ:0,pipeWaveJ:0,
    waterHeatJ:0,airMixJ:0,impactHeatJ:0,gasBeforeMixJ:0,compressionJ:0,vesselJ:0,
    yieldJ:0,blastJ:0,riverWorkJ:0,riverImpulseJ:0}
}
function collect(j,f){
  const e=f.energy,m=f.matter
  j.solverLossJ+=e.solverLossJ
  j.limiterJ+=e.numericalLossJ
  j.characterWorkJ+=e.characterWorkJ
  for(const b of f.basins??[]){
    j.basinLossJ+=b.dissipatedJ??0
    if(!b.pipe)continue
    j.pipeResistanceJ+=b.pipe.resistanceJ
    j.pipeValveJ+=b.pipe.valveLossJ
    j.pipeDiffusionJ+=b.pipe.diffusionJ
    j.pipeWaveJ+=b.pipe.waveJ
  }
  const bed=f.outdoors.erosionWork
  if(bed){
    j.heldJ+=bed.heldJ
    j.reservedJ+=bed.reservedJ
    j.spentJ+=bed.spentJ
    j.releasedJ+=bed.releasedJ
  }
  j.waterHeatJ+=m.riverHeatJ??0
  j.currentMixJ+=f.outdoors.currentMixJ??0
  j.airMixJ+=m.airMixJ??0
  j.impactHeatJ+=m.impactJ
  j.gasBeforeMixJ+=m.gasWorkJ+(m.airMixJ??0)
  j.vesselJ+=m.vesselHydraulicJ??0
  j.compressionJ+=m.compressionJ??0
  j.yieldJ+=m.bucklingWorkJ??0
  j.blastJ+=f.magic?.physics?.pressureJ??0
  j.riverWorkJ+=e.riverWorkJ??0
  j.riverImpulseJ+=e.riverImpulseJ??0
}

let travel
try{
  const {createFieldWorld}=await load('world/index')
  const {fieldOptions,chapters,freeIndex}=await load('field/journey')
  const {loadRegion}=await load('field/regions/index')
  const {TravelWorlds}=await load('field/travelWorlds')
  const {vec3:v}=await load('contracts/values')
  const {VillageClock,chances}=await load('field/calendar')
  const {AMBER}=await load('world/fuel')
  const {soilOffset}=await load('contracts/outdoors')
  travel=new TravelWorlds()
  const clock=new VillageClock(Date.UTC(2026,3,8,15,16)/60000*30+1390,1)
  await travel.surveyRoads()

  async function visit(key){
    const {area,model}=await loadRegion(key)
    const climate=model?.climate??chances
    const world=await travel.visit(key,()=>createFieldWorld(fieldOptions(chapters[freeIndex],area)),false,climate)
    return {world,climate}
  }
  const village=await visit('village'),meadow=await visit('meadow')
  const up=meadow.world,down=village.world
  const initial=new Map(),initialMotion=new Map(),peaks={},locations={}
  let t=0,flights=0,work
  const signals={lit:0,contact:0,quench:0,downstream:0,scourKg:0,fallen:0,washKg:0,flashKg:0,
    undercutM:0,firstScour:0,firstPost:0,failedPosts:0,roof:0}
  const origin=down.frame.outdoors
  const footings=origin.members.filter(m=>m.key.startsWith('granary-pile')).map(m=>({...m.center}))
  assert.equal(footings.length,4)
  const freight=p=>p?{water:p.waterKg+p.steamKg,soot:p.smokeKg+p.wetSootKg,soil:p.sedimentKg,missing:p.oxygenDeficitKg,
    fuel:p.solidFuelJ+p.gasFuelJ+p.oilKg*AMBER.fuel,oil:p.fuelVaporKg+p.oilKg,cargo:p.solidKg}:empty

  function audit(){
    const mark=(key,value,where='all')=>{
      assert.ok(Number.isFinite(value),key+' '+where+' @ '+t)
      if(Math.abs(value)>(peaks[key]??-1)){
        peaks[key]=Math.abs(value)
        locations[key]=[t,where]
      }
    }
    const {sent,pending,delivered,discarded}=travel.transport(),b=travel.balance()
    assert.equal(b.unmeasured,0)
    const total=freight(pending)
    const j=workLedger(),parts={}
    let waveJ=0
    let heat=0,mechanical=0,excess=0,motion=0
    for(const [name,f] of travel.snapshots()){
      const a=f.outdoors,w=weigh(f)
      collect(j,f)
      const bed=a.erosionWork
      if(bed){
        mark('bedDifferenceJ',bed.reservedJ-bed.spentJ-bed.releasedJ-bed.heldJ,name)
        mark('heldJ',bed.heldJ,name)
        assert.ok(Math.min(bed.reservedJ,bed.heldJ,bed.spentJ,bed.releasedJ)>=0)
      }
      waveJ+=f.energy.waveJ
      const d=f.energy.control.losses
      const local=d.runoffJ+d.waterInletJ+d.waterDragJ+d.airJ+d.airInletJ+d.contactsJ+d.parcelsJ+d.fieldActionsJ
      mark('solverDetailsJ',local-f.energy.solverLossJ,name)
      for(const [k,v] of Object.entries(d))parts[k]=(parts[k]??0)+v
      if(!initial.has(name)){
        assert.equal(f.tick,0,'first inventory '+name)
        initial.set(name,w)
        initialMotion.set(name,f.energy.mechanicalJ)
      }
      motion+=f.energy.mechanicalJ-initialMotion.get(name)
      const stock=initial.get(name)
      const give=freight(a.transfer?.outgoing),get=freight(a.transfer?.incoming)
      for(const key in w){
        total[key]+=w[key]-stock[key]
        mark('bank-'+key,w[key]-stock[key]+give[key]-get[key],name)
      }
      heat+=f.energy.thermalErrorJ
      mechanical+=f.energy.mechanicalErrorJ
      excess+=f.energy.solverGainJ
      mark('bankHeatJ',f.energy.thermalErrorJ,name)
      mark('bankWorkJ',f.energy.mechanicalErrorJ,name)
      if(name==='meadow'||name==='village'){
        for(const body of f.bodies)if(body.packing==='slats'&&body.massKg===1.2){
          if(body.burning&&!signals.lit)signals.lit=t
          if(body.riverContact){
            if(!signals.contact)signals.contact=t
            signals.flashKg+=body.riverContact.vaporKg
          }
          if(signals.lit&&signals.contact&&!body.burning&&!signals.quench)signals.quench=t
          if(name==='village'&&!signals.downstream)signals.downstream=t
        }
        signals.washKg=Math.max(signals.washKg,a.wetSootKg??0)
      }
      if(name==='village'){
        // Keep measuring at the original foundations after a beam floats away.
        for(const {x,z} of footings){
          const drop=soilOffset(origin.earth,x,z)-soilOffset(a.earth,x,z)
          signals.undercutM=Math.max(signals.undercutM,drop)
          if(drop>.001&&!signals.firstScour)signals.firstScour=t
        }
        const failed=a.members.filter(m=>m.key.startsWith('granary-')&&(m.broken||m.detached))
        signals.fallen=failed.length
        signals.failedPosts=failed.filter(m=>m.key.startsWith('granary-pile')).length
        if(signals.failedPosts&&!signals.firstPost)signals.firstPost=t
        if(failed.some(m=>m.key==='granary-roof')&&!signals.roof)signals.roof=t
        signals.scourKg=a.earth?.erodedKg??0
      }
    }
    for(const key in total)mark(key,total[key])
    for(const k in sent)mark('queue',(sent[k]-pending[k]-delivered[k]-discarded[k])/(1+Math.abs(sent[k])),k)
    if(pending.solids)flights++
    mark('thermalJ',b.thermalErrorJ)
    mark('mechanicalJ',b.mechanicalErrorJ)
    // Independently reconstruct with the large absolute inventories.
    mark('closureJ',b.storedJ+b.transitJ+b.resetJ-b.initialJ-b.externalJ-b.errorJ)
    mark('heatDifferenceJ',heat-b.thermalErrorJ)
    mark('workDifferenceJ',mechanical-b.mechanicalErrorJ)
    mark('solverDifferenceJ',excess-b.solverGainJ)
    // Check both sides independently, including the mechanical work
    // still in flight. Do not use thermal or mechanical residuals as
    // inputs. Collect wall, valve and pressure diffusion losses from
    // the separate pipe readings, not the control volume totals.
    const losses=j.solverLossJ+j.limiterJ+j.characterWorkJ+j.basinLossJ+
      j.pipeResistanceJ+j.pipeValveJ+j.pipeDiffusionJ
    for(const [k,v] of Object.entries(parts))mark('detailDifferenceJ',v-b.losses[k],k)
    mark('pressureDifferenceJ',j.pipeWaveJ-waveJ)
    mark('lossDifferenceJ',losses-Object.values(b.losses).reduce((a,b)=>a+b,0))
    j.unresolvedJ=b.dissipatedJ-losses
    j.otherWorkJ=b.outsideWorkJ+b.dissipatedJ
    const toHeat=j.waterHeatJ+j.airMixJ+j.impactHeatJ+j.compressionJ+j.vesselJ
    const toMotion=j.gasBeforeMixJ+j.blastJ+j.yieldJ
    const inFlight=freight(pending)
    const enRouteJ=pending.waterJ+pending.oilMechanicalJ+pending.kineticJ+pending.solidMechanicalJ
    mark('transitHeatJ',pending.heatJ+inFlight.fuel-b.transitInternalJ)
    mark('transitWorkJ',enRouteJ-b.transitMechanicalJ)
    mark('unresolvedJ',j.unresolvedJ)
    mark('conversionJ',toMotion-toHeat-b.conversionJ)
    mark('workCheckJ',motion+enRouteJ+toHeat-toMotion+losses-j.otherWorkJ)
    work=j
    assert.ok(b.solverGainJ>=0)
  }
  function advance({world,climate},ticks){
    for(let i=0;i<ticks;i++){
      const weather=clock.read(climate)
      world.setWind(weather.wind)
      world.setPrecipitation(weather.rain,weather.snow)
      world.step()
      travel.advanceVillage(world,clock)
      clock.advance(1)
      t++
      audit()
    }
  }
  let id=0
  function cast(origin,aim,name,target,budget){
    const h=up.openCast({origin,aim,id:++id,caster:()=>origin,ground:true})
    try{h.call(name,[target,budget])}finally{h.clearCast()}
  }

  audit()
  advance(meadow,90)
  const wood=up.frame.bodies.find(b=>b.packing==='slats'&&b.massKg===1.2)
  for(const mp of [32768n,19722n])cast(v(-11.1,2.16,18.65),wood.position,'heat',wood.handle,mp)
  advance(meadow,690)
  const p=up.frame.outdoors.members.find(m=>m.key==='weir2').center,at=v(p.x,p.y,p.z+.38)
  cast(v(-7,2.99,17),at,'breach',at,4096n)
  advance(meadow,760)
  advance(village,200)

  const {sent,pending,discarded}=travel.transport(),balance=travel.balance()
  const receipt=down.frame.outdoors.transfer.incoming
  console.log(JSON.stringify({ticks:t,addresses:[...initial.keys()],flights,signals,sent,receipt,pending,peaks,locations,balance,work},null,2))
  assert.ok(initial.size>=6)
  assert.ok(flights>0&&sent.solids>=3&&receipt.solidKg>=6)
  assert.ok(receipt.waterKg>10000&&receipt.sedimentKg>100)
  assert.ok(receipt.smokeKg>0&&receipt.steamKg>0&&receipt.wetSootKg>0)
  assert.ok(signals.lit>0&&signals.contact>signals.lit&&signals.quench>=signals.contact)
  assert.ok(signals.downstream>signals.quench&&signals.flashKg>0&&signals.washKg>0)
  assert.ok(signals.scourKg>100&&signals.fallen>=5&&signals.failedPosts>=3)
  assert.ok(signals.undercutM>.01&&signals.firstScour>0&&signals.firstPost>=signals.firstScour)
  assert.ok(signals.roof>=signals.firstPost)
  assert.ok(Object.values(discarded).every(x=>x===0))
  assert.ok(work.currentMixJ>0&&work.waterHeatJ>=work.currentMixJ)
  assert.ok(peaks.heldJ>0&&work.spentJ>0&&work.releasedJ>0)
  assert.ok(work.waterHeatJ>0&&work.airMixJ>0&&work.solverLossJ>0)
  assert.ok(work.pipeResistanceJ>0&&work.pipeValveJ>0&&work.pipeDiffusionJ>0)
  assert.ok(balance.losses.runoffJ>0&&balance.losses.contactsJ>0)
  const bounds={water:1e-7,soot:1e-10,soil:1e-8,missing:1e-9,oil:1e-11,cargo:1e-11,fuel:1e-4}
  for(const [key,tolerance] of Object.entries(bounds)){
    assert.ok(peaks[key]<tolerance,key)
    assert.ok(peaks['bank-'+key]<tolerance,'bank '+key)
  }
  for(const [key,tolerance] of Object.entries({queue:1e-10,closureJ:1e-4,workDifferenceJ:1e-5,solverDifferenceJ:1e-9,
    bedDifferenceJ:1e-6,solverDetailsJ:1e-6,detailDifferenceJ:1e-6,pressureDifferenceJ:1e-9,lossDifferenceJ:1e-6,
    unresolvedJ:1e-6,conversionJ:1e-6,workCheckJ:.8,transitHeatJ:1e-6,transitWorkJ:1e-6,
    heatDifferenceJ:2e-5,thermalJ:1e-4,bankHeatJ:1e-4,bankWorkJ:.5,mechanicalJ:.8})){
    assert.ok(peaks[key]<tolerance,key+' '+peaks[key])
  }
}finally{
  travel?.dispose()
  await server.close()
}
