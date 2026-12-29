import {it,expect} from 'vitest'
import {plateBands,type Bend} from '../../src/world/plate-bands'

it.each([5,11,18,32])('窄冰面直接解满足原曲率平衡，横向格数 %i',nx=>{
  const nz=nx===18?11:18,n=nx*nz
  const force=new Float64Array(n),spring=new Float64Array(n),bends:Bend[]=[]
  for(let i=0;i<n;i++){
    force[i]=i%17===3?121:0
    spring[i]=i%29?320:1e7
    for(const pitch of [1,nx]){
      const j=pitch===1?i%nx:Math.floor(i/nx),limit=pitch===1?nx:nz
      if(j===2||j===3)continue
      const a=j===0?-1:i-pitch,b=j===limit-1?-1:i+pitch
      bends.push({i,a,b,center:-2-Number(a<0)-Number(b<0),stiffness:3e4*(1+i%5)})
    }
  }
  const w=plateBands(nx,spring,bends,force)
  const residual=spring.map((s,i)=>s*w[i]-force[i])
  for(const t of bends){
    const q=t.stiffness*(t.center*w[t.i]+(w[t.a]??0)+(w[t.b]??0))
    residual[t.i]+=t.center*q
    if(t.a>=0)residual[t.a]+=q
    if(t.b>=0)residual[t.b]+=q
  }
  expect(Math.max(...residual.map(Math.abs))).toBeLessThan(1e-7)
})
