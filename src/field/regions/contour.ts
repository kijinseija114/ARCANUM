import * as T from 'three'
import type { Vec3 } from '../../contracts'
import type { Height } from './height'

// A decal's plane rotates -90° around X. Its local Z therefore becomes
// world Y, and local Y points north. Only rebuild on a change of site.
export function contour(plane: T.PlaneGeometry, centre: Vec3, scale: number, height: Height) {
  const vertices = plane.getAttribute('position')
  for (let i = 0; i < vertices.count; i++) {
    const x = centre.x + scale * vertices.getX(i)
    const z = centre.z - scale * vertices.getY(i)
    vertices.setZ(i, height(x, z) / scale)
  }
  vertices.needsUpdate = true
  plane.computeBoundingSphere()
}
