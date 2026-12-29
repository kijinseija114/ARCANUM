import {vec3} from '../contracts'
import type {BasinSpec,FieldOptions} from '../world'
import type {RegionId} from './atlas/routes'
import {groundHeight} from './regions/height'
import {shelf} from './millRun'
import {farmWell,fonts,waters} from './regions/shore'
import {pools,reaches} from './regions/imperial/streets'

// Shallow village runnel, its west spring, and open-country watercourses.
// Only initial inventories live here. A bank, outlet and every intermediate
// cell use the ordinary pressure, thermal and transport solvers.
export const villageCanal:BasinSpec[]=[
  {center:vec3(0,0,.65),bank:'stone',nx:18,nz:11,dx:.2,rimM:.175,depthM:.131,temperatureC:0,
    iceM:Array.from({length:198},(_,i)=>{
      const x=i%18,z=Math.floor(i/18)
      const edge=8.6+1.6*Math.sin(z*.91)+.9*Math.cos(z*1.7)-x
      // A bonded lip by the near bank, with one thin, loaded end.
      if(z>=shelf.row-1) {
        if(x===shelf.column && z===shelf.row) return shelf.thickness
        if(x>=shelf.column) return 0
        return .024
      }
      return edge<0?0:Math.min(.024,.0021+.0025*edge)
    }),
    oil:[{x:.7,z:.65,kg:.105},{x:.9,z:.65,kg:.094},{x:.9,z:.85,kg:.074},
      {x:1.1,z:.85,kg:.091},{x:.7,z:.85,kg:.061},{x:1.1,z:1.05,kg:.067}]},
  {center:vec3(-2.59,.28,.48),bank:'stone',nx:6,nz:6,dx:.16,rimM:.335,depthM:.276,temperatureC:32,
    pipe:{target:2,lengthM:1.5,diameterM:.045,opening:0,speedMps:110}},
]

type Course=Pick<FieldOptions,'basins'|'props'|'vessels'>
function natural(id:keyof typeof waters, temperatureC:number):BasinSpec {
  const {x,z,...grid}=waters[id]
  return {center:vec3(x,0,z),bank:'shore',...grid,temperatureC}
}
function drop(id:keyof typeof waters,x:number,z:number,radius:number) {
  return vec3(x,Math.max(groundHeight(id,x,z),waters[id].depthM)+radius+.048,z)
}
export function districtWater(id?:RegionId):Course|undefined {
  if(id==='sanctum') return {
    basins:fonts.map(({x,z},k):BasinSpec=>{
      const n=18,dx=.138,rimM=.208
      const bedM=Array.from({length:n*n},(_,i)=>{
        const r=dx*Math.hypot(i%n+.5-n/2,Math.floor(i/n)+.5-n/2)
        return r<.39 || r>1.227?rimM:0
      })
      return {center:vec3(x,.282,z),bank:'garden',dx,nx:n,nz:n,
        rimM,bedM,depthM:.092,temperatureC:k%2?32:3}
    }),
    props:[],
  }
  if(id==='mine') return {
    // The ore carts stop alongside a quenching trough. Its stored heat
    // is part of the initial energy inventory, not a periodic trigger.
    basins:[{center:vec3(4.36,0,-2.75),bank:'forge',nx:7,nz:17,dx:.199,
      rimM:.186,depthM:.15,temperatureC:18}],
    props:[
      {role:'test',shape:'Stone',position:vec3(3.14,.261,-1.17),size:.24,massKg:9,heatJ:5904000},
      {role:'test',shape:'Metal',position:vec3(3.12,.199,-2.62),size:.167,massKg:13,heatJ:1053000},
      {role:'test',shape:'Cube',position:vec3(5.36,.27,-.86),size:.246,massKg:3.4},
    ],
  }
  if(id==='academy') return {
    basins:[{center:vec3(-3.77,0,1.43),bank:'stone',nx:11,nz:15,dx:.18,rimM:.12,depthM:.095,temperatureC:2}],
    vessels:[{center:vec3(-2.31,.279,1.31),layers:[['##','##'],['##','##'],['##','##'],['^^','^^']],
      dx:.11,dryKg:1.67,waterKg:14.6,oilKg:.61,temperatureC:28,oilTemperatureC:34,lid:1}],
    props:[{role:'test',shape:'Ice',position:vec3(-3.63,.212,2.38),size:.155,massKg:2.85}],
  }
  if(id==='capital') return {
    basins:[...pools,...reaches].map(({x,z,halfX,halfZ}):BasinSpec=>{
      const dx=halfX>3?.413:.418
      return {center:vec3(x,.022,z),dx,bank:'garden',
        nx:Math.round((2*halfX-.36)/dx),nz:Math.max(2,Math.round((2*halfZ-.1)/dx)),
        depthM:.061,rimM:.305,temperatureC:2}
    }),
    props:[],
  }
  if(id==='farm') return {
    basins:[
      {center:vec3(3.56,0,-2.7),bank:'stone',nx:7,nz:26,dx:.22,bankCells:6,depthM:.089,rimM:.135,temperatureC:6},
      {center:vec3(3.56,.34,-6.37),bank:'stone',nx:7,nz:5,dx:.22,depthM:.32,rimM:.385,temperatureC:12,
        pipe:{target:0,opening:.28,diameterM:.054,lengthM:4.8}},
      {center:vec3(farmWell.x,0,farmWell.z),bank:'garden',nx:18,nz:18,dx:.09,depthM:.878,
        bedM:Array.from({length:324},(_,i)=>.09*Math.hypot(i%18-8.5,Math.floor(i/18)-8.5)>farmWell.inner?farmWell.rim:0),
        rimM:farmWell.rim,temperatureC:7},
    ],
    props:[{role:'test',shape:'Cube',packing:'straw',size:.155,massKg:1.2,position:vec3(3.54,.23,-3.4)},
      {role:'test',shape:'Cube',packing:'straw',size:.23,massKg:.87,position:vec3(2.19,.233,-1.8)},
      {role:'test',shape:'Cube',packing:'straw',size:.172,massKg:.34,position:vec3(2.27,.176,-1.38)}],
  }
  if(id==='snow') return {
    basins:[{...natural(id,0),
      iceM:Array.from({length:waters.snow.nx*waters.snow.nz},(_,i)=>{
        const {nx}=waters.snow
        const x=i%nx-nx/2,z=Math.floor(i/nx)
        return Math.max(0,Math.min(.038,.002+.0028*Math.abs(x+2*Math.sin(z*.52))+.004*Math.cos(x*.64+z*.43)))
      })}],
    props:[{role:'test',shape:'Stone',size:.24,massKg:14,position:drop(id,-1.85,-.62,.24)},
      {role:'test',shape:'Ice',size:.26,massKg:6,position:drop(id,2.1,-.48,.26)}],
  }
  if(id==='meadow') return {
    basins:[natural(id,4)],
    props:[{role:'test',shape:'Cube',size:.14,massKg:.85,position:drop(id,4,.38,.14)},
      {role:'test',shape:'Stone',size:.21,massKg:5,position:drop(id,2.97,2.49,.21)},
      // Loose crates in the dry spillway have the same mass and drag
      // whether moved by hand, by wind or by an arriving flood.
      ...[[-10.7,20.7,1.9],[-11.8,21.2,1.2],[-10.9,17.9,3.1]].map(([x,z,massKg])=>({
        role:'test' as const,shape:'Cube' as const,packing:'slats' as const,size:.145,massKg,
        position:vec3(x,groundHeight(id,x,z)+.156,z),
      }))],
  }
  if(id==='desert') return {
    basins:[natural(id,26)],
    props:[{role:'test',shape:'Cube',packing:'slats',size:.17,massKg:1.35,position:drop(id,-7,-8.75,.17)}],
  }
}
