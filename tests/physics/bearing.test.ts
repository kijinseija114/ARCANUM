import {expect,it} from 'vitest'
import {vec3, type MemberSpec} from '../../src/contracts'
import {balance,bearingPatch} from '../../src/world/bearing'
import {createFieldWorld} from '../../src/world'

const panel=(key:string,x:number,y:number,w:number,h:number,angle=0):MemberSpec=>({
  key,center:vec3(x,y,0),half:vec3(w,h,.22),yaw:angle,kind:'post'
})

it.each([false,true])('叠放的重物只传一次静载，落下的瞬时冲量不重复算作承重。逆序 %s',async reverse=>{
  const props=[{massKg:11,position:vec3(0,.761,0)},{massKg:8,position:vec3(0,1.48,0)}]
    .map(p=>({...p,shape:'Cube' as const,size:.16,role:'test' as const}))
  const w=await createFieldWorld({obstacles:[],outdoors:{radius:6,members:[
    panel('foot',0,.3,.2,.3),
  ]},props:reverse?props.reverse():props})
  try{
    const post=()=>w.frame.outdoors!.members[0]
    const initial=post().loadN
    const mass=()=>(post().loadN-initial)/9.81
    let peak=0
    for(let i=0;i<240;i++){
      w.step()
      if(i===8)expect(mass()).toBeCloseTo(11,1)
      peak=Math.max(peak,mass())
    }
    expect(post().detached).toBe(false)
    expect(peak).toBeLessThanOrEqual(19.001)
    expect(mass()).toBeCloseTo(19,1)
    expect(Math.abs(w.frame.energy!.mechanicalErrorJ)).toBeLessThan(1)
  }finally{w.dispose()}
})

it.each([-1,1])('偏心放下的实物通过接触把重量分给梁下的两柱，挪走后卸载（%i）',async side=>{
  const at=vec3(side,2.391,0)
  const w=await createFieldWorld({obstacles:[],outdoors:{radius:6,members:[
    panel('left',-1.31,1,.24,1),panel('right',1.31,1,.24,1),
    {...panel('beam',0,2.12,1.75,.12),kind:'wall'},
  ]},props:[{shape:'Cube',size:.15,role:'test',massKg:18,position:at}]})
  try{
    const loads=()=>w.frame.outdoors!.members.map(m=>m.loadN)
    const base=loads()
    for(let t=0;t<90;t++)w.step()
    const [left,right,beam]=loads().map((n,i)=>(n-base[i])/9.81)
    expect(beam).toBeCloseTo(18,1)
    expect(left+right).toBeCloseTo(18,1)
    expect((right-left)*side).toBeGreaterThan(10)
    const origin=vec3(side,2.48,-2)
    const h=w.openCast({id:1,origin,aim:at,ground:true,caster:()=>origin})
    h.call('apply_impulse',[w.frame.bodies[0].handle,vec3(0,42,35)])
    h.clearCast()
    for(let t=0;t<12;t++)w.step()
    expect(loads()).toEqual(base)
  }finally{w.dispose()}
})

it('两柱按压力平衡偏心梁的重力和倾覆矩，重心越出支撑面后失稳',()=>{
  const roof=panel('roof',.63,2.3,3,.3)
  const left=bearingPatch(roof,panel('left',-1.9,1,.13,1,.67))
  const right=bearingPatch(roof,panel('right',1.9,1,.13,1,-.67))
  const all=[...left,...right]
  expect(balance(all,.63,0)).toBe(true)
  const sum=(what:typeof all)=>what.reduce((s,p)=>s+p.share,0)
  expect(sum(all)).toBeCloseTo(1,8)
  expect(sum(right)).toBeGreaterThan(1.72*sum(left))
  expect(all.every(s=>s.share>=0)).toBe(true)
  expect(all.reduce((s,p)=>s+p.x*p.share,0)).toBeCloseTo(.63,7)
  expect(all.reduce((s,p)=>s+p.z*p.share,0)).toBeCloseTo(0,7)
  expect(balance(left,.63,0)).toBe(false)
  expect(balance(right,.63,0)).toBe(false)
  expect(bearingPatch(roof,panel('low',-1.9,.72,.2,1))).toHaveLength(0)
  expect(bearingPatch(roof,panel('miss',-3.04,1,.2,1))).toHaveLength(0)
})

it('失去一侧接触后即使另一根柱子未过载，梁也会脱落',async()=>{
  const w=await createFieldWorld({props:[],obstacles:[],outdoors:{radius:6,members:[
    panel('left',-1.5,1,.24,1),panel('right',1.5,1,.24,1),
    {...panel('roof',.35,2.25,2.49,.25),kind:'roof'}
  ]}})
  try{
    const member=(i:number)=>w.frame.outdoors!.members[i]
    w.step()
    expect(member(0).loadN).toBeLessThan(member(1).loadN)
    expect(member(2).detached).toBe(false)
    const origin=vec3(-1.5,1,2.5),aim=vec3(-1.5,1,0)
    const h=w.openCast({id:1,origin,aim,ground:true,caster:()=>origin})
    h.call('breach',[aim,3900n])
    w.step()
    expect(member(1).detached).toBe(false)
    expect(member(2).detached).toBe(true)
    for(let i=0;i<240;i++)w.step()
    // Its right end is still on top of the standing support. Check both
    // ends, since the centre can remain suspended well above the ground.
    const {rotation:q,half,center}=member(2)
    const rise=2*(q.x*q.y+q.w*q.z)*half.x
    const lower=member(0)
    expect(lower.center.y).toBeCloseTo(lower.half.z,1)
    expect(center.y-rise-half.y).toBeCloseTo(2*lower.half.z,1)
    expect(center.y+rise).toBeGreaterThan(2.25)
    expect(member(1).detached).toBe(false)
    expect(Math.abs(w.frame.energy!.mechanicalErrorJ)).toBeLessThan(8)
  }finally{w.dispose()}
})

it.each([0,.31])('水渠决口后承重板按实测水压失稳，底部净空 %s m',async clearance=>{
  const at=vec3(2,.25,.5)
  const w=await createFieldWorld({props:[],obstacles:[0,1].map(z=>({
    x:1.5,z,halfX:.49,halfZ:.025,height:.6,furnishing:true,
  })),basins:[{center:vec3(.5,0,.5),dx:.2,nx:5,nz:5,rimM:.55,depthM:.48,bankCells:5}],
    outdoors:{radius:6,soil:'loam',members:[
      {key:'screen',kind:'wall',center:at,half:vec3(.47,.25,.03),yaw:Math.PI/2,clearance},
    ]}})
  try{
    const origin=vec3(1.46,1.5,.5),aim=vec3(1.0125,.27,.5)
    const h=w.openCast({id:1,origin,aim,ground:true,caster:()=>origin})
    const foot=()=>w.frame.outdoors!.members[0]
    expect(h.call('load_ratio_at',[at])).toBeCloseTo(1/4.07,5)
    for(let i=0;i<30;i++)w.step()
    expect(foot().lateralN).toBe(0)
    h.call('breach',[aim,4096n])
    let peak=0,stress=0
    for(let i=0;i<180;i++){
      w.step()
      peak=Math.max(peak,foot().lateralN)
      stress=Math.max(stress,foot().loadRatio)
    }
    const a=w.frame.outdoors!,b=w.frame.basins![0]
    expect(b.spilledKg).toBeGreaterThan(100)
    expect(a.waterKg+a.soilKg+a.waterOutKg+b.cells.reduce((s,c)=>s+c.kg,0)).toBeCloseTo(480,5)
    expect(foot().detached).toBe(!clearance)
    if(clearance){
      expect(peak).toBe(0)
      expect(a.runoff.some(r=>r.x>2&&r.depthM>.0001)).toBe(true)
    }else{
      expect(peak).toBeGreaterThan(55)
      expect(stress).toBeGreaterThan(.66)
      expect(foot().center.y).toBeLessThan(.18)
    }
    expect(Math.abs(w.frame.energy!.thermalErrorJ)).toBeLessThan(.005)
  }finally{w.dispose()}
})

it.each(['trunk','wall'] as const)('从侧面刨开一段土，按 %s 剩余底面接触承重',async kind=>{
  const root=kind==='trunk'
  const w=await createFieldWorld({props:[],obstacles:[],outdoors:{radius:7,soil:'loam',members:[
    {key:'foot',kind,center:vec3(.5,1,.5),half:vec3(root?.15:3.25,1,.14),yaw:0},
  ]}})
  try{
    const foot=()=>w.frame.outdoors!.members[0]
    const origin=vec3(.5,1.6,-3.5),aim=vec3(.5,.01,.09)
    const h=w.openCast({id:1,origin,aim,ground:true,caster:()=>origin})
    w.step()
    expect(foot().strength).toBe(1)
    const args=[aim,vec3(1,0,0),1500n]
    h.quoteMatter!('furrow',args)
    w.step()
    expect(foot().detached).toBe(false)
    h.call('furrow',args)
    w.step()
    expect(foot().strength).toBeLessThan(.86)
    expect(foot().detached).toBe(root)
    if(!root)expect(foot().strength).toBeGreaterThan(.5)
    for(let i=0;i<50;i++)w.step()
    expect(foot().center.y).toBeCloseTo(root?.78:1,1)
    expect(Math.abs(w.frame.energy!.mechanicalErrorJ)).toBeLessThan(8)
  }finally{w.dispose()}
})
