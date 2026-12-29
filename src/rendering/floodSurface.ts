import * as T from 'three'
import type {RunoffFrame} from '../contracts/outdoors'

export const openWater=.025
// Use the same concentration on either side of the mesh/film transition.
export function silt(a:RunoffFrame){
  // A submerged crate raises the surface without diluting the mud.
  const kg=1000*(a.depthM-(a.displacedM3??0))
  return kg>0?1-Math.exp(-13*(a.sedimentKg??0)/kg):0
}

// Separate dark, fine smoke deposits from the ochre mineral load. The
// optical path saturates in deep water. A dry stain is an areal stock.
export function smokeStain(a:RunoffFrame){
  if(!a.sootKg)return 0
  const h=Math.max(0,a.depthM-(a.displacedM3??0)),mass=h*1000+a.soilKg
  return -Math.expm1(-a.sootKg*(h>.0001?2.8e6*Math.min(.35,h)/mass:1600))
}

// Corners are NW, SW, SE, NE. Join corners through wet, unobstructed
// faces only. Equal elevations on opposite sides of a levee do not mix.
const ox=[-.5,-.5,.5,.5],oz=[-.5,.5,.5,-.5]
const id=(x:number,z:number)=>Math.floor(x)+128*Math.floor(z)
const level=(c:RunoffFrame)=>c.ground+c.depthM
const adjacent=[-128,1,128,-1]
const connected=(a:RunoffFrame,b:RunoffFrame,d:number)=>
  !((a.blocked??0)&(1<<d))&&!((b.blocked??0)&(1<<((d+2)%4)))&&
  Math.abs(level(a)-level(b))<=.24+.24*Math.min(a.depthM,b.depthM)

function sheet(capacity:number) {
  // One centre and four corners per cell, plus two lower vertices per
  // exposed edge. Flow, load and turbulence travel with the surface.
  const corners=capacity*4,vertices=capacity*13
  const parent=new Int32Array(corners),count=new Uint8Array(corners)
  const side=new Uint8Array(capacity),margin=new Uint8Array(corners)
  const top=new Float64Array(corners),depth=new Float64Array(corners)
  const vx=new Float64Array(corners),vz=new Float64Array(corners)
  const dirt=new Float64Array(corners),drag=new Float64Array(corners),stain=new Float64Array(corners)
  const stress=(a:RunoffFrame)=>Math.min(1,Math.sqrt((a.shearPa??0)/160))
  const geo=new T.BufferGeometry()
  function attr(name:string,width:number){
    const buf=new T.BufferAttribute(new Float32Array(vertices*width),width).setUsage(T.DynamicDrawUsage)
    geo.setAttribute(name,buf)
    return buf
  }
  const p=attr('position',3),flux=attr('current',4),wet=attr('water',4)
  const elements=new T.BufferAttribute(new Uint32Array(36*capacity),1).setUsage(T.DynamicDrawUsage)
  geo.setIndex(elements)
  const lookup=new Map<number,number>()
  const root=(i:number):number=>parent[i]===i?i:parent[i]=root(parent[i])
  const join=(a:number,b:number)=>{parent[root(b)]=root(a)}

  function fill(cells:RunoffFrame[]){
    const n=cells.length
    lookup.clear()
    side.fill(0,0,n)
    for(const q of [top,depth,vx,vz,dirt,drag,stain])q.fill(0,0,n*4)
    count.fill(0,0,n*4)
    margin.fill(0,0,n*4)
    for(let i=0;i<n*4;i++)parent[i]=i
    for(let i=0;i<n;i++)lookup.set(id(cells[i].x,cells[i].z),i)
    for(let i=0;i<n;i++){
      const a=cells[i],k=id(a.x,a.z)
      for(let d=1;d<=2;d++){
        const j=lookup.get(k+(d===1?1:128))
        if(j===undefined||!connected(a,cells[j],d))continue
        if(d===1){
          join(4*i+3,4*j)
          join(4*i+2,4*j+1)
        }else{
          join(4*i+1,4*j)
          join(4*i+2,4*j+3)
        }
        side[i]|=1<<d
        side[j]|=1<<((d+2)%4)
      }
    }
    // Every interpolant agrees on a shared edge. A fast, muddy
    // current must not reveal square patches in the specular film.
    for(let i=0;i<n;i++){
      const a=cells[i],q=silt(a),f=stress(a),h=a.depthM,ink=smokeStain(a)
      for(let k=0;k<4;k++){
        const j=root(4*i+k)
        // Soften a shallow wet/dry front only. Water at a wall, weir
        // or large drop has a definite edge even at the same depth.
        const key=id(a.x,a.z),mask=a.blocked??0
        const d=3-k,e=(d+1)%4
        if((!(mask&(1<<d))&&!lookup.has(key+adjacent[d]))||
          (!(mask&(1<<e))&&!lookup.has(key+adjacent[e])))margin[j]=1
        top[j]+=level(a)
        depth[j]+=h
        vx[j]+=h*a.vx
        vz[j]+=h*a.vz
        dirt[j]+=h*q
        stain[j]+=h*ink
        drag[j]+=f
        count[j]++
      }
    }
    let v=0,o=0
    const triangle=(a:number,b:number,c:number)=>{
      elements.array[o++]=a
      elements.array[o++]=b
      elements.array[o++]=c
    }
    for(let i=0;i<n;i++){
      const a=cells[i],base=v
      const q=silt(a),f=stress(a),ink=smokeStain(a)
      const vertex=(x:number,y:number,z:number,rim:number,j?:number,shore=0)=>{
        p.setXYZ(v,x,y+.006,z)
        if(j===undefined){
          flux.setXYZW(v,a.vx,a.vz,q,f)
          wet.setXYZW(v,a.depthM,rim,shore,ink)
        }else{
          const h=depth[j],m=count[j]
          flux.setXYZW(v,vx[j]/h,vz[j]/h,dirt[j]/h,drag[j]/m)
          wet.setXYZW(v,h/m,rim,margin[j],stain[j]/h)
        }
        return v++
      }
      vertex(a.x,level(a),a.z,0)
      for(let k=0;k<4;k++){
        const j=root(4*i+k)
        vertex(a.x+ox[k],top[j]/count[j],a.z+oz[k],Math.min(1,(4-count[j])*.4),j)
      }
      for(let k=0;k<4;k++){
        const next=(k+1)%4,d=3-k
        const left=base+1+k,right=base+1+next
        triangle(base,left,right)
        if(side[i]&(1<<d))continue
        const j=lookup.get(id(a.x,a.z)+adjacent[d])
        const other=j===undefined?undefined:cells[j]
        if(other&&level(other)>level(a))continue
        const bed=other?Math.max(a.ground,level(other)-.02):a.ground-.045
        const shore=other||((a.blocked??0)&(1<<d))?0:1
        const l=vertex(a.x+ox[k],bed,a.z+oz[k],1,undefined,shore)
        const r=vertex(a.x+ox[next],bed,a.z+oz[next],1,undefined,shore)
        triangle(left,l,right)
        triangle(l,r,right)
      }
    }
    geo.setDrawRange(0,o)
    for(const buf of [p,flux,wet,elements]){
      buf.clearUpdateRanges()
      buf.addUpdateRange(0,buf===elements?o:v*buf.itemSize)
      buf.needsUpdate=true
    }
  }
  return {capacity,geo,fill}
}

export function createFloodSurface(scene:T.Scene) {
  let geometry=sheet(128)
  const time={value:0}
  const material=new T.ShaderMaterial({
    uniforms:{time},transparent:true,forceSinglePass:true,side:T.DoubleSide,
    vertexShader:/* glsl */`
      attribute vec4 current;
      attribute vec4 water;
      varying vec3 at;
      varying vec4 flow;
      varying vec4 wet;
      void main(){
        at=position;
        flow=current;
        wet=water;
        gl_Position=projectionMatrix*viewMatrix*vec4(at,1.);
      }`,
    fragmentShader:/* glsl */`
      uniform float time;
      varying vec3 at;
      varying vec4 flow;
      varying vec4 wet;
      float hash(vec2 p){
        vec3 q=fract(vec3(p.xyx)*vec3(.1031,.103,.0973));
        q+=dot(q,q.yzx+33.33);
        return fract((q.x+q.y)*q.z);
      }
      float noise(vec2 p){
        vec2 k=floor(p),f=fract(p);
        f=f*f*(3.-2.*f);
        return mix(mix(hash(k),hash(k+vec2(1,0)),f.x),mix(hash(k+vec2(0,1)),hash(k+vec2(1)),f.x),f.y);
      }
      vec2 streaks(vec2 p,vec2 dir){
        vec2 r=vec2(p.x*1.7-p.y*1.3,p.x*1.2+p.y*1.67);
        float bend=noise(r*1.67);
        vec2 strand=p*7.4+vec2(.8,-1.)*bend;
        float line=.5*noise(strand)+.25*(noise(strand-dir)+noise(strand+dir));
        return vec2(.64*bend+.36*line,line);
      }
      void main(){
        float depth=wet.x,edge=wet.y;
        float speed=length(flow.xy),stress=flow.w;
        vec2 u=flow.xy*1.19+vec2(.018,.025);
        vec2 dir=flow.xy/max(.46,speed);
        // Two overlapping advected textures prevent a velocity change
        // from teleporting a foam line after a long time at rest.
        float tick=fract(time*.79);
        vec2 a=streaks(at.xz-u*tick,dir),b=streaks(at.xz-u*fract(tick+.5),dir);
        vec2 ripple=mix(a,b,abs(2.*tick-1.));
        vec3 look=normalize(cameraPosition-at);
        float rim=pow(1.-min(1.,abs(look.y)),3.);
        float detail=1.-smoothstep(14.,38.,distance(at,cameraPosition));
        float fleck=smoothstep(.72,.97,ripple.y)*detail;
        float wake=smoothstep(.54,.85,ripple.x+.086*edge+.04*stress);
        float thread=1.-smoothstep(.012,.086,abs(ripple.x-.66));
        float bank=smoothstep(.58,1.,edge)*smoothstep(.22,.93,speed);
        float foam=clamp(stress*(.56*edge+.32)*wake+thread*(.19*stress+.48*bank)+fleck*.22*min(1.,speed),0.,1.);
        float front=wet.z*(1.-smoothstep(.07,.26,depth));
        float shoal=smoothstep(.44,.97,front+.21*(ripple.y-.45)+.057*sin(18.*at.x+13.*at.z));
        vec3 bright=mix(vec3(.071,.46,.45),vec3(.016,.145,.198),smoothstep(.04,1.33,depth));
        float load=smoothstep(.01,.95,flow.z);
        vec3 color=mix(bright,vec3(.338,.162,.065),load);
        color=mix(color,vec3(.032,.039,.043),wet.w*(.4+.45*ripple.y));
        color*=.72+.46*ripple.x;
        color=mix(color,vec3(.53,.79,1.),.083+.29*rim+.1*(ripple.x-.49));
        color=mix(color,vec3(.98,.97,.83),foam*(1.-.31*load));
        color+=fleck*fleck*vec3(.44,.64,.7)*(.27+.65*rim);
        float alpha=clamp(.53+.11*smoothstep(.023,.085,depth)+.2*smoothstep(.035,.36,depth)+.15*flow.z+.18*foam+.16*rim,0.,.98);
        alpha*=smoothstep(.0005,.016,depth)*(1.-.98*shoal);
        if(alpha<.035)discard;
        gl_FragColor=vec4(color,alpha);
        #include <colorspace_fragment>
      }`,
  })
  const mesh=new T.Mesh(geometry.geo,material)
  mesh.name='Floodwater and suspended sediment'
  mesh.visible=mesh.frustumCulled=false
  mesh.renderOrder=3
  scene.add(mesh)
  const cells:RunoffFrame[]=[]
  // Include the wet shore touching deep water. Millimetre films isolated
  // on the far side of a bank keep their own soft-edged rendering.
  const fringe=new Set<RunoffFrame>()
  const core=new Map<number,RunoffFrame>()
  let prior:readonly RunoffFrame[]|undefined
  function reset(){mesh.visible=false;prior=undefined;cells.length=0;core.clear();fringe.clear()}
  return {update(flow:readonly RunoffFrame[],seconds:number){
    time.value=seconds
    if(prior===flow)return
    prior=flow
    cells.length=0
    core.clear()
    fringe.clear()
    for(const a of flow)if(a.depthM>=openWater){
      cells.push(a)
      core.set(id(a.x,a.z),a)
    }
    if(core.size)for(const a of flow)if(a.depthM>=.001&&a.depthM<openWater){
      const key=id(a.x,a.z)
      for(let d=0;d<4;d++){
        const b=core.get(key+adjacent[d])
        if(!b||!connected(a,b,d))continue
        fringe.add(a)
        cells.push(a)
        break
      }
    }
    mesh.visible=!!cells.length
    if(!mesh.visible)return
    if(cells.length>geometry.capacity){
      geometry.geo.dispose()
      geometry=sheet(2**Math.ceil(Math.log2(cells.length)))
      mesh.geometry=geometry.geo
    }
    geometry.fill(cells)
  },fringe,reset,dispose(){
    reset()
    mesh.removeFromParent()
    geometry.geo.dispose()
    material.dispose()
  }}
}
