import * as T from 'three'
import { vec3, type Vec3, type WorldFrame } from '../contracts'
import { type Aim, aimProp, canTarget } from './expedition'
import type { Landmark } from './journey'
import { clamp, horizontal, REACH, sight, villageTerrain } from './motion'
import { flat } from './regions/height'
import type { ScenerySight } from './regions/occlusion'
import {Cutaway} from './cutaway'

const pitch = .193
const zoom = 7.05
const position = (v: T.Vector3) => vec3(v.x, v.y, v.z)

export class ChaseCamera {
  readonly cutaway=new Cutaway()
  area = villageTerrain
  scenery?: ScenerySight
  readonly camera = new T.PerspectiveCamera(50, 1.6, .055, 285)
  yaw = 0
  pitch = pitch
  distance = zoom
  private arm = zoom
  private visibleFraction = 1
  private reveal = 0
  private spread = 0
  private centre = new T.Vector3()
  private ray = new T.Raycaster()
  private takenOver = false
  private fresh = true
  closeView = false
  shoulderView=false
  private commons=false
  private testStand=false
  private right=0
  private down=0
  private shoulderShift=0
  private shelter=0

  // The first view and the player's recenter action must show the same
  // patch of ground. At the ford the camera looks over the brim of the hat.
  frameVillage(chapter:string,commons:boolean) {
    this.commons=commons
    this.resize(this.camera.aspect,1)
    this.testStand=chapter==='bridge'
    if(commons) {
      this.distance=5.4
      this.pitch=.318
    } else if(chapter==='crossing') {
      this.distance=5.45
      this.pitch=1.04
    } else if(chapter==='bridge') {
      this.distance=3.55
      this.pitch=.69
    } else if(chapter==='river') {
      this.distance=3.55
      this.pitch=.64
    } else if(chapter==='smoke') this.distance=4.9
  }

  reset(keepViewport=false) {
    this.yaw = 0
    this.pitch = this.area.indoors ? .127 : this.area.edge > 30 ? .081 : pitch
    this.arm = this.distance = this.area.indoors ? 4.94 : zoom
    this.visibleFraction = 1
    this.resize(this.camera.aspect, 1)
    this.reveal = this.spread = 0
    this.fresh = true
    this.takenOver = false
    this.closeView = false
    this.shoulderShift=0
    this.shelter=0
    if(keepViewport) this.applyLens()
    else this.frameViewport()
  }

  turn(dx: number, dy: number, finger=false) {
    if(this.commons && finger) {
      // A thumb sweeps a shallow arc across the glass. Damp that arc's
      // minor axis without losing diagonals or short fine adjustments.
      const ax=Math.abs(dx),ay=Math.abs(dy)
      if(ay<ax*.52)dy*=.26
      if(ax<ay*.52)dx*=.36
    }
    this.yaw -= dx * .005
    this.pitch = clamp(this.pitch + dy * (this.commons && finger?.0033:.0045), this.commons?.095:-.055, 1.22)
    this.takenOver = true
  }

  wheel(pixels: number) {
    this.distance = clamp(this.distance * Math.exp(pixels * .00104), 3.55, 20)
    this.takenOver = true
  }

  private get apronFit(){
    return this.commons?clamp((.68-this.camera.aspect)/.22,0,1):0
  }
  resize(width: number, height: number) {
    this.camera.aspect = width / height
    this.camera.fov = (this.area.indoors ? 58 : 50) + 14 * clamp(1 - this.camera.aspect, 0, .75) + 12.5*this.apronFit
    this.camera.updateProjectionMatrix()
    this.fresh = true
  }

  /** Move the optical centre in viewport fractions without changing yaw or
   * perspective. Rendering, ray picking and world markers share this lens. */
  frameViewport(right = 0, down = 0) {
    this.right=right
    this.down=down
    this.applyLens()
  }

  private applyLens() {
    const right=this.right+this.shoulderShift,down=this.down
    if (!right && !down) {
      if(this.camera.view?.enabled) this.camera.clearViewOffset()
      return
    }
    const { aspect } = this.camera
    this.camera.setViewOffset(aspect, 1, -aspect * right, -down, aspect, 1)
  }

  update(dt: number, feet: Vec3, frame: WorldFrame, arranging: boolean, reduced: boolean, pixels=1) {
    const cameraObstacles = this.area.camera
    const aspect = this.camera.aspect
    const portrait = clamp(1.03 - aspect, 0, .67)
    const c = Math.cos(this.yaw), s = Math.sin(this.yaw)
    const step = this.fresh ? 1 : 1 - Math.exp(-dt * 3.9)
    const lively = !reduced && !arranging
    let count = 0, high = 0, left = Infinity, right = -Infinity
    const stars = new T.Vector3()
    for (const b of frame.bodies) {
      if (b.role !== 'summoned' || horizontal(b.position, feet) > 21 || b.position.y > 16) continue
      stars.add(b.position)
      high = Math.max(b.position.y, high)
      const side = c * b.position.x - s * b.position.z
      left = Math.min(left, side)
      right = Math.max(right, side)
      count++
    }
    if (count < 12 && !arranging) this.takenOver = false
    const wide = lively && !this.takenOver && count >= 42 && high > 4
    if (wide) {
      // A pair of active spells can be far wider than one. Keep a short
      // memory of their projected span so rotation doesn't pump the zoom.
      this.spread = Math.max(Math.min(12.5, (right - left) * .5), this.spread - dt * .52)
      stars.multiplyScalar(1 / count)
      stars.y = clamp(stars.y, 3.35, 5.25)
      if (this.reveal < .01) this.centre.copy(stars)
      else this.centre.lerp(stars, 1 - Math.exp(-dt * 2.6))
    } else if (this.reveal < .02) this.spread = 0
    this.reveal = T.MathUtils.lerp(this.reveal, wide ? clamp(count / 85, .63, 1) : 0, step)
    const show = this.reveal
    const aimed=this.shoulderView && !this.area.indoors
    // Portrait pulls the boom back, putting the staff over the ice. Move
    // the eye sideways and keep the shared focus plane on the channel.
    const apron=aimed ? this.apronFit*(1-show):0
    const extra=this.commons ? portrait*Math.min(2.4,this.distance*.45)*(1-apron*.44) : 0
    const shoulder = aimed ? (Math.min(1.86,this.distance*.34)+extra)*(1-show) :
      Math.max(0, .65 - portrait * 1.42) * clamp((this.distance - 3.5) / 3.5, 0, 1)
    const local = new T.Vector3(feet.x + c * shoulder,
      feet.y + clamp(1.1 + this.distance * .136, 1.53, 2.21), feet.z - s * shoulder)
    const anchor = new T.Vector3(feet.x, feet.y + 1.63, feet.z)
    const pivot = local.clone().lerp(this.centre, show * .86)
    pivot.y -= show * (2.02 - 2.93 * portrait)
    if (!this.commons && sight(position(anchor), position(pivot), .1, cameraObstacles) < 1) pivot.copy(anchor)
    // The test tank is only 64 cm across. In portrait, keep the working
    // surface away from the left screen edge and the witch to its right.
    // On a narrow phone keep both the wheel and the bathhouse load in
    // the same shot. The raycaster and all anchors share this projection.
    // Trade some boom length for field of view to keep the lamp behind
    // the traveller clear of the foreground on tall screens.
    const base = this.distance * (1 + portrait * (this.testStand ? .14 : 1.18) + Math.max(0, .46 - aspect) * 3 - .19*apron)
    const halfFov = Math.tan(this.camera.fov * Math.PI / 360) * aspect
    const fit = Math.min(52, (this.spread * 1.09 + .3) / halfFov)
    const wanted = T.MathUtils.lerp(base, Math.max(base, 18.2 + portrait * 22, fit), show)
    const yaw = this.yaw + show * (.041 - portrait * .14)
    // At tablet aspect ratios the eye crosses the village boundary before
    // it is high enough to clear the eaves. Lift the end of the long boom.
    const lift = T.MathUtils.smoothstep(fit, 21, 24.5) * .292
    const p = T.MathUtils.lerp(this.pitch, Math.max(.088 + portrait * .39, lift) + clamp((fit - 32) * .005, 0, .1), show)
    const offset = (angle: number) => new T.Vector3(
      Math.sin(yaw) * Math.cos(angle), Math.sin(angle), Math.cos(yaw) * Math.cos(angle))
    let arm = offset(p)
    const clearance = (arm: T.Vector3) => {
      const to = position(pivot.clone().addScaledVector(arm, wanted))
      return Math.min(sight(position(anchor), to, .17, cameraObstacles), sight(position(pivot), to, .17, cameraObstacles))
    }
    let ratio = clearance(arm)
    if(this.commons) {
      // Never collapse the boom through the hat. A low passage draws the
      // shoulder in and lifts the eye, with no change to the walk bearing.
      // Probe the *requested* boom to avoid hunting as the view opens.
      const danger=(ratio<1?1-T.MathUtils.smoothstep(ratio*wanted,1.7,9):0)*(1-show)
      this.shelter=this.fresh?danger:T.MathUtils.lerp(this.shelter,danger,1-Math.exp(-dt*6.4))
      pivot.lerp(anchor,this.shelter*.84)
      pivot.y-=this.shelter*.37
      arm=offset(T.MathUtils.lerp(p,Math.max(.71,p),this.shelter))
      ratio=1
    }
    // Near a wall, lift the boom a little and then shorten it. Expansion is
    // damped, contraction immediate, so roofs cannot pass through the lens.
    if (ratio < .46) {
      const tall = offset(p + (1.39 - p) * (1 - ratio / .46))
      const lifted = clearance(tall)
      if (lifted > ratio && lifted * wanted > 2.7) { ratio = lifted; arm = tall }
    }
    const safe = Math.max(this.commons?4.1:.48, wanted * ratio - (ratio < 1 ? .19 : 0))
    this.arm = this.fresh ? safe : Math.min(safe, T.MathUtils.lerp(this.arm, safe, step))
    const eye = pivot.clone().addScaledVector(arm, this.arm)
    const line = sight(position(anchor), position(eye), .11, cameraObstacles)
    if (!this.commons && line < 1) eye.lerpVectors(anchor, eye, Math.max(.015, line - .022))
    eye.y = Math.max(this.area.height(eye.x, eye.z) + .35, eye.y)
    // Model details such as hanging silks can sit outside the walking
    // colliders. Pull the lens in before those faces reach the near plane.
    let visibleArm = this.arm
    if (!this.commons && this.scenery && this.arm>.75) {
      const limit=this.scenery.fraction(anchor,eye)
      const length=anchor.distanceTo(eye)
      const available=limit<1 ? Math.max(0,limit-.16/Math.max(.16,length)) : 1
      // Keep probing the full boom while obscured. Probing the shortened
      // distance instead would cause a static lens to oscillate at a curtain.
      this.visibleFraction=Math.min(available,T.MathUtils.lerp(this.visibleFraction,1,step))
      if (this.visibleFraction<1) {
        eye.lerpVectors(anchor,eye,this.visibleFraction)
        visibleArm=Math.min(this.arm,length*this.visibleFraction)
      }
    } else this.visibleFraction=1
    this.fresh=false
    // A solid wall right behind the player leaves no space for a chase
    // camera. Keep the requested bearing and ease up to eye level instead
    // of looking straight down at the hat. A small dead band avoids flicker.
    const close = 1 - T.MathUtils.smoothstep(visibleArm, .75, 2.65)
    if (close > 0) {
      const direction = pivot.clone().sub(eye).normalize().lerp(offset(p).negate(), close)
      eye.lerp(anchor, close)
      pivot.copy(eye).add(direction)
    }
    this.closeView = eye.distanceTo(anchor) < (this.closeView ? 1.4 : 1.2)
    // The inspector adds an optical offset without changing the viewpoint.
    const lateral=(pivot.x-feet.x)*c-(pivot.z-feet.z)*s
    this.shoulderShift=this.testStand ? .15*T.MathUtils.smoothstep(portrait,0,.56)*(1-close) :
      aimed && !this.closeView ? clamp(lateral*(1-show)*(1-close)/
        (2*halfFov*(visibleArm+5.4)),0,extra ? .48 : .24):0
    this.shoulderShift-=.11*apron*(1-this.shelter)
    this.applyLens()
    this.camera.position.copy(eye)
    this.camera.lookAt(pivot)
    this.camera.updateMatrixWorld()
    this.cutaway.update(this.camera,this.commons?feet:undefined,pixels,this.shelter)
  }

  pick(x: number, y: number, feet: Vec3, frame: WorldFrame, marks: readonly Landmark[], ground: boolean, reach = REACH): Aim {
    this.ray.setFromCamera(new T.Vector2(x, y), this.camera)
    this.cutaway.trim(this.ray.ray,{x,y},this.area)
    const ray = this.ray.ray, eye = position(ray.origin)
    if (!ground) {
      // Door and window apertures are interactive even when swung open.
      // Use the actual panel box so a click below the window hits its sill.
      if (frame.panels?.length) {
        const up = new T.Vector3(0, 1, 0), local = new T.Ray(), bounds = new T.Box3()
        const hit = new T.Vector3()
        let nearest = Infinity
        for (const panel of frame.panels) {
          if (panel.broken || panel.hidden) continue
          const { half, center, yaw } = panel
          local.origin.copy(ray.origin).sub(center).applyAxisAngle(up, -yaw)
          local.direction.copy(ray.direction).applyAxisAngle(up, -yaw)
          bounds.min.copy(half).negate()
          bounds.max.copy(half)
          if (!local.intersectBox(bounds, hit)) continue
          const distance = local.origin.distanceTo(hit)
          if (distance < nearest) nearest = distance
        }
        if (nearest < Infinity) return { point: position(ray.at(nearest, hit)) }
      }
      let best = Infinity, chosen: Aim | undefined
      for (const b of frame.bodies) {
        if (!canTarget(b)) continue
        const p = new T.Vector3().copy(b.position)
        const depth = p.distanceTo(ray.origin)
        const d = ray.distanceToPoint(p)
        if (d > Math.max(.68, b.size + .3, depth * .037) ||
          sight(eye, b.position, .03, this.area.walls) < 1 || d + .019 * depth >= best) continue
        best = d + .019 * depth
        chosen = aimProp(b)
      }
      if (chosen) return chosen
    }
    const depth = ray.direction.y < -.001
      ? Math.min(95, -ray.origin.y / ray.direction.y) : reach + this.arm + 3
    const p = ray.at(depth, new T.Vector3())
    const { height } = this.area
    if (height !== flat) {
      // March until the first hillside, then refine the point under the cursor.
      for (let t = .5; t <= depth + .5; t += .5) {
        ray.at(t, p)
        if (p.y > height(p.x, p.z)) continue
        let a = t - .5, b = t
        for (let i = 0; i < 9; i++) {
          const mid = .5 * (a + b)
          ray.at(mid, p)
          if (p.y > height(p.x, p.z)) a = mid
          else b = mid
        }
        break
      }
    }
    if (ground || marks.some(m => m.mode === 'staff')) {
      const site = marks.find(m => (m.kind === 'altar' || m.kind === 'pad') && horizontal(p, m.position) < 2.05)
      if (site) return { point: site.position }
      if (ground) return { point: vec3(p.x, height(p.x, p.z), p.z) }
    }
    const length = Math.max(.01, Math.hypot(p.x - feet.x, p.z - feet.z))
    if (length > reach) p.lerpVectors(new T.Vector3().copy(feet), p, reach / length)
    return { point: vec3(p.x, clamp(p.y, .1, 12), p.z) }
  }
}
