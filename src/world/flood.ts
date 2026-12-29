import type {MatterStats} from '../contracts/materials'
import type {OutdoorGrid} from './outdoor-grid'
import type {Overland} from './overland'
import type {Side,Crossing} from './frontier'
import {liftHead} from './column-head'

// Maximum share of measured bed work that can stay as agitation
// between hydraulic and sediment updates. Stems cannot entrain soil.
export const EROSION_FRACTION=.76
const G=9.81,rho=1000,n2=.032**2
const X=[0,1,0,-1],Z=[-1,0,1,0]

// Depth-integrated flood waves on the same 1 m surface as the wetting
// film. Hydrostatic reconstruction keeps an irregular lake at rest.
// Each face is solved once, using HLL wave speeds and upwind advection
// for tangential momentum, sensible/latent heat and suspended solids.
export class Flood {
  private readonly dm:Float64Array
  private readonly dq:Float64Array
  private readonly ds:Float64Array
  private readonly px:Float64Array
  private readonly pz:Float64Array
  private readonly next:number[]=[]
  private readonly scour:Float64Array
  private readonly friction:Float64Array
  // Incoming mass, two components of momentum and sum of momentum
  // magnitudes. Pressure impulses are not part of these moments.
  private readonly incoming:Float64Array
  private readonly cancelled:Float64Array
  currentMixJ=0
  private readonly stress:Float64Array
  private readonly toe:Int32Array
  private readonly impact:Float64Array
  constructor(private g:OutdoorGrid,private sheet:Overland,private wet:Set<number>,
    private x:Float64Array,private z:Float64Array){
    const make=()=>new Float64Array(g.count)
    this.dm=make()
    this.dq=make()
    this.ds=make()
    this.px=make()
    this.pz=make()
    this.scour=make()
    this.friction=make()
    this.incoming=new Float64Array(4*g.count)
    this.cancelled=make()
    this.stress=make()
    this.toe=new Int32Array(g.count)
    this.impact=make()
    x.fill(0)
    z.fill(0)
    g.frontier.current={x,z}
  }

  private shore(i:number,j:number,k:number,normal:number,dt:number,width=1){
    if(normal<=0||j<0||!this.sheet.kg[i])return
    // A stagnating jet transfers impulse to the obstacle and dissipates
    // part of its incident kinetic flux in the toe vortex.
    const m=this.sheet.kg[i]
    const force=width*Math.min(.42*m*normal/dt,.82*m*normal*normal)
    this.px[i]-=force*dt*X[k]
    this.pz[i]-=force*dt*Z[k]
    const q=force*normal*dt*.54
    this.scour[i]+=q
    if(q>this.impact[i]){
      this.impact[i]=q
      this.toe[i]=j
    }
    this.stress[i]=Math.max(this.stress[i],.18*force/width)
  }

  // Stage every interior flux before debiting an outlet. The finite
  // change in potential, including the mobile sediment, differs from
  // multiplying the initial head by the outflow. The pressure impulse
  // also accelerates the water left behind. That work cannot travel too.
  private readonly outlets:{i:number;side:Side;flux:number;push:number;opposite:number;peer?:Crossing}[]=[]
  private readonly sent=new Map<number,{water:number;grains:number}>()
  private drain(m:MatterStats){
    const {bed,frontier}=this.g
    const {kg,soil,heat,sediment}=this.sheet
    for(const {i,side,flux,push,opposite,peer} of this.outlets){
      const mass=kg[i]+this.dm[i]
      if(mass<=1e-9||flux<=1e-12)continue
      const nx=X[side],nz=Z[side]
      const ux=(kg[i]*this.x[i]+this.px[i])/mass,uz=(kg[i]*this.z[i]+this.pz[i])/mass
      const v=ux*nx+uz*nz,tangent=uz*nx-ux*nz
      const d=this.sheet.displacement(i),ratio=(sediment[i]+this.ds[i])/mass
      const pressure=push/flux,c=this.sheet.excluded(i)
      const specific=(q:number)=>G*liftHead(bed[i],mass,sediment[i]+this.ds[i],-q,ratio,d,c)+
        .5*(ux*ux+uz*uz)-v*pressure-.5*pressure*pressure*q/(mass-q)
      let q=Math.min(flux,.95*mass)
      if(peer){
        // Earlier substeps have already raised the receiving surface.
        // The difference of the two specific heads decreases with q.
        const key=this.g.rim(i,side),prior=this.sent.get(key)??{water:0,grains:0}
        const resident=Math.max(0,rho*(peer.stage-peer.bed-peer.displacement))+prior.water
        const available=(k:number)=>specific(k)-G*liftHead(peer.bed,resident,peer.sedimentKg+prior.grains,
          k,ratio,peer.displacement,peer.excluded)
        if(available(q)<0){
          if(available(0)<=0)continue
          let lo=0,hi=q
          for(let n=0;n<24;n++){
            const mid=(lo+hi)*.5
            if(available(mid)>=0)lo=mid
            else hi=mid
          }
          q=lo
          if(q<1e-10)continue
        }
        prior.water+=q
        prior.grains+=q*ratio
        this.sent.set(key,prior)
      }
      const load=q*ratio,enthalpy=q*(heat[i]+this.dq[i])/(mass+soil[i])
      const mechanical=q*specific(q)
      const sootKg=this.sheet.soot?.move(i,-1,q,mass+soil[i],true)
      this.dm[i]-=q
      this.ds[i]-=load
      this.dq[i]-=enthalpy
      this.px[i]+=q*(nx*pressure-ux)
      this.pz[i]+=q*(nz*pressure-uz)
      this.sheet.carriedJ+=mechanical
      if(peer){
        this.sheet.transferredJ+=mechanical
        const speed=Math.max(0,Math.min(10,v+opposite/flux))
        frontier.water(peer,{kg:q,sediment:load,sootKg,heatJ:enthalpy,mechanicalJ:mechanical,speed,lateral:tangent})
      }else{
        this.sheet.outKg+=q
        if(sootKg)this.sheet.soot!.outKg+=sootKg
        m.ambientJ+=enthalpy
        this.sheet.sedimentOutKg+=load
      }
    }
    this.outlets.length=0
  }

  private face(i:number,j:number,side:Side,sill:number,dt:number,width=1):void{
    const {kg,soil,heat,sediment}=this.sheet
    const {bed,channel,frontier}=this.g
    if(j>=0&&j<i&&kg[j]>0)return
    if(width===1&&j>=0&&this.g.cuts.size&&!channel[j]){
      const edge=this.g.cuts.get(2*Math.min(i,j)+(side%2?0:1))
      if(edge&&edge.crests.some(h=>h!==sill)){
        // All strips see the same initial depth and must share a
        // single debit limit, even when only one can overtop.
        for(const h of edge.crests)this.face(i,j,side,h,dt,1/edge.crests.length)
        return
      }
    }
    const nx=X[side],nz=Z[side]
    const l=this.x[i]*nx+this.z[i]*nz
    const peer=j<0?frontier.facing(side,i):undefined
    if(j>=0?channel[j]:peer?.stage===Infinity){
      this.shore(i,j,side,l,dt)
      return
    }
    const r=j>=0?this.x[j]*nx+this.z[j]*nz:peer?.speed??0
    const bottom=bed[i]+this.sheet.displacement(i)
    const high=j>=0?bed[j]+this.sheet.displacement(j):peer?peer.bed+peer.displacement:bottom
    const left=bottom+kg[i]/rho,right=j>=0?high+kg[j]/rho:peer?.stage??high
    if(j<0)sill=Math.max(sill,this.g.rimSill[this.g.rim(i,side)],peer?.sill??-Infinity)
    const crest=Math.max(bottom,high,sill)
    const h=Math.max(0,left-crest),k=Math.max(0,right-crest)
    if(h+k<1e-10){
      this.shore(i,j,side,l,dt,width)
      if(j>=0)this.shore(j,i,(side+2)%4,-r,dt,width)
      return
    }
    const a=Math.sqrt(G*h),b=Math.sqrt(G*k)
    const lo=Math.min(0,h?l-a:r-2*b,k?r-b:l-a)
    const hi=Math.max(0,k?r+b:l+2*a,h?l+a:r+b)
    if(hi-lo<1e-9)return
    const scale=dt*width*rho/(hi-lo)
    const q=scale*(hi*h*l-lo*k*r+lo*hi*(k-h))
    // Donors can have four simultaneous outflows. Bound EACH debit
    // before exchanging any quantity, including with a neighbouring map.
    const flux=q>=0?Math.min(q,.24*width*kg[i]):j<0?0:Math.max(q,-.24*width*kg[j])
    const normal=scale*(hi*h*(l*l+.5*G*h)-lo*k*(r*r+.5*G*k)+lo*hi*(k*r-h*l))
    const pressure=normal-q*(q>=0?l:r)
    const push=.5*dt*width*rho*G*h*h-pressure,opposite=pressure-.5*dt*width*rho*G*k*k
    if(j<0){
      if(flux>0)this.outlets.push({i,side,flux,push,opposite,peer})
      return
    }
    const d=flux>=0?i:j
    const ux=this.x[d],uz=this.z[d]
    this.px[i]+=nx*push-flux*ux
    this.pz[i]+=nz*push-flux*uz
    if(j>=0){
      this.px[j]+=nx*opposite+flux*ux
      this.pz[j]+=nz*opposite+flux*uz
    }
    if(!flux)return
    const at=4*(d===i?j:i),m=Math.abs(flux),inlet=this.incoming
    inlet[at]+=m
    inlet[at+1]+=m*ux
    inlet[at+2]+=m*uz
    inlet[at+3]+=m*Math.sqrt(ux*ux+uz*uz)
    const enthalpy=flux*heat[d]/(kg[d]+soil[d])
    const load=flux*sediment[d]/kg[d]
    this.sheet.soot?.move(d,d===i?j:i,Math.abs(flux),kg[d]+soil[d])
    this.dm[i]-=flux
    this.dq[i]-=enthalpy
    this.ds[i]-=load
    if(!this.wet.has(j)&&!this.dm[j])this.next.push(j)
    this.dm[j]+=flux
    this.dq[j]+=enthalpy
    this.ds[j]+=load
  }

  // Resolve all four faces at once. The angular part of the velocity
  // variance is a lower bound on inelastic mixing loss. It is zero for
  // aligned streams, even with very different speeds. A pressure wave
  // crossing stationary water cannot spend its energy here.
  private meet(){
    const inlet=this.incoming
    for(const i of this.wet){
      const at=4*i,added=inlet[at]
      if(!added)continue
      const total=this.sheet.kg[i]+this.dm[i],rest=Math.max(0,total-added)
      const x=this.x[i],z=this.z[i]
      const px=inlet[at+1]+rest*x,pz=inlet[at+2]+rest*z
      const s=inlet[at+3]+rest*Math.sqrt(x*x+z*z)
      const delta=s*s-px*px-pz*pz
      if(total>1e-10&&delta>1e-12*s*s)this.cancelled[i]+=.5*delta/total
      inlet[at]=inlet[at+1]=inlet[at+2]=inlet[at+3]=0
    }
  }

  releaseBedWork(i:number,joules:number){
    this.friction[i]+=joules
  }

  // Cap once more after regrading, vapour exchange and movement of
  // immersed obstacles. Pay for friction before dissipating the part
  // of incoming momentum cancelled by another current.
  bedHeat(available:number,warm:(i:number,joules:number)=>number){
    if(!(available>0))return 0
    let demand=0,mixing=0
    for(const i of this.wet)if(this.sheet.kg[i]+this.sheet.soil[i]>0){
      demand+=this.friction[i]
      mixing+=this.cancelled[i]
    }
    if(!demand&&!mixing)return 0
    const bed=demand?Math.min(1,available/demand):0
    const share=mixing?Math.max(0,Math.min(1,(available-demand)/mixing)):0
    let used=0
    for(const i of this.wet)if(this.friction[i]||this.cancelled[i]){
      const mix=share*this.cancelled[i],q=bed*this.friction[i]+mix
      this.friction[i]=this.cancelled[i]=0
      if(q<=0||this.sheet.kg[i]+this.sheet.soil[i]<=0||used>=available)continue
      const heat=warm(i,Math.min(available-used,q))
      used+=heat
      this.currentMixJ+=heat*(mix/q)
    }
    return used
  }

  advance(dt:number,m:MatterStats,waterBefore?:number){
    const {earth}=this.sheet
    const start=earth?waterBefore??this.sheet.mechanical():0
    const {n,count,sillX,sillZ}=this.g
    const {kg,heat,sediment,shear}=this.sheet
    const {x,z,dm,dq,ds,px,pz}=this
    // The dry-bed expansion speed can be twice the gravity wave speed.
    // Subdivide before crossing a metre instead of adding mass after a
    // negative-depth step. The four-face bound is a second safeguard.
    let wave=0
    for(const i of this.wet)wave=Math.max(wave,Math.abs(x[i])+Math.abs(z[i])+2*Math.sqrt(G*kg[i]/rho))
    const slices=Math.min(12,Math.max(1,Math.ceil(dt*wave/.37)))
    const t=dt/slices
    this.sent.clear()
    this.scour.fill(0)
    this.friction.fill(0)
    this.cancelled.fill(0)
    this.stress.fill(0)
    this.toe.fill(-1)
    this.impact.fill(0)
    for(let s=0;s<slices;s++){
      for(const i of this.wet){
        if(kg[i]<=0)continue
        this.face(i,i%n?i-1:-1,3,i%n?sillX[i-1]:-Infinity,t)
        this.face(i,i%n<n-1?i+1:-1,1,sillX[i],t)
        this.face(i,i>=n?i-n:-1,0,i>=n?sillZ[i-n]:-Infinity,t)
        this.face(i,i<count-n?i+n:-1,2,sillZ[i],t)
      }
      for(const j of this.next)this.wet.add(j)
      this.next.length=0
      this.meet()
      if(this.outlets.length)this.drain(m)
      for(const i of this.wet){
        const mass=kg[i]+dm[i]
        const a=x[i]*kg[i]+px[i],b=z[i]*kg[i]+pz[i]
        kg[i]=mass
        heat[i]+=dq[i]
        sediment[i]+=ds[i]
        this.sheet.soot?.commit(i)
        dm[i]=dq[i]=ds[i]=px[i]=pz[i]=0
        if(mass<.015){x[i]=z[i]=0;continue}
        const depth=mass/rho
        const v=Math.hypot(a,b)/mass
        // Semi-implicit Manning drag. The decrease in resolved kinetic
        // energy limits the work available to dislodge loose material.
        const cf=G*n2/Math.cbrt(Math.max(.001,depth))
        const resistance=cf+this.sheet.stemDrag(i,depth,v)
        const factor=Math.min(1/(1+t*resistance*v/depth),10/Math.max(1e-9,v))
        x[i]=a*factor/mass
        z[i]=b*factor/mass
        // Only the share lost to the bed can entrain grains. Work on
        // vegetation and the high-speed numerical limiter is unavailable.
        const drag=1/(1+t*resistance*v/depth)
        const work=.5*mass*v*v*(1-drag*drag)
        const bed=work*cf/resistance
        this.scour[i]+=bed
        this.friction[i]+=Math.max(0,work-bed)
        this.stress[i]=Math.max(this.stress[i],rho*cf*(v*factor)**2)
      }
    }
    // Entrainment has a three-stage lifetime. Pay for it now out
    // of this wave's actual mechanical drop, excluding outlet work.
    // Stems and the bed share the same finite budget.
    let scale=1
    if(earth){
      let demand=0
      for(const i of this.wet)demand+=this.scour[i]+this.friction[i]
      if(demand>0){
        const available=start-this.sheet.mechanical()-this.sheet.carriedJ
        scale=Math.max(0,Math.min(1,available/demand))
      }
    }
    for(const i of this.wet){
      shear[i]=this.stress[i]
      const bed=scale*this.scour[i]
      const held=earth?.entrain(i,this.toe[i],shear[i],bed,dt)??0
      this.friction[i]=scale*this.friction[i]+bed-held
    }
  }
}
