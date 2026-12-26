import * as T from 'three'
import type {Color,Vec3} from '../contracts'
import {batch,commit,reducedMotion,stamp} from '../rendering/shared'
import type {Focus} from './hand'
import {artTint} from './touchSpells'

// Screen-sized ink at world coordinates. A broken outline invites a tap,
// the inner arc measures charge, a chain of small lozenges previews the
// cells touched by the stroke. These marks never stand in for a hit.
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
      alpha=1.-smoothstep(.3,.9,d);
      c=mix(c,vec3(1.),.8*(1.-smoothstep(0.,.4,d)));
    }else if(state.y<1.5){
      float diamond=abs(abs(q.x)+abs(q.y)-.52);
      alpha=(1.-smoothstep(.08,.23,diamond))*.75;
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
    if(f?.point && f.hit) {
      tint.setHex(Number.parseInt(artTint[f.art].slice(1),16))
      const size=f.charging?26:17
      stamp(mark,f.point,tint,size,f.strength,f.blocked && !f.end?3:2)
      if(f.blocked && f.end) stamp(mark,f.end,tint,22,0,3)
      if(f.charging && !f.blocked) {
        for(const p of f.path) stamp(mark,p,tint,5,0,0)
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
    if(f?.deflected) stamp(mark,f.deflected,tint,25,0,3)
    if(age>=0 && age<.32 && !still) {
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
