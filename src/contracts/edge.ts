// Clockwise from north. The local tangent of an edge is (-nz,nx).
// Both components reverse at a shared boundary. Reflections would turn
// right-handed rooms into left-handed ones when following a bend.
export type Side=0|1|2|3
export const X=[0,1,0,-1] as const,Z=[-1,0,1,0] as const

export function rotate(x:number,z:number,from:Side,to:Side):[number,number]{
  const n=x*X[from]+z*Z[from],t=z*X[from]-x*Z[from]
  return [-n*X[to]+t*Z[to],-n*Z[to]-t*X[to]]
}

/** Convert a point to the neighbouring chart. Depth is distance into
 * the neighbour, negative for points on this side of the boundary. */
export function across(x:number,z:number,from:Side,to:Side,offset:number,radius:number,depth:number){
  const s=offset+Z[from]*x-X[from]*z,d=radius-depth
  return {x:X[to]*d-Z[to]*s,z:Z[to]*d+X[to]*s}
}
