import * as T from 'three'
import {coverKey,soilOffset,windExposure,type EarthFrame,type OutdoorFrame,type OutdoorSpec} from '../../contracts/outdoors'
import type {WorldFrame} from '../../contracts/world'

interface Span {start:number;end:number;key:string}
interface State {dark:number;glow:number;wet:number;x:number;z:number;stamp:string|number;windX?:number;windZ?:number;line?:number}
interface GrainWind {material:T.MeshBasicMaterial;travel:{value:T.Vector2}}
interface Group {spans:Span[];state?:State;nodes?:number[];grade?:number}
const white=new T.Vector3(1,1,1)
const up=new T.Vector3(0,1,0)

// The same outdoor frame may drive several house batches, canopy meshes
// and a neighbouring bank. Resolve each column once per physics frame.
function surfaceLoads(field:OutdoorFrame){
  const breeze=new Map<string,{x:number;z:number}>()
  const runoff=new Map<string,{x:number;z:number;wet:number;line:number}>()
  for(const c of field.air){
    const x=c.gustX,z=c.gustZ
    if(x*x+z*z>.05)breeze.set(coverKey(c.x,c.z),{x,z})
  }
  for(const r of field.runoff){
    // Horizontal drag per metre of wet stem front, limited by flexure.
    // Water in pores darkens the roots but cannot push a single stem.
    const speed=Math.hypot(r.vx,r.vz)
    const drag=500*r.depthM*speed*speed
    const bend=speed?.33*drag/((drag+.38)*speed):0
    runoff.set(coverKey(r.x,r.z),{x:r.vx*bend,z:r.vz*bend,
      line:r.ground+r.depthM+Math.min(.14,.085*Math.sqrt(drag/85)),
      wet:Math.min(1,Math.sqrt(90*r.depthM)+Math.min(.34,.31*r.soilKg))})
  }
  return {breeze,runoff}
}
const samples=new WeakMap<OutdoorFrame,ReturnType<typeof surfaceLoads>>()
function sample(field:OutdoorFrame){
  let loads=samples.get(field)
  if(!loads)samples.set(field,loads=surfaceLoads(field))
  return loads
}

// A stalk or furrow can straddle two interpolation triangles. Include
// the nodes under its rest vertices and its root, even those in the next
// square. Compare the two displayed beds directly, since several erosion
// steps may have finished between draws.
function groundMoved(group:Group,xyz:ArrayLike<number>,root:{x:number;z:number},r:number,
  prior?:EarthFrame,next?:EarthFrame){
  if(prior===next)return false
  const n=r*2
  if(!group.nodes){
    const nodes=new Set<number>()
    const include=(x:number,z:number)=>{
      const i=Math.floor(x+r-.5),j=Math.floor(z+r-.5)
      if(i<0||j<0||i>=n-1||j>=n-1)return
      const k=i+j*n
      nodes.add(k);nodes.add(k+1);nodes.add(k+n);nodes.add(k+n+1)
    }
    include(root.x,root.z)
    for(const span of group.spans)for(let i=span.start*3;i<span.end*3;i+=3)
      include(xyz[i],xyz[i+2])
    group.nodes=[...nodes]
  }
  return group.nodes.some(i=>(prior?.heights[i]??0)!==(next?.heights[i]??0))
}

// A ripple rides on the *air* component of each stem's mean bend. The
// displacement of the weather front is integrated by Breeze, so a change
// in wind speed doesn't teleport the bright band to a different row.
// Only the uniform changes while the wind and the crop stay steady.
function fieldWaves(g:T.BufferGeometry,{material,travel}:GrainWind){
  const bend=new T.BufferAttribute(new Float32Array(g.getAttribute('position').count*2),2)
  g.setAttribute('airBend',bend.setUsage(T.DynamicDrawUsage))
  material.customProgramCacheKey=()=>'district-wind-1'
  material.onBeforeCompile=shader=>{
    shader.uniforms.windTravel=travel
    shader.vertexShader=/* glsl */`
      attribute vec2 airBend;
      uniform vec2 windTravel;
    `+shader.vertexShader.replace('#include <begin_vertex>',/* glsl */`
      #include <begin_vertex>
      if (dot(airBend,airBend)>0.000001) {
        vec2 r=position.xz-windTravel;
        float crest=.20*sin(dot(r,vec2(1.28,.63))+.53*sin(r.y))+
                    .13*sin(dot(r,vec2(-.68,1.64)))+
                    .055*sin(dot(r,vec2(2.37,-1.92)));
        transformed.xz+=airBend*crest;
        #ifdef USE_COLOR
          vColor.rgb*=1.+crest*min(.29,1.51*length(airBend));
        #endif
      }
    `)
  }
  return bend
}

// Keep the authored grain, branches, timberwork and tiling. Their original
// vertices are the rest pose. Never accumulate a new bend on last frame's
// geometry. Stopped members and undisturbed rows require no buffer writes.
export function bindLivingMesh(g:T.BufferGeometry,spec?:OutdoorSpec,wind?:GrainWind){
  const spans=g.userData.spans as Span[]|undefined
  if(!spans||!spec)return
  const groups=new Map<string,Group>()
  for(const span of spans){
    let group=groups.get(span.key)
    if(!group){group={spans:[]};groups.set(span.key,group)}
    const old=group.spans.at(-1)
    if(old&&old.end===span.start)old.end=span.end
    else group.spans.push({...span})
  }
  const pa=g.getAttribute('position') as T.BufferAttribute
  const ca=g.getAttribute('color') as T.BufferAttribute
  pa.setUsage(T.DynamicDrawUsage)
  ca.setUsage(T.DynamicDrawUsage)
  const xyz=pa.array.slice(),rgb=ca.array.slice()
  const normals=g.getAttribute('normal'),rest=normals?.array.slice()
  const cards=g.getAttribute('offset'),size=cards?.array.slice()
  const normalMatrix=new T.Matrix3()
  const indices:number[]=[]
  const home=new Map(spec.members?.map((m,i)=>{
    if(!groups.has(m.key))return
    indices.push(i)
    return [m.key,{spec:m,inverse:new T.Matrix4().compose(new T.Vector3().copy(m.center),
      new T.Quaternion().setFromAxisAngle(up,m.yaw),white).invert()}] as const
  }).filter(m=>m!==undefined))
  const hasCover=!!spec.beds?.length&&spans.some(s=>s.key.startsWith('@')),hasLeaves=indices.some(i=>spec.members![i].kind==='crown')
  const ripple=hasCover&&wind?fieldWaves(g,wind):undefined
  const transform=new T.Matrix4(),t=new T.Vector3(),q=new T.Quaternion(),scale=new T.Vector3()
  let priorBed:EarthFrame|undefined
  let previous:WorldFrame|undefined,active=false
  return function update(time:number,frame?:WorldFrame){
    if(frame===previous)return
    previous=frame
    if(!frame?.outdoors){
      if(active){
        pa.array.set(xyz)
        ca.array.set(rgb)
        if(ripple){ripple.array.fill(0);ripple.needsUpdate=true}
        if(normals&&rest){normals.array.set(rest);normals.needsUpdate=true}
        if(cards&&size){cards.array.set(size);cards.needsUpdate=true}
        pa.needsUpdate=ca.needsUpdate=true
        for(const group of groups.values())group.state=undefined
        priorBed=undefined
        active=false
      }
      return
    }
    const field=frame.outdoors
    const earth=field.earth?.movedKg?field.earth:undefined
    // Quantise a steady weather front once. Only cells inside a moving
    // gust need time-dependent writes to the large foliage buffers.
    const wx=Math.round((frame.wind?.x??0)*12)/12,wz=Math.round((frame.wind?.z??0)*12)/12
    if(!active&&!earth&&!field.runoff.length&&!(hasCover||hasLeaves?field.air.length||wx||wz:0)&&
      !indices.some(i=>{const p=field.members[i];return p&&(p.strength<.999||p.detached||p.loadRatio>.68||p.temperatureC>190)})&&
      !(hasCover&&field.cover.some(p=>p.temperatureC>75||p.fuelFraction<1)))return
    active=true
    const {breeze,runoff}=sample(field)
    let moved=false,painted=false,rippleDirty=false
    function edit(key:string,state:State,base:number,member:boolean,hidden=false,exposed=1,ridge=false,spanM=0){
      const group=groups.get(key)
      if(!group)return
      const prior=group.state
      const {dark,wet,glow,x,z,stamp,windX=0,windZ=0}=state
      if(!prior&&!dark&&!glow&&!wet&&!x&&!z&&!stamp&&!windX&&!windZ)return
      const stir=ripple&&!member&&!ridge&&(windX!==(prior?.windX??0)||windZ!==(prior?.windZ??0))
      const bend=!prior||prior.x!==x||prior.z!==z||prior.stamp!==stamp||
        !!stir||(!member&&(prior.dark!==dark||prior.wet!==wet))
      const paint=!prior||prior.dark!==dark||prior.wet!==wet||prior.glow!==glow||
        prior.line!==state.line||!!(member&&wet&&bend)
      if(!bend&&!paint)return
      group.state=state
      const d=dark**.68
      const dry=1-d*.967
      const ember=glow*(.27+.73*d)
      if(member&&bend&&normals)normalMatrix.getNormalMatrix(transform)
      for(const span of group.spans)for(let i=span.start*3;i<span.end*3;i+=3){
        if(bend){
          if(member){
            if(hidden)t.set(0,-35,0)
            else t.fromArray(xyz,i).applyMatrix4(transform)
            // A visual cue for a compression member near its bearing limit.
            // The rigid collision hull stays put until the joint yields.
            const u=spanM?(t.y-base)/spanM:0
            if(spanM){
              const a=Math.max(0,Math.min(1,u))
              const bow=a*(3.6-2.6*a)
              t.x+=bow*x
              t.z+=bow*z
            }
            pa.array[i]=t.x;pa.array[i+1]=t.y;pa.array[i+2]=t.z
            if(normals&&rest){
              t.fromArray(rest,i).applyNormalMatrix(normalMatrix)
              if(spanM&&u>=0&&u<=1){
                t.y-=(3.6-5.2*u)*(x*t.x+z*t.z)/spanM
                t.normalize()
              }
              normals.array[i]=t.x;normals.array[i+1]=t.y;normals.array[i+2]=t.z
            }
          }else{
            const h=ridge?0:Math.max(0,xyz[i+1]-base-.035)
            const dy=soilOffset(earth,xyz[i],xyz[i+2])
            pa.array[i]=xyz[i]+x*h*h
            const lean=Math.min(.68,.16*(Math.abs(x)+Math.abs(z))+.092*wet)
            pa.array[i+1]=xyz[i+1]+dy-h*(1-exposed*(1-.927*d)*(1-lean))
            pa.array[i+2]=xyz[i+2]+z*h*h
            if(stir)ripple.setXY(i/3,windX*h*h,windZ*h*h)
            if(cards&&size){
              cards.array[i]=size[i]*(1-.64*d)
              cards.array[i+1]=size[i+1]*(1-.93*d)
            }
          }
        }
        if(paint){
          const soak=state.line===undefined?wet:wet*Math.max(0,Math.min(1,(state.line+.16-pa.array[i+1])*6))
          const value=(1-.47*soak)*dry
          const sheen=member||ridge?0:wet*(1-d)
          ca.array[i]=rgb[i]*value*(1-.31*sheen)+.023*d+ember*.69
          ca.array[i+1]=rgb[i+1]*value*(1-.59*d)+.013*d+ember*.082
          ca.array[i+2]=rgb[i+2]*value*(1-.32*d)+.019*d+ember*.009+.043*sheen
        }
      }
      rippleDirty||=!!stir
      moved||=bend
      painted||=paint
    }
    transform.identity()
    if(hasCover)for(const f of field.cover){
      const row=groups.get(f.key)
      const furrow=f.kind==='wheat'?groups.get('furrow'+f.key):undefined
      const group=row??furrow
      if(!group)continue
      const v=breeze.get(f.key)
      const ratio=windExposure(field,f.center.x,f.center.z,f.half.y)
      const u=wx*ratio+(v?.x??0),w=wz*ratio+(v?.z??0)
      const k=(.132+(v?.026*Math.sin(5*time+f.center.x*1.78-f.center.z*1.5):0))*
        f.fuelFraction*f.exposed/(1+.245*Math.hypot(u,w))
      const flow=runoff.get(f.key)
      const flex=f.fuelFraction*f.exposed*(f.kind==='grass'?2.35:f.kind==='brush'?.58:1)
      const x=Math.round((u*k+(flow?.x??0)*flex)*70)/70
      const z=Math.round((w*k+(flow?.z??0)*flex)*70)/70
      const dark=Math.round((1-f.fuelFraction)*40)/40
      const glow=Math.round(Math.max(0,Math.min(1,(f.temperatureC-235)/410))*16)/16
      const wet=Math.round((flow?.wet??0)*14)/14
      const base=f.center.y-f.half.y-soilOffset(earth,f.center.x,f.center.z)
      if(groundMoved(group,xyz,f.center,field.radius,priorBed,earth)||
        row&&furrow&&groundMoved(furrow,xyz,f.center,field.radius,priorBed,earth))
        group.grade=(group.grade??0)+1
      const stamp=group.grade??0
      const turned=1-f.exposed
      // Strong local gusts already have their own bend and direction.
      // Never make an opposing gust or a current animate as a tailwind.
      const along=wx*u+wz*w
      const weather=ripple&&along>0?k*Math.min(ratio,along/(wx*wx+wz*wz))/(1+(v?Math.hypot(v.x,v.z):0)):0
      const windX=Math.round(wx*weather*70)/70,windZ=Math.round(wz*weather*70)/70
      edit(f.key,{dark:Math.max(dark,turned*.76),glow,wet,x,z,stamp,windX,windZ},base,false,false,f.exposed)
      if(f.kind==='wheat')edit('furrow'+f.key,
        {dark:Math.max(dark,turned*.36),wet,glow:glow*.11,x:0,z:0,stamp},0,false,false,1,true)
    }
    priorBed=earth
    for(const i of indices){
      const m=field.members[i]
      if(!m)continue
      const start=home.get(m.key)
      if(!start)continue
      const h=start.spec.half
      const dark=Math.min(1,(1-m.fuelFraction)+.14*(1-m.strength))
      const glow=Math.max(0,Math.min(1,(m.temperatureC-190)/470))
      const p=m.center,r=m.rotation
      const leafy=m.kind==='crown'&&!m.detached
      const wind=leafy?breeze.get(coverKey(p.x,p.z)):undefined
      const sway=leafy?(wind?.018+.004*Math.sin(time*4+p.x*.8):.018):0
      const ratio=leafy?windExposure(field,p.x,p.z,p.y):1
      let x=Math.round((wx*ratio+(wind?.x??0))*sway*90)/90,z=Math.round((wz*ratio+(wind?.z??0))*sway*90)/90,spanM=0
      if(!m.detached&&m.loadRatio>.68&&(m.kind==='wall'||m.kind==='post'||m.kind==='trunk'||m.kind==='rail')){
        // Use the actual resultant (including opposing water and wind).
        // Below a noticeable cross-load, buckle along the weak axis.
        const lateral=m.lateralN>.005*m.loadN
        const bend=Math.min(.048,.038*h.y)*Math.min(1,(m.loadRatio-.68)/.32)
        x=Math.round(500*bend*(lateral?m.forceX/m.lateralN:Math.sin(m.yaw)))/500
        z=Math.round(500*bend*(lateral?m.forceZ/m.lateralN:Math.cos(m.yaw)))/500
        spanM=2*h.y
      }
      const stamp=m.broken?'gone':m.detached?[p.x,p.y,p.z,r.x,r.y,r.z,r.w].map(v=>Math.round(v*1000)).join(','):''
      if(m.detached){
        scale.set(m.half.x/h.x,m.half.y/h.y,m.half.z/h.z)
        transform.compose(t.copy(p),q.copy(r),scale).multiply(start.inverse)
      }else if(!spanM&&(x||z)){
        transform.makeShear(0,0,x,z,0,0)
        const base=p.y-h.y
        transform.setPosition(-x*base,0,-z*base)
      }else transform.identity()
      // Water often stops just outside a solid cell. Sample the contact
      // faces as well as the centre. Shade only vertices below the local
      // waterline, even on a falling, rotated member.
      let wet=0,line:number|undefined
      if(runoff.size&&!m.broken){
        const a=m.half,c=Math.abs(Math.cos(m.yaw)),s=Math.abs(Math.sin(m.yaw))
        const dx=c*a.x+s*a.z+.09,dz=c*a.z+s*a.x+.09
        const low=p.y-(m.detached?Math.hypot(a.x,a.y,a.z):a.y)
        for(let u=Math.floor(p.x-dx);u<=p.x+dx;u++)for(let v=Math.floor(p.z-dz);v<=p.z+dz;v++){
          const r=runoff.get(coverKey(u,v))
          if(!r?.wet||r.line+.16<low)continue
          wet=Math.max(wet,Math.round(16*r.wet)/16)
          line=Math.max(line??-Infinity,Math.round(r.line*32)/32)
        }
      }
      edit(m.key,{dark,glow,wet,x,z,stamp,line},p.y-h.y,true,m.broken,1,false,spanM)
    }
    if(moved){
      pa.needsUpdate=true
      if(normals)normals.needsUpdate=true
      if(cards)cards.needsUpdate=true
      if(ripple&&rippleDirty)ripple.needsUpdate=true
    }
    if(painted)ca.needsUpdate=true
  }
}
