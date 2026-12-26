// Street centrelines are shared by the paving and the neighbourhood plan.
// World coordinates, in metres. An avenue can bend at any number of corners.
export type Lane = { width: number; points: [number,number][] }
export const canal = { x: 28.85, radius: 2.08, start: -10.31, end: 28.74 }
export const bridges = [{ z: 0, depth: 6.36 }, { z: 10.76, depth: 2.74 }, { z: 26.34, depth: 2.65 }]
export const pools = [-1,1].map(s => ({ x: s*15.15, z: -32.54, halfX: 3.9, halfZ: 3.14 }))
// Only the stretches between bridges expose a water surface. The scenery,
// collision rails and live fluid solver all use the same clear spans.
export const reaches = Array.from([...bridges,{z:canal.end,depth:0}], (next,i) => {
  const prev=i===0?canal.start:bridges[i-1].z+bridges[i-1].depth/2
  const end=next.z-next.depth/2
  return {x:canal.x,z:(prev+end)/2,halfX:canal.radius,halfZ:(end-prev)/2,height:.49}
})
export const kiosks = [-1,1].map(s => ({ x: s*27.24, z: -32.48 }))
export const courtGates = [-1,1].map(s => ({ x: s*20.32, z: -14.48 }))

export const lanes: Lane[] = [
  { width: 2.75, points: [[-38,-11.23],[-20,-11.23],[-4,-11.44]] },
  { width: 2.75, points: [[4,-11.44],[20,-11.23],[38,-11.23]] },
  { width: 2.69, points: [[-36,-25.51],[36,-25.51]] },
  { width: 4.17, points: [[0,-23.8],[0,-31.9]] },
  { width: 2.43, points: [[-36,36.08],[36,36.08]] },
  { width: 1.72, points: [[-31.54,35.9],[-31.54,-10.94]] },
  { width: 1.36, points: [[32.4,35.9],[32.4,-11.09]] },
  { width: 1.52, points: [[-37.5,18.41],[-29.26,18.41],[-23.2,18.9],[-5.14,18.9]] },
  { width: 1.5, points: [[3.3,18.6],[13.46,18.6],[17,19.12],[24.58,19.12]] },
  { width: 1.6, points: [[-37.55,10.81],[37.55,10.81]] },
  { width: 1.58, points: [[-37.55,26.8],[-14,26.8],[.8,26.34],[37.55,26.34]] },
]
for (const {x} of courtGates) {
  const s = Math.sign(x)
  lanes.push(
    { width: 3.2, points: [[s*23.5,36],[s*23.5,-6.6],[s*23.5,-9.2],[x,-11.23],[x,-25.54],[s*21.78,-28.11],[s*21.78,-36.7]] },
    { width: 1.63, points: [[s*14.72,36],[s*14.9,24.8],[s*14.72,17.56],[s*14.72,0],[s*14.89,-11.2]] },
    { width: 1.78, points: [[s*35.56,-14.7],[s*35.56,-24.89],[s*33.68,-27.8],[s*33.68,-36.7],[s*10.8,-36.7]] },
  )
}

export function precinct(x: number, z: number) {
  if (z < -14) return z < -22 ? '王宫内苑' : '宫门长廊'
  if (z < -8.8 && Math.abs(x) < 23.8) return '王宫前朝'
  if (Math.abs(z) < 3.25) return Math.abs(x) < 5.5 ? '日轮广场' : x < 0 ? '西门大街' : '东桥大街'
  if (Math.abs(x) < 6.15) return '朱雀御道'
  if (x > 25.2) return '曲水里'
  if (x < -31.4) return '杏花巷'
  if (x < -21.3) return '铜雀市'
  if (z > 27.41) return '南门街'
  return x < 0 ? '锦官坊' : '长乐坊'
}
