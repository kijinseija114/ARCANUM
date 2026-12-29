import * as T from 'three'
import type {Color,Vec3} from '../contracts'
import {batch,commit,reducedMotion,stamp} from '../rendering/shared'
import type {Focus} from './hand'
import {artTint} from './touchSpells'

// Screen-sized marks anchored to the simulation. The outer brackets seat
// at the end of the dwell, independently of the inner power ring.
const markerVertex=/* glsl */`
  varying vec2 q; varying vec3 tint; varying vec2 state;
  uniform vec2 px;
  void main(){
    vec4 clip=projectionMatrix*viewMatrix*vec4(instanceMatrix[3].xyz,1.);
    clip.xy+=position.xy*px*instanceMatrix[0].x*clip.w;
    gl_Position=clip; q=position.xy; tint=instanceColor;
    state=vec2(instanceMatrix[1].y,instanceMatrix[2].z);
  }
`
const markerFragment=/* glsl */`
  varying vec2 q; varying vec3 tint; varying vec2 state;
  void main(){
    float r=length(q),v=state.x,a=atan(q.x,q.y);
    float width=clamp(fwidth(r),.012,.21);
    vec3 c=tint;
    float alpha=0.;
    if(state.y<.5) {
      float d=abs(q.x)+abs(q.y);
      alpha=1.-smoothstep(.48,.94,d);
      c=mix(mix(c,vec3(1.),.68*(1.-smoothstep(0.,.33,d))),vec3(.012,.024,.075),smoothstep(.28,.54,d));
    }else if(state.y<1.5){
      float diamond=abs(abs(q.x)+abs(q.y)-.52);
      alpha=(1.-smoothstep(.08,.23,diamond))*.75;
    }else if(state.y>6.5){
      // A failed release splits outwards. Leave the live cursor free.
      vec2 p=abs(q);
      float d=abs(r-.48-v*.4);
      float cuts=smoothstep(.04,.16,abs(p.x-p.y));
      float ink=(1.-smoothstep(.018,.08,d))*cuts;
      float slash=(1.-smoothstep(.025,.108,abs(p.x-p.y)))*(1.-smoothstep(.22,.36,r));
      c=mix(vec3(.056,.018,.045),vec3(1.,.65,.43),max(slash,ink));
      alpha=max(slash,exp(-d*17.)*cuts)*(1.-smoothstep(.46,1.,v));
    }else if(state.y>4.5){
      vec2 p=abs(q);
      float locked=step(5.5,state.y);
      float seated=mix(v,1.,locked);
      float radius=.84-.18*seated;
      float d=abs(r-radius);
      float gap=(1.-seated)*.24;
      float crosscut=smoothstep(gap,gap+.046,min(p.x,p.y)+.06*locked);
      float shell=(1.-smoothstep(.014,.014+width,d))*crosscut;
      float tooth=abs(max(p.x,p.y)-radius)+min(p.x,p.y)*1.6;
      float key=1.-smoothstep(.076,.131,tooth);
      float phase=fract(a/6.2831853+1.);
      float fill=locked*step(.001,v)*step(phase,v);
      float power=(1.-smoothstep(.035,.035+width,abs(r-.49)))*fill;
      float gem=1.-smoothstep(.042,.103,p.x+p.y);
      float ink=max(max(shell,key),max(power,gem));
      float shade=max(exp(-d*13.)*.86,exp(-r*8.));
      vec3 core=mix(tint,vec3(1.,.99,.91),.37*shell+.87*key+gem);
      c=mix(vec3(.02,.016,.044),core,ink);
      alpha=max(shade,ink);
      if(locked>.5 && v>.995){
        float glint=1.-smoothstep(.013,.095,abs(r-.81)+min(p.x,p.y)*.53);
        c+=vec3(1.,.88,.6)*glint;
        alpha=max(alpha,glint);
      }
    }else if(state.y>3.5){
      vec2 along=vec2(cos(v),sin(v));
      float across=abs(dot(q,vec2(-along.y,along.x)));
      float edge=abs(dot(q,along)+1.28*across-.32);
      float tip=1.-smoothstep(.10,.29,edge);
      alpha=(.57+.43*tip)*(1.-smoothstep(.47,.69,across))*(1.-smoothstep(.24,.47,edge));
      c=mix(vec3(.08,.05,.11),mix(c,vec3(1.),.57),tip);
    }else if(state.y>2.5){
      float slash=abs(abs(q.x)-abs(q.y));
      alpha=(1.-smoothstep(.03,.16,slash))*(1.-smoothstep(.26,.45,r));
      alpha=max(alpha,(1.-smoothstep(.016,.10,abs(r-.65)))*.54);
      c=mix(vec3(.055,.026,.06),vec3(1.,.77,.59),smoothstep(.22,.92,alpha));
    }else{
      vec2 p=abs(q);
      float phase=fract(a/6.2831853+1.);
      float charge=step(phase,v)*step(0.001,v);
      float halo=abs(r-.63);
      float cut=smoothstep(.035,.13,min(p.x,p.y));
      float ring=(1.-smoothstep(.015,.015+width,halo))*cut;
      float ticks=(1.-smoothstep(.012,.065,abs(max(p.x,p.y)-.69)+min(p.x,p.y)*.64));
      float inner=(1.-smoothstep(.02,.02+width,abs(r-.48)))*charge;
      float gem=1.-smoothstep(.045,.105,p.x+p.y);
      float weight=max(ring,max(inner,max(ticks,gem)));
      float border=max(exp(-halo*11.)*.83,exp(-r*7.));
      c=mix(vec3(.025,.023,.067),mix(c,vec3(1.,.98,.89),.52*ring+ticks+gem),weight);
      alpha=max(weight,border);
    }
    gl_FragColor=vec4(c,alpha);
    #include <colorspace_fragment>
  }
`

const samples=40
const up=new T.Vector3(0,1,0)
export function createWandView(scene:T.Scene) {
  const px={value:new T.Vector2()}
  const mark=batch(scene,new T.PlaneGeometry(2,2),new T.ShaderMaterial({
    vertexShader:markerVertex,fragmentShader:markerFragment,uniforms:{px},transparent:true,depthTest:false,depthWrite:false,
  }),84,119)
  mark.name='杖尖 · 落点'
  const ribbon=new T.BufferGeometry()
  const vertex=new T.BufferAttribute(new Float32Array((samples+1)*2*3),3).setUsage(T.DynamicDrawUsage)
  const index:number[]=[],uv:number[]=[]
  for(let i=0;i<=samples;i++) {
    const j=i*2
    uv.push(i/samples,-1,i/samples,1)
    if(i<samples) index.push(j,j+1,j+3,j,j+3,j+2)
  }
  ribbon.setIndex(index)
  ribbon.setAttribute('position',vertex)
  ribbon.setAttribute('uv',new T.Float32BufferAttribute(uv,2))
  const tint=new T.Color()
  const hot=new T.Color(0xff8d43),frost=new T.Color(0x72d7ff),ink=new T.Color()
  const start=new T.Vector3(),end=new T.Vector3()
  const uniforms={tint:{value:tint},time:{value:0},gain:{value:0},travel:{value:0}}
  const beam=new T.Mesh(ribbon,new T.ShaderMaterial({
    uniforms,transparent:true,blending:T.AdditiveBlending,depthWrite:false,side:T.DoubleSide,forceSinglePass:true,
    vertexShader:`varying vec2 p;void main(){p=uv;gl_Position=projectionMatrix*viewMatrix*vec4(position,1.);}`,
    fragmentShader:`varying vec2 p;uniform float time,gain,travel;uniform vec3 tint;
    void main(){
      float line=abs(p.y);
      float crest=exp(-abs(p.x-travel)*10.);
      float curl=abs(p.y-.54*sin(16.*p.x-time*3.3)*sin(p.x*3.14159));
      float core=exp(-line*9.);
      float a=(core+.36*exp(-3.*line)+.53*exp(-curl*14.))*(.54+.93*crest);
      gl_FragColor=vec4(mix(tint,vec3(1.),.55*core),a*gain);
      #include <colorspace_fragment>
    }`,
  }))
  beam.frustumCulled=false
  beam.renderOrder=15
  beam.name='杖尖 · 引线'
  beam.visible=mark.visible=false
  scene.add(beam)
  const point=new T.Vector3(),side=new T.Vector3(),ray=new T.Vector3(),view=new T.Vector3()
  const flash={time:-1,start:new T.Vector3(),end:new T.Vector3(),tint:new T.Color()}
  function release(start:Vec3,end:Vec3,color:Color,time:number) {
    flash.time=time
    flash.start.copy(start)
    flash.end.copy(end)
    flash.tint.setRGB(color.r,color.g,color.b,T.SRGBColorSpace)
  }
  function line(a:T.Vector3,b:Vec3|T.Vector3,camera:T.Camera,time:number,width:number) {
    ray.subVectors(b,a)
    view.subVectors(camera.position,a)
    side.crossVectors(view,ray).normalize()
    for(let i=0;i<=samples;i++) {
      const t=i/samples,k=Math.sin(t*Math.PI)
      point.copy(a).addScaledVector(ray,t).addScaledVector(up,k*(.065+.018*Math.sin(t*12-time*4)))
      const w=width*(.35+.65*k)
      vertex.setXYZ(2*i,point.x-side.x*w,point.y-side.y*w,point.z-side.z*w)
      vertex.setXYZ(2*i+1,point.x+side.x*w,point.y+side.y*w,point.z+side.z*w)
    }
    vertex.needsUpdate=true
    beam.visible=true
  }
  function update(f:Focus|undefined,tip:T.Vector3,camera:T.Camera,time:number,width:number,height:number) {
    mark.count=0
    beam.visible=false
    const still=!!reducedMotion?.matches,age=time-flash.time
    px.value.set(2/width,2/height)
    uniforms.time.value=still?0:time
    if(f?.point) {
      tint.set(f.spellTint??artTint[f.art])
      const locked=f.settle===1
      const size=f.finger?49:f.charging?29:17
      const kind=!f.charging?2:locked?6:5
      stamp(mark,f.point,tint,size,locked?f.strength:still?0:f.settle??0,f.blocked && !f.end?3:kind)
      if(f.blocked && f.end) stamp(mark,f.end,tint,f.finger?38:22,0,3)
      if(locked && !f.blocked) {
        // A phone can project several columns into the space of one
        // desktop mark. Leave water visible between the projected cells.
        let dot=6
        if(f.path.length>1) {
          start.copy(f.path[0]).project(camera)
          for(let i=1;i<f.path.length;i++) {
            end.copy(f.path[i]).project(camera)
            const gap=Math.hypot((start.x-end.x)*width,(start.y-end.y)*height)*.5
            dot=Math.min(dot,Math.max(2.45,gap*.46))
          }
        }
        for(const p of f.path) stamp(mark,p,tint,dot,0,0)
        if(f.flight) {
          f.flight.points.forEach((p,i)=>stamp(mark,p,tint,3.8-i*.12,0,0))
          if(f.flight.impact)stamp(mark,f.flight.impact,tint,14,0,1)
        }
        if(f.end) {
          const from=f.heatFlow===-1?f.end:f.point,to=from===f.point?f.end:f.point
          start.copy(from).project(camera)
          end.copy(to).project(camera)
          const dx=(end.x-start.x)*width*.5,dy=(end.y-start.y)*height*.5
          const length=Math.hypot(dx,dy)
          const count=Math.min(22,Math.ceil(length/7))
          const travel=still?.5:.18+.64*((time*1.12)%1)
          for(let i=1;i<count;i++) {
            const t=i/count
            const color=f.heatFlow?ink.lerpColors(hot,frost,t):tint
            const crest=still?0:Math.max(0,1-Math.abs(t-travel)*6)
            stamp(mark,point.lerpVectors(from,to,t),color,2.7+crest*2.9,0,0)
          }
          if(length>47) stamp(mark,point.lerpVectors(from,to,.5),f.heatFlow?hot:tint,10,Math.atan2(dy,dx),4)
          stamp(mark,f.end,f.heatFlow?(f.heatFlow===1?frost:hot):tint,15,0,1)
        }
        uniforms.gain.value=.39+f.strength*.6
        uniforms.travel.value=still?1:(time*1.65)%1
        line(tip,f.point,camera,uniforms.time.value,.034+f.strength*.044)
      }
    }
    if(f?.deflected) stamp(mark,f.deflected,tint,32,.32,7)
    if(f?.rejected) stamp(mark,f.rejected.point,tint,36,still?.25:f.rejected.age,7)
    if(age>=0 && age<.32 && !still && !f?.charging) {
      tint.copy(flash.tint)
      uniforms.gain.value=(1-age/.32)**2*1.55
      uniforms.travel.value=Math.min(1,age/.085)
      line(flash.start,flash.end,camera,time,.12)
    }
    commit(mark)
  }
  return {release,update,reset(){flash.time=-1;beam.visible=mark.visible=false},dispose(){
    for(const m of [mark,beam]) {m.removeFromParent();m.material.dispose();m.geometry.dispose()}
    mark.dispose()
  }}
}
