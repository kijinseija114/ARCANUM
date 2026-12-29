import * as T from 'three'

type Face = { a: number; b: number; c: number; box: T.Box3 }
type Tree = { box: T.Box3; first: number; end: number; left?: Tree; right?: Tree }

function bounds(f: Face, p: T.Vector3[]) {
  f.box.makeEmpty().expandByPoint(p[f.a]).expandByPoint(p[f.b]).expandByPoint(p[f.c])
}

// Use bind-space centres to partition once. A raised or folded pleat can
// contact a triangle arbitrarily far away in the bind pose, so refit every node.
function tree(faces: Face[], first = 0, end = faces.length): Tree {
  const box = new T.Box3()
  for (let i = first; i < end; i++) box.union(faces[i].box)
  if (end - first <= 5) return { box, first, end }
  const { x, y, z } = box.getSize(new T.Vector3())
  const k = x > y && x > z ? 'x' : y > z ? 'y' : 'z'
  const sorted = faces.slice(first, end).sort((a, b) =>
    a.box.min[k]+a.box.max[k]-b.box.min[k]-b.box.max[k])
  for (let i = first; i < end; i++) faces[i] = sorted[i-first]
  const middle = (first + end) >> 1
  return { box, first, end, left: tree(faces, first, middle), right: tree(faces, middle, end) }
}

function refit(node: Tree, faces: Face[], p: T.Vector3[]) {
  if (node.left && node.right) {
    refit(node.left, faces, p)
    refit(node.right, faces, p)
    node.box.copy(node.left.box).union(node.right.box)
  } else {
    node.box.makeEmpty()
    for (let i = node.first; i < node.end; i++) {
      bounds(faces[i], p)
      node.box.union(faces[i].box)
    }
  }
}

const x = new T.Vector3(), y = new T.Vector3(), n = new T.Vector3(), best = new T.Vector3()

// Two face normals and all nine pairs of edges give the separating axes
// for non-coplanar triangles. Project only vertices over the separating plane.
// Split the correction evenly for self-contact. Other layers are kinematic.
export function separateFaces(a: T.Vector3, b: T.Vector3, c: T.Vector3,
  u: T.Vector3, v: T.Vector3, w: T.Vector3, fixed = false, margin = 0) {
  let least = Infinity
  function test() {
    const len = n.lengthSq()
    if (len < 1e-22) return true
    const A = n.dot(a), B = n.dot(b), C = n.dot(c), U = n.dot(u), V = n.dot(v), W = n.dot(w)
    const pos = Math.max(A,B,C) - Math.min(U,V,W), neg = Math.max(U,V,W) - Math.min(A,B,C)
    if (margin > 0) {
      const sep = Math.min(pos, neg)
      return sep >= 0 || sep*sep < len*margin*margin
    }
    if (pos <= 0 || neg <= 0) return false
    const dir = pos < neg ? pos : -neg, distance2 = dir * dir / len
    if (distance2 < least) {
      least = distance2
      best.copy(n).multiplyScalar(dir > 0 ? 1 : -1)
    }
    return true
  }
  n.crossVectors(x.subVectors(b,a), y.subVectors(c,a))
  if (n.lengthSq() < 1e-22 || !test()) return false
  n.crossVectors(x.subVectors(v,u), y.subVectors(w,u))
  if (n.lengthSq() < 1e-22 || !test()) return false
  for (let i = 0; i < 3; i++) {
    x.subVectors(i === 0 ? a : i === 1 ? b : c, i === 0 ? b : i === 1 ? c : a)
    for (let j = 0; j < 3; j++) {
      y.subVectors(j === 0 ? u : j === 1 ? v : w, j === 0 ? v : j === 1 ? w : u)
      n.crossVectors(x,y)
      if (!test()) return false
    }
  }
  if (margin > 0) return true
  if (!Number.isFinite(least) || least < 1e-20) return false
  best.normalize()
  const ca = Math.max(a.dot(best), b.dot(best), c.dot(best))
  const cb = Math.min(u.dot(best), v.dot(best), w.dot(best))
  const plane = fixed ? cb : (ca + cb) * .5
  function push(p: T.Vector3, dir: number) {
    p.addScaledVector(best, dir * Math.min(.004, Math.max(0, dir * (plane - p.dot(best)) + .00025)))
  }
  push(a,-1); push(b,-1); push(c,-1)
  if (!fixed) { push(u,1); push(v,1); push(w,1) }
  return true
}

// The collision mesh welds coincident seam and reverse-side copies. Keep all
// render vertices and their UVs, tangents, indices and draw ranges intact.
function surface(g: T.BufferGeometry, obstacle = false) {
  const attr = g.getAttribute('position'), index = g.index!
  const weld = new Map<string, number>(), ids: number[][] = [], p: T.Vector3[] = []
  const lookup = new Int32Array(attr.count).fill(-1)
  function vertex(i: number) {
    if (lookup[i] >= 0) return lookup[i]
    const v = new T.Vector3().fromBufferAttribute(attr, i)
    const key = v.toArray().map(n => n.toFixed(6)).join('/')
    let k = weld.get(key)
    if (k === undefined) {
      k = p.length
      weld.set(key, k)
      p.push(v)
      ids.push([])
    }
    ids[k].push(i)
    return lookup[i] = k
  }
  const faces: Face[] = [], seen = new Set<string>()
  for (let i = 0; i < index.count; i += 3) {
    const j = index.getX(i), k = index.getX(i+1), l = index.getX(i+2)
    if (obstacle && (Math.min(attr.getY(j), attr.getY(k), attr.getY(l)) > 1.21 ||
        Math.max(attr.getY(j), attr.getY(k), attr.getY(l)) < .52)) continue
    const a = vertex(j), b = vertex(k), c = vertex(l)
    if (a === b || a === c || b === c) continue
    const key = [a,b,c].sort().join('/')
    if (seen.has(key)) continue
    seen.add(key)
    const face = { a, b, c, box: new T.Box3() }
    bounds(face, p)
    faces.push(face)
  }
  return { attr, p, faces, ids, root: tree(faces) }
}
type Surface = ReturnType<typeof surface>

function project(s: Surface, t: Surface, notify?: (i: number) => void) {
  const p = s.p, q = t.p, self = s === t
  let hits = 0
  function visit(a: Tree, b: Tree) {
    if (a === b && a.left && a.right) {
      visit(a.left, a.left)
      visit(a.left, a.right)
      visit(a.right, a.right)
      return
    }
    if (!a.box.intersectsBox(b.box)) return
    if (a.left && a.right && (!b.left || a.end-a.first >= b.end-b.first)) {
      visit(a.left,b)
      visit(a.right,b)
      return
    }
    if (b.left && b.right) {
      visit(a,b.left)
      visit(a,b.right)
      return
    }
    for (let i = a.first; i < a.end; i++) {
      const f = s.faces[i]
      for (let j = a === b ? i + 1 : b.first; j < b.end; j++) {
        const g = t.faces[j]
        if (!f.box.intersectsBox(g.box)) continue
        if (self && (f.a === g.a || f.a === g.b || f.a === g.c ||
          f.b === g.a || f.b === g.b || f.b === g.c || f.c === g.a || f.c === g.b || f.c === g.c)) continue
        if (!separateFaces(p[f.a], p[f.b], p[f.c], q[g.a], q[g.b], q[g.c], !self)) continue
        hits++
        if (notify) {
          notify(f.a); notify(f.b); notify(f.c)
          notify(g.a); notify(g.b); notify(g.c)
        }
      }
    }
  }
  visit(s.root, t.root)
  return hits
}

function write(s: Surface, i: number, v: T.Vector3) {
  for (const id of s.ids[i]) s.attr.setXYZ(id, v.x, v.y, v.z)
}

// A welded seam can still fold through itself. A shared vertex is always in
// both triangles, so ordinary minimum penetration cannot resolve this case.
// Look for a proper edge/face crossing, ignoring coplanar and endpoint contact.
// Clip the three edges against the triangle plane. A crossing must fall
// strictly inside the face; boundary contact is allowed at welded seams.
function cuts(a: T.Vector3, b: T.Vector3, c: T.Vector3, u: T.Vector3, v: T.Vector3, w: T.Vector3) {
  const x1 = b.x-a.x, y1 = b.y-a.y, z1 = b.z-a.z
  const x2 = c.x-a.x, y2 = c.y-a.y, z2 = c.z-a.z
  const i = y1*z2-z1*y2, j = z1*x2-x1*z2, k = x1*y2-y1*x2
  const du = i*(u.x-a.x)+j*(u.y-a.y)+k*(u.z-a.z)
  const dv = i*(v.x-a.x)+j*(v.y-a.y)+k*(v.z-a.z)
  const dw = i*(w.x-a.x)+j*(w.y-a.y)+k*(w.z-a.z)
  if (Math.max(du,dv,dw) <= 1e-14 || Math.min(du,dv,dw) >= -1e-14) return false
  for (let h = 0; h < 3; h++) {
    const d = h === 0 ? du : h === 1 ? dv : dw, e = h === 0 ? dv : h === 1 ? dw : du
    if (d*e >= 0 || Math.min(Math.abs(d),Math.abs(e)) < 1e-14) continue
    const p = h === 0 ? u : h === 1 ? v : w, q = h === 0 ? v : h === 1 ? w : u
    const ratio = d/(d-e)
    const x = p.x+(q.x-p.x)*ratio-a.x, y = p.y+(q.y-p.y)*ratio-a.y, z = p.z+(q.z-p.z)*ratio-a.z
    const t = (y*z2-z*y2)*i+(z*x2-x*z2)*j+(x*y2-y*x2)*k
    if (t <= 0) continue
    const s = (y1*z-z1*y)*i+(z1*x-x1*z)*j+(x1*y-y1*x)*k
    if (s > 0 && s+t < i*i+j*j+k*k) return true
  }
  return false
}

function crosses(f: Face, g: Face, p: T.Vector3[]) {
  const a = p[f.a], b = p[f.b], c = p[f.c], u = p[g.a], v = p[g.b], w = p[g.c]
  return cuts(a,b,c,u,v,w) || cuts(u,v,w,a,b,c)
}

// A stubborn fold may cut the same faces even as its intersection shrinks.
// Measure the common interval on the line where the two planes intersect.
// Only used on confirmed crossings, never in the animation hot path.
function crossingLengths(p: T.Vector3[]) {
  const a = new T.Plane(), b = new T.Plane(), axis = new T.Vector3()
  let lo = 0, hi = 0
  function clip(u: T.Vector3, v: T.Vector3, plane: T.Plane) {
    const d = plane.distanceToPoint(u), e = plane.distanceToPoint(v)
    if (d*e > 0 || d === e) return
    const x = u.dot(axis), t = x + (v.dot(axis)-x)*d/(d-e)
    lo = Math.min(lo,t)
    hi = Math.max(hi,t)
  }
  function interval(f: Face, plane: T.Plane) {
    lo = Infinity
    hi = -Infinity
    clip(p[f.a],p[f.b],plane)
    clip(p[f.b],p[f.c],plane)
    clip(p[f.c],p[f.a],plane)
  }
  return (f: Face, g: Face) => {
    a.setFromCoplanarPoints(p[f.a],p[f.b],p[f.c])
    b.setFromCoplanarPoints(p[g.a],p[g.b],p[g.c])
    axis.crossVectors(a.normal,b.normal).normalize()
    interval(f,b)
    const start = lo, end = hi
    interval(g,a)
    return Math.max(0,Math.min(end,hi)-Math.max(start,lo))
  }
}

function nearby(box: T.Box3, node: Tree, faces: Face[], result: Face[]) {
  if (!node.box.intersectsBox(box)) return
  if (node.left && node.right) {
    nearby(box, node.left, faces, result)
    nearby(box, node.right, faces, result)
  } else {
    for (let i = node.first; i < node.end; i++) if (faces[i].box.intersectsBox(box)) result.push(faces[i])
  }
}

// Bind pose only. Try moving a single weld along its Laplacian and the
// incident normals. Prioritize fewer crossed faces in the entire
// neighbourhood. For residual skirt knots, break ties by total cut length.
function repairSeams(s: Surface, rest: T.Vector3[], neighbours: Set<number>[], skirt: boolean) {
  const { p, faces } = s
  const incidence = p.map(() => [] as Face[])
  for (const f of faces) {
    incidence[f.a].push(f)
    incidence[f.b].push(f)
    incidence[f.c].push(f)
  }
  const box = new T.Box3(), normal = new T.Vector3(), mean = new T.Vector3()
  const next = new T.Vector3(), start = new T.Vector3(), near: Face[] = []
  const offsets = [.00035,.002,.005,.009]
  const length = crossingLengths(p)
  for (let pass = 0; pass < (skirt ? 10 : 4); pass++) {
    const refine = pass >= 4
    refit(s.root,faces,p)
    const targets = new Set<number>()
    for (const f of faces) {
      near.length = 0
      nearby(f.box,s.root,faces,near)
      for (const g of near) if (g !== f && crosses(f,g,p)) {
        targets.add(f.a).add(f.b).add(f.c)
        break
      }
    }
    let changed = false
    for (const i of targets) {
      const fan = incidence[i], point = p[i]
      near.length = 0
      box.makeEmpty()
      for (const face of fan) box.union(face.box)
      // The tree is refitted once per pass. Both ends can travel 9 mm.
      nearby(box.expandByScalar(.018),s.root,faces,near)
      let bestLength = Infinity, distance = 0
      function crossings(limit: number) {
        for (const f of fan) bounds(f,p)
        let count = 0
        distance = 0
        for (let j = 0; j < fan.length; j++) for (const g of near) {
          const f = fan[j]
          if (!f.box.intersectsBox(g.box)) continue
          if ((g.a === i || g.b === i || g.c === i) && fan.indexOf(g) <= j) continue
          if (!crosses(f,g,p)) continue
          count++
          if (refine) distance += length(f,g)
          if (count > limit || (count === limit && distance >= bestLength)) return count
        }
        return count
      }
      let score = crossings(Infinity)
      if (!score) continue
      bestLength = distance
      start.copy(point)
      next.copy(point)
      function trial(direction: T.Vector3, scale: number) {
        if (!score) return
        point.copy(start).addScaledVector(direction,scale).sub(rest[i]).clampLength(0,refine ? .018 : .014).add(rest[i])
        const hits = crossings(score)
        if (hits < score || (hits === score && distance < bestLength-1e-6)) {
          next.copy(point)
          score = hits
          bestLength = distance
          changed = true
        }
      }
      mean.set(0,0,0)
      for (const j of neighbours[i]) mean.add(p[j])
      mean.divideScalar(neighbours[i].size).sub(start).clampLength(0,.003)
      trial(mean,.35)
      trial(mean,1)
      point.copy(start)
      for (const f of fan) {
        if (!score) break
        normal.crossVectors(x.subVectors(p[f.b],p[f.a]),y.subVectors(p[f.c],p[f.a])).normalize()
        for (const d of offsets) {
          trial(normal,d)
          trial(normal,-d)
        }
        point.copy(start)
      }
      if (refine && score) {
        // A corner can be trapped between nearly parallel panels. Slide
        // along its edges or release tension towards the original weld.
        normal.subVectors(start,rest[i]).normalize()
        for (const d of offsets) { trial(normal,d); trial(normal,-d) }
        for (const j of neighbours[i]) {
          normal.subVectors(p[j],start).normalize()
          for (const d of offsets) { trial(normal,d); trial(normal,-d) }
        }
      }
      point.copy(next)
      for (const f of fan) bounds(f,p)
    }
    if (!targets.size) break
    if (!changed) {
      if (!skirt || refine) break
      // Repeating the same candidates with unchanged inputs cannot help.
      // The next pass starts refinement.
      pass = 3
    }
  }
  if (skirt) stitchSplitCorners(s, rest, neighbours, incidence)
}

// At a split hem two panels can share one end of a seam, with two nearly
// coincident tips at the other end. Independent projections can pull the tips
// apart and trap one panel across the other. Join only an actual remaining
// crossing. Keeping the render vertices separate preserves both UV islands.
function stitchSplitCorners(s: Surface, rest: T.Vector3[], neighbours: Set<number>[], incidence: Face[][]) {
  const { faces, p } = s
  const near: Face[] = [], box = new T.Box3(), joined = new Set<number>()
  const middle = new T.Vector3(), before = new T.Vector3(), after = new T.Vector3()
  const start = new T.Vector3(), end = new T.Vector3()
  function safeFan(i: number) {
    for (const f of incidence[i]) {
      const a = p[f.a === i ? f.b : f.a], b = p[f.c === i ? f.b : f.c]
      x.subVectors(b,a)
      before.crossVectors(x,y.subVectors(p[i],a))
      after.crossVectors(x,y.subVectors(middle,a))
      // Preserve orientation, at least half the projected area and at
      // most twice the area. A collapsed or flipped face is never a fix.
      const area = before.lengthSq()
      if (area < 1e-22 || before.dot(after) < .5*area || after.lengthSq() > 4*area) return false
    }
    return true
  }
  function stitch(i: number, j: number) {
    if (i === j || joined.has(i) || joined.has(j) || neighbours[i].has(j) ||
        rest[i].distanceToSquared(rest[j]) > .002**2 || p[i].distanceToSquared(p[j]) > .008**2) return false
    let common = 0
    for (const k of neighbours[i]) if (neighbours[j].has(k)) common++
    if (common !== 1) return false
    middle.lerpVectors(p[i],p[j],.5)
    if (middle.distanceToSquared(rest[i]) > .018**2 || middle.distanceToSquared(rest[j]) > .018**2 ||
        !safeFan(i) || !safeFan(j)) return false
    const fan = [...incidence[i], ...incidence[j]]
    box.makeEmpty().expandByPoint(middle)
    for (const f of fan) box.union(f.box)
    const candidates: Face[] = []
    nearby(box,s.root,faces,candidates)
    start.copy(p[i]); end.copy(p[j])
    p[i].copy(middle); p[j].copy(middle)
    for (const f of fan) for (const g of candidates) if (f !== g && crosses(f,g,p)) {
      p[i].copy(start); p[j].copy(end)
      return false
    }
    joined.add(i).add(j)
    refit(s.root,faces,p)
    return true
  }
  refit(s.root,faces,p)
  for (const f of faces) {
    near.length = 0
    nearby(f.box,s.root,faces,near)
    for (const g of near) {
      if (g === f || !crosses(f,g,p)) continue
      for (const i of [f.a,f.b,f.c]) {
        if (stitch(i,g.a) || stitch(i,g.b) || stitch(i,g.c)) break
      }
    }
  }
}

/** Resolve pre-existing crossed folds before deriving drape weights. Smooth
 * only the contact patch and its one-ring, then project and repair seams. */
export function untanglePleats(g: T.BufferGeometry, skirt = false) {
  if (!g.index) return
  const s = surface(g), { p, faces } = s
  const rest = p.map(v => v.clone()), prev = p.map(v => v.clone())
  const neighbours = p.map(() => new Set<number>()), touched = new Float32Array(p.length)
  for (const { a,b,c } of faces) {
    neighbours[a].add(b).add(c)
    neighbours[b].add(a).add(c)
    neighbours[c].add(a).add(b)
  }
  function mark(i: number) {
    touched[i] = 1
    for (const j of neighbours[i]) touched[j] = Math.max(.45, touched[j])
  }
  const tmp = new T.Vector3()
  for (let pass = 0; pass < 24; pass++) {
    if (pass) refit(s.root, faces, p)
    if (!project(s,s,mark)) break
    if (pass < 15) {
      for (let i = 0; i < p.length; i++) prev[i].copy(p[i])
      for (let i = 0; i < p.length; i++) if (touched[i]) {
        tmp.set(0,0,0)
        for (const j of neighbours[i]) tmp.add(prev[j])
        p[i].lerp(tmp.divideScalar(neighbours[i].size), touched[i] * .38)
        touched[i] *= .9
      }
    }
    for (let i = 0; i < p.length; i++) p[i].sub(rest[i]).clampLength(0,.014).add(rest[i])
  }
  repairSeams(s, rest, neighbours, skirt)
  for (let i = 0; i < p.length; i++) write(s, i, p[i])
  s.attr.needsUpdate = true
}

// Flat binary hierarchy for animation. Bounds and child links fit contiguous
// buffers so the traversal does not chase Box3 objects in the render loop.
function hierarchy(s: Surface) {
  const { faces, p } = s
  const n = faces.length
  const box = new Float64Array(12*n)
  const left = new Uint32Array(n), right = new Uint32Array(n)
  const lo = new Uint32Array(2*n), hi = new Uint32Array(2*n)
  let nodes = 0
  function split(first: number, end: number): number {
    const leaf = end-first <= 1
    const j = leaf ? n+first : ++nodes
    lo[j] = first
    hi[j] = end-1
    if (leaf) return j
    const mid = (first+end) >> 1
    left[j] = split(first,mid)
    right[j] = split(mid,end)
    return j
  }
  if (n) split(0,n)
  function update() {
    for (let i = 0; i < n; i++) {
      const f = faces[i], j = 6*(i+n), a = p[f.a], b = p[f.b], c = p[f.c]
      box[j] = Math.min(a.x,b.x,c.x)
      box[j+1] = Math.max(a.x,b.x,c.x)
      box[j+2] = Math.min(a.y,b.y,c.y)
      box[j+3] = Math.max(a.y,b.y,c.y)
      box[j+4] = Math.min(a.z,b.z,c.z)
      box[j+5] = Math.max(a.z,b.z,c.z)
    }
    for (let i = n-1; i > 0; i--) {
      const j = 6*i, a = 6*left[i], b = 6*right[i]
      for (let k = 0; k < 6; k += 2) {
        box[j+k] = Math.min(box[a+k],box[b+k])
        box[j+k+1] = Math.max(box[a+k+1],box[b+k+1])
      }
    }
  }
  return { p, faces, n, left, right, lo, hi, box, update }
}

type Hierarchy = ReturnType<typeof hierarchy>

// Close neighbouring folds can share a welded corner. Using a separating
// plane on every pair independently often opens one fold by closing another.
// Bind-space near pairs form a small graph. Only accept a normal correction
// if fewer pairs incident to that vertex cross afterwards.
function creases(s: Surface) {
  const { p, faces } = s
  const range = .00135, corner = .00025, guard = .002
  const indices = new Map(faces.map((f,i) => [f,i]))
  const local = faces.map(() => new Set<number>())
  const links = p.map(() => [] as number[])
  const pairs: Face[] = [], near: Face[] = [], active: number[] = []
  const box = new T.Box3(), a = new T.Vector3(), b = new T.Vector3()
  for (let i = 0; i < faces.length; i++) {
    const f = faces[i]
    near.length = 0
    nearby(box.copy(f.box).expandByScalar(guard),s.root,faces,near)
    for (const g of near) {
      const j = indices.get(g)!
      if (i >= j) continue
      const ids = [f.a,f.b,f.c]
      for (const k of [g.a,g.b,g.c]) if (!ids.includes(k)) ids.push(k)
      if (ids.length < 5) continue // adjacent triangles share an entire edge
      let direct = true
      if (ids.length === 5) {
        const pivot = ids.find(k => k !== ids[3] && k !== ids[4] &&
          (k === g.a || k === g.b || k === g.c))!
        const u = p[f.a === pivot ? f.b : f.a], v = p[f.c === pivot ? f.b : f.c]
        const w = p[ids[3]], z = p[ids[4]]
        // Pull back from the common point for this broad-phase test only.
        a.lerpVectors(u,v,.5).lerp(p[pivot],.92)
        b.lerpVectors(w,z,.5).lerp(p[pivot],.92)
        if (!separateFaces(a,u,v,b,w,z,false,corner)) continue
      } else {
        direct = separateFaces(p[f.a],p[f.b],p[f.c],p[g.a],p[g.b],p[g.c],false,range)
        if (!direct && !separateFaces(p[f.a],p[f.b],p[f.c],p[g.a],p[g.b],p[g.c],false,guard)) continue
      }
      for (const k of ids) links[k].push(pairs.length)
      // The outer band guards trial displacements without adding a full
      // scan every frame. Its moving contacts still go through the BVH.
      if (direct) {
        local[i].add(j)
        active.push(pairs.length)
      }
      pairs.push(f,g)
    }
  }
  const seen = new Uint8Array(p.length), normal = new T.Vector3()
  // Small tips can be sandwiched between two panels. Try a short
  // clearance before doubling the displacement along the opposing normal.
  const steps = [.00008,.0002,.0004,.0008,.0016,.0019]
  function score(k: number, limit: number) {
    let count = 0
    for (const i of links[k]) {
      if (crosses(pairs[i],pairs[i+1],p) && ++count >= limit) break
    }
    return count
  }
  function move(k: number, face: Face) {
    if (seen[k]) return
    seen[k] = 1
    let best = score(k,Infinity)
    if (!best) return
    const v = p[k], o = p[face.a]
    normal.crossVectors(x.subVectors(p[face.b],o),y.subVectors(p[face.c],o)).normalize()
    a.copy(v)
    b.copy(v)
    for (const d of steps) {
      for (let sign = 1; sign >= -1; sign -= 2) {
        v.copy(a).addScaledVector(normal,d*sign)
        const trial = score(k,best)
        if (trial < best) {
          best = trial
          b.copy(v)
          if (!best) return
        }
      }
    }
    v.copy(b)
  }
  return {
    local,
    solve() {
      seen.fill(0)
      let hits = 0
      for (const i of active) {
        const f = pairs[i], g = pairs[i+1]
        if (!crosses(f,g,p)) continue
        hits++
        move(f.a,g); move(f.b,g); move(f.c,g)
        move(g.a,f); move(g.b,f); move(g.c,f)
      }
      return hits
    },
  }
}

function candidates(s: Hierarchy, t: Hierarchy, local?: Set<number>[]) {
  const p = s.p, q = t.p, self = s === t
  const a = s.box, b = t.box
  // Refresh a strip of the skirt hierarchy each step. The contact lists hold
  // triangle ids only. Every listed pair is tested in this frame's pose.
  const batches: { root: number; pairs: number[] }[] = []
  function partition(i: number, levels: number) {
    if (!levels || i >= s.n) return batches.push({ root: i, pairs: [] })
    partition(s.left[i], levels-1)
    partition(s.right[i], levels-1)
  }
  // Small patches are inexpensive to scan in full. The main skirt refreshes
  // in four steps, with a full traversal when either layer changes abruptly.
  partition(1,s.n < 128 ? 0 : 2)
  let pairs: number[], cursor = -1
  const margin = self ? .00045 : .0012
  function visit(i: number, j: number) {
    if (self && i === j) {
      if (i >= s.n) return
      visit(s.left[i], s.left[i])
      visit(s.left[i], s.right[i])
      visit(s.right[i], s.right[i])
      return
    }
    // The four strips all search the whole tree. Each self pair belongs
    // to the strip of its smaller face id. Cull reverse subtrees early.
    if (self && s.lo[i] >= s.hi[j]) return
    const h = 6*i, k = 6*j
    if (a[h] > b[k+1]+margin || b[k] > a[h+1]+margin || a[h+2] > b[k+3]+margin ||
        b[k+2] > a[h+3]+margin || a[h+4] > b[k+5]+margin || b[k+4] > a[h+5]+margin) return
    if (i < s.n && (j >= t.n || a[h+1]+a[h+3]+a[h+5]-a[h]-a[h+2]-a[h+4] >
        b[k+1]+b[k+3]+b[k+5]-b[k]-b[k+2]-b[k+4])) {
      visit(s.left[i], j)
      visit(s.right[i], j)
      return
    }
    if (j < t.n) {
      visit(i, t.left[j])
      visit(i, t.right[j])
      return
    }
    const f = s.faces[i-s.n], g = t.faces[j-t.n]
    if (self && (f.a === g.a || f.a === g.b || f.a === g.c ||
        f.b === g.a || f.b === g.b || f.b === g.c || f.c === g.a || f.c === g.b || f.c === g.c)) return
    // Local contacts have their own complete per-frame test. The hierarchy
    // remains responsible for folds that were separated in the bind pose.
    if (local?.[i-s.n].has(j-t.n)) return
    if (separateFaces(p[f.a],p[f.b],p[f.c],q[g.a],q[g.b],q[g.c],!self,margin)) pairs.push(i-s.n, j-t.n)
  }
  return (reset: boolean, ticks: number) => {
    if (!s.n || !t.n) return 0
    let hits = 0
    for (let k = 0; k < batches.length; k++) {
      pairs = batches[k].pairs
      // Catch up every due strip in the current pose, including after
      // several simulation steps without a draw. Never age a cache entry
      // more than four ticks or carry a stale pair across a large jump.
      if (cursor < 0 || reset || (k-cursor+batches.length)%batches.length < ticks) {
        pairs.length = 0
        visit(batches[k].root,1)
      }
      for (let i = 0; i < pairs.length; i += 2) {
        const f = s.faces[pairs[i]], g = t.faces[pairs[i+1]]
        if (separateFaces(p[f.a],p[f.b],p[f.c],q[g.a],q[g.b],q[g.c],!self)) hits++
      }
    }
    cursor = (cursor+ticks) % batches.length
    return hits
  }
}

function driver(g: T.BufferGeometry, palette: T.Matrix4[], obstacle: boolean) {
  const s = surface(g, obstacle), { p, ids } = s
  const joints = g.getAttribute('skinIndex'), weights = g.getAttribute('skinWeight')
  const rest = p.map(v => v.clone()), original = p.map(v => v.clone())
  // Skin weights are fixed when the garment is fitted. Cache only nonzero
  // influences, preserving their summation order and live palette indices.
  const offsets = new Uint32Array(p.length + 1), bones = new Uint32Array(p.length * 4)
  const masks = new Float64Array(p.length * 4)
  let count = 0
  for (let i = 0; i < p.length; i++) {
    for (let j = 0; j < 4; j++) {
      const w = weights.getComponent(ids[i][0], j)
      if (!w) continue
      bones[count] = joints.getComponent(ids[i][0], j)
      masks[count++] = w
    }
    offsets[i+1] = count
  }
  const blend = p.map(() => new T.Matrix3())
  const delta = new T.Vector3(), inv = new T.Matrix3()
  if (!obstacle && s.attr instanceof T.BufferAttribute) s.attr.setUsage(T.DynamicDrawUsage)
  return {
    tree: hierarchy(s),
    creases: obstacle ? undefined : creases(s),
    update() {
      let reset = false
      for (let i = 0; i < p.length; i++) {
        let a=0,b=0,c=0,d=0,e=0,f=0,h=0,l=0,m=0,tx=0,ty=0,tz=0
        for (let j = offsets[i]; j < offsets[i+1]; j++) {
          const n = palette[bones[j]].elements, w = masks[j]
          a += w*n[0]; b += w*n[4]; c += w*n[8]; tx += w*n[12]
          d += w*n[1]; e += w*n[5]; f += w*n[9]; ty += w*n[13]
          h += w*n[2]; l += w*n[6]; m += w*n[10]; tz += w*n[14]
        }
        blend[i].set(a,b,c,d,e,f,h,l,m)
        p[i].copy(rest[i]).applyMatrix3(blend[i])
        p[i].x += tx
        p[i].y += ty
        p[i].z += tz
        if (original[i].distanceToSquared(p[i]) > .15*.15) reset = true
        original[i].copy(p[i])
      }
      this.tree.update()
      return reset
    },
    commit() {
      for (let i = 0; i < p.length; i++) {
        delta.subVectors(p[i], original[i])
        if (delta.lengthSq() > 0 && Math.abs(blend[i].determinant()) > 1e-6) {
          delta.applyMatrix3(inv.copy(blend[i]).invert()).clampLength(0,.002)
          write(s, i, delta.add(rest[i]))
        } else write(s, i, rest[i])
      }
      s.attr.needsUpdate = true
    },
  }
}

// Reconstruct each pose from the same draped bind coordinates. Clamp only the
// contact correction. Inverting the weighted derivative keeps seams together.
export function pleatContact(skirt: T.BufferGeometry, layers: T.BufferGeometry[], palette: T.Matrix4[]) {
  if (!skirt.index) return
  const moving = driver(skirt, palette, false)
  const fixed = layers.filter(g => g.index).map(g => driver(g, palette, true))
  const seams = moving.creases!
  const folds = candidates(moving.tree, moving.tree, seams.local)
  const pairs = fixed.map(other => candidates(moving.tree, other.tree))
  return (ticks = 1) => {
    const reset = moving.update()
    const self = folds(reset,ticks) + seams.solve()
    let layer = 0
    if (self) moving.tree.update()
    for (let i = 0; i < fixed.length; i++) {
      const jump = fixed[i].update()
      layer += pairs[i](reset || jump,ticks)
    }
    moving.commit()
    return { self, layer }
  }
}
