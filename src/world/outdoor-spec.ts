import type { OutdoorSpec } from '../contracts/outdoors'
import { scalar, vector } from './guards'

export function copyOutdoors(s?:OutdoorSpec):OutdoorSpec|undefined {
  if(!s) return
  const radius=scalar(s.radius,'室外边界',3,45)
  if(!Number.isInteger(radius) || (s.beds?.length??0)>2048 || (s.members?.length??0)>384)
    throw new RangeError('室外网格或构件数量超限')
  if(s.soil!==undefined&&s.soil!=='loam'&&s.soil!=='sand')throw new Error('无效的表土类型')
  const keys=new Set<string>()
  const members=s.members?.map(m=>{
    const {kind,key}=m
    if(typeof key!=='string'||!key.length||key[0]==='@'||key.length>80||keys.has(key)||
      !['awning','masonry','trunk','crown','straw','rail','wall','roof','post'].includes(kind))
      throw new RangeError('室外构件类型或标识无效')
    keys.add(key)
    const center=vector(m.center,64), half=vector(m.half,12)
    if(Math.min(half.x,half.y,half.z)<.015||Math.max(Math.abs(center.x),Math.abs(center.z))>=radius)
      throw new RangeError('室外构件半径或位置无效')
    const clearance=m.clearance===undefined?undefined:scalar(m.clearance,'底部净空',0,2*half.y-.01)
    return {key,kind,center,half,clearance,yaw:scalar(m.yaw,'构件角度',-1e6,1e6)}
  })
  const cells=new Set<number>()
  const beds=s.beds?.map(b=>{
    const bound=(v:number)=>scalar(v,'植被边界',-radius,radius)
    const kind=b.kind, x0=bound(b.x0), z0=bound(b.z0), x1=bound(b.x1), z1=bound(b.z1)
    if(!['wheat','grass','brush'].includes(kind)||x0>=x1||z0>=z1) throw new RangeError('植被范围无效')
    for(let z=Math.floor(z0);z<z1;z++) for(let x=Math.floor(x0);x<x1;x++){
      const cell=z*128+x
      if(cells.has(cell)) throw new RangeError('同一地表格不能重复铺设植被')
      cells.add(cell)
    }
    const height=b.height===undefined?undefined:scalar(b.height,'草木高度',.05,1.8)
    const waterRatio=b.waterRatio===undefined?undefined:scalar(b.waterRatio,'植被含水率',0,2)
    return {kind,x0,z0,x1,z1,height,waterRatio}
  })
  if((s.paving?.length??0)>4*radius*radius||(s.pools?.length??0)>32)throw new RangeError('地表参数过多')
  const paving=s.paving?.map(k=>{
    if(!Number.isInteger(k)||k<0||k>=4*radius*radius)throw new RangeError('铺装地面越界')
    return k
  })
  const wet=new Set<number>()
  const pools=s.pools?.map(p=>{
    const bound=(x:number)=>scalar(x,'水面范围',-radius,radius)
    const x0=bound(p.x0),x1=bound(p.x1),z0=bound(p.z0),z1=bound(p.z1)
    if(x0>=x1||z0>=z1||![x0,z0,x1,z1].every(Number.isInteger))throw new Error('蓄水边界需要对齐地面')
    for(let z=z0;z<z1;z++)for(let x=x0;x<x1;x++){
      if(wet.has(z*128+x))throw new Error('初始地表水重复')
      wet.add(z*128+x)
    }
    return {x0,x1,z0,z1,levelM:scalar(p.levelM,'水面标高',-45,48),temperatureC:scalar(p.temperatureC,'水温',0,100)}
  })
  return {radius,members,beds,soil:s.soil,paving,pools}
}
