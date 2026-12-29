import assert from 'node:assert/strict'
import {createServer} from 'vite'

// A deterministic stress test of the transport kernels and the coupled Rapier seam.
// No browser or hand-authored route is required. Run alongside the authored routes in measure-watershed.
const server=await createServer({configFile:false,server:{middlewareMode:true,hmr:false,ws:false,watch:null},optimizeDeps:{noDiscovery:true}})
function random(seed){
  return ()=>{
    seed=(Math.imul(seed,1664525)+1013904223)>>>0
    return seed/2**32
  }
}
function track(peaks,key,error,bound,where){
  assert(Number.isFinite(error)&&Math.abs(error)<=bound,`${where} ${key} ${error}`)
  peaks[key]=Math.max(peaks[key]??0,Math.abs(error))
}

// Losses and gain diagnostics must not become a second external input.
// Compare the source columns with the ordered scalar and recompute the
// signed balance from the absolute stocks, including both mailboxes.
function auditEnergy(peaks,b,where){
  assert.equal(b.unmeasured,0,where)
  const detail=Object.values(b.losses).reduce((a,v)=>a+v,0)
  track(peaks,'lossDifferenceJ',detail-b.dissipatedJ,1e-6,where)
  const error=b.storedJ+b.transitJ+b.resetJ-b.initialJ-b.externalJ
  track(peaks,'closureJ',error-b.thermalErrorJ-b.mechanicalErrorJ,.0001,where)
  assert(b.solverGainJ>=0&&Number.isFinite(b.solverGainJ),where)
  peaks.solverGainJ=Math.max(peaks.solverGainJ??0,b.solverGainJ)
}

try{
  const load=path=>server.ssrLoadModule('/src/'+path+'.ts')
  const {vec3}=await load('contracts/values')
  const {OutdoorGrid}=await load('world/outdoor-grid')
  const {Overland}=await load('world/overland')
  const {boreImpact}=await load('world/river-impact')
  const {OutdoorAir}=await load('world/outdoor-air')
  const {emptyMatter}=await load('world/thermal')
  const {liquidHeat}=await load('world/water-heat')
  const {EnergyLedger}=await load('world/energy')
  const {ambient,latent}=await load('world/air-mixture')
  const dt=1/15
  function region(radius){
    const grid=new OutdoorGrid(radius),water=new Overland(grid)
    water.initialize({radius,paving:Array.from({length:grid.count},(_,i)=>i)})
    return {grid,water,air:new OutdoorAir(grid),ledger:new EnergyLedger(),matter:emptyMatter(),border:grid.frontier}
  }
  function connect(a,from,b,to){
    a.border.link(from,to,0,()=>b.border)
    b.border.link(to,from,0,()=>a.border)
    a.border.publish()
    b.border.publish()
  }

  function impact(){
    const peaks={},rng=random(58031),trials=20000
    const k=(m,v=m.speed)=>.5*m.kg*v*v
    for(let n=0;n<trials;n++){
      const up={kg:.2+rng()*2999,speed:.001+12*rng()}
      const down={kg:.2+rng()*2999,speed:-.001-12*rng()}
      const hull={kg:.04+rng()*300,speed:rng()*22}
      const momentum=up.kg*up.speed+down.kg*down.speed+hull.kg*hull.speed
      const total=k(up)+k(down)+k(hull)
      const rel=total-.5*momentum**2/(up.kg+down.kg+hull.kg)
      const demand=rel*(n%3===0?1-1e-7:n%3===1?rng():1e-10)
      assert.equal(boreImpact([up],[down],hull,rel+1e-6),undefined)
      const s=boreImpact([up],[down],hull,demand)
      assert(s)
      track(peaks,'momentumNs',up.kg*s.upstream[0]+down.kg*s.downstream[0]+hull.kg*s.hull-momentum,1e-8,n)
      track(peaks,'supplyJ',k(up,s.upstream[0])-k(up)+s.transferJ,1e-8,n)
      track(peaks,'receiverJ',k(down,s.downstream[0])+k(hull,s.hull)+demand-k(down)-k(hull)-s.transferJ,1e-8,n)
    }
    console.log('bore',JSON.stringify({trials,peaks}))
  }

  function river(){
    const peaks={}
    let parcels=0,transportedKg=0
    for(let trial=0;trial<40;trial++){
      const rng=random(163*trial+11)
      const pools=[region(4),region(4)]
      for(const [index,{grid:g,water:w}] of pools.entries()){
        const side=index?3:1
        g.rimSill.fill(12)
        for(let i=0;i<g.count;i++){
          const x=g.x[i],z=g.z[i]
          if(x===(index?-3.5:3.5))g.rimSill[g.rim(i,side)]=-Infinity
          g.bed[i]=.05*(rng()-.5)
          if(trial%5===0)g.bed[i]+=index?.4:-.85
          if(Math.abs(z)>2.8||Math.abs(x)<.8)continue
          const h=trial%5===1?.5+.01*rng():trial%5===2?(index?0:1.42):.02+rng()*1.7
          if(!h)continue
          const kg=h*1000
          w.receive(x,z,kg,liquidHeat(kg,12+rng()*42))
          if(trial%2===1&&trial%5!==1)w.sediment[i]=rng()*.18*kg
          w.collectSoot(i,kg*(index?2e-7:6e-7))
        }
      }
      connect(pools[0],1,pools[1],3)
      const weigh=()=>{
        const [a,b]=pools.map(p=>p.water.snapshot())
        return {waterKg:a.waterKg+b.waterKg,grainsKg:a.sedimentKg+b.sedimentKg,
          wetSootKg:a.wetSootKg+b.wetSootKg,heatJ:a.thermalJ+b.thermalJ}
      }
      const start=weigh()
      for(let t=0;t<120;t++){
        const where=`water ${trial}/${t}`
        // Test each donor BEFORE receiver losses can mask a gain.
        for(const {water:w,matter} of pools){
          const before=w.mechanical()
          w.advance(dt,matter)
          track(peaks,'donorGainJ',Math.max(0,w.mechanical()+w.carriedJ-before),1e-7,where)
        }
        for(const p of pools)p.border.publish()
        for(const {border,water:w} of pools)border.take(d=>{
          assert.equal(d.type,'water')
          parcels++
          transportedKg+=d.parcel.kg
          const before=w.mechanical()
          const dissipated=w.arrive(d.index,d.side,d.parcel)
          track(peaks,'receiverJ',w.mechanical()-before+dissipated-d.parcel.mechanicalJ,1e-7,where)
        })
        for(const p of pools)p.border.publish()
        const current=weigh()
        for(const key of Object.keys(start))track(peaks,key,current[key]-start[key],
          key==='heatJ'?.001:key==='wetSootKg'?1e-10:1e-7,where)
      }
    }
    assert(parcels>10000&&transportedKg>1e5)
    console.log('river',JSON.stringify({parcels,transportedKg,peaks}))
  }

  function atmosphere(){
    const peaks={},calm=vec3(0,0,0),rng=random(391619)
    const columns=[[.5,.5],[4.5,-4.5],[3.5,.5],[.5,-4.5],[-.5,-3.5]]
    const heights=[0,.02,.15,.65,1,1.98,1.9999,2,2.04,2.99,3.5,3.99]
    let parcels=0,transportedKg=0
    for(let trial=0;trial<12;trial++){
      const a=region(5),b=region(5),pair=[a,b]
      b.grid.bed.fill(.38*(trial%4))
      connect(a,1,b,0)
      let supplied=0,pushed=0,soot=0,steam=0,oil=0,fuel=0
      for(const {grid,air,matter} of pair){
        for(const [x,z] of columns)for(const h of [.5,2.31,4.39]){
          const i=grid.at(x,z),p=vec3(x,grid.bed[i]+h,z),j=air.layer(p)
          air.emit(i,.003,.004,0,h)
          soot+=.003
          const gas={steamKg:.001,fuelVaporKg:.00007,gasFuelJ:120}
          steam+=gas.steamKg
          oil+=gas.fuelVaporKg
          fuel+=gas.gasFuelJ
          supplied+=latent(gas)
          ambient(matter,gas,1)
          air.retain(j,gas,matter)
          air.draw(j,.005)
          supplied+=air.warm(i,h,rng()*2400)
          pushed+=air.jet(p,air===a.air?vec3(1,0,0):vec3(0,0,-1),rng()*12,.8,350)
        }
      }
      for(let t=0;t<86;t++){
        // Prescribe only the geometry of a moving wet boundary here.
        // No water-air heat exchange or chemistry. The air must carry
        // every tracer through inundation, drawdown and a 90 degree seam.
        for(const {grid,water:w,air,matter,ledger} of pair){
          for(const [x,z] of columns){
            const i=grid.at(x,z),kg=1000*heights[Math.floor(rng()*heights.length)]
            if(!w.kg[i]&&kg)w.receive(x,z,kg,liquidHeat(kg,20))
            w.kg[i]=kg
            w.heat[i]=liquidHeat(kg,20)
          }
          air.waterline(w)
          ledger.recordLoss('airJ',air.advance(dt,air===a.air?vec3(5,.5,0):vec3(1,-.3,-5),matter,ledger))
        }
        for(const p of pair)p.border.publish()
        for(const {border,air,matter,ledger} of pair)border.take(d=>{
          assert.equal(d.type,'air')
          parcels++
          transportedKg+=d.parcel.mass
          air.receive(d.index,d.parcel,ledger,undefined,matter)
        })
        const r={heatJ:-supplied,workJ:-pushed,smokeKg:-soot,oxygenKg:0,steamKg:-steam,oilKg:-oil,fuelJ:-fuel}
        for(const {air,matter:m,ledger:e} of pair){
          const f=air.snapshot(calm),o=f.oxygenBalance
          r.heatJ+=air.heatJ+air.latentJ+m.gasWorkJ+m.ambientJ
          r.workJ+=air.kineticJ+e.solverLossJ-e.transportJ-m.gasWorkJ
          r.smokeKg+=f.smokeKg+f.smokeOutKg
          r.oxygenKg+=o.missingKg+o.dilutedKg+o.escapedKg-o.roomsKg-o.consumedKg-o.displacedKg
          r.steamKg+=f.steamKg+m.escapedSteamKg
          r.oilKg+=f.fuelVaporKg+(m.escapedFuelKg??0)
          r.fuelJ+=f.gasFuelJ+(m.escapedFuelJ??0)
        }
        for(const key of Object.keys(r))track(peaks,key,r[key],key.endsWith('J')?1e-6:1e-10,`air ${trial}/${t}`)
      }
    }
    assert(parcels>1e5&&transportedKg>1e4)
    console.log('atmosphere',JSON.stringify({parcels,transportedKg,peaks}))
  }
  // A solid can spend a tick in flight while one or both shores
  // flood. Sweep light and heavy loads through the same seam, then
  // repeat every step with the opposite address in the foreground.
  async function banks(bend=false){
    const {createFieldWorld}=await load('world/index')
    const {TravelWorlds}=await load('field/travelWorlds')
    const calm=vec3(0,0,0),weather={read:()=>({wind:calm,rain:0,snow:0})}
    const paving=Array.from({length:100},(_,j)=>j)
    const pool=(x0,x1,levelM)=>({x0,x1,z0:-4,z1:4,levelM,temperatureC:20})
    const peaks={}
    let trials=0,crossing=0,returns=0,coupled=0
    async function run({shape,size,speed,east,west},reverse){
      const travel=new TravelWorlds(),history=[]
      const massKg=(shape==='Stone'?26:8)*(size/.15)**3
      const box={role:'test',shape,massKg,size,packing:shape==='Cube'?'slats':undefined,
        position:vec3(5-.0408*speed,shape==='Cube'?1-.2*size:.62,.5)}
      const make=(props,pools)=>createFieldWorld({props,obstacles:[],outdoors:{radius:5,paving,pools}})
      try{
        const a=await travel.visit('west',()=>make([box],[pool(0,4,west),pool(4,5,1)]))
        const receiver=bend?0:3
        const water=[pool(-5,-4,1),pool(-4,0,east)]
        const b=await travel.visit('east',()=>make([],bend?
          water.map(({x0,x1,z0,z1,...rest})=>({x0:z0,x1:z1,z0:x0,z1:x1,...rest})):water))
        a.frontier.link(1,receiver,0,()=>b.frontier)
        b.frontier.link(receiver,1,0,()=>a.frontier)
        a.frontier.publish()
        b.frontier.publish()
        const active=reverse?b:a
        let waiting=0
        for(let tick=0;tick<12||waiting;tick++){
          const where=`banks ${trials}/${tick}`
          if(tick===1){
            const body=a.frame.bodies[0],aim=body.position,origin=vec3(aim.x-1,aim.y,aim.z)
            const cast=a.openCast({id:33,origin,aim,ground:true,caster:()=>origin})
            try{cast.call('apply_impulse',[body.handle,vec3(speed*massKg,0,0)])}finally{cast.clearCast()}
          }
          active.step()
          travel.advanceVillage(active,weather)
          const {sent,delivered,pending}=travel.transport(),book=travel.balance()
          assert.equal(a.frame.bodies.length+b.frame.bodies.length+pending.solids,1,where)
          for(const k of Object.keys(sent))
            assert(Math.abs(sent[k]-delivered[k]-pending[k])<=1e-9+1e-10*Math.abs(sent[k]),where+' '+k)
          waiting=pending.solids?waiting+1:0
          assert(waiting<=4,where+' stalled hull')
          track(peaks,'waitTicks',waiting,4,where)
          auditEnergy(peaks,book,where)
          track(peaks,'thermalJ',book.thermalErrorJ,.00005,where)
          track(peaks,'mechanicalJ',book.mechanicalErrorJ,1,where)
          const liquid=w=>w.frame.outdoors.waterKg+w.frame.outdoors.waterOutKg
          track(peaks,'waterKg',liquid(a)+liquid(b)+pending.waterKg-8000*(2+4*west+4*east),1e-7,where)
          const item=a.frame.bodies[0]??b.frame.bodies[0]
          history.push({west:a.frame.bodies.length,position:item?.position,velocity:item?.velocity,
            submerged:item?.displacedM3,temperatureC:item?.temperatureC,pending:pending.solidMechanicalJ,
            pressure:sent.pressureJ,solids:sent.solids,storedJ:book.storedJ,transitJ:book.transitJ})
        }
        return history
      }finally{travel.dispose()}
    }
    const levels=[[1.1,1.1],[1.4,1.4],[1.55,1.55],[1.8,1.8],[2.2,2.2],[3,3],[2,1.3],[1.7,1],[3,1.2],[3,1.9],[1,3]]
    for(const shape of ['Cube','Stone'])for(const size of [.105,.15,.205,.265])
      for(const speed of [1.4,2.2,3.5])for(const [east,west] of levels){
        const specs={shape,size,speed,east,west}
        const steps=await run(specs,false)
        assert.deepEqual(await run(specs,true),steps,JSON.stringify(specs))
        const last=steps.at(-1)
        trials++
        if(last.solids)crossing++
        if(last.solids>1)returns++
        if(last.pressure)coupled++
      }
    assert(crossing>100&&returns>10&&coupled>25)
    console.log(bend?'bend':'banks',JSON.stringify({trials,crossing,returns,coupled,peaks}))
  }
  // The western and northern boundaries each see one box. At a
  // confluence the receiver must see both, including their angular sweep.
  async function confluence(){
    const {createFieldWorld}=await load('world/index')
    const {TravelWorlds}=await load('field/travelWorlds')
    const peaks={},size=.15,massKg=1.5
    let trials=0,collisions=0,returns=0
    async function run({offset,speed,rise,shape,yaw},reverse){
      const starts=[vec3(4.98,1.5,-5+offset),vec3(-5+offset,1.5+rise,4.98)]
      const order=reverse?[2,1,0]:[0,1,2],history=[]
      const travel=new TravelWorlds(),worlds=[]
      try{
        for(const i of order){
          const w=worlds[i]=await travel.visit('reach'+i,()=>createFieldWorld({
            obstacles:[],outdoors:{radius:5},props:i===2?[]:[{role:'test',shape,massKg,size,
              position:starts[i],packing:shape==='Cube'?'slats':undefined}],
          }))
          // Only the initial orientation is set on the rigid body. Spin,
          // heat and the subsequent impact are produced by the real solver.
          if(i!==2&&yaw)[...w.samples.values()].find(b=>b.dynamic).rigid.setRotation({
            x:0,y:Math.sin(yaw/2),z:0,w:Math.cos(yaw/2)},true)
        }
        const [west,north,mouth]=worlds
        west.frontier.link(1,3,0,()=>mouth.frontier)
        mouth.frontier.link(3,1,0,()=>west.frontier)
        north.frontier.link(2,0,0,()=>mouth.frontier)
        mouth.frontier.link(0,2,0,()=>north.frontier)
        const step=()=>{
          for(const i of order)worlds[i].step()
          for(const i of order)worlds[i].frontier.publish()
        }
        step()
        for(let i=0;i<2;i++){
          const w=worlds[i],aim=starts[i],origin=vec3(aim.x-1,1,aim.z-1)
          const cast=w.openCast({id:33+i,origin,aim,ground:true,caster:()=>origin})
          try{
            const push=speed*massKg
            cast.call('apply_impulse',[w.frame.bodies[0].handle,i?
              vec3(0,0,push*(rise?.78:1)):vec3(push,0,0)])
          }finally{cast.clearCast()}
        }
        for(let stepNo=0;stepNo<11;stepNo++){
          step()
          const {pending,sent,delivered}=travel.transport(),ledger=travel.balance()
          const where=`confluence ${trials} step ${stepNo} ${shape} offset ${offset} rise ${rise} speed ${speed} yaw ${yaw}`
          const cargo=worlds.flatMap(w=>w.frame.bodies)
          assert.equal(pending.solids+cargo.length,2,where)
          assert.equal(sent.solids,delivered.solids+pending.solids,where)
          if(stepNo===0)assert.equal(pending.solids,2,where)
          if(stepNo===10)assert.equal(pending.solids,0,where)
          track(peaks,'loadKg',cargo.reduce((s,b)=>s+b.massKg,pending.solidKg)-2*massKg,1e-7,where)
          auditEnergy(peaks,ledger,where)
          track(peaks,'thermalJ',ledger.thermalErrorJ,1e-5,where)
          track(peaks,'mechanicalJ',ledger.mechanicalErrorJ,.001,where)
          const [a,b]=[...mouth.samples.values()].filter(b=>b.dynamic)
          if(b){
            const c=a.collider.contactCollider(b.collider,.01)
            track(peaks,'penetrationM',Math.max(0,-(c?.distance??0)),.0075,where)
          }
          if(!reverse&&mouth.frame.collisions.length)collisions++
          if(!reverse&&stepNo===10&&sent.solids>2)returns++
          history.push({solids:pending.solids,heat:mouth.frame.matter.impactJ,
            cargo:worlds.map(w=>w.frame.bodies.map(b=>[b.position,b.rotation,b.velocity,b.temperatureC]))})
        }
        return history
      }finally{travel.dispose()}
    }
    for(const speed of [4.5,12,24])for(const offset of [.25,.32,.405,.47,.67,.825])
      for(const rise of [0,.13,.28])for(const shape of ['Cube','Stone'])
        for(const yaw of shape==='Cube'?[0,.57]:[0]){
          const spec={speed,offset,rise,shape,yaw}
          assert.deepEqual(await run(spec,false),await run(spec,true),JSON.stringify(spec))
          trials++
        }
    assert(collisions>0&&returns>0)
    console.log('confluence',JSON.stringify({trials,collisions,returns,peaks}))
  }
  // Head-on impacts while the centres still belong to separate solvers,
  // then two upstream reaches releasing burning crates into one corner.
  // Repeat with both the creation order and the active address changed.
  async function traffic(){
    const {createFieldWorld}=await load('world/index')
    const {TravelWorlds}=await load('field/travelWorlds')
    const {PROPERTIES:{Wood}}=await load('contracts/materials')
    const {createHash}=await import('node:crypto')
    const paving=Array.from({length:100},(_,i)=>i),massKg=1.5,size=.15
    const crate=(position,extraC)=>({role:'test',shape:'Cube',packing:'slats',position,massKg,size,
      heatJ:massKg*Wood.cp*extraC})
    const pool=(levelM,temperatureC)=>({x0:-5,x1:5,z0:-5,z1:5,levelM,temperatureC})
    function link(from,side,to,edge){
      from.frontier.link(side,edge,0,()=>to.frontier)
      to.frontier.link(edge,side,0,()=>from.frontier)
    }
    function push(w,b,velocity,id=0){
      const aim=b.position,origin=vec3(aim.x-1,1,aim.z-1)
      const wand=w.openCast({id:33+id,origin,aim,ground:true,caster:()=>origin})
      try{wand.call('apply_impulse',[b.handle,vec3(velocity.x*massKg,0,velocity.z*massKg)])}
      finally{wand.clearCast()}
    }

    // Check a second inventory by weighing the material actually present
    // on both banks, in the air and in transit. Do not infer the contents
    // of the queues by subtracting cumulative counters.
    function weigh(peaks,travel,worlds,water,wood,where,workLimit){
      const {sent,delivered,pending:p}=travel.transport(),e=travel.balance()
      let liquid=p.waterKg+p.steamKg,dust=p.smokeKg+p.wetSootKg,missing=p.oxygenDeficitKg
      let stock=p.solidKg,fuel=p.solidFuelJ
      for(const w of worlds){
        const {matter:m,outdoors:f,bodies}=w.frame,o=f.oxygenBalance
        liquid+=f.waterKg+f.soilKg+f.waterOutKg+(f.steamKg??0)+m.escapedSteamKg+m.condensateKg
        dust+=f.smokeKg+f.smokeOutKg+f.wetSootKg+f.sootOutKg+(m.escapedSmokeKg??0)-(m.smokeProducedKg??0)
        missing+=o.missingKg+o.escapedKg+o.dilutedKg-o.consumedKg-o.displacedKg-o.roomsKg
        fuel+=m.chemicalJ
        for(const b of bodies){
          stock+=b.massKg
          fuel+=b.fuelFraction*b.massKg*Wood.fuel
        }
      }
      for(const key of Object.keys(sent))track(peaks,'bookFraction',
        (sent[key]-delivered[key]-p[key])/(1+Math.abs(sent[key])),1e-9,where+' '+key)
      track(peaks,'waterKg',liquid-water,1e-6,where)
      track(peaks,'loadKg',stock-wood,1e-8,where)
      track(peaks,'oxygenKg',missing,1e-9,where)
      track(peaks,'sootKg',dust,1e-9,where)
      track(peaks,'fuelJ',fuel-wood*Wood.fuel,.00001,where)
      auditEnergy(peaks,e,where)
      track(peaks,'thermalJ',e.thermalErrorJ,.001,where)
      track(peaks,'mechanicalJ',e.mechanicalErrorJ,workLimit,where)
      return {p,sent}
    }

    const seam={},flood={}
    let cases=0,fractures=0
    async function headOn({wet,bend,gap,speed},reverse){
      const travel=new TravelWorlds(),worlds=[],order=reverse?[1,0]:[0,1],y=wet?1.35:1.8
      const start=[vec3(5-gap,y,.5),bend?vec3(-.5,y,-5+gap):vec3(-5+gap,y,.5)]
      const history=[]
      try{
        for(const i of order)worlds[i]=await travel.visit('bank'+i,()=>createFieldWorld({
          obstacles:[],props:[crate(start[i],i?0:10)],
          outdoors:{radius:5,paving,pools:wet?[pool(1.25,20)]:[]},
        }))
        const [a,b]=worlds
        link(a,1,b,bend?0:3)
        function step(){
          for(const i of order)worlds[i].step()
          for(const i of order)worlds[i].frontier.publish()
        }
        step()
        push(a,a.frame.bodies[0],vec3(speed,0,0))
        push(b,b.frame.bodies[0],bend?vec3(0,0,-speed):vec3(-speed,0,0))
        for(let i=0;i<9;i++){
          step()
          const where='opposing '+cases+' step '+i
          const {sent}=weigh(seam,travel,worlds,wet?250000:0,3,where,wet?1.5:.001)
          assert.equal(sent.solids,0,where)
          for(const u of a.samples.values())for(const v of b.samples.values()){
            if(!u.dynamic||!v.dynamic)continue
            // Transform the neighbour back into the first frame here.
            // Neither the contact patch nor the speculative gaps are used.
            const p=v.position,q=v.rigid.rotation(),k=Math.SQRT1_2
            const at=bend?vec3(10+p.z,p.y,-p.x):vec3(10+p.x,p.y,p.z)
            const rot=bend?{x:k*(q.x+q.z),y:k*(q.y+q.w),z:k*(q.z-q.x),w:k*(q.w-q.y)}:q
            const hit=u.collider.shape.contactShape(u.position,u.rigid.rotation(),v.collider.shape,at,rot,.01)
            track(seam,'penetrationM',Math.max(0,-(hit?.distance??0)),.0075,where)
          }
          history.push(worlds.map(w=>w.frame.bodies.map(b=>[b.position,b.velocity,b.rotation,b.temperatureC])))
        }
        const count=a.frame.bodies.length+b.frame.bodies.length
        assert.equal(count,speed===42?16:2)
        if(count>2&&!reverse)fractures++
        return history
      }finally{travel.dispose()}
    }
    for(const wet of [false,true])for(const bend of [false,true])
      for(const speed of [3,12,24,42])for(const gap of [.38,.28,.158]){
        const spec={wet,bend,gap,speed}
        assert.deepEqual(await headOn(spec,false),await headOn(spec,true),JSON.stringify(spec))
        cases++
      }
    console.log('opposing',JSON.stringify({cases,fractures,peaks:seam}))

    const runs=[[1.35,1.35,12,0],[1.37,1.32,12,.13],[1.44,1.35,9,.13],
      [1.35,1.4,14,.04],[1.25,1.24,18,.13],[1.28,1.5,12,.08]]
    async function release([up,down,speed,rise],reverse){
      const travel=new TravelWorlds(),worlds=[],order=reverse?[2,1,0]:[0,1,2]
      const calm={wind:vec3(0,0,0),rain:0,snow:0},clock={read:()=>calm}
      const slots=[-4.595,-3.4,-1.32]
      if(rise)slots.push(-4.063)
      const hash=createHash('sha256')
      try{
        for(const i of order){
          const props=i===2?[]:slots.map((s,j)=>crate(i?
            vec3(s,1.46+(j%2?.01:rise),4.98):vec3(4.98,1.46-(j%2?.01:0),s),j%2?0:i?350:418))
          worlds[i]=await travel.visit('bank'+i,()=>createFieldWorld({obstacles:[],props,
            outdoors:{radius:5,paving,pools:[i===2?pool(down,8):pool(up,20)]}}))
        }
        link(worlds[0],1,worlds[2],3)
        link(worlds[1],2,worlds[2],0)
        for(const i of order)worlds[i].frontier.publish()
        function step(t){
          const current=worlds[(t+(reverse?2:0))%3]
          current.step()
          travel.advanceVillage(current,clock)
        }
        step(0)
        for(let i=0;i<2;i++)for(const [j,b] of worlds[i].frame.bodies.entries()){
          const v=speed*(i&&rise?.78:1)*(1-.07*j)
          push(worlds[i],b,i?vec3(0,0,v):vec3(v,0,0),j)
        }
        let busy=0
        for(let t=1;t<=160;t++){
          step(t)
          const where='flood '+up+'/'+down+' step '+t
          const {p,sent}=weigh(flood,travel,worlds,1e5*(up+up+down),2*slots.length*massKg,where,5)
          const n=worlds.reduce((s,w)=>s+w.frame.bodies.length,p.solids)
          assert.equal(n,2*slots.length,where)
          busy=p.solids?busy+1:0
          track(flood,'busyTicks',busy,5,where)
          for(const w of worlds){
            const boxes=[...w.samples.values()].filter(b=>b.packing)
            for(let i=0;i<boxes.length;i++)for(let j=0;j<i;j++){
              const hit=boxes[i].collider.contactCollider(boxes[j].collider,.01)
              track(flood,'penetrationM',Math.max(0,-(hit?.distance??0)),.0075,where)
            }
            const {bodies,outdoors:f,energy}=w.frame
            hash.update(JSON.stringify([f.air,f.waterKg,energy,bodies.map(b=>
              [b.position,b.rotation,b.velocity,b.temperatureC,b.fuelFraction])]))
          }
          if(t===160){
            assert.equal(p.solids,0,where)
            assert(sent.solids>=n&&sent.wetSootKg>0&&sent.smokeKg>0&&sent.steamKg>0,where)
          }
        }
        return hash.digest('hex')
      }finally{travel.dispose()}
    }
    for(const spec of runs)assert.equal(await release(spec,false),await release(spec,true),JSON.stringify(spec))
    console.log('convoys',JSON.stringify({cases:runs.length,peaks:flood}))
  }
  impact()
  river()
  atmosphere()
  await banks()
  await banks(true)
  await confluence()
  await traffic()
}finally{await server.close()}
