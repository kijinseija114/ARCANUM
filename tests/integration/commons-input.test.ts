import {expect,it} from 'vitest'
import {Raycaster,Vector2,Vector3} from 'three'
import {vec3,type WorldFrame} from '../../src/contracts'
import {ChaseCamera} from '../../src/field/camera'
import {approachWall,earlySwipe,villageStick} from '../../src/field/input'
import {still,terrain} from '../../src/field/motion'

const feet=vec3(0,0,0)
const frame:WorldFrame={tick:0,bodies:[],collisions:[],effects:[]}
const wall={x:0,z:.58,halfX:4,halfZ:.15,height:5}
const alley=terrain([wall])

it.each([82,96,112])('星栖村摇杆宽 %i 时，常规伸手到边缘只走，向墙冲刺自动减速',width=>{
  expect(villageStick(1,3,width)).toEqual(still)
  expect(villageStick(0,-width*.32,width).forward).toBeGreaterThan(.4)
  expect(villageStick(0,-width*.32,width).forward).toBeLessThan(.7)
  expect(villageStick(12,-68,width).run).toBe(false)
  expect(villageStick(2,-92,width).run).toBe(false)
  const run=villageStick(0,-width*1.16,width)
  expect(run).toEqual({right:0,forward:1,run:true})
  expect(approachWall(run,feet,0,alley)).toEqual(run)
  const slowed=approachWall(run,feet,Math.PI,alley)
  expect(slowed.run).toBe(false)
  expect(slowed.forward).toBeLessThan(.6)
  expect(slowed.forward).toBeGreaterThan(0)
})

it('快速移动和低帧率合并的滑动属于转向，先停留再划仍能定向',()=>{
  expect(earlySwipe(42,12)).toBe(true)
  expect(earlySwipe(249,56)).toBe(true)
  expect(earlySwipe(69,3)).toBe(false)
  expect(earlySwipe(430,60)).toBe(false)
})

it.each([[390,844],[844,390],[1366,768]])('星栖村 %i × %i 绕墙转身，帽子和脚都在画面内', (w,h)=>{
  const rig=new ChaseCamera()
  rig.area=alley
  rig.resize(w,h)
  rig.frameVillage('free',true)
  rig.shoulderView=true
  for(let i=0;i<120;i++){
    rig.yaw=i*Math.PI/60
    rig.update(1/60,feet,frame,false,false)
    expect(rig.closeView).toBe(false)
    for(const y of [.04,1.12,2.19]){
      const p=new Vector3(0,y,0).project(rig.camera)
      expect(Math.abs(p.x)).toBeLessThan(.94)
      expect(Math.abs(p.y)).toBeLessThan(.96)
    }
  }
})

it('遮挡视线的墙只在人物附近让开，远处取点和离村后都保留真实射线',()=>{
  const rig=new ChaseCamera()
  rig.area=alley
  rig.resize(1280,800)
  rig.frameVillage('free',true)
  rig.update(0,feet,frame,false,false)
  const {camera,cutaway}=rig
  const through=(ndc:Vector2)=>{
    const cast=new Raycaster()
    cast.setFromCamera(ndc,camera)
    cutaway.trim(cast.ray,ndc,alley)
    return cast.ray.origin
  }
  const p=new Vector3(0,1.14,0).project(camera)
  const centre=new Vector2(p.x,p.y)
  cutaway.update(camera,feet,800)
  expect(through(centre).z).toBeLessThan(wall.z-wall.halfZ)
  expect(through(new Vector2(.97,.91)).distanceTo(camera.position)).toBeLessThan(.0001)
  cutaway.update(camera,undefined,800)
  expect(through(centre).distanceTo(camera.position)).toBeLessThan(.0001)
})
