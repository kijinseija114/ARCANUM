import * as T from 'three'
import { randomStream, STEP, TAU } from '../rendering/shared'
import type { Expedition } from './expedition'

// Keep the disturbance at the broken sheet even if momentum carries the
// walker forward. Floes coming loose beside a supported foot don't emit it.
export function createFordSplash(scene:T.Scene) {
  const rand=randomStream(133)
  const spray=Array.from({length:44},(_,i)=>({
    vx:(i%2?1:-1)*(1.05+rand()*1.27),vz:(rand()-.5)*1.04,vy:2.25+rand()*1.45,
    lag:rand()*.086,size:.021+rand()*.035,
  }))
  const water=new T.InstancedMesh(new T.IcosahedronGeometry(1,0),
    new T.MeshBasicMaterial({transparent:true,depthWrite:false}),spray.length+36)
  water.frustumCulled=false
  water.renderOrder=12
  scene.add(water)
  const matrix=new T.Matrix4(),ink=new T.Color()
  function bead(x:number,y:number,z:number,w:number,h:number,d:number,color:number) {
    matrix.makeScale(w,h,d).setPosition(x,y,z)
    water.setMatrixAt(water.count,matrix)
    water.setColorAt(water.count++,ink.setHex(color))
  }
  return {
    update(game:Expedition,reduced:boolean) {
      water.visible=false
      const entry=game.waterEntry
      if(!entry) return
      const scale=game.commons ? .52 : 1
      const age=(game.tick-entry.tick)*STEP/Math.sqrt(scale)
      if(age<0 || age>=1.15) return
      water.visible=true
      water.position.copy(entry.point)
      water.scale.setScalar(scale)
      water.material.opacity=.94*(1-T.MathUtils.smoothstep(age,.55,1.15))
      water.count=0
      // Blue ripples separate falling water from the white, fixed sheet.
      const span=reduced ? .85 : Math.min(1.31,.23+age*1.27)
      for(let i=0;i<36;i++) {
        const a=i*TAU/36, r=1+.085*Math.sin(i*7.9)
        bead(span*r*Math.cos(a),.026,.22*r*Math.sin(a),.068+.027*Math.sin(3.7*i),.021,.034,
          game.commons?(i%3?0x0758aa:0x29a2d2):(i%3?0xd7ffff:0x60d8ff))
      }
      if(!reduced) for(const {vx,vy,vz,size,lag} of spray) {
        const t=age-lag, y=(vy-4.905*t)*t
        if(t<0 || y<0) continue
        bead(Math.sign(vx)*.16+vx*t,y,vz*t,size,size*(1+Math.abs(vy-9.81*t)*.42),size,
          game.commons?(size<.04?0x42bef5:0x085790):(size<.04?0xf1ffff:0x64deff))
      }
      water.instanceMatrix.needsUpdate=true
      water.instanceColor!.needsUpdate=true
    },
    dispose() {
      scene.remove(water)
      water.dispose()
      water.geometry.dispose()
      water.material.dispose()
    },
  }
}
