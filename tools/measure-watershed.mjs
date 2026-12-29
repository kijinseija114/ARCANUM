import assert from 'node:assert/strict'
import {createServer} from 'vite'

// Weigh continuous inventories separately from the transfer counters.
// One owner for a packet, including between the 15 Hz field and 60 Hz travel ticks.
const server=await createServer({configFile:false,server:{middlewareMode:true,hmr:false,ws:false,watch:null},optimizeDeps:{noDiscovery:true}})
const report=(trial,values)=>console.log(trial,JSON.stringify(values,(_,x)=>typeof x==='number'?+x.toFixed(9):x))
try{
  const load=path=>server.ssrLoadModule('/src/'+path+'.ts')
  const {createFieldWorld}=await load('world/index')
  const {fieldOptions,chapters,freeIndex}=await load('field/journey')
  const {loadRegion}=await load('field/regions/index')
  const {TravelWorlds}=await load('field/travelWorlds')
  const {localPoint}=await load('field/regions/doors')
  const {vec3:v}=await load('contracts/values')
  const {airMid}=await load('contracts/outdoors')
  const {OutdoorGrid}=await load('world/outdoor-grid')
  const {OutdoorAir}=await load('world/outdoor-air')
  const {emptyMatter}=await load('world/thermal')
  const calm=v(0,0,0),modes=['up','down','eaves','bell','marketIn','marketOut','marketStill',
    'latticeIn','latticeOut','latticeStill','leaf','sidewind','reverse','rain','still','intact','breach','paved','counter','dryLoad','fireLoad']
  if(process.env.ONLY)assert(modes.includes(process.env.ONLY))
  const bound=f=>[...f.cover,...f.members].reduce((sum,c)=>sum+c.moistureKg,0)
  const liquid=f=>f.waterKg+f.soilKg+f.waterOutKg
  const uptake={door:[],window:[]}
  const bed=f=>f.earth.heights.reduce((a,h)=>a+h*f.earth.bulkDensityKgM3,0)+f.sedimentKg+f.sedimentOutKg
  for(const mode of modes){
    if(process.env.ONLY&&mode!==process.env.ONLY)continue
    if(['up','down','eaves'].includes(mode)){
      const grid=new OutdoorGrid(7),air=new OutdoorAir(grid),matter=emptyMatter()
      if(mode==='eaves')grid.barriers([{x:0,z:0,halfX:7,halfZ:7,base:5.03,height:5.29}])
      const p=v(.5,3.8,.5),direction=v(0,mode==='down'?-1:1,0)
      air.emit(grid.at(p.x,p.z),1,0,0,p.y)
      let divergence=0
      for(let t=0;t<36;t++){
        if(t%12===0)air.gust(p,direction,1200,true,()=>0,true)
        air.advance(1/15,calm,matter)
        if(!t)divergence=air.flow.after/air.flow.before
      }
      const f=air.snapshot(calm),mass=airMid.map(()=>0)
      for(const c of f.air)for(const s of c.layers)mass[s.band]+=s.smokeKg
      const centre=mass.reduce((a,k,b)=>a+k*airMid[b],0)/f.smokeKg
      report(mode,{remainingKg:f.smokeKg,escapedKg:f.smokeOutKg,lowKg:mass[0],heightM:centre,divergence})
      assert(Math.abs(f.smokeKg+f.smokeOutKg-1)<1e-8&&divergence<.35)
      if(mode==='eaves')assert.equal(mass.slice(3).reduce((a,b)=>a+b,0),0)
      else assert(mode==='up'?centre>7:centre<2)
      continue
    }
    const travel=new TravelWorlds()
    const leaf=['leaf','sidewind','reverse','rain','still'].includes(mode)
    // Same ignition and player strokes. The two breezes carry live
    // embers to different verges, with a different order of ignition.
    const wind=mode==='sidewind'?v(.55,0,.18):leaf?v(.23,0,.52):calm
    const weather={read:()=>({wind,rain:mode==='rain'?.68:0,snow:0})}
    let id=0,thermalJ=0,mechanicalJ=0,phaseErrorKg=0,sootErrorKg=0
    // A plume may cross the same seam repeatedly. Gross inward flux
    // counts every pass. Only the signed difference belongs to a shore.
    function net(f,key){
      const edge=f.transfer
      return edge?edge.incoming[key]-edge.outgoing[key]:0
    }
    const initialStock=new Map()
    function inventory(world){
      const {outdoors:f,matter:m}=world.frame
      // Weigh the current stocks independently of the border counters.
      // Use a separate local check as well: opposite errors at two
      // landings could disappear in a global sum.
      const cells=[...(world.frame.air??[]),...(world.frame.chambers??[])]
      const indoors=cells.reduce((n,c)=>n+c.steamKg,0)
      const soot=f.smokeKg+f.smokeOutKg+f.wetSootKg+f.sootOutKg+(m.escapedSmokeKg??0)+
        cells.reduce((n,c)=>n+(c.smokeKg??0),0)-(m.smokeProducedKg??0)
      const gas=(f.steamKg??0)+m.escapedSteamKg+indoors+m.condensateKg
      const exportKg=-net(f,'steamKg')
      phaseErrorKg=Math.max(phaseErrorKg,Math.abs(gas+exportKg+(m.dewKg??0)-f.vaporKg))
      const water=liquid(f)+bound(f)-f.precipitationKg+gas
      const start=initialStock.get(world)
      const local=[water-net(f,'waterKg')+exportKg,bed(f)-net(f,'sedimentKg'),
        soot-net(f,'smokeKg')-net(f,'wetSootKg')]
      if(!start)initialStock.set(world,local)
      else{
        route.bankWaterErrorKg=Math.max(route.bankWaterErrorKg,Math.abs(local[0]-start[0]))
        route.bankSoilErrorKg=Math.max(route.bankSoilErrorKg,Math.abs(local[1]-start[1]))
        route.bankSootErrorKg=Math.max(route.bankSootErrorKg,Math.abs(local[2]-start[2]))
        assert(route.bankWaterErrorKg<.0001&&route.bankSoilErrorKg<.0001&&route.bankSootErrorKg<1e-8,
          mode+' bank '+JSON.stringify(route))
      }
      return {water,soot}
    }
    function stock(up,down,pending=queues()){
      const a=inventory(up),b=inventory(down)
      sootErrorKg=Math.max(sootErrorKg,Math.abs(a.soot+b.soot+pending.smokeKg+pending.wetSootKg))
      return a.water+b.water+pending.waterKg+pending.steamKg
    }
    const field=area=>fieldOptions(chapters[freeIndex],area)
    async function visit(key,address){
      const {area}=await loadRegion(key,address)
      const opt=field(area)
      if(key==='village'&&mode==='paved'){
        opt.outdoors={...opt.outdoors,paving:Array.from({length:4*opt.outdoors.radius**2},(_,i)=>i)}
      }
      return travel.visit(address?key+'/'+address:key,()=>createFieldWorld(opt))
    }
    function cast(world,origin,aim,name,...args){
      const h=world.openCast({origin,aim,id:++id,caster:()=>origin,ground:true})
      try{return h.call(name,[aim,...args])}finally{h.clearCast()}
    }
    const route={riverHeatJ:0,airMixJ:0,peakOxygenErrorKg:0,bankWaterErrorKg:0,bankSoilErrorKg:0,bankSootErrorKg:0,
      peakThermalJ:0,peakMechanicalJ:0,peakTransitJ:0,peakTransitWorkJ:0,closureJ:0,doubleEntryJ:0}
    function advance(world,other){
      world.step()
      travel.advanceVillage(world,weather)
      const b=travel.balance()
      route.riverHeatJ=(world.frame.matter.riverHeatJ??0)+(other.frame.matter.riverHeatJ??0)
      route.airMixJ=(world.frame.matter.airMixJ??0)+(other.frame.matter.airMixJ??0)
      assert.equal(b.unmeasured,0)
      route.peakThermalJ=Math.max(route.peakThermalJ,Math.abs(b.thermalErrorJ))
      route.peakMechanicalJ=Math.max(route.peakMechanicalJ,Math.abs(b.mechanicalErrorJ))
      route.peakTransitJ=Math.max(route.peakTransitJ,Math.abs(b.transitJ))
      route.peakTransitWorkJ=Math.max(route.peakTransitWorkJ,Math.abs(b.transitMechanicalJ))
      const raw=b.storedJ+b.transitJ+b.resetJ-b.initialJ-b.externalJ
      route.closureJ=Math.max(route.closureJ,Math.abs(raw-b.errorJ))
      if(b.addresses===2){
        const a=world.frame.energy,c=other.frame.energy
        route.doubleEntryJ=Math.max(route.doubleEntryJ,Math.abs(a.thermalErrorJ+c.thermalErrorJ-b.thermalErrorJ),
          Math.abs(a.mechanicalErrorJ+c.mechanicalErrorJ-b.mechanicalErrorJ))
      }
      assert(route.closureJ<.0001&&route.doubleEntryJ<.0001&&route.peakThermalJ<.001&&route.peakMechanicalJ<5,
        mode+' '+JSON.stringify(route))
      for(const frame of [world.frame,other.frame]){
        const f=frame.outdoors,oxygen=f?.oxygenBalance
        if(oxygen){
          const deficit=oxygen.missingKg+oxygen.escapedKg+oxygen.dilutedKg-oxygen.consumedKg-
            oxygen.displacedKg-oxygen.roomsKg+(f.transfer?.outgoing.oxygenDeficitKg??0)-
            (f.transfer?.incoming.oxygenDeficitKg??0)
          route.peakOxygenErrorKg=Math.max(route.peakOxygenErrorKg,Math.abs(deficit))
          assert(route.peakOxygenErrorKg<1e-8,mode+' oxygen '+deficit)
        }
        thermalJ=Math.max(thermalJ,Math.abs(frame.energy.thermalErrorJ))
        mechanicalJ=Math.max(mechanicalJ,Math.abs(frame.energy.mechanicalErrorJ))
      }
    }
    function queues(){
      const {sent,pending,delivered,discarded}=travel.transport()
      for(const v of Object.values(discarded))assert.equal(v,0)
      for(const k of Object.keys(sent)){
        const distance=Math.abs(sent[k]-delivered[k]-pending[k])
        assert(distance<1e-9+1e-10*Math.abs(sent[k]),mode+' '+k+' '+distance)
      }
      return pending
    }
    try{
      if(mode.startsWith('market')||mode.startsWith('lattice')){
        // Real source, from a stall beside the building. No soot is
        // inserted into either field. The house has never been visited.
        await travel.surveyRoads()
        const city=await visit('capital')
        const door=(await loadRegion('capital')).model.doors.find(d=>d.id==='swallow')
        const part=mode.startsWith('lattice')?'window':'door'
        const at=localPoint(door,part==='window'?door.windows[0].u:0,.143)
        const idx=city.frame.fronts.findIndex(f=>Math.hypot(f.center.x-at.x,f.center.z-at.z)<1e-6)
        const gate=city.frame.fronts[idx],origin=v(7.3,1.63,20.64)
        assert.equal(gate.part,part)
        const post=city.frame.outdoors.members.find(m=>m.key==='booth5-1')
        cast(city,origin,gate.center,'set_open',true)
        const room=await travel.visit('capital/swallow',()=>{throw Error('Opening did not wake house')})
        cast(city,origin,post.center,'heat_land',32768n)
        const dir=mode.endsWith('In')?1:mode.endsWith('Out')?-1:0
        const inside=()=>room.frame.air.reduce((k,c)=>k+c.smokeKg,0)
        let entered=0,left=0,peak=0,residual=0
        for(let i=0;i<360;i++){
          if(dir&&(i===20||i===90||i===145))cast(city,origin,gate.port,'draft_at',v(dir,0,0),64n)
          advance(city,room)
          const face=city.frame.fronts[idx],flow=face.smoke
          if(flow){
            entered+=flow.intoRoom/60
            left+=flow.intoStreet/60
            peak=Math.max(peak,flow.intoRoom)
          }
          const g=city.frame.outdoors
          residual=Math.max(residual,Math.abs(inside()-entered+left),
            Math.abs((city.frame.matter.smokeProducedKg??0)-inside()-g.smokeKg-g.smokeOutKg))
        }
        const retained=inside()
        const samples=uptake[part]
        samples.push(retained)
        cast(city,origin,gate.center,'set_open',false)
        for(let i=0;i<15;i++)advance(city,room)
        report(mode,{part,entered,left,retained,peak,residual,closedKg:inside(),thermalJ,mechanicalJ})
        assert(entered>left&&left>0&&retained>.0001&&residual<1e-8)
        assert(Math.abs(inside()-retained)<1e-9&&!city.frame.fronts[idx].smoke)
        assert(thermalJ<.001&&mechanicalJ<5)
        if(samples.length===3)assert(samples[0]>1.2*Math.max(samples[1],samples[2]))
        continue
      }
      if(mode==='bell'){
        const city=await visit('capital'),room=await visit('capital','bell')
        const door=(await loadRegion('capital')).model.doors.find(d=>d.id==='bell')
        const gate=room.frame.panels.find(p=>p.part==='door').center
        const st=city.street,air=st.outside,y=air.grid.ground(door.x,door.z)
        const open=yes=>cast(room,v(gate.x,1.4,gate.z-2),gate,'set_open',yes)
        const read=()=>room.frame.air.reduce((a,c)=>a+c.smokeKg,0)
        for(const x of [-.58,.58,0])for(const dy of [.8,2.46]){
          const at=localPoint(door,x,.82),p=v(at.x,y+dy,at.z),i=air.grid.at(p.x,p.z)
          air.emit(p,.012,.004)
          st.matter.heatingJ+=air.air.warm(i,p.y-air.grid.bed[i],2700)
          air.air.oxidize(i,.03,p.y)
        }
        for(let i=0;i<8;i++)advance(city,room)
        assert.equal(read(),0)
        open(true)
        for(let i=0;i<84;i++)i<43?advance(room,city):advance(city,room)
        const indoors=read(),oxygen=Math.min(...room.frame.air.map(c=>c.oxygen))
        open(false)
        for(let i=0;i<20;i++)advance(city,room)
        const street=city.frame.outdoors
        report(mode,{openKg:indoors,sealedKg:read(),oxygen,streetKg:street.smokeKg,thermalJ,mechanicalJ})
        assert(indoors>.01&&oxygen<.209&&Math.abs(indoors-read())<1e-9)
        assert(Math.abs(street.smokeKg+street.smokeOutKg+read()-.072)<1e-8&&thermalJ<.001)
        continue
      }
      const up=await visit('meadow'),down=await visit('village')
      const a=()=>up.frame.outdoors,b=()=>down.frame.outdoors
      const member=(f,k)=>f().members.find(m=>m.key===k)
      up.setWind(wind)
      for(let t=0;t<36;t++)advance(up,down)
      if(leaf){
        const mass=stock(up,down)
        let waterErrorKg=0
        const crown=()=>member(a,'oak8-leaves')
        const c=crown().center,p=v(c.x+crown().half.x-.003,c.y,c.z)
        const origin=v(c.x+4,c.y-2.2,c.z+.4)
        if(mode==='rain')up.setPrecipitation(.68,0)
        cast(up,origin,p,'heat_land',32768n)
        let first=0,firstFire=0,altitude=0,peak=0
        let treeAt=0,shopAt=0,earlyKg=0
        for(let t=1;t<=(mode==='sidewind'?3600:mode==='leaf'?2640:720);t++){
          if(mode!=='still'&&[61,139,213].includes(t))
            cast(up,origin,p,'gust_at',v(0,0,mode==='reverse'?-1:1),64n)
          advance(up,down)
          for(const e of b().embers){
            if(!first)first=t
            altitude=Math.max(altitude,e.position.y)
          }
          if(!firstFire&&b().dryBurnedKg>0)firstFire=t
          peak=Math.max(peak,b().smokeKg)
          if(t===720)earlyKg=b().dryBurnedKg
          if(!treeAt&&b().members.some(c=>c.kind==='trunk'&&c.fuelFraction<.9999))treeAt=t
          if(!shopAt&&b().members.some(c=>c.key.startsWith('shop')&&c.fuelFraction<.9999))shopAt=t
          waterErrorKg=Math.max(waterErrorKg,Math.abs(stock(up,down)-mass))
        }
        const inlet=b().transfer?.incoming
        report(mode,{first,firstFire,treeAt,shopAt,earlyKg,altitude,embers:inlet?.embers??0,emberJ:inlet?.ashJ??0,
          peakSmokeKg:peak,burnedKg:b().dryBurnedKg,phaseErrorKg,waterErrorKg,sootErrorKg,thermalJ,mechanicalJ})
        assert(sootErrorKg<1e-8)
        assert(waterErrorKg<.0001&&phaseErrorKg<1e-6)
        assert.equal(b().dryBurnedKg>0,mode==='leaf'||mode==='sidewind')
        if(mode==='leaf')assert(first>0&&firstFire>first&&treeAt>firstFire&&shopAt>treeAt)
        if(mode==='sidewind')assert(first>0&&firstFire>first&&shopAt>firstFire&&treeAt>shopAt)
        assert(thermalJ<.001&&mechanicalJ<5)
        continue
      }
      if(mode==='fireLoad'||mode==='dryLoad'){
        // Ignite the same loose crate in the spillway, using two ordinary
        // strokes. Only the masonry strike differs between the two runs.
        const box=w=>w.frame.bodies.find(b=>b.packing==='slats'&&b.massKg===1.2)
        const wood=box(up),aim=wood.position,origin=v(-11.1,2.16,18.65)
        for(const mp of [32768n,4096n]){
          const h=up.openCast({origin,aim,id:++id,caster:()=>origin,ground:true})
          try{h.call('heat',[wood.handle,mp])}finally{h.clearCast()}
        }
        for(let i=0;i<30;i++)advance(up,down)
        assert(box(up).burning)
        if(mode==='fireLoad'){
          const p=member(a,'weir2').center
          cast(up,v(-7,2.99,17),v(p.x,p.y,p.z+.38),'breach',4096n)
        }
        let wet=0,out=0,landed=0,atEntry=0,hot=0,waterErrorKg=0,boilKg=0
        const mass=stock(up,down)
        for(let t=1;t<=841;t++){
          advance(up,down)
          const arrived=box(down),b=arrived??box(up)
          waterErrorKg=Math.max(waterErrorKg,Math.abs(stock(up,down)-mass))
          if(!b)continue
          boilKg+=b.riverContact?.vaporKg??0
          if(!wet&&b.displacedM3>1e-6)wet=t
          if(!out&&!b.burning)out=t
          if(!landed&&arrived){landed=t;atEntry=b.temperatureC}
          hot=Math.max(hot,b.temperatureC)
        }
        const final=box(down)??box(up)
        const lower=b(),steamInKg=lower.transfer.incoming.steamKg
        const steamNetKg=net(lower,'steamKg'),sootNetKg=net(lower,'wetSootKg')+net(lower,'smokeKg')
        report(mode,{wet,out,landed,hot,atEntry,boilKg,steamInKg,steamNetKg,sootNetKg,
          wetSootKg:lower.wetSootKg,vaporKg:a().vaporKg+lower.vaporKg,temperatureC:final.temperatureC,
          fuel:final.fuelFraction,phaseErrorKg,waterErrorKg,sootErrorKg,thermalJ,mechanicalJ})
        assert(sootErrorKg<1e-8)
        assert(phaseErrorKg<1e-6)
        if(mode==='dryLoad')assert(!boilKg&&!wet&&!out&&!landed&&final.burning&&final.fuelFraction<.9)
        else{
          assert(wet>0&&out>wet&&landed>out&&atEntry>35&&!final.burning)
          assert(boilKg>0&&steamInKg>=steamNetKg&&steamNetKg>0&&sootNetKg>0&&lower.wetSootKg>0)
          assert(route.riverHeatJ>0&&route.airMixJ>0)
          assert(final.temperatureC<atEntry&&final.fuelFraction>.9&&final.fuelFraction<1)
        }
        assert(waterErrorKg<.0001&&thermalJ<.001&&mechanicalJ<5)
        continue
      }
      const initial=stock(up,down)
      const top=()=>member(b,'granary-roof')
      const rest=top().center
      assert(Math.abs(liquid(a())+liquid(b())-89600)<.01)
      if(mode!=='intact'){
        const p=member(a,'weir2').center
        cast(up,v(-7,2.99,17),v(p.x,p.y,p.z+.38),'breach',4096n)
      }
      let first=0,firstLoad=0,detachment=0,fall=0,peakDepth=0,peakShear=0,peakSpeed=0
      let pushes=0,obstructed=0,eaveDrop=0,partial=false
      let waterErrorKg=0,soilErrorKg=0,peakTransitKg=0,headJ=0,drop=0,scourM=0
      for(let t=1;t<=900;t++){
        if(mode==='counter'&&t>=208&&(t-208)%36===0){
          // Stay on the same bank. A swept post, a bar of silt or a
          // fallen roof can put the original sight line out of reach.
          const origin=v(-13.85,1.76,-21.82),dir=v(0,0,-1)
          const cost=p=>Math.hypot(p.x+10.5,p.z+21.5)
          const sites=b().runoff.filter(c=>cost(c)<=1.5&&c.depthM>.002).sort((a,b)=>cost(a)-cost(b))
          for(const c of sites){
            const aim=v(c.x,c.ground+c.depthM,c.z)
            const h=down.openCast({id:++id,origin,aim,caster:()=>origin,ground:true})
            try{
              try{h.quoteMatter('drive_flow',[aim,dir,192n])}catch(error){
                if(!/请沿可见的地表积水划动/.test(error.message))throw error
                obstructed++
                continue
              }
              h.call('drive_flow',[aim,dir,192n])
              pushes++
              break
            }finally{h.clearCast()}
          }
        }
        t<=240?advance(up,down):advance(down,up)
        const lower=b()
        if(!first&&lower.waterKg>.001)first=t
        if(!firstLoad&&lower.transfer?.incoming.solids)firstLoad=t
        const failed=lower.members.filter(m=>m.key.startsWith('granary-pile')&&m.detached).length
        if(failed&&!detachment)detachment=t
        if(failed>0&&failed<4)partial=true
        const {half,rotation:{x,y,z,w}}=top()
        eaveDrop=Math.max(eaveDrop,4*(half.x*Math.abs(x*y+z*w)+half.z*Math.abs(y*z-x*w)))
        if(!fall&&top().detached)fall=t
        if(!drop&&rest.y-top().center.y>=1)drop=t
        if(t%12===0)scourM=Math.max(scourM,-Math.min(...lower.earth.heights))
        const pending=queues()
        waterErrorKg=Math.max(waterErrorKg,Math.abs(stock(up,down,pending)-initial))
        soilErrorKg=Math.max(soilErrorKg,Math.abs(bed(a())+bed(lower)+pending.sedimentKg))
        peakTransitKg=Math.max(peakTransitKg,pending.waterKg)
        headJ=Math.max(headJ,pending.waterJ)
        if(t%4===0||t%4===1){
          for(const p of lower.runoff){
            peakDepth=Math.max(peakDepth,p.depthM)
            peakShear=Math.max(peakShear,p.shearPa)
            peakSpeed=Math.max(peakSpeed,Math.hypot(p.vx,p.vz))
          }
        }
      }
      const lower=b(),inlet=lower.transfer?.incoming
      report(mode,{first,firstLoad,loads:inlet?.solids??0,loadKg:inlet?.solidKg??0,pushes,obstructed,
        detachment,fall,drop,partial,eaveDrop,scourM,roofM:top().center.y,driftM:Math.hypot(top().center.x-rest.x,top().center.z-rest.z),
        sentKg:inlet?.waterKg??0,netKg:net(lower,'waterKg'),
        grainsKg:inlet?.sedimentKg??0,netGrainsKg:net(lower,'sedimentKg'),
        erodedKg:lower.earth.erodedKg??0,depositedKg:lower.earth.depositedKg??0,deepestM:Math.min(...lower.earth.heights),
        peakDepth,peakShear,peakSpeed,peakTransitKg,headJ,phaseErrorKg,waterErrorKg,soilErrorKg,sootErrorKg,thermalJ,mechanicalJ})
      assert(sootErrorKg<1e-8&&phaseErrorKg<1e-6)
      assert(waterErrorKg<.0001&&soilErrorKg<.0001&&thermalJ<.001&&mechanicalJ<5)
      assert.equal(!!first,mode!=='intact')
      if(mode==='intact')assert.equal(firstLoad,0)
      if(mode==='breach')assert(firstLoad>first&&inlet.solidFuelJ>0&&partial&&eaveDrop>1.3)
      if(mode==='breach')assert(first>0&&detachment>first&&fall>=detachment&&drop>=fall&&top().center.y<2.41)
      if(mode==='counter')assert(pushes>0&&(detachment===0||detachment>600))
      if(mode==='paved'||mode==='intact')assert(!fall&&!detachment&&!partial&&eaveDrop===0&&lower.earth.movedKg===0)
    }finally{
      report(mode+'-route',route)
      travel.dispose()
    }
  }
}finally{await server.close()}
