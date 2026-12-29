import {describe,it,expect} from 'vitest'
import {vec3} from '../../src/contracts'
import {WATER_LATENT_VAPOR_J_KG} from '../../src/contracts/materials'
import {OutdoorGrid} from '../../src/world/outdoor-grid'
import {OutdoorAir} from '../../src/world/outdoor-air'
import {Overland} from '../../src/world/overland'
import {emptyMatter} from '../../src/world/thermal'
import {emptyTransport} from '../../src/world/frontier'
import {EnergyLedger} from '../../src/world/energy'
import {liquidHeat} from '../../src/world/water-heat'
import {exclusion,grainRise,liftHead} from '../../src/world/column-head'

const dt=1/15,still=vec3(0,0,0),axis=vec3(1,0,0)
function setup(t=20,mass=320,x=.5){
  const g=new OutdoorGrid(4),w=new Overland(g),a=new OutdoorAir(g)
  const i=g.at(x,.5),p=vec3(x,mass*.001,.5),m=emptyMatter(),e=new EnergyLedger()
  w.initialize({radius:4,paving:Array.from({length:g.count},(_,i)=>i)})
  if(mass)w.receive(x,.5,mass,liquidHeat(mass,t))
  const physics=()=>w.snapshot().mechanicalJ+a.kineticJ
  const internal=()=>w.snapshot().thermalJ+a.heatJ+a.latentJ
  const step=(wind=still)=>w.surface(dt,a,wind,m,e)
  return {g,w,a,i,p,m,e,physics,internal,step}
}

describe('水面上方的气流、热量和烟尘',()=>{
  it.each(['wind','gust','flood'])('%s 同时接受空气和水的反作用，只有天气支付外功',driver=>{
    const {w,a,i,p,m,e,physics,internal,step}=setup()
    const weather=driver==='wind'?vec3(8,0,0):still
    if(driver==='gust')a.jet(p,axis,9,2,1000)
    if(driver==='flood')w.drive(p,axis,5600,true,()=>0)
    const momentum=()=>w.kg[i]*w.velocity(i)![0]+2.4*a.sample(p,still).x
    const before=physics(),heat=internal(),P=momentum(),air=a.sample(p,still).x,v=w.velocity(i)![0]
    for(let n=0;n<60;n++)step(weather)
    expect(momentum()).toBeCloseTo(P,9)
    expect(physics()-before-e.airWorkJ-m.gasWorkJ).toBeCloseTo(0,7)
    expect(internal()-heat+m.gasWorkJ).toBeCloseTo(0,5)
    expect(m.gasWorkJ).toBeLessThan(0)
    expect(e.airWorkJ>0).toBe(driver==='wind')
    expect(w.velocity(i)![0]>v).toBe(driver!=='flood')
    expect(a.sample(p,still).x>air).toBe(driver==='flood')
  })
  it.each([8,80])('水温 %s °C，有限热容只允许向平衡温度靠近',t=>{
    const {a,w,m,i,p,internal,step}=setup(t)
    const before=internal()
    for(let n=0;n<150;n++)step()
    const air=a.temperature(p),water=w.temperature(i)
    expect(Math.abs(water-air)).toBeLessThan(Math.abs(t-20))
    expect(Math.sign(water-air)).toBe(Math.sign(t-20))
    expect(Math.sign(water-t)).toBe(Math.sign(20-t))
    expect(m.contactJ).toBeGreaterThan(300)
    expect(internal()).toBeCloseTo(before,4)
  })
  it('水面薄气层里的射流混合成热，随风离开的动能不能在原地发热',()=>{
    const {w,a,m,e,p}=setup(20,1500,3.5)
    a.waterline(w,true)
    const jet=a.jet(p,axis,9,.5,2000)
    expect(jet).toBeCloseTo(.5*1.2*.5*9**2,9)
    let residue=0
    for(let n=0;n<40;n++){
      residue+=a.advance(dt,vec3(6,0,0),m,e)
      expect(a.heatJ+m.ambientJ+a.kineticJ+residue-e.transportJ).toBeCloseTo(jet,7)
      expect(a.heatJ+m.ambientJ+m.gasWorkJ).toBeCloseTo(0,7)
    }
    expect(e.transportJ).toBeLessThan(0)
    expect(m.airMixJ).toBeGreaterThan(0)
    expect(m.airMixJ).toBeLessThan(jet)
    expect(residue).toBeLessThan(1e-9)
  })
  it.each([12,100])('水流耗散返还 %s °C 水柱，达到沸点时只能将同一份功计入一次相变',t=>{
    const {w,a,i,m,internal,physics}=setup(t,8)
    const heat=internal()+physics()
    const input=3500
    expect(w.dissipate(i,input,m,a)).toBe(input)
    expect(m.riverHeatJ).toBe(input)
    expect(w.kg[i]+m.evaporatedKg).toBeCloseTo(8,9)
    expect(m.evaporatedKg>0).toBe(t===100)
    expect(internal()+physics()+m.ambientJ-heat).toBeCloseTo(input,6)
  })
  it.each([12,74,100])('初始 %s °C，同一份接触热只能用于一次表面汽化或整格沸腾',t=>{
    const {w,a,i,m,internal,physics}=setup(t,14)
    const q=57000,film=27000
    w.collectSoot(i,.017)
    const initial=internal()+physics(),cost=liquidHeat(1,100)-liquidHeat(1,t)+WATER_LATENT_VAPOR_J_KG
    const expected=t<100?film/cost:q/WATER_LATENT_VAPOR_J_KG
    const accepted=w.absorb(i,q,m,(k,kg,stats,work)=>a.spray(k,w.depth(k),kg,stats,work),film)
    expect(accepted).toBe(q)
    expect(a.snapshot(still).steamKg).toBeCloseTo(expected,11)
    expect(w.kg[i]+expected).toBeCloseTo(14,11)
    expect(w.snapshot().wetSootKg).toBeCloseTo(.017,11)
    expect(m.evaporatedKg).toBeCloseTo(expected,11)
    expect(internal()+physics()+m.ambientJ-initial).toBeCloseTo(q,6)
    expect(w.temperature(i)).toBeCloseTo(t===100?t:t+(q-film)/(4180*w.kg[i]),6)
  })
  it('煮沸与凝露在两米以上的当前水面交换质量、机械功和热量',()=>{
    const {w,a,i,p,m,e,internal,physics,step}=setup(100,2350)
    a.warm(i,p.y,240000)
    const heat=internal(),k=physics()
    step()
    expect(w.evaporated).toBeGreaterThan(0)
    expect(w.kg[i]+a.snapshot(still).steamKg!).toBeCloseTo(2350,9)
    expect(internal()-heat+m.ambientJ+m.gasWorkJ).toBeCloseTo(0,5)
    expect(physics()-k-e.airWorkJ-m.gasWorkJ).toBeCloseTo(0,7)
    const before=w.kg[i]
    a.exchangeHeat(i,p.y,-1e6)
    a.steam(i,p.y,.13,m,0)
    const energy=internal()+physics()
    a.condense(dt,w,m)
    expect(w.kg[i]).toBeGreaterThan(before)
    expect(internal()+physics()).toBeCloseTo(energy,4)
  })
  it('内室占用该层时外部热烟无法穿过室壁加热水或沉降',()=>{
    const {g,a,w,i,step,e}=setup(12)
    g.interior[i]=1
    a.emit(i,.1,.01)
    a.warm(i,0,20000)
    const old=w.heat[i]
    step(vec3(10,0,0))
    expect(w.heat[i]).toBe(old)
    expect(w.snapshot().wetSootKg).toBe(0)
    expect(e.airWorkJ).toBe(0)
  })
  it.each([44,400])('%s kg 自由水冲走烟尘并越界，蒸干后残留在岸上',mass=>{
    const {g,w,a,i,m,step}=setup(20,mass,3.5)
    const target=setup(20,0,-3.5),f=g.frontier,d=target.g.frontier
    g.sillX.fill(20)
    g.sillZ.fill(20)
    g.sillX[i]=-Infinity
    f.link(1,3,0,()=>d)
    d.publish()
    a.emit(i,.12,.01)
    a.warm(i,0,210000)
    for(let n=0;n<15;n++)step()
    expect(w.temperature(i)).toBeGreaterThan(20)
    const washed=w.snapshot().wetSootKg
    expect(washed).toBeGreaterThan(.0001)
    w.advance(dt,m)
    d.publish()
    const book={sent:emptyTransport(),delivered:emptyTransport(),pending:emptyTransport()}
    f.tally(book)
    d.tally(book)
    const q=book.pending.wetSootKg
    expect(q).toBeGreaterThan(0)
    expect(q).toBeCloseTo(book.sent.wetSootKg,12)
    expect(a.snapshot(still).smokeKg+w.snapshot().wetSootKg+q).toBeCloseTo(.12,11)
    d.take(d=>{
      if(d.type==='water')target.w.arrive(d.index,d.side,d.parcel)
    })
    const bank=target.w
    expect(bank.snapshot().wetSootKg).toBeCloseTo(q,12)
    bank.absorb(target.i,1e13,target.m,()=>{})
    bank.advance(dt,target.m)
    expect(bank.snapshot().waterKg).toBeLessThan(1e-8)
    expect(bank.snapshot().wetSootKg).toBeCloseTo(q,12)
    expect(w.snapshot().wetSootKg+q).toBeCloseTo(washed,12)
  })
})

it('水头差等于排除倾斜浸没体积后的水和悬沙实际势能差',()=>{
  // Integrate the prism, then subtract displaced volume at its measured
  // vertical centroid. The same liquid centroid carries the suspended load.
  const bed=-.32,d=.024,initial=410,s=80,z=bed+.28,c=exclusion(bed,d,d*z)
  const moment=(water:number,soil:number)=>{
    const h=water*.001+d
    const centre=(h*(bed+.5*h)-d*z)/(h-d)
    return (water+soil)*centre
  }
  for(const [q,r] of [[-50,s/initial],[.01,.32],[20,.38],[83,0]]){
    const lift=liftHead(bed,initial,s,q,r,d,c)
    expect(q*lift).toBeCloseTo(moment(initial+q,s+q*r)-moment(initial,s),9)
    expect(grainRise(initial+q,d,c)).toBeGreaterThan(0)
    expect(grainRise(initial+q,d,c)).toBeLessThan(d)
  }
})
