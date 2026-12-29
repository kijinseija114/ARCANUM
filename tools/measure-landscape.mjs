import assert from 'node:assert/strict'
import {createServer} from 'vite'

const server=await createServer({configFile:false,server:{middlewareMode:true,hmr:false,watch:null},optimizeDeps:{noDiscovery:true}})
const report=(trial,values)=>console.log(trial,JSON.stringify(values,(_,x)=>typeof x==='number'?+x.toFixed(7):x))
try{
  const load=path=>server.ssrLoadModule('/src/'+path+'.ts')
  const {createFieldWorld}=await load('world/index')
  const {fieldOptions,chapters,freeIndex}=await load('field/journey')
  const {loadRegion}=await load('field/regions/index')
  const {occupied,panelTerrain}=await load('field/motion')
  const {vec3:v}=await load('contracts/values')
  const east=v(6.5,.46,-1.5)
  const modes=['burn','west','east','breach','late','flat','ditch','berm','mine','market','storm']
  if(process.env.ONLY)assert(modes.includes(process.env.ONLY))
  const wet=[],wind=[]
  for(const mode of modes){
    if(process.env.ONLY&&mode!==process.env.ONLY)continue
    const id=mode==='mine'?'mine':mode==='market'?'capital':'farm'
    const {area}=await loadRegion(id)
    const world=await createFieldWorld(fieldOptions(chapters[freeIndex],area))
    try{
      const ground=()=>world.frame.outdoors,part=key=>ground().members.find(m=>m.key===key)
      const cast=(origin,aim)=>world.openCast({id:1,origin,aim,ground:false,caster:()=>origin})
      const bound=()=>[...ground().cover,...ground().members].reduce((m,c)=>m+c.moistureKg,0)
      // Include both the feeder and the canal. Their internal transfers
      // cancel, even if the field backs up through the broken bank.
      const stored=()=>world.frame.basins.reduce((kg,b)=>kg+b.pendingKg+
        b.cells.reduce((s,c)=>s+c.kg,0),0)
      const initial=bound(),waterStart=stored()
      const seed=()=>ground().cover.find(c=>c.key==='@6,-2')
      const patch=()=>ground().cover.filter(c=>c.kind==='wheat'&&c.center.x>5&&c.center.z<1)
      const closed=()=>occupied(10,-17.85,.25,panelTerrain(area,[],ground().members))
      const totals={thermalJ:0,mechanicalJ:0,sootKg:0,massKg:0,phaseKg:0}
      let peakSmoke=0,peakBurning=0,firstBlock=0,firstClear=0,firstFallen=0,complete=0,peakAsh=0
      function step(n){
        for(let k=0;k<n;k++){
          const f=world.step(),g=f.outdoors,e=f.energy
          totals.thermalJ=Math.max(totals.thermalJ,Math.abs(e.thermalErrorJ))
          totals.mechanicalJ=Math.max(totals.mechanicalJ,Math.abs(e.mechanicalErrorJ))
          peakSmoke=Math.max(peakSmoke,g.smokeKg)
          peakAsh=Math.max(peakAsh,g.embers.length)
          if(!firstFallen&&g.members.some(m=>m.detached))firstFallen=f.tick
          if(f.tick%4===0){
            peakBurning=Math.max(peakBurning,g.cover.filter(c=>c.watts>0).length+g.members.filter(c=>c.watts>0).length)
            if(mode==='burn'&&!complete&&patch().every(c=>c.fuelFraction<.999))complete=f.tick
            if(mode==='mine'){
              if(closed())firstBlock||=f.tick
              else if(firstBlock)firstClear||=f.tick
            }
            if(id==='farm'){
              // Weigh particles captured by water or left on the bank
              // even when the airborne plume has already disappeared.
              const error=g.smokeKg+g.smokeOutKg+g.wetSootKg+g.sootOutKg-(f.matter.smokeProducedKg??0)
              totals.sootKg=Math.max(totals.sootKg,Math.abs(error))
              // Gross evaporation is a flux. Once steam has returned as
              // dew it is counted in the film/soil, not still in the air.
              const airborne=(g.steamKg??0)+f.matter.escapedSteamKg
              totals.phaseKg=Math.max(totals.phaseKg,Math.abs(g.vaporKg-airborne-(f.matter.dewKg??0)))
              const budget=g.waterKg+g.soilKg+g.waterOutKg+airborne+bound()-initial-g.precipitationKg
              const inlet=waterStart-stored()
              totals.massKg=Math.max(totals.massKg,Math.abs(budget-inlet))
            }
          }
        }
      }
      const isWind=mode==='west'||mode==='east'
      if(id!=='farm'){
        const a=part(id==='mine'?'bent0-1':'booth0-1')
        const {center:p,yaw}=a
        const h=cast(v(p.x+2*Math.sin(yaw),1.6,p.z+2*Math.cos(yaw)),p)
        if(id==='mine')assert(!closed())
        h.call('heat_land',[p,32768n])
        step(id==='mine'?3440:510)
        if(id==='mine'){
          assert(firstBlock>firstFallen&&firstClear>firstBlock)
          assert(part('bent1-arch').fuelFraction<1)
        }else{
          assert(part('booth2-top').detached)
          assert.equal(part('booth4-top').fuelFraction,1)
        }
      }else if(isWind){
        const p=v(10.5,.38,-4.5),sign=mode==='west'?-1:1,h=cast(v(8.5,1.55,-4.5),p)
        h.call('heat_land',[p,16384n])
        const kick=h.call('gust_at',[p,v(sign,0,0),48n])
        step(300)
        const g=ground()
        const shift=g.cover.reduce((s,c)=>s+(c.center.x-p.x)*(1-c.fuelFraction)*.44,0)/g.dryBurnedKg
        const trail=g.air.reduce((s,c)=>s+(c.x-p.x)*(c.smoke+c.plume),0)/g.smokeKg
        report(mode+'-centroids',{impulseNs:kick.x,charShiftM:shift,smokeShiftM:trail})
        assert(shift*sign>.1&&trail*sign>.1)
        wind.push(shift)
      }else{
        const h=cast(v(3.9,1.6,1.3),east)
        const bank=world.frame.panels.find(p=>Math.abs(p.center.x-4.3425)<.01&&Math.abs(p.center.z-east.z)<.1)
        if(mode==='storm'){
          // A continuous ninety-second run. All interventions use the
          // same world, including the weather change during the collapse.
          world.setWind(v(2.15,0,.65))
          h.call('heat_land',[east,16384n])
          h.call('gust_at',[east,v(1,0,0),48n])
          step(360)
          h.call('breach',[bank.center,4096n])
          step(160)
          world.setPrecipitation(1,0)
          step(140)
          h.call('furrow',[east,v(1,0,0),1440n])
          step(520)
          world.setWind(v(-2.7,0,-.25))
          step(480)
          world.setPrecipitation(0,0)
          step(3740)
          const g=ground()
          report('storm-inventory',{scorched:g.cover.filter(c=>c.fuelFraction<1).length,
            waterKg:g.waterKg,infiltratedKg:g.soilKg,vaporKg:g.vaporKg,
            precipitationKg:g.precipitationKg,dewKg:world.frame.matter.dewKg??0,movedKg:g.earth.movedKg})
          assert(g.earth.movedKg>500&&g.precipitationKg>20&&g.vaporKg>5)
          assert(g.waterKg>150&&g.soilKg>20&&peakBurning>40&&peakAsh>0)
          assert(g.members.some(c=>c.kind==='roof'&&c.detached))
        }
        if(mode==='burn'||mode==='breach'||mode==='late'){
          h.call('heat_land',[east,16384n])
          step(mode==='late'?240:mode==='breach'?80:12)
          assert(seed().watts>0)
        }
        if(mode==='burn'){
          step(2748)
          const crop=patch(),dry=crop.reduce((a,f)=>a+f.fuelKg,0)
          report('wheat',{cells:crop.length,allScorchedTick:complete,remainingKg:dry})
          assert(complete>0&&dry<.1)
        }else if(mode!=='storm'){
          if(mode==='ditch'||mode==='berm')h.call('furrow',[east,mode==='ditch'?v(1,0,0):v(0,0,1),1440n])
          h.call('breach',[bank.center,4096n])
          step(mode==='breach'?520:mode==='late'?360:480)
          const g=ground(),b=world.frame.basins[0]
          assert.equal(world.frame.panels.filter(p=>p.broken&&Math.abs(p.center.x-4.3425)<.01).length,1)
          const far=g.runoff.reduce((s,c)=>s+(c.x>6?1000*c.depthM:0),0)
          report(mode+'-water',{spilledKg:b.spilledKg,movedKg:g.earth.movedKg,eastKg:far,
            infiltratedKg:g.soilKg,vaporKg:g.vaporKg,wetSootKg:g.wetSootKg,sootOutKg:g.sootOutKg,heatC:seed().temperatureC,standingKg:seed().fuelKg,burning:g.cover.filter(c=>c.watts>0).length})
          if(mode==='breach'){
            assert.equal(g.cover.filter(c=>c.fuelFraction<1).length,1)
            assert.equal(seed().watts,0)
            assert(seed().fuelKg>.2)
            assert(g.wetSootKg+g.sootOutKg>0)
          }else if(mode==='late'){
            // Once the head fire crosses the wet ground, the same breach
            // saves the original plant but doesn't switch the rest off.
            assert.equal(seed().watts,0)
            assert(seed().fuelKg>0&&g.cover.some(c=>c.watts>0))
          }else wet.push(far)
        }
      }
      const g=ground()
      report(mode,{ticks:world.frame.tick,consumedKg:g.dryBurnedKg,peakSmoke,peakBurning,peakAsh,firstFallen,
        fallen:g.members.filter(m=>m.detached).length,firstBlock,firstClear,peakError:totals,solverGainJ:world.frame.energy.solverGainJ})
      assert(totals.massKg<1e-6&&totals.sootKg<1e-6&&totals.phaseKg<1e-6)
      assert(totals.thermalJ<.01)
      if(mode==='mine'){
        // Falling beams can gain spurious height while a manifold is
        // corrected. Keep it visible in the residual, independently of
        // the much larger losses from the collapse and the gas exhaust.
        const e=world.frame.energy
        assert(e.solverGainJ>=0&&e.solverGainJ<1)
        assert(Math.abs(e.mechanicalErrorJ-e.solverGainJ)<.005)
      }
      assert(totals.mechanicalJ<(mode==='storm'?15:mode==='burn'?40:35))
    }finally{world.dispose()}
  }
  if(!process.env.ONLY){
    const [flat,ditch,bank]=wet
    assert(ditch>flat&&flat>bank)
    assert(wind[1]>wind[0])
  }
}finally{await server.close()}
