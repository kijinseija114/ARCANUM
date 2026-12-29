import * as T from 'three'
import type {HeatExhaust,Vec3,WorldFrame} from '../contracts'
import {batch,commit,reducedMotion,stamp} from '../rendering/shared'
import type {Focus} from './hand'

type Transfer=NonNullable<WorldFrame['heatLinks']>[number]
const lifetime=94

// Two unconnected wisps during a hold. Only a committed heat exchange
// closes the gap, and always in the measured direction. Use a short
// history because several world steps can go by between drawn frames.
export function createHeatThreads(scene:T.Scene,motion:Pick<MediaQueryList,'matches'>|undefined=reducedMotion){
  const mesh=batch(scene,new T.PlaneGeometry(2,2),new T.ShaderMaterial({
    transparent:true,depthWrite:false,blending:T.AdditiveBlending,
    vertexShader:`
      varying vec2 v; varying vec3 light;
      void main(){
        v=position.xy;
        light=instanceColor;
        vec4 p=viewMatrix*vec4(instanceMatrix[3].xyz,1.);
        p.xy+=v*instanceMatrix[0][0];
        gl_Position=projectionMatrix*p;
      }`,
    fragmentShader:`
      varying vec2 v; varying vec3 light;
      void main(){
        float r=dot(v,v);
        float core=exp(-21.*r);
        gl_FragColor=vec4(light*(1.+core*.9),(.44*exp(-4.6*r)+core*.72)*(1.-smoothstep(.7,1.,r)));
        #include <colorspace_fragment>
      }`,
  }),544,13)
  mesh.name='Thermal contact'
  mesh.visible=false
  const strokes:{at:number;link:Transfer}[]=[]
  const plumes:{at:number;gas:HeatExhaust;duration:number}[]=[]
  const hot=new T.Color(1.48,.31,.035),cold=new T.Color(.12,.69,1.13)
  const spark=new T.Color(1.55,1.11,.38),tint=new T.Color(),point=new T.Vector3()
  const surface=new T.Vector3()
  let timber:WorldFrame['bodies']=[]
  let now=-1
  function reset(){
    strokes.length=0
    plumes.length=0
    timber=[]
    now=-1
    mesh.visible=false
  }
  function tick(f:WorldFrame){
    if(f.tick<now)reset()
    if(f.tick===now)return
    now=f.tick
    timber=f.bodies
    while(strokes.length && now-strokes[0].at>=lifetime)strokes.shift()
    for(let i=plumes.length-1;i>=0;i--)
      if(now-plumes[i].at>=plumes[i].duration)plumes.splice(i,1)
    for(const gas of f.heatExhaust??[]){
      if(!(gas.heatJ>0))continue
      if(plumes.length===2)plumes.shift()
      plumes.push({at:now,gas,duration:gas.space?78:45})
    }
    for(const link of f.heatLinks??[]){
      if(!(link.joules>0))continue
      if(strokes.length===8)strokes.shift()
      strokes.push({at:now,link})
    }
  }
  function bead(a:Vec3,b:Pick<Vec3,'x'|'y'|'z'>,t:number,arc:number,size:number){
    point.lerpVectors(a,b,t)
    point.y+=.058+arc*4*t*(1-t)
    stamp(mesh,point,tint,size)
  }
  // Clear the spool on a low bank without drawing through an intervening
  // wall. Short contacts stay close to the objects even at high zoom.
  const arch=(a:Vec3,b:Vec3)=>Math.min(1.06,.26+.32*Math.hypot(a.x-b.x,a.z-b.z))
  // A few glints follow a real, continuous share of the fire, independently
  // of the wand. Never finish a flight after the heat source has gone.
  function radiation(still:boolean){
    let budget=4
    for(const b of timber){
      const link=b.radiantContact
      if(!link || b.burning || link.joules<=20)continue
      const gain=T.MathUtils.smoothstep(link.joules,20,395)
      const {from}=link
      surface.copy(b.position)
      surface.y+=b.halfHeight??b.size
      for(let i=0;i<3;i++){
        const t=still?.18+.31*i:(now/45+i/3+b.handle.id*.43)%1
        for(let j=0;j<4;j++){
          const u=t-j*.024
          if(u<0)break
          tint.lerpColors(spark,hot,.3+j*.23).multiplyScalar((1-j*.24)*gain)
          bead(from,surface,u,.21+.083*i,.09+.039*gain-.014*j)
        }
      }
      tint.copy(hot).multiplyScalar(gain*.54)
      bead(from,surface,1,0,.14+.18*gain)
      if(!--budget)break
    }
  }
  // Heat removed from a solid and compressor work both end up in the gas.
  // Keep the warm front inside the receiving volume, including rotated
  // rooms. Holding shows a faint, reversible shimmer without a burst.
  function plume(gas:HeatExhaust,panels:WorldFrame['panels'],age?:number){
    const {point:p,radius,space}=gas,preview=age===undefined
    const still=motion?.matches
    const pressure=Math.min(1,gas.pressureRisePa/15000)
    const energy=Math.min(1,Math.sqrt(gas.heatJ/600000))
    const time=preview?.28:still?.54:age
    const fade=preview?.48:still?.72:1-T.MathUtils.smoothstep(time,.42,1)
    const phase=still?0:now*.061
    const c=Math.cos(space?.yaw??0),s=Math.sin(space?.yaw??0)
    const base=p.y+radius*.77
    const rise=space?Math.max(.06,space.center.y+space.half.y-base-.09):.55+energy*.94
    function puff(angle:number,width:number,h:number,size:number){
      let x=p.x+Math.cos(angle)*width,z=p.z+Math.sin(angle)*width
      if(space){
        const {center:o,half:b}=space,dx=x-o.x,dz=z-o.z
        const u=T.MathUtils.clamp(c*dx-s*dz,-b.x*.96,b.x*.96)
        const v=T.MathUtils.clamp(c*dz+s*dx,-b.z*.96,b.z*.96)
        x=o.x+c*u+s*v
        z=o.z+c*v-s*u
      }
      point.set(x,base+rise*h,z)
      stamp(mesh,point,tint,size)
    }
    const top=preview?.36+pressure*.64:Math.min(1,.2+time*2.6)
    for(let k=0;k<3;k++)for(let i=0;i<9;i++){
      const u=(i+(still?.5:phase%1))/9
      const h=top*(u+(1-u)*time*time)
      tint.lerpColors(cold,hot,Math.min(1,u*3)).lerp(spark,u*.66)
        .multiplyScalar(fade*(.32+.48*energy)*(1-u*.58))
      puff(2.094*k+u*1.9+phase*.37,radius*(.91-.43*u)+u*u*(.33+pressure*.45),h,
        .092+(.11+energy*.075)*u)
    }
    if(!space || pressure<.04)return
    const span=preview?.46+pressure*.8:.18+Math.min(1,time*1.8)*(1.14+pressure*.93)
    tint.lerpColors(hot,spark,.31).multiplyScalar(fade*(.18+pressure*.39))
    for(let i=0;i<24;i++)puff(i*Math.PI/12,span,top*(.94+.025*Math.sin(i*1.57+phase)),.12+.14*pressure)
    // A reflection makes the hot side visible beyond the flame. Use the
    // panes bordering this air pocket, never a nearby, unrelated house.
    let faces=0
    for(const index of space.windows??[]){
      const w=panels?.[index]
      if(!w || w.part!=='window' || w.hidden || w.open || w.broken)continue
      if(++faces>2)break
      const load=Math.min(1,gas.pressureRisePa/Math.max(1,(w.ratingPa??3200)*w.integrity))
      const dx=w.half.x*Math.cos(w.yaw),dz=-w.half.x*Math.sin(w.yaw)
      const ripple=still?0:Math.sin(phase*3.9)*load*.074
      for(let j=0;j<3;j++)for(let i=0;i<6;i++){
        const u=(i-2.5)*.26
        const y=.56-j*.49+.08*Math.sin(phase+u*3+j)+ripple
        point.set(w.center.x+dx*u,w.center.y+w.half.y*y,w.center.z+dz*u)
        tint.lerpColors(hot,spark,.31+.27*Math.sin(phase+u*2+j))
          .multiplyScalar(fade*pressure*load*(1-j*.24)*(.88-.46*Math.abs(u)))
        stamp(mesh,point,tint,.16+pressure*.09)
      }
    }
  }
  function update(f?:Focus,panels?:WorldFrame['panels']){
    mesh.count=0
    const still=motion?.matches
    const pair=f?.charging && !f.blocked && f.point && f.end && f.heatFlow ?
      {from:f.heatFlow===1?f.point:f.end,to:f.heatFlow===1?f.end:f.point,alpha:1}:undefined
    const preview=pair??f?.resonance
    if(f && preview && preview.alpha>.01){
      const {from:a,to:b,alpha}=preview
      const lift=arch(a,b)
      // Leave the real amber glints visible when this pair is already
      // exchanging heat without the wand.
      const quiet=!f.charging && f.resonance?.receiving
      const stretch=quiet?.13:pair?.437:still?.37:f.charging?.16+Math.min(1,f.strength*2)*.23:.34
      const swell=still?.8:.84+.16*Math.sin(now*.127)
      // A spark leaves the hotter surface and dies at the gap. It cannot
      // arrive on the other side until the simulation actually moves heat.
      const head=(now%63)/43
      if(!f.charging){
        tint.copy(hot).multiplyScalar(alpha*swell)
        bead(a,b,0,0,.21+.055*swell)
        tint.copy(cold).multiplyScalar(alpha*swell*(quiet?.28:1))
        bead(a,b,1,0,.21+.055*swell)
      }
      for(let i=0;i<10;i++){
        const s=i/10,t=.04+stretch*s
        const gain=(1-s*.48)*swell*alpha*(quiet?.25:1)
        const crest=still||quiet?0:Math.max(0,1-Math.abs(head-s)*5)
        tint.lerpColors(hot,spark,crest).multiplyScalar(gain*(1+1.5*crest))
        bead(a,b,t,lift,.178-.079*s+.073*crest)
        tint.copy(cold).multiplyScalar(gain*.83)
        bead(a,b,1-t,lift,.137-.059*s)
      }
    }
    for(const {link:{from,to,joules},at} of strokes){
      const t=(now-at)/lifetime
      const lift=arch(from,to)
      const gain=Math.min(1,Math.sqrt(joules/120000))
      const crest=still?.58:Math.min(1.14,t*1.54)
      const fade=still?.7:1-T.MathUtils.smoothstep(t,.73,1)
      for(let i=0;i<31;i++){
        const u=i/30,pulse=Math.max(0,1-Math.abs(crest-u)*8)
        const trail=still?0:T.MathUtils.smoothstep(crest-u,0,.08)*(1-T.MathUtils.smoothstep(crest-u,.09,.48))
        // The taper follows the actual source, including a reversed drag.
        // The bright tip crosses the former gap, leaving the source dim.
        const spent=still?0:T.MathUtils.smoothstep(crest-u,.12,.54)
        tint.lerpColors(hot,cold,u).lerp(hot,trail).lerp(spark,pulse)
          .multiplyScalar((.25-.18*spent+.84*trail+1.14*pulse)*fade*(.41+gain*.63))
        bead(from,to,u,lift,.088+.137*pulse+.049*gain+.061*trail-.052*spent)
      }
      // Let the hot colour reach the cool end. The completed line fades
      // while the receiving material keeps its own temperature response.
      if(!still && t>.56){
        tint.lerpColors(spark,hot,T.MathUtils.smoothstep(t,.58,.83)).multiplyScalar(fade*(.4+gain))
        bead(from,to,1,0,.17+.28*(1-t))
      }
    }
    for(const {gas,at,duration} of plumes)plume(gas,panels,(now-at)/duration)
    if(f?.exhaust?.space && f.charging && !f.blocked)plume(f.exhaust,panels)
    radiation(!!still)
    commit(mesh)
  }
  return {tick,update,reset,dispose(){
    mesh.removeFromParent()
    mesh.geometry.dispose()
    mesh.material.dispose()
    mesh.dispose()
  }}
}
