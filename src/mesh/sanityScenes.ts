import { BoxGeometry, PlaneGeometry, BufferGeometry, ConeGeometry, CylinderGeometry, ExtrudeGeometry, Quaternion, Shape, SphereGeometry, Vector2, Vector3 } from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import type { TriangleMesh } from './triangleMesh.ts';

/**
 * Simple scenes whose flow under uniform vertical rain can be worked out by
 * hand, to check the flow against. Units are arbitrary; y is up. Every scene
 * sits on y = 0 unless noted, and nothing lies below it, so water dripping
 * from its lowest parts leaves the mesh.
 */

/** Rain per unit of horizontal area in every prediction below. */
export const RAIN_INTENSITY = 1;

/**
 * A sphere of radius 1 centred at y = 1. Water runs down the meridians: the
 * water crossing the circle at polar angle θ from the top is the rain on the
 * cap above it, π sin²θ, so per unit length of that circle it is sin θ / 2.
 * Below the equator no rain falls and the flow per meridian stays the same
 * until the surface faces down steeply enough to drip.
 */
export const sphereScene = { center: [0, 1, 0], radius: 1 } as const;

export function createSphere(): TriangleMesh {
  const { center, radius } = sphereScene;
  const g = new SphereGeometry(radius, 128, 64);
  g.translate(center[0], center[1], center[2]);
  return toMesh(g);
}

/**
 * A closed cone of base radius 1 standing on y = 0. Water runs straight down
 * the generators: at horizontal radius r the water crossing the circle is
 * π r², so per unit length of that circle it is r / 2. At the base it drips
 * off the edge.
 */
export const coneScene = { radius: 1, height: 2 } as const;

export function createCone(height: number = coneScene.height): TriangleMesh {
  const { radius } = coneScene;
  const g = new ConeGeometry(radius, height, 256, 32);
  g.translate(0, height / 2, 0);
  return toMesh(g);
}

/**
 * A 45° cone of radius 1 and height 1 on a post, its base at y = 0.6, above
 * a square plate 3 wide whose top is at y = 0. The cone's side meets its base
 * too sharply for water to wrap round, so all the rain on the cone, π,
 * reaches the rim and drips from it, landing on the plate in a ring just
 * outside radius 1.
 */
export const coneOnPostScene = { coneHeight: 1, baseHeight: 0.6, postRadius: 0.15, plateSize: 3, plateThickness: 0.1 } as const;

export function createConeOnPost(): TriangleMesh {
  const { coneHeight, baseHeight, postRadius, plateSize, plateThickness } = coneOnPostScene;
  const cone = new ConeGeometry(coneScene.radius, coneHeight, 256, 32);
  cone.translate(0, baseHeight + coneHeight / 2, 0);
  // The post's caps would lie in the cone's base and the plate's top.
  const post = new CylinderGeometry(postRadius, postRadius, baseHeight, 64, 16, true);
  post.translate(0, baseHeight / 2, 0);
  const plate = new BoxGeometry(plateSize, plateThickness, plateSize, 32, 1, 32);
  plate.translate(0, -plateThickness / 2, 0);
  return toMesh(mergeGeometries([cone.toNonIndexed(), post.toNonIndexed(), plate.toNonIndexed()]));
}

/**
 * A rod pushed into the side of a closed upright cylinder, the way the Utah
 * teapot's handle passes through its body without being joined to it.
 *
 * The cylinder has radius 1 and height 2 on y = 0. The rod, of radius 0.12,
 * runs in the x-y plane on the -x side. `towards` slopes it down into the
 * wall at 20° below the horizontal; `away` slopes it up into the wall. Both
 * enter the wall at height 1.2 and run on 0.5 inside it, as the teapot's
 * handle does; `joined` stops the rod at the wall instead, with no part
 * inside, as a modelled seam would.
 *
 * Expected, with uniform rain and no sheltering:
 * - The top cap's rain, π, runs over its edge and down the wall evenly:
 *   1/2 per unit length of the rim, on the far side of the cylinder too.
 * - Water on the rod follows the steepest descent, which on a rod sloping
 *   at 20° runs mostly round it, not along it, and drips once the surface
 *   faces down by more than the drip threshold. Integrating that path from
 *   one spacing off the crest, water moves only about 0.15 along the rod
 *   before it drips, so only the rain on the last stretch of a `towards` rod
 *   reaches the wall. Nothing in the flow model holds water to the rod's
 *   underside, as surface tension would.
 * - In `away` the rod's water runs away from the wall and drips off.
 * - Water on the part of the rod inside the cylinder is inside a closed
 *   solid. Wherever it drips, it must not land on a surfel far from where
 *   its drop hits.
 */
export type RodVariant = 'towards' | 'away' | 'joined';

export const rodScene = {
  cylinderRadius: 1,
  cylinderHeight: 2,
  rodRadius: 0.12,
  junctionHeight: 1.2,
  slopeDegrees: 20,
  /** Length of the rod outside the wall, along its axis. */
  outsideLength: 1.1,
  /** Length of the rod inside the cylinder, along its axis. */
  insideLength: 0.5,
} as const;

export function createRodIntoCylinder(variant: RodVariant): TriangleMesh {
  const { cylinderRadius, cylinderHeight, rodRadius, junctionHeight, slopeDegrees, outsideLength, insideLength } = rodScene;
  const cylinder = new CylinderGeometry(cylinderRadius, cylinderRadius, cylinderHeight, 256, 32);
  cylinder.translate(0, cylinderHeight / 2, 0);

  // The rod's axis points from its free end into the wall.
  const slope = ((variant === 'away' ? -1 : 1) * slopeDegrees * Math.PI) / 180;
  const axis = new Vector3(Math.cos(slope), -Math.sin(slope), 0);
  const junction = new Vector3(-cylinderRadius, junctionHeight, 0);
  const inside = variant === 'joined' ? 0 : insideLength;
  const start = junction.clone().addScaledVector(axis, -outsideLength);
  const end = junction.clone().addScaledVector(axis, inside);
  const length = outsideLength + inside;
  // A joined rod is open where it meets the wall.
  const rod = new CylinderGeometry(rodRadius, rodRadius, length, 48, 64, variant === 'joined');
  rod.applyQuaternion(new Quaternion().setFromUnitVectors(new Vector3(0, 1, 0), axis));
  const middle = start.clone().add(end).multiplyScalar(0.5);
  rod.translate(middle.x, middle.y, middle.z);
  return toMesh(mergeGeometries([cylinder.toNonIndexed(), rod.toNonIndexed()]));
}

/**
 * A blade above a plate. The blade is a wedge 1 long (x) and 1 wide (z):
 * its top slopes down 20° towards +x to a 40° knife edge along x = 0.5 at
 * height `edgeHeight`, its underside slopes back up, and flat end caps close
 * it at z = ±0.5. The plate, 2 × 0.1 × 2, has its top at y = 0. Water on
 * the blade's top reaches the edge all along it, and should drip from where
 * it arrives onto the plate in a line under the edge, not run along the
 * edge to its ends.
 */
export const bladeScene = { edgeHeight: 0.5, edgeAngleDegrees: 40, length: 1, width: 1, plateSize: 2, plateThickness: 0.1 } as const;

export function createBladeOverPlate(): TriangleMesh {
  const { edgeHeight, edgeAngleDegrees, length, width, plateSize, plateThickness } = bladeScene;
  const rise = length * Math.tan(((edgeAngleDegrees / 2) * Math.PI) / 180);
  const tip = length / 2;
  const shape = new Shape([
    new Vector2(-tip, edgeHeight - rise),
    new Vector2(tip, edgeHeight),
    new Vector2(-tip, edgeHeight + rise),
  ]);
  const blade = new ExtrudeGeometry(shape, { depth: width, bevelEnabled: false });
  blade.translate(0, 0, -width / 2);
  const plate = new BoxGeometry(plateSize, plateThickness, plateSize);
  plate.translate(0, -plateThickness / 2, 0);
  return toMesh(mergeGeometries([blade.toNonIndexed(), plate.toNonIndexed()]));
}

/**
 * A flat plate 1 wide and 2 long, tilted 70° from the horizontal, its lower
 * edge on y = 0 and facing +z. Uniform rain lands evenly on it and runs
 * straight down, so without patina the water per unit width grows linearly
 * down the plate and is the same everywhere across it; any streak is sampling
 * noise or feedback. Used to check that patina streaks keep the same spacing
 * when the surfel spacing changes.
 */
export const wallScene = { width: 1, length: 2, tiltDegrees: 70 } as const;

export function createWall(): TriangleMesh {
  const { width, length, tiltDegrees } = wallScene;
  const g = new PlaneGeometry(width, length, 64, 128);
  g.translate(0, length / 2, 0);
  g.rotateX(-(90 - tiltDegrees) * Math.PI / 180);
  return toMesh(g);
}

function toMesh(geometry: BufferGeometry): TriangleMesh {
  const g = geometry.index ? geometry : indexed(geometry);
  return {
    positions: new Float32Array(g.getAttribute('position').array),
    normals: new Float32Array(g.getAttribute('normal').array),
    indices: new Uint32Array(g.index!.array),
  };
}

function indexed(geometry: BufferGeometry): BufferGeometry {
  const count = geometry.getAttribute('position').count;
  geometry.setIndex(Array.from({ length: count }, (_, i) => i));
  return geometry;
}
