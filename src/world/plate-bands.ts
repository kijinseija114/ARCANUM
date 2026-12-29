/** Curvature B*w times pitch², with negative indices for a bonded rim. */
export interface Bend {i:number;a:number;b:number;center:number;stiffness:number}

// Each strip only connects nodes at most two cells apart. Number the
// short dimension first and store just the upper band of K = S + Bᵀ D B.
// Positive water springs allow a Cholesky solve even on a floating island.
// The wide-sheet solver uses the same operator without storing the matrix.
export function plateBands(nx:number,spring:Float64Array,bends:Bend[],force:Float64Array){
  const n=spring.length,nz=n/nx
  const stride=2*Math.min(nx,nz)+1
  const row=(i:number)=>nx<=nz?i:i%nx*nz+Math.floor(i/nx)
  const k=new Float64Array(n*stride),rhs=new Float64Array(n)
  for(let i=0;i<n;i++){
    const j=row(i)
    k[j*stride]=spring[i]
    rhs[j]=force[i]
  }
  for(const t of bends){
    const i=row(t.i),a=t.a<0?-1:row(t.a),b=t.b<0?-1:row(t.b)
    const d=t.stiffness,u=d*t.center
    k[i*stride]+=u*t.center
    if(a>=0){
      k[a*stride]+=d
      k[a*stride+i-a]+=u
      if(b>=0)k[a*stride+b-a]+=d
    }
    if(b>=0){
      k[b*stride]+=d
      k[i*stride+b-i]+=u
    }
  }
  // Right-looking factorisation with the forward sweep on the same
  // entries. Missing hinges leave exact zeros, so cracks do no work.
  for(let i=0;i<n;i++){
    const r=i*stride,span=Math.min(stride,n-i)
    const diag=k[r]=Math.sqrt(k[r])
    rhs[i]/=diag
    for(let j=1;j<span;j++)k[r+j]/=diag
    for(let j=1;j<span;j++){
      const c=k[r+j]
      if(!c)continue
      rhs[i+j]-=c*rhs[i]
      const q=r+j*stride-j
      for(let h=j;h<span;h++)k[q+h]-=c*k[r+h]
    }
  }
  const result=new Float64Array(n)
  for(let i=n-1;i>=0;i--){
    const r=i*stride,span=Math.min(stride,n-i)
    let b=rhs[i]
    for(let j=1;j<span;j++)b-=k[r+j]*rhs[i+j]
    rhs[i]=b/k[r]
  }
  for(let i=0;i<n;i++)result[i]=rhs[row(i)]
  return result
}
