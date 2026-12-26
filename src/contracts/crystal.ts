// The field's glass lantern, pointer ray and rigid body share an
// octagonal prism with a tapered cap at either end. Units are radii.
export const CRYSTAL={sides:8,shoulder:.46,tip:1.275/.76} as const

export function crystalHull(radius:number) {
  const h=radius*CRYSTAL.tip
  const points=[0,h,0,0,-h,0]
  for(let i=0;i<CRYSTAL.sides;i++) {
    const angle=i*2*Math.PI/CRYSTAL.sides
    const x=radius*Math.cos(angle),z=radius*Math.sin(angle)
    points.push(x,radius*CRYSTAL.shoulder,z,x,-radius*CRYSTAL.shoulder,z)
  }
  return new Float32Array(points)
}
