import * as T from 'three'
import type {OutdoorFrame} from '../contracts/outdoors'
import {batch,commit,stamp} from './shared'
import {createFloodSurface,openWater,silt,smokeStain} from './floodSurface'

// Ink-dark soil beneath the stubble, a translucent sheet and short broken
// glints travelling at the computed flow velocity. Positions follow the
// receiving terrain rather than a second rectangular water plane.
export function createRunoff(scene:T.Scene){
  const water=createFloodSurface(scene)
  let last=0
  const phase=new Map<number,number>()
  const g=new T.PlaneGeometry(2,2,4,4)
  const wet=batch(scene,g,new T.ShaderMaterial({
    transparent:true,depthWrite:false,side:T.DoubleSide,
    vertexShader:/* glsl */`
      varying vec2 p,world;
      varying vec3 flow;
      varying float depth,shift,load,stain;
      void main(){
        p=position.xy;
        vec3 center=instanceMatrix[3].xyz;
        vec2 slope=vec2(instanceMatrix[0].x,instanceMatrix[1].y);
        depth=instanceMatrix[2].z;
        vec3 at=center+vec3(p.x*.69,dot(slope,p)*.69,-p.y*.69);
        world=at.xz;
        shift=instanceMatrix[0].y;
        load=instanceMatrix[0].z;
        stain=instanceMatrix[1].z;
        flow=instanceColor;
        gl_Position=projectionMatrix*viewMatrix*vec4(at,1.);
      }`,
    fragmentShader:/* glsl */`
      varying vec2 p,world;
      varying vec3 flow;
      varying float depth,shift,load,stain;
      float ash(vec2 p){
        vec3 q=fract(p.xyx*vec3(.1061,.1099,.1591));
        q+=dot(q,q.yzx+23.41);
        return fract((q.x+q.y)*q.z);
      }
      float coal(vec2 p){
        vec2 u=fract(p),i=floor(p);
        u=u*u*(3.-2.*u);
        return mix(mix(ash(i),ash(i+vec2(1.,0.)),u.x),
          mix(ash(i+vec2(0.,1.)),ash(i+1.),u.x),u.y);
      }
      void main(){
        float ripples=.07*sin(world.x*18.+sin(world.y*21.))+.045*sin(world.y*34.-world.x*13.);
        float edge=mix(max(abs(p.x),abs(p.y)),length(p),.58)+ripples;
        float alpha=1.-smoothstep(.54,1.03,edge);
        vec3 color;
        if(depth<0.){
          color=mix(vec3(.085,.037,.018),vec3(.021,.013,.024),flow.b);
          alpha*=.92*flow.b;
          // Live power illuminates an irregular bed of embers among
          // the stalks. Spent fuel leaves its own cool, dark imprint.
          if(flow.x>0.){
            vec2 bed=mat2(.87,-.49,.49,.87)*world;
            float soot=coal(3.9*bed);
            float grit=coal(bed*vec2(12.,20.)+soot);
            float flicker=.84+.16*sin(7.*flow.y+world.x*3.7+world.y*5.4+grit*4.);
            float hot=(1.-smoothstep(.16,.98,edge-.33*(soot-.5)))*flow.x*flicker;
            float spark=smoothstep(.69,.89,grit+.17*(soot-.5));
            color+=vec3(1.23,.18,.012)*hot*(.11+.39*soot+.8*spark);
            color+=vec3(.64,.29,.047)*hot*spark;
            alpha=max(alpha,hot*(.74+.26*spark));
          }
        }else{
          float v=length(flow.xy);
          vec2 dir=v>.0001?flow.xy/v:vec2(1.,0.);
          vec2 local=vec2(p.x,-p.y)*.69;
          float u=dot(local,dir)-shift,across=dot(local,vec2(-dir.y,dir.x));
          float line=sin(43.*across+sin(u*9.+across*19.)*1.17);
          float shine=smoothstep(.77,.984,line)*smoothstep(.18,.96,cos(14.*u+sin(27.*across)));
          float foam=smoothstep(.38,.87,edge)*smoothstep(.62,.98,sin(37.*across+11.*u));
          float wet=smoothstep(.00002,.004,depth);
          vec3 clear=mix(vec3(.048,.31,.35),vec3(.16,.55,.61),clamp(.45+ripples*2.,0.,1.));
          vec3 film=mix(clear,vec3(.308,.148,.057)*(.97+ripples),load);
          color=mix(vec3(.049,.046,.038),mix(film,vec3(.53,.79,1.),.09),wet);
          color=mix(color,vec3(.018,.025,.026),stain*(.53+.35*coal(world*4.)));
          color+=vec3(.74,.95,1.)*wet*(.08+.65*min(1.,v*.94))*(shine+.55*foam);
          alpha*=mix(.48*flow.b+.4*stain,.6+.15*load,wet);
        }
        gl_FragColor=vec4(color,alpha);
        #include <colorspace_fragment>
      }`,
  }),8192,4)
  wet.name='Runoff and scorched soil'
  const levels=new Map<number,number>()
  const at=new T.Vector3(),color=new T.Color()
  const idx=(x:number,z:number)=>Math.floor(x)+128*Math.floor(z)
  function update(f:OutdoorFrame,t:number){
    // Integrate speed, so a change of current after a long quiet spell
    // cannot teleport a reflection backwards by t times delta-v.
    const dt=Math.max(0,Math.min(.2,t-last))
    if(t<last)phase.clear()
    last=t
    water.update(f.runoff,t)
    wet.count=0
    levels.clear()
    for(const c of f.cover)levels.set(idx(c.center.x,c.center.z),c.center.y-c.half.y)
    for(const c of f.runoff)levels.set(idx(c.x,c.z),c.ground)
    const layer=(x:number,y:number,z:number,d:number,vx:number,vz:number,s:number,load=0,stain=0)=>{
      if(wet.count>=8192)return
      const i=idx(x,z)
      const slope=(offset:number)=>.5*((levels.get(i+offset)??y)-(levels.get(i-offset)??y))
      at.set(x,y+(d<0?.031:.012+d),z)
      stamp(wet,at,color.setRGB(vx,vz,s),slope(1),slope(-128),d)
      if(stain)wet.instanceMatrix.array[16*(wet.count-1)+6]=stain
      if(d>0){
        const offset=((phase.get(i)??Math.sin(i)) + dt*Math.min(1.7,Math.hypot(vx,vz)))%(2*Math.PI)
        phase.set(i,offset)
        const base=16*(wet.count-1)
        wet.instanceMatrix.array[base+1]=offset
        wet.instanceMatrix.array[base+2]=load
      }
    }
    for(const p of f.cover)if(p.fuelFraction<.998||p.watts)
      layer(p.center.x,p.center.y-p.half.y,p.center.z,-1,Math.min(1,Math.sqrt(p.watts/350000)),t,Math.sqrt(1-p.fuelFraction))
    for(const c of f.runoff)if(c.depthM<openWater&&!water.fringe.has(c))layer(c.x,c.ground,c.z,c.depthM,c.vx,c.vz,Math.min(1,.21+1.8*c.soilKg+80*c.depthM),silt(c),smokeStain(c))
    commit(wet)
  }
  const reset=()=>{water.reset();wet.visible=false;wet.count=0;last=0;phase.clear()}
  return {update,reset,dispose(){
    water.dispose()
    wet.removeFromParent()
    wet.material.dispose()
    wet.dispose()
    g.dispose()
  }}
}
