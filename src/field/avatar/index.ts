import * as T from 'three'
import { defaultLoadout, type Loadout } from '../equipment'
import { flat, type Height } from '../regions/height'
import type { Daylight } from '../village/daylight'
import { Atelier, abs, clamp, cos, lerp, PI, side, sin, smoothstep, tau } from './atelier'
import { portrait } from './portrait'
import { costume } from './costume'
import { astrolabe } from './astrolabe'
import { contactShadow, crystalGlow, illustration } from './shading'
import type { KksSkin } from './kks'
import { bindWardrobe } from './wardrobe'

export interface MagePose {
  x: number
  y?: number
  z: number
  yaw: number
  speed: number
  dt: number
  elapsed: number
  /** -1 when idle, otherwise normalized, with release at .4 */
  cast: number
  ritual: boolean
  moveX: number
  moveZ: number
}

/** Two-link IK for heel contact and for casting while the torso counter-rotates.
 *  The pole determines the side to which the elbow or knee folds. */
function articulation(g: Atelier) {
  const down = new T.Vector3(0, -1, 0)
  const acrossPalm = new T.Vector3(.08, 0, -.018).normalize()
  const origin = new T.Vector3(), axis = new T.Vector3(), bend = new T.Vector3(), segment = new T.Vector3()
  const world = new T.Quaternion(), inverse = new T.Quaternion(), angles = new T.Euler()
  function orient(bone: number, target: T.Quaternion) {
    const joint = g.joints[bone]
    joint.parent!.getWorldQuaternion(inverse).invert()
    joint.quaternion.multiplyQuaternions(inverse, target)
  }
  function rotate(bone: number, x: number, y: number, z: number) {
    orient(bone, world.setFromEuler(angles.set(x, y, z, 'YXZ')))
  }
  function clearSleeve(wrist: number) {
    // Express the elbow in the hand's frame. While recovering from a sideways
    // cast, turn the grip just far enough to clear the flared sleeve.
    const hand = g.joints[wrist]
    const elbow = segment.copy(hand.position).negate().applyQuaternion(inverse.copy(hand.quaternion).invert())
    const push = .22 * elbow.x + .976 * elbow.z
    const distance = Math.hypot(elbow.x + .018, elbow.z + .08)
    if (distance >= .17 || push > .035) return
    const angle = Math.asin(.035 / Math.max(.035, Math.hypot(elbow.y, push))) - Math.atan2(push, -elbow.y)
    hand.rotateOnAxis(acrossPalm, clamp(angle, 0, .69) * (1 - smoothstep(distance, .088, .17)))
  }
  function reach(chain: { upper: number, lower: number }, end: number,
    target: T.Vector3, px: number, py: number, pz: number) {
    const { upper, lower } = chain
    g.joints[upper].getWorldPosition(origin)
    const a = g.joints[lower].position.length(), b = g.joints[end].position.length()
    const distance = clamp(axis.subVectors(target, origin).length(), abs(a - b) + .001, a + b - .0001)
    axis.normalize()
    const along = (a * a - b * b + distance * distance) / (2 * distance)
    bend.set(px, py, pz)
    bend.addScaledVector(axis, -axis.dot(bend)).setLength(Math.sqrt(Math.max(0, a * a - along * along)))
    segment.copy(axis).multiplyScalar(along).add(bend).normalize()
    orient(upper, world.setFromUnitVectors(down, segment))
    segment.copy(axis).multiplyScalar(distance - along).sub(bend).normalize()
    orient(lower, world.setFromUnitVectors(down, segment))
  }
  return { reach, rotate, clearSleeve }
}

export function createAvatar(scene: T.Scene, low: boolean, light?: Daylight, renderer?: T.WebGLRenderer) {
  const g = new Atelier(low)
  const { hips, chest, cape, apron, train, tails, legs, arms } = costume(g)
  const { head, eyes, cascade, curl, pendant } = portrait(g, chest)
  const staffStart = g.indexCount
  const { mount, dial, crystal } = astrolabe(g, arms[1].wrist)
  const { reach, rotate, clearSleeve } = articulation(g)
  const joint = g.joints
  const root = new T.Group()
  root.name = 'Star cartographer'
  const tip = new T.Vector3(), target = new T.Vector3()
  const feet = [new T.Vector3(), new T.Vector3()]
  const flash = { value: 0 }
  const tint = { value: new T.Matrix3() }
  const glow = crystalGlow(flash, tint)
  const shadow = contactShadow(feet, light)
  const { geometry, select } = g.geometry()
  const robe = new T.Mesh(geometry, illustration(g.pose, glow.position, flash, tint, light))
  root.add(robe, glow, shadow)
  scene.add(root)
  let stride = 0, velocity = 0, turn = 0, lastYaw: number | undefined
  let lateral = 0, forward = 1
  let outfit = defaultLoadout
  let skin: KksSkin | undefined

  function equip(loadout: Loadout) {
    outfit = loadout
    skin?.equip(loadout)
    if (!select(loadout, skin ? staffStart : 0)) return
    // Map the original cyan light into the stone's spectrum, including light
    // falling on the sleeves. White glints stay independent of the tint.
    if (loadout.core === 'amber') tint.value.set(0, 0, 1, 0, .54, 0, .42, 0, 0)
    else if (loadout.core === 'sapphire') tint.value.set(.64, 0, 0, 0, .36, 0, 0, 0, 1)
    else tint.value.identity()
  }

  function update(pose: MagePose, deferMesh=false) {
    const { x, z, yaw, elapsed: t, cast, ritual } = pose
    const dt = clamp(pose.dt, 0, .1)
    root.position.set(x, pose.y ?? 0, z)
    root.rotation.y = yaw
    const dy = yaw - (lastYaw ?? yaw)
    const amount = 1 - Math.exp(-13 * dt)
    turn = lerp(turn, clamp(Math.atan2(sin(dy), cos(dy)) / Math.max(.01, dt), -5, 5), amount)
    velocity = lerp(velocity, clamp(pose.speed, 0, 7), lastYaw === undefined ? 1 : amount)
    lastYaw = yaw
    // Translate world-space movement into the avatar's current facing. Locomotion
    // and pointing may have entirely different headings.
    const speed = Math.hypot(pose.moveX, pose.moveZ)
    if (speed > .05) {
      lateral = (pose.moveX * cos(yaw) - pose.moveZ * sin(yaw)) / speed
      forward = -(pose.moveZ * cos(yaw) + pose.moveX * sin(yaw)) / speed
    }
    const moving = smoothstep(velocity, 0, 1.44)
    const running = smoothstep(velocity, 2.05, 6.25)
    const strafe = abs(lateral) * moving
    const frequency = .82 + .232 * velocity + .16 * strafe
    const stance = Math.min(.55 - .27 * running, .79 * frequency / Math.max(velocity, .01))
    stride = (stride + dt * frequency * moving) % 1
    const cycle = tau * (stride - stance / 2)
    const swing = -sin(cycle) * moving, bounce = cos(cycle * 2) * moving
    const breath = sin(t * 2.65)
    const windup = smoothstep(cast, 0, .185) * (1 - smoothstep(cast, .19, .4))
    const reachOut = smoothstep(cast, .17, .405) * (1 - smoothstep(cast, .53, 1))
    const ritualDip = ritual ? reachOut : 0
    const lean = .083 * moving + .185 * running + .165 * ritualDip + .078 * reachOut
    const waist = joint[hips]
    waist.position.set(.018 * (1 - moving) + .024 * cos(cycle) * moving,
      .952 - .048 * moving - .034 * running + (.027 - .059 * running) * bounce
        + .003 * breath - .053 * ritualDip, 0)
    waist.rotation.set(0, -.077 * (1 - moving) - .116 * swing, -.036 * cos(cycle) * moving)
    joint[chest].rotation.set(-lean * (.6 + .4 * forward) + .012 * breath,
      .165 * (1 - moving) + .237 * swing + .29 * reachOut - .174 * windup,
      turn * .021 - lateral * .2 * moving + .024 * sin(cycle) * moving, 'YXZ')
    rotate(head, .014 * breath + .22 * lean + .12 * windup - .18 * ritualDip,
      -.015 * sin(1.26 * t) + turn * .028, turn * .012 - .024 * swing)
    const blink = Math.min((t + 1.46) % 4.31, (t + 1.36) % 7.65)
    joint[eyes].scale.y = 1 - .955 * sin(PI * Math.min(1, blink / .153))

    let kneeLift = 0
    for (let i = 0; i < 2; i++) {
      const s = side[i], leg = legs[i]
      const phase = (stride + .5 * i) % 1
      const flight = clamp((phase - stance) / (1 - stance), 0, 1)
      const roll = sin(PI * flight)
      const span = Math.min(.806, velocity * stance / frequency)
      const step = span * .5 * (phase < stance ? 1 - 2 * phase / stance : -cos(PI * flight))
      const footPitch = moving * (-sin(PI * smoothstep(flight, 0, .71)) * (.34 + .76 * running)
        + .13 * roll) * (.5 + .5 * forward)
      // A side shuffle uses the outer half of each arc. Keep the knees apart and
      // allow for the toe of a pitched boot as it leaves the ground.
      const lift = Math.max(moving * Math.pow(roll, 1.58) * (.093 + .152 * running),
        .184 * -sin(footPitch) + .079 * cos(footPitch) - .094)
      target.set(s * (.109 + .011 * moving + .143 * strafe) + step * lateral * .48,
        .095 + lift,
        .093 * s * (1 - moving) - step * forward + .055 * s * lateral * moving)
      reach(leg, leg.foot, target, .13 * s + .29 * lateral, 0, -1)
      rotate(leg.foot, footPitch, -.131 * s - lateral * .33 * moving, 0)
      joint[leg.foot].getWorldPosition(feet[i])
      kneeLift = Math.max(kneeLift, -joint[leg.lower].getWorldPosition(target).z)
    }

    const [left, right] = arms
    const handY = waist.position.y + .061 + breath * .007
    target.set(-.294 - .043 * moving - .262 * reachOut + .08 * windup,
      handY - .055 + .14 * moving + .069 * running + .096 * swing * swing + .161 * reachOut + .347 * windup,
      -.068 - .299 * swing + .2 * reachOut - .25 * windup)
    reach(left, left.wrist, target, -.42, -.68, .94)
    rotate(left.wrist, .19 + .81 * moving + .72 * swing + 1.21 * windup,
      -.11 - .49 * moving, -.151 - 1.1 * reachOut)
    target.set(.406 + .093 * moving + .117 * windup + (.188 - .054 * moving) * reachOut,
      handY + .07 + .068 * moving + .065 * swing + .35 * windup + .33 * reachOut - .15 * ritualDip,
      -.207 + .106 * swing + .146 * windup - .314 * reachOut)
    reach(right, right.wrist, target, .24, -.58, .93)
    rotate(right.wrist, -.178 - .49 * moving - .141 * swing + .45 * windup - 1.122 * reachOut
      - .53 * ritualDip + .39 * moving * reachOut, .052 + .042 * moving + .026 * reachOut,
      -.222 - .021 * breath + .046 * moving + .045 * windup + .054 * reachOut)
    clearSleeve(right.wrist)

    // Cloth and locks lag behind turns and each step on different pivots.
    const ripple = sin(t * 2.21) * .042 + .083 * cos(cycle * 2 - .8) * moving
    joint[apron].rotation.x = .048 + smoothstep(kneeLift, .12, .41) * .533
    joint[train].rotation.set(-.057 - .087 * moving - .265 * running + .79 * ripple,
      -.011 * turn, .046 * swing)
    joint[cape].rotation.set(-.07 - .183 * moving - .16 * running + ripple - .074 * reachOut,
      -.07 * swing - turn * .033, .019 * sin(t * 1.66) - turn * .028)
    joint[cascade].rotation.set(-.027 - .31 * moving - .18 * running + ripple * .71 - .186 * reachOut,
      .075 * sin(t * 1.94) - .053 * turn, -.042 * turn + .09 * swing)
    joint[pendant].rotation.set(.11 * breath + .44 * swing, t * .55, .153 * sin(3.12 * t) - .11 * turn)
    for (let i = 0; i < 2; i++) {
      const s = side[i]
      joint[tails[i]].rotation.set(-.196 * running + ripple + .16 * s * swing,
        -.022 * turn, .039 * s * breath - .051 * turn)
      joint[curl[i]].rotation.set(-.079 + .049 * breath + .18 * s * swing, .04 * swing,
        .095 * s * moving - .045 * turn + .056 * sin(3.12 * t + i))
    }
    flash.value = .078 + .052 * sin(3.55 * t) + .6 * windup + .98 * reachOut
    joint[mount].rotation.y = .112 * sin(.9 * t)
    joint[dial].rotation.set(0, .201 * sin(t), t * .61 + PI * smoothstep(cast, 0, 1) * 2)
    joint[crystal].rotation.y = t * 1.33 + .73 * reachOut
    g.animate()
    glow.position.copy(g.bind[crystal]).applyMatrix4(g.pose[crystal])
    glow.quaternion.setFromRotationMatrix(g.pose[crystal])
    root.localToWorld(tip.copy(glow.position))
    skin?.update(t, surface, cast, deferMesh)
  }

  // The projected shadow reaches beyond the feet. Fit its half-metre grid
  // to rolling terrain once per draw, leaving flat streets untouched.
  let surface = flat
  function fitShadow(height: Height) {
    if (height === flat && surface === flat) return
    surface = height
    const p = shadow.geometry.getAttribute('position')
    const { x, y, z } = root.position, c = cos(root.rotation.y), s = sin(root.rotation.y)
    for (let i = 0; i < p.count; i++) {
      const u = p.getX(i), v = p.getZ(i)
      p.setY(i, height(x + u * c + v * s, z + v * c - u * s) - y)
    }
    p.needsUpdate = true
    shadow.position.y = height === flat ? .011 : .027
  }

  function dispose() {
    unbind()
    skin?.dispose()
    root.removeFromParent()
    for (const part of [robe, glow, shadow]) {
      part.geometry.dispose()
      part.material.dispose()
    }
  }
  equip(defaultLoadout)
  update({ x: 0, z: 0, yaw: 0, speed: 0, dt: 0, elapsed: 0, cast: -1, ritual: false, moveX: 0, moveZ: 0 })
  // Keep the current rig and its equipment until the new one is fully fitted.
  const unbind = bindWardrobe(async (appearance, signal) => {
    const next = appearance === 'native' ? undefined : await import('./kks').then(({ loadKks }) =>
      loadKks(root, { joint, hips, chest, head, arms, legs, light, tip, flash, tint }, signal, appearance))
    if (signal.aborted) return next?.dispose()
    skin?.dispose()
    skin = next
    equip(outfit)
  }, (canvas, draft, view, yaw) => {
    if (renderer) skin?.preview(renderer, canvas, draft, view, yaw)
  }, fabric => skin?.recolour(fabric), style => skin?.wear(style))
  return { update, present:()=>skin?.present(), tip, equip, fitShadow, dispose, setVisible(visible: boolean) { root.visible = visible } }
}
