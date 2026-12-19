import * as THREE from 'three';
import type { OrbitControls } from 'three/addons/controls/OrbitControls.js';
import type { FixedView } from './controls.ts';

/** Where each fixed view looks from, relative to the mesh's centre; y is up. */
const VIEW_DIRECTIONS: Record<FixedView, THREE.Vector3> = {
  front: new THREE.Vector3(0, 0, 1),
  side: new THREE.Vector3(1, 0, 0),
  threeQuarter: new THREE.Vector3(1, 0.8, 1.4).normalize(),
};

export function isFixedView(name: string | null): name is FixedView {
  return name !== null && name in VIEW_DIRECTIONS;
}

/**
 * Puts the camera on a fixed view, far enough out that the bounding sphere
 * fits the narrower of the two fields of view.
 */
export function placeCamera(camera: THREE.PerspectiveCamera, controls: OrbitControls, sphere: THREE.Sphere, view: FixedView): void {
  const vertical = THREE.MathUtils.degToRad(camera.fov);
  const horizontal = 2 * Math.atan(Math.tan(vertical / 2) * camera.aspect);
  const distance = (1.05 * sphere.radius) / Math.sin(Math.min(vertical, horizontal) / 2);
  controls.target.copy(sphere.center);
  camera.position.copy(sphere.center).addScaledVector(VIEW_DIRECTIONS[view], distance);
  camera.near = sphere.radius / 100;
  camera.far = distance + sphere.radius * 20;
  camera.updateProjectionMatrix();
  controls.update();
}
