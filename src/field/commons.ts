import {vec3} from '../contracts'
import type {FieldOptions} from '../world/field'
import {groundHeight} from '../world/water-geometry'
import {bathhouse} from './objectives/airplay'
import {villageCanal} from './waterways'
import {landing,parcel} from './millRun'

// Village coordinates in metres. These identify initial instrument positions,
// not persistent targets. Spells aimed at a moving pot must follow its pose.
export const commonsSites = {
  jar:vec3(-3.62,.51,2),
  tray:vec3(-3.62,.316,2),
  ice:vec3(-2.5,.09,2),
  gate:vec3(-5.5,.78,2),
  drop:vec3(-2.43,.51,1.95),
  // A double-necked oil warmer on the bathhouse doorstep.
  left:vec3(3.63,.392,-2.13),
  right:vec3(4.23,.392,-2.13),
  door:vec3(3.25,1.02,-3),
  window:vec3(4.75,1.32,-3),
  wood:vec3(3.25,.42,-4.34),
  hearth:vec3(2.24,.23,-1.37),
  // The bathkeeper's smaller bundle faces the same way as the main load.
  // Leave a real gap: only radiation reaches it until somebody moves a log.
  kindling:vec3(3.824,.22,-1.149),
}

// The low andiron is solid but leaves the room's air volume connected.
// An unrestrained stack otherwise slides into the doorway in the draft.
export const andiron={
  x:commonsSites.wood.x,z:commonsSites.wood.z+.5,halfX:.485,halfZ:.047,height:.195,furnishing:true,
}

// Visible section shared by the fixed pipe and its moving water marks.
export const westPipe:[number,number,number][]=[
  [-5.185,.475,2.05],[-5.02,.475,2.05],[-5.02,.475,1.24],
  [-4.86,.41,1.12],[-3.25,.055,1.12],[-2.95,.055,1.23],[-2.95,.055,1.5],
]

// Keep the original level floor and all travel routes outside the apron.
// Heights use the same x-major samples and triangle diagonals as Rapier.
const apron:FieldOptions={
  obstacles:[],props:[],
  elevation:Float32Array.from({length:181**2},(_,i)=>{
    const x=Math.floor(i/181)/2-45+3,z=i%181/2-45-2
    return Math.abs(z)<=.5 && x>=-1 && x<=.5 ? .12-.18*x : 0
  }),
}

export function commonsHeight(x:number,z:number) {
  if(x>-3 && x<=-2 && Math.abs(z-2)<.5) return 0
  return groundHeight(apron,x,z)
}

// No chapter timers, injected reactions or scripted breaches. A run starts
// with a cold pot, an untouched support, an open door and a shut pipe.
export function commonsField(base:FieldOptions):FieldOptions {
  const {tray,ice,gate,wood,drop,left,right}=commonsSites
  const house=bathhouse.map(panel=>({...panel,x:panel.x+4,z:panel.z-3.14}))
  return {
    ...base,
    elevation:apron.elevation!.slice(),sharpEdges:true,
    obstacles:[...base.obstacles,...house,andiron,landing,
      {part:'window',x:drop.x,z:drop.z,halfX:.06,halfZ:.05,base:drop.y-.0065,height:drop.y+.0065,strengthPa:1e7},
      {part:'window',x:tray.x,z:tray.z,halfX:.085,halfZ:.085,base:.31,height:.3235,strengthPa:1e7}],
    props:[...base.props,
      {role:'test',shape:'Cube',packing:'logs',openStack:true,position:{...wood}},
      {role:'test',shape:'Stone',position:vec3(4.75,.19,-4.34),size:.19,massKg:9},
      {role:'test',shape:'Stone',material:'Metal',position:vec3(drop.x,drop.y+.039,drop.z),size:.032,massKg:1.08,
        verticalGuide:true,color:{kind:'Color',r:1,g:.67,b:.12}},
      {role:'test',shape:'Cube',packing:'logs',openStack:true,position:{...commonsSites.kindling},size:.22,massKg:.14},
      {...parcel,position:{...parcel.position}}],
    vessels:[
      {center:vec3(tray.x,.44,tray.z),layers:[['##','##'],['##','##'],['##','##'],['^^','^^']],
        dx:.055,dryKg:.85,waterKg:1.9,temperatureC:8,oilKg:.32,oilTemperatureC:20},
      {center:vec3((left.x+right.x)/2,left.y-.15,left.z),layers:[['#####'],['#...#'],['^...^']],
        dx:.15,dryKg:12,waterKg:18,oilKg:.3,oilTemperatureC:90,lid:0},
    ],
    basins:[
      {center:vec3(ice.x,0,ice.z),bank:'stone',nx:10,nz:10,dx:.1,depthM:.09,rimM:.11,
        temperatureC:0,iceM:Array(100).fill(.003)},
      {center:vec3(gate.x,.46,gate.z),bank:'stone',nx:6,nz:6,dx:.1,depthM:.20,rimM:.25,
        temperatureC:38,pipe:{target:0,lengthM:3.4,diameterM:.025,opening:0,speedMps:120}},
      ...villageCanal,
    ],
  }
}
