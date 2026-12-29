import type { MatterStats } from '../contracts/materials'
import type { WorldEffect } from '../contracts/world'
import type { Body } from './arena'
import type { EnergyLedger } from './energy'
import { RiverSeam,turnPose } from './river-seam'
import {boreImpact,type ContactVolume} from './river-impact'
import {latent} from './air-mixture'
import {exclusion} from './column-head'
import {airBand,airDepth,airLevels,airMid} from '../contracts/outdoors'
import type {CoverFrame, EmberFrame, TransportTotals, VapourLoad } from '../contracts/outdoors'
import { vec3, type Vec3 } from '../contracts/values'
import type { OutdoorGrid } from './outdoor-grid'
import type { Freight, Landing, ReceivingBank } from './freight'

import { across, rotate, X, Z, type Side } from '../contracts/edge'
export type { Side } from '../contracts/edge'
export interface Ash extends EmberFrame {age:number;size?:number;entry?:Vec3}
export interface AirLoad {
  vapours?:VapourLoad
  height:number
  smoke:number
  mist:number
  missing:number
  heatJ:number
  mass:number
  u:number
  v:number
  w:number
}
export interface WaterMark {
  kg:Float64Array
  sediment:Float64Array
  displaced:Float64Array
  moment:Float64Array
}
export interface WaterLoad {kg:number;heatJ:number;mechanicalJ:number;sediment:number;speed:number;lateral?:number;sootKg?:number}
export interface OilLoad {
  kg:number
  heatJ:number
  burning:boolean
  spread:boolean
  position:Vec3
  velocity:Vec3
  mechanicalJ:number
}
export interface OilArrival extends OilLoad {entry:Vec3}
type Transfer =
  | {type:'ash';parcel:Ash}
  | {type:'radiant';parcel:{heatJ:number}}
  | {type:'water';parcel:WaterLoad}
  | {type:'oil';parcel:OilArrival}
  | {type:'solid';parcel:Landing}
  | {type:'air';parcel:AirLoad}
type Delivery=Transfer&{index:number;side:Side}
type SolidMail=Extract<Delivery,{type:'solid'}>
interface PressureContact {
  peer:Frontier
  apply:()=>{workJ:number;mail?:SolidMail;velocity?:Vec3}|undefined
}
interface Link {to:Side;offset:number;target:()=>Frontier|undefined;resident:()=>Frontier|undefined}
export interface Crossing {index:number;side:Side;peer:Frontier;stage:number;bed:number;speed:number;sill:number;sedimentKg:number;displacement:number;excluded:number}

export const emptyTransport=():TransportTotals=>({waterKg:0,oilKg:0,oilMechanicalJ:0,sedimentKg:0,wetSootKg:0,smokeKg:0,mistKg:0,oxygenDeficitKg:0,
  solids:0,solidKg:0,solidFuelJ:0,solidMechanicalJ:0,solidHeadJ:0,pressureJ:0,contactJ:0,
  embers:0,ashJ:0,surfaceJ:0,heatJ:0,kineticJ:0,waterJ:0,steamKg:0,fuelVaporKg:0,gasFuelJ:0})
// A cold river may move GJ past the same face as millijoule air
// disturbances. Carry sub-ULP remainders between frames so changing
// delivery order or opening a second inlet cannot erase the latter.
function add(t:TransportTotals,carry:TransportTotals|undefined,key:keyof TransportTotals,value:number){
  if(value===0)return
  if(!carry){t[key]+=value;return}
  const increment=value-carry[key]
  const next=t[key]+increment
  carry[key]=(next-t[key])-increment
  t[key]=next
}
function count(t:TransportTotals,d:Delivery,carry?:TransportTotals){
  add(t,carry,'heatJ',d.parcel.heatJ)
  if(d.type==='radiant')add(t,carry,'surfaceJ',d.parcel.heatJ)
  else if(d.type==='ash'){
    t.embers++
    add(t,carry,'ashJ',d.parcel.heatJ)
  }else if(d.type==='water'){
    add(t,carry,'waterKg',d.parcel.kg)
    add(t,carry,'sedimentKg',d.parcel.sediment)
    add(t,carry,'wetSootKg',d.parcel.sootKg??0)
    add(t,carry,'waterJ',d.parcel.mechanicalJ)
  }else if(d.type==='oil'){
    add(t,carry,'oilKg',d.parcel.kg)
    add(t,carry,'oilMechanicalJ',d.parcel.mechanicalJ)
  }else if(d.type==='solid'){
    t.solids++
    add(t,carry,'solidKg',d.parcel.mass)
    add(t,carry,'solidFuelJ',d.parcel.fuelJ)
    add(t,carry,'solidMechanicalJ',d.parcel.mechanicalJ)
    add(t,carry,'solidHeadJ',d.parcel.headJ)
  }else{
    const a=d.parcel
    if(a.vapours){
      add(t,carry,'heatJ',latent(a.vapours))
      add(t,carry,'steamKg',a.vapours.steamKg)
      add(t,carry,'fuelVaporKg',a.vapours.fuelVaporKg)
      add(t,carry,'gasFuelJ',a.vapours.gasFuelJ)
    }
    add(t,carry,'smokeKg',a.smoke)
    add(t,carry,'mistKg',a.mist)
    add(t,carry,'oxygenDeficitKg',a.missing)
    add(t,carry,'kineticJ',.5*a.mass*(a.u*a.u+a.v*a.v+a.w*a.w))
  }
}

// A solver only writes its own inventory and the next-step mailbox of a
// neighbour. The traveller publishes all border stages at one barrier, so
// changing the active address or map iteration order cannot change a flux.
export class Frontier {
  private readonly links:(Link|undefined)[]=[]
  private readonly stands:(CoverFrame|undefined)[]=[]
  private readonly sealed=new Map<number,number>()
  // Only stands along the open boundary have a direct radiative view.
  // Retain immutable cover snapshots from the common publication barrier.
  private readonly fringe=new Map<number,()=>CoverFrame>()
  plant(i:number,read:()=>CoverFrame){this.fringe.set(i,read)}
  stand(i:number){return this.stands[i]}
  clear(i:number,s:Side){return !((this.sealed.get(i)??0)&(1<<s))}
  private readonly stage:Float64Array
  private readonly bottom:Float64Array
  private readonly grains:Float64Array
  private readonly normal:Float64Array[]
  private readonly closed:Uint32Array
  private readonly sill:Float64Array
  private rimRevision=-1
  current?:{x:Float64Array;z:Float64Array}
  oilPort?:{reserve:()=>boolean;accept:(d:OilArrival)=>void}
  bank?:ReceivingBank
  private next:Delivery[]=[]
  private ready:Delivery[]=[]
  private readonly incoming=emptyTransport()
  private readonly outgoing=emptyTransport()
  private readonly sentCarry=emptyTransport()
  private readonly receivedCarry=emptyTransport()
  private used=false
  private plantRevision=-1
  constructor(readonly grid:OutdoorGrid){
    this.stage=grid.bed.slice()
    this.closed=grid.rimMask.slice()
    this.sill=grid.rimSill.slice()
    this.bottom=grid.bed.slice()
    this.grains=new Float64Array(grid.n*4)
    this.normal=Array.from({length:4},()=>new Float64Array(grid.n))
  }

  seam?:RiverSeam
  connectBodies(bodies:ReadonlyMap<number,Body>){
    this.seam=new RiverSeam(this.grid,bodies,this.links)
  }
  collide(m:MatterStats,e:EnergyLedger,effects:WorldEffect[]){
    if(this.connected&&this.seam?.apply(m,e,this.incoming,this.outgoing,effects))this.used=true
  }
  link(from:Side,to:Side,offset:number,target:Link['target'],resident=target){
    this.links[from]={to,offset:Math.round(offset),target,resident}
  }
  // Mail can arrive between field ticks with zero mean velocity (e.g.
  // counterflows). Let the new pressure gradient act before suspending.
  needsField=false
  private contact?:PressureContact
  get waiting(){return this.ready.length>0||!!this.contact}
  get connected(){return this.links.length>0}
  // A solid samples a footprint extending inward from the seam. Preserve
  // the same water state for reservations made before and after this
  // address advances. Typed buffers are reused at the clock barrier.
  waterMark?:WaterMark
  waterColumn?:Float64Array
  sedimentColumn?:Float64Array
  solidColumn?:Float64Array
  solidMoment?:Float64Array
  private submerged?:Float64Array
  private offsets?:Float64Array
  // The 15 Hz surface/air update is phase locked across linked regions.
  // The local rigid clock can stop when a quiet address goes to sleep.
  // Standalone fields keep counting even without a travel barrier.
  private sharedTick?:number
  fieldTick(local:number){
    return this.connected&&this.sharedTick!==undefined?++this.sharedTick:local
  }
  publish(elapsed?:number){
    if(elapsed!==undefined)this.sharedTick=elapsed
    const water=this.waterColumn
    this.bank?.publish()
    this.seam?.publish()
    if(this.next.length){
      if(this.ready.length)for(const p of this.next)this.ready.push(p)
      else this.ready=this.next
      this.next=[]
      // A corner can receive several gas and water streams. Accumulate
      // the parcels in the same order for both traveller directions.
      if(this.ready.length>1&&this.ready.some(d=>d.side!==this.ready[0].side))
        this.ready.sort((a,b)=>a.side-b.side)
    }
    if(this.rimRevision!==this.grid.revision){
      const {rimMask,rimSill,n,count,interior}=this.grid
      this.closed.set(rimMask)
      this.sill.set(rimSill)
      for(let j=0;j<n;j++){
        this.closed[j]|=interior[j]
        this.closed[n+j]|=interior[(j+1)*n-1]
        this.closed[2*n+j]|=interior[count-n+j]
        this.closed[3*n+j]|=interior[j*n]
      }
      this.rimRevision=this.grid.revision
    }
    if(this.fringe.size){
      const g=this.grid
      const update=this.plantRevision!==g.revision
      this.plantRevision=g.revision
      for(const [i,read] of this.fringe){
        const c=read()
        if(update||this.stands[i]?.center!==c.center){
          const p=c.center
          let mask=0
          for(const s of [0,1,2,3] as const){
            if(X[s]*g.x[i]+Z[s]*g.z[i]<g.radius-.51)continue
            const end=vec3(g.x[i]+.5*X[s],p.y,g.z[i]+.5*Z[s])
            if(g.geometry.blocked(p,end,true))mask|=1<<s
          }
          this.sealed.set(i,mask)
        }
        this.stands[i]=c
      }
    }
    const {bed,n,count}=this.grid
    if(this.bank&&this.current&&water&&this.sedimentColumn){
      const f=this.waterMark??={kg:new Float64Array(count),sediment:new Float64Array(count),
        displaced:new Float64Array(count),moment:new Float64Array(count)}
      f.kg.set(water)
      f.sediment.set(this.sedimentColumn)
      if(this.solidColumn)f.displaced.set(this.solidColumn)
      if(this.solidMoment)f.moment.set(this.solidMoment)
    }
    if(this.solidColumn&&!this.submerged){
      this.submerged=new Float64Array(count)
      this.offsets=new Float64Array(count)
    }
    const put=(i:number)=>{
      this.bottom[i]=bed[i]
      const d=water?.[i]?this.solidColumn?.[i]??0:0
      this.stage[i]=bed[i]+(water?.[i]??0)*.001+d
      if(this.submerged){
        this.submerged[i]=d
        this.offsets![i]=d?exclusion(bed[i],d,this.solidMoment![i]):0
      }
    }
    for(let j=0;j<n;j++){
      put(j)
      put(count-n+j)
      put(j*n)
      put((j+1)*n-1)
      const grains=this.sedimentColumn
      if(grains){
        this.grains[j]=grains[j]
        this.grains[n+j]=grains[(j+1)*n-1]
        this.grains[2*n+j]=grains[count-n+j]
        this.grains[3*n+j]=grains[j*n]
      }
      if(this.current){
        const {x,z}=this.current
        this.normal[0][j]= -z[j]
        this.normal[1][j]=x[(j+1)*n-1]
        this.normal[2][j]=z[count-n+j]
        this.normal[3][j]= -x[j*n]
      }
    }
    // Packets in the inbox will arrive before the next water solve,
    // including at an address whose clock was asleep. Reserve this head
    // for neighbours without adding the mass to either field twice.
    if(water)for(const d of this.ready)if(d.type==='water'){
      const {index:i,parcel}=d
      this.stage[i]+=parcel.kg*.001
      if(this.waterMark){
        this.waterMark.kg[i]+=parcel.kg
        this.waterMark.sediment[i]+=parcel.sediment
      }
      if(!parcel.sediment||!this.sedimentColumn)continue
      if(i<n)this.grains[i]+=parcel.sediment
      if(i%n===n-1)this.grains[n+Math.floor(i/n)]+=parcel.sediment
      if(i>=count-n)this.grains[2*n+i%n]+=parcel.sediment
      if(!(i%n))this.grains[3*n+Math.floor(i/n)]+=parcel.sediment
    }
    if(this.bank?.multiple){
      // Sort co-arrivals by the instant they crossed the seam. Preserve
      // fluid order and break exact ties spatially, never by map order.
      this.ready.sort((a,b)=>{
        if(a.type!=='solid'||b.type!=='solid')return Number(a.type==='solid')-Number(b.type==='solid')
        const p=a.parcel,q=b.parcel
        return p.entryT-q.entryT||a.side-b.side||p.entry.x-q.entry.x||p.entry.z-q.entry.z||p.entry.y-q.entry.y
      })
      this.bank.prepare(this.ready.flatMap(d=>d.type==='solid'?[d.parcel]:[]))
    }
    if(this.current&&this.bank&&!this.contact)for(const d of this.ready){
      if(d.type==='solid')this.pairBore(d)
      if(this.contact)break
    }
  }
  private participants(p:Landing,side:Side,sign:number){
    const area:ContactVolume[]=[],cost=this.bank?.blockedWork(p,side,area)
    if(!cost||!this.current||!this.waterColumn)return
    const stream=side%2?this.current.x:this.current.z
    const axis=X[side]+Z[side],scale=sign*axis
    const peak=Math.max(...area.map(c=>c.volume))
    const contacts=area.map(({i,volume})=>({i,kg:this.waterColumn![i],speed:scale*stream[i],weight:volume/peak}))
      .filter(c=>c.kg>0&&sign*c.speed>0)
    if(!contacts.length)return
    const commit=(speeds:number[])=>{
      for(let n=0;n<contacts.length;n++)stream[contacts[n].i]=scale*speeds[n]
    }
    return {cost,contacts,commit}
  }
  // A pressure step can normally reflect an incoming hull. If the
  // other bank is also rising, neither landing may be affordable. At
  // the publication barrier pair the two facing columns instead. There
  // is at most one simultaneous solve per bank. Other blocked loads
  // keep their reservations and retry against the next common state.
  private pairBore(mail:SolidMail){
    const {parcel:p,side}=mail
    if(!this.bank?.blockedWork(p,side))return
    const back=this.returnPath(p,side)
    if(!back)return
    const {dest:{peer,side:from},parcel:q}=back
    if(peer===this||peer.contact||!peer.current||!peer.bank)return
    const axis=side%2?'x':'z',into=-(X[side]+Z[side])
    // Both charts read one solution before either advances. Defer that
    // read until the first receipt so the two published surfaces include
    // all arriving water. Each solver commits only its own velocity and
    // signed work. If a return is affordable, prefer ordinary reflection.
    const compute=()=>{
      const up=peer.participants(q,from,1),down=this.participants(p,side,-1)
      if(!up||!down)return
      const s=boreImpact(up.contacts,down.contacts,{kg:p.mass,speed:into*p.velocity[axis]},down.cost)
      if(s)return {s,up,down}
    }
    let result:ReturnType<typeof compute>|null
    const solve=()=>result===undefined?result=compute()??null:result
    this.contact={peer,apply:()=>{
      const hit=solve()
      if(!hit)return
      const {s,down}=hit
      down.commit(s.downstream)
      return {workJ:s.transferJ,mail,velocity:{...p.velocity,[axis]:into*s.hull}}
    }}
    peer.contact={peer:this,apply:()=>{
      const hit=solve()
      if(!hit)return
      const {s,up}=hit
      up.commit(s.upstream)
      return {workJ:-s.transferJ}
    }}
  }
  take(apply:(delivery:Delivery)=>void,land?:(p:Landing,side:Side,velocity?:Vec3)=>boolean,fill?:()=>void){
    if(!this.waiting)return 0
    const pulse=this.contact?.apply()
    this.contact=undefined
    const work=pulse?.workJ??0
    if(work>0)this.incoming.pressureJ+=work
    if(work<0)this.outgoing.pressureJ-=work
    // Mix the complete arriving water volume first. This is the head
    // reserved at publication. Raising it twice (first under the load
    // and then again for an arriving wave) would overdraw the inlet.
    let solids=0
    for(const mail of this.ready){
      if(mail.type==='solid'&&land){
        if(mail!==pulse?.mail)this.ready[solids++]=mail
        continue
      }
      this.needsField=true
      count(this.incoming,mail,this.receivedCarry)
      apply(mail)
    }
    fill?.()
    if(pulse?.mail){
      const {mail}=pulse
      if(!land?.(mail.parcel,mail.side,pulse.velocity))throw Error('合流处未能接收已预留的漂流物')
      count(this.incoming,mail,this.receivedCarry)
      apply(mail)
    }
    if(pulse)this.needsField=true
    let held=0
    for(let n=0;n<solids;n++){
      const mail=this.ready[n] as SolidMail
      if(land!(mail.parcel,mail.side)){
        this.needsField=true
        count(this.incoming,mail,this.receivedCarry)
        apply(mail)
      }else if(this.reflect(mail.parcel,mail.side)){
        count(this.incoming,mail,this.receivedCarry)
        this.bank!.release(mail.parcel)
      }else this.ready[held++]=mail
    }
    this.ready.length=held
    this.used=true
    return work
  }
  // Diagnostics sum the actual queue rather than inferring it by
  // subtracting two cumulative counters. Never deliver parcels twice.
  tally(book:{sent:TransportTotals;delivered:TransportTotals;pending:TransportTotals},carry?:TransportTotals){
    for(const k of Object.keys(this.outgoing) as (keyof TransportTotals)[]){
      book.sent[k]+=this.outgoing[k]
      book.delivered[k]+=this.incoming[k]
    }
    this.inTransit(book.pending,carry)
  }
  inTransit(pending:TransportTotals,carry=emptyTransport()){
    for(const d of this.ready)count(pending,d,carry)
    for(const d of this.next)count(pending,d,carry)
  }
  // A reset replaces the receiver, not the load already paid for upstream.
  // A fresh bank must reserve a new landing against its own geometry.
  // No collider or old reservation is copied between Rapier worlds.
  rehome(next:Frontier|undefined,discarded:TransportTotals){
    // An uncommitted contact owns no mass or work. A fresh chart
    // must negotiate against its own current and bed.
    if(this.contact){
      this.contact.peer.contact=undefined
      this.contact=undefined
    }
    const compatible=next&&next.grid.n===this.grid.n?next:undefined
    for(const queue of [this.ready,this.next])for(const d of queue){
      if(compatible&&compatible.admit(d,this))compatible.next.push(d)
      else count(discarded,d)
    }
    this.ready.length=this.next.length=0
  }
  private admit(d:Delivery,old:Frontier){
    const {index:i,side}=d,g=this.grid,k=g.rim(i,side)
    switch(d.type){
      case 'solid':return g.rimSill[k]<=d.parcel.entry.y&&this.bank?.reserve(d.parcel,side,false)
      case 'oil':return g.rimSill[k]<=d.parcel.entry.y&&g.bed[i]<=d.parcel.entry.y+.003&&this.oilPort?.reserve()
      case 'air':return !((g.rimMask[k]|g.interior[i])&(1<<airBand(d.parcel.height)))
      case 'water':return !g.channel[i]&&g.rimSill[k]<=old.sill[k]&&g.bed[i]<=old.bottom[i]+1e-6
      default:return true
    }
  }
  snapshot(){
    if(!this.used)return
    return {incoming:{...this.incoming},outgoing:{...this.outgoing}}
  }

  facing(side:Side,i:number):Crossing|undefined{
    const route=this.links[side]
    if(!route)return
    const peer=route.target()
    if(!peer)return
    const to=route.to
    const pt=across(this.grid.x[i],this.grid.z[i],side,to,route.offset,peer.grid.radius,.5)
    const j=peer.grid.at(pt.x,pt.z)
    if(j<0)return
    const k=to%2?Math.floor(j/peer.grid.n):j%peer.grid.n
    return {index:j,side:to,peer,stage:peer.grid.channel[j]?Infinity:peer.stage[j],
      displacement:peer.submerged?.[j]??0,excluded:peer.offsets?.[j]??0,
      bed:peer.bottom[j],speed:-peer.normal[to][k],sill:peer.sill[to*peer.grid.n+k],sedimentKg:peer.grains[to*peer.grid.n+k]}
  }

  private send(dest:Pick<Crossing,'index'|'side'|'peer'>,d:Transfer){
    const mail:Delivery={...d,index:dest.index,side:dest.side}
    count(this.outgoing,mail,this.sentCarry)
    this.used=true
    dest.peer.next.push(mail)
  }
  warm(dest:Crossing,heatJ:number){
    this.send(dest,{type:'radiant',parcel:{heatJ}})
  }
  water(dest:Crossing,parcel:WaterLoad){
    this.send(dest,{type:'water',parcel})
  }
  // Remap absolute vertical intervals. Retain the fraction facing a
  // cliff or a sealed room. Only air above the receiving sky escapes.
  air(side:Side,i:number,a:AirLoad,depth=0){
    const dest=this.facing(side,i)
    if(!dest)return
    const {grid}=this,b=airBand(a.height)
    if(grid.rimMask[grid.rim(i,side)]&(1<<b))return {sent:0,sky:0}
    const {peer,index:j,side:to,bed}=dest
    const mask=peer.closed[peer.grid.rim(j,to)]
    const dy=grid.bed[i]-bed
    // Sender flux has already been restricted to its open face. Share
    // only the dry vertical overlap, using the receiver's published
    // stage (including en-route water) rather than its live step order.
    const span=airDepth[b]-Math.max(0,depth-airLevels[b])
    if(span<=0)return {sent:0,sky:0}
    const low=Math.max(airLevels[b],depth)+dy,high=airLevels[b+1]+dy
    const surface=peer.stage[j]-bed
    const [u,w]=rotate(a.u,a.w,side,to)
    const sky=Math.min(1,Math.max(0,high-airLevels[airMid.length])/span)
    let sent=0
    for(let l=airBand(low);l<airMid.length&&airLevels[l]<high;l++){
      if(mask&(1<<l))continue
      const share=(Math.min(high,airLevels[l+1])-Math.max(surface,low,airLevels[l]))/span
      if(share<=0)continue
      const t=a.vapours
      const vapours=t&&{steamKg:t.steamKg*share,fuelVaporKg:t.fuelVaporKg*share,gasFuelJ:t.gasFuelJ*share}
      this.send(dest,{type:'air',parcel:{height:airMid[l],u,v:a.v,w,mass:a.mass*share,
        smoke:a.smoke*share,mist:a.mist*share,missing:a.missing*share,heatJ:a.heatJ*share,vapours}})
      sent+=share
    }
    return {sent,sky}
  }
  // Split the swept segment on the first crossed plane. The receiving
  // chart tests the remainder against its own walls and tree trunks.
  private crossing(previous:Vec3,p:Vec3,end:Vec3,velocity:Vec3){
    const r=this.grid.radius,dx=p.x-previous.x,dz=p.z-previous.z
    const tx=p.x>=r||p.x< -r?((dx>0?r:-r)-previous.x)/dx:Infinity
    const tz=p.z>=r||p.z< -r?((dz>0?r:-r)-previous.z)/dz:Infinity
    const t=Math.min(tx,tz)
    if(!(t>=0&&t<=1))return
    const side:Side=tx<=tz?(dx>0?1:3):(dz>0?2:0)
    const link=this.links[side],peer=link?.target()
    if(!peer||!link)return
    const to=link.to,cx=previous.x+t*dx,cz=previous.z+t*dz
    const start=across(cx,cz,side,to,link.offset,peer.grid.radius,1e-7)
    const index=peer.grid.at(start.x,start.z)
    if(index<0)return
    const [u,w]=rotate(velocity.x,velocity.z,side,to)
    const [x,z]=rotate(end.x-cx,end.z-cz,side,to)
    const entry=vec3(start.x,previous.y+t*(p.y-previous.y),start.z)
    const position=vec3(start.x+x,end.y,start.z+z)
    return {dest:{index,side:to,peer},from:side,position,entry,entryT:t,velocity:vec3(u,velocity.y,w)}
  }
  private returnPath(p:Landing,side:Side){
    if(!this.links[side])return
    // Mirror only the untravelled normal component of the path and
    // velocity. Tangent, spin, enthalpy and carried head are preserved.
    const axis=side%2?'x':'z',normal=X[side]+Z[side]
    const position={...p.position,[axis]:2*normal*this.grid.radius-p.position[axis]}
    const velocity={...p.velocity,[axis]:normal*Math.abs(p.velocity[axis])}
    const turn=this.crossing(p.entry,position,position,velocity)
    if(turn&&turn.from===side)return this.orient(p,turn)
  }
  private reflect(p:Landing,side:Side){
    // The return has the same energy as the arrival, so there is no
    // local mechanical credit. The far bank must reserve a real spot
    // again and pay for its current displacement on the next tick.
    const back=this.returnPath(p,side)
    return back&&this.postSolid(back)
  }
  solid(previous:Vec3,a:Freight){
    const crossed=this.crossing(previous,a.position,a.position,a.velocity)
    if(crossed)return this.postSolid(this.orient(a,crossed))
  }
  private orient(a:Freight,crossed:NonNullable<ReturnType<Frontier['crossing']>>){
    const {dest,position,entry,entryT,velocity,from}=crossed
    const {side}=dest
    const rotation=turnPose(a.rotation,from,side)
    const [u,v]=rotate(a.spin.x,a.spin.z,from,side)
    return {dest,parcel:{...a,position,entry,entryT,velocity,rotation,spin:vec3(u,a.spin.y,v)}}
  }
  private postSolid({dest,parcel}:ReturnType<Frontier['orient']>){
    const {peer,index,side}=dest
    const sill=peer.sill[peer.grid.rim(index,side)]
    if(!peer.bank||sill>parcel.entry.y||!peer.bank.reserve(parcel,side))return false
    this.send(dest,{type:'solid',parcel})
    return true
  }
  ash(previous:Vec3,p:Vec3,a:Ash,end=p){
    const crossed=this.crossing(previous,p,end,a.velocity)
    if(!crossed)return false
    const {dest,position,entry,velocity}=crossed
    this.send(dest,{type:'ash',parcel:{position,velocity,heatJ:a.heatJ,age:a.age,size:a.size,entry}})
    return true
  }
  oil(previous:Vec3,a:OilLoad){
    const crossed=this.crossing(previous,a.position,a.position,a.velocity)
    if(!crossed)return
    const {dest,position,entry,velocity}=crossed
    const {peer,index,side}=dest
    // A full receiver, a cliff or a flood wall leaves the original
    // parcel upstream. The reservation also excludes local spills.
    const sill=peer.sill[peer.grid.rim(index,side)]
    if(peer.bottom[index]>entry.y+.003||sill>entry.y||!peer.oilPort?.reserve())return false
    this.send(dest,{type:'oil',parcel:{...a,position,entry,velocity}})
    return true
  }
}
