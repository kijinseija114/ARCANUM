import * as T from 'three'
import {vec3,type Vec3} from '../contracts'
import {sight,type Terrain} from './motion'

// Keep the traveller in third person under eaves and in narrow passages.
// Only architecture on the camera side of the traveller is cut. The sloped
// depth limit keeps the roof out of view while leaving the floor intact.
export class Cutaway {
  private opening={value:new T.Vector4(0,0,0,0)}
  private shape={value:new T.Vector2()}
  private height={value:new T.Vector2()}
  private middle=new T.Vector3()
  private forward=new T.Vector3()
  private scale=0
  private aspect=1
  private floor=0
  private materials=new WeakSet<T.Material>()

  bind=(material:T.Material)=>{
    if(this.materials.has(material))return
    this.materials.add(material)
    const compile=material.onBeforeCompile.bind(material)
    const key=material.customProgramCacheKey()
    material.customProgramCacheKey=()=>key+'-village-cutaway'
    material.onBeforeCompile=(shader,renderer)=>{
      compile(shader,renderer)
      shader.uniforms.opening=this.opening
      shader.uniforms.haloShape=this.shape
      shader.uniforms.sectionHeight=this.height
      shader.fragmentShader='uniform vec4 opening; uniform vec2 haloShape, sectionHeight;\n'+
        shader.fragmentShader.replace(/void\s+main\s*\(\s*\)\s*\{/, `$&
        if(opening.w>0.){
          vec2 p=(gl_FragCoord.xy-opening.xy)/opening.z;
          float limit=opening.w-.12;
          float depth=1./(opening.w*gl_FragCoord.w);
          float h=mix(sectionHeight.x,1.14+p.y*sectionHeight.y,depth);
          // Clear more of a roof right against the lens. Keep the sill
          // and the feet of walls to distinguish inside from outside.
          float r=length(p*vec2(1.,.89))/(haloShape.y*clamp(3.6-4.*depth,1.,3.));
          if(h>.14 && r<2.45 && 1.+p.y*haloShape.x/opening.w < limit*gl_FragCoord.w){
            float grain=fract(52.982*fract(dot(gl_FragCoord.xy,vec2(.06711,.00584))));
            if(r<1.7+.75*grain)discard;
          }
        }`)
    }
  }

  update(camera:T.PerspectiveCamera,feet:Vec3|undefined,height:number,shelter=1) {
    const opening=this.opening.value
    if(!feet){opening.w=0;return}
    this.floor=feet.y
    this.aspect=camera.aspect
    const p=this.middle.copy(feet)
    p.y+=1.14
    p.applyMatrix4(camera.matrixWorldInverse)
    const depth=-p.z
    camera.getWorldDirection(this.forward)
    const slope=Math.tan(Math.min(.87,Math.asin(-this.forward.y)))
    this.height.value.set(camera.position.y-feet.y,Math.hypot(this.forward.x,this.forward.z))
    this.shape.value.set(slope/(1+slope*p.y/depth),.58+.42*shelter)
    p.applyMatrix4(camera.projectionMatrix)
    this.scale=camera.projectionMatrix.elements[5]/depth
    opening.set((p.x+1)*height*.5*this.aspect,(p.y+1)*height*.5,this.scale*height*.5,depth)
  }

  // Start the visible ray at the same section plane, only if a wall
  // actually intervenes. Gameplay still tests reach from the hand.
  trim(ray:T.Ray,ndc:{x:number;y:number},area:Terrain) {
    const depth=this.opening.value.w
    if(depth<=0)return
    const x=(ndc.x-this.middle.x)*this.aspect/this.scale,y=(ndc.y-this.middle.y)/this.scale
    const radius=Math.hypot(x,.89*y)/(2.075*this.shape.value.y)
    if(radius>3)return
    const k=ray.direction.dot(this.forward)*(1+y*this.shape.value.x/depth)
    if(k<.1)return
    let d=(depth-.12)/k
    if(radius>1)d=Math.min(d,(3.6-radius)*.25*depth/ray.direction.dot(this.forward))
    if(ray.direction.y<-.001)d=Math.min(d,(ray.origin.y-this.floor-.15)/-ray.direction.y)
    if(d<=0)return
    const end=ray.at(d,new T.Vector3())
    const eye=ray.origin
    if(sight(vec3(eye.x,eye.y,eye.z),vec3(end.x,end.y,end.z),0,area.camera)<1)eye.copy(end)
  }
}
