import { BufferAttribute, BufferGeometry, Mesh, ShaderMaterial } from 'three';
import { NO_LANDING } from '../../src/flow/dripLanding.ts';
import { SurfelFate } from '../../src/flow/flowGraph.ts';
import { uniformRain } from '../../src/flow/routing.ts';
import { sampleSurfels } from '../../src/surfels/sampling.ts';
import { choice, element, reportFailure, setStatus, stillness } from '../shared/controls.ts';
import { Drops } from '../shared/drops.ts';
import { flowGraphOf } from '../shared/flow.ts';
import { clay } from '../shared/geometry.ts';
import { Stage } from '../shared/stage.ts';
import { createSlab } from './slab.ts';

/**
 * A slab with two hollows. The simulation treats every dip as already full:
 * `fill` in the flow graph is the height of the water at each surfel. The
 * other setting stops the water where it enters a dip, as routing without
 * that step would.
 */
type Dips = 'filled' | 'empty';
const SPACING = 0.0055;
/** Surfels in a pond that is one of the slab's hollows. */
const SMALLEST_POND = 12;

function start(): void {
  const { mesh, heightAt } = createSlab();
  const surfels = sampleSurfels(mesh, { spacing: SPACING, seed: 1 });
  const { count, positions, normals, areas } = surfels;
  const rain = uniformRain(normals, areas);
  const graph = flowGraphOf({ positions, normals, areas, spacing: SPACING, dripLanding: new Int32Array(count).fill(NO_LANDING) });
  const { fate, offsets, targets, fractions, order, pond, fill } = graph;

  // Without filling, a dip's surfels have nowhere to send their water.
  // The few surfels that lie low only by chance of the sampling are left alone.
  const sizes = new Map<number, number>();
  for (const id of pond) sizes.set(id, (sizes.get(id) ?? 0) + 1);
  const inHollow = pond.map((id) => (id >= 0 && sizes.get(id)! >= SMALLEST_POND ? id : -1));
  const stops = fate.slice();
  for (let i = 0; i < count; i++) if (inHollow[i] >= 0) stops[i] = SurfelFate.pool;
  let caught = 0;
  const water = Float64Array.from(rain);
  for (const i of order) {
    if (stops[i] === SurfelFate.pool) caught += water[i];
    else for (let k = offsets[i]; k < offsets[i + 1]; k++) water[targets[k]] += water[i] * fractions[k];
  }
  const caughtShare = caught / rain.reduce((a, b) => a + b, 0);

  // Drops ride on the water where it stands.
  const afloat = positions.slice();
  for (let i = 0; i < count; i++) afloat[3 * i + 1] = Math.max(positions[3 * i + 1], fill[i]);
  const landedRain = Float32Array.from(rain, (r, i) => r / areas[i]);
  const look = { count: 420, size: 0.0034, speed: 0.06, gravity: 0.6 };
  const drops = {
    filled: new Drops({ positions: afloat, normals, areas, landedRain, spacing: SPACING }, look),
    empty: new Drops({ positions, normals, areas, landedRain, spacing: SPACING }, look),
  };
  drops.filled.follow({ fate, offsets, targets, fractions });
  drops.empty.follow({ fate: stops, offsets, targets, fractions });

  const level = { value: 0 };
  const pools = waterSurfaces(inHollow, positions, fill, heightAt, level);
  let dips: Dips = 'filled';
  const stage = new Stage({ halfWidth: 0.25, halfHeight: 0.15, lookAt: 0.055, rise: 0.62, turn: 0.45 }, (seconds) => {
    if (stillness) return false;
    // The water rises only for show: the simulation starts with full dips.
    if (dips === 'filled') level.value = Math.min(1, level.value + seconds / 5);
    drops[dips].step(seconds);
    // Until the dips are full, water stops in them.
    drops.filled.follow({ fate: level.value < 1 ? stops : fate, offsets, targets, fractions });
    return true;
  });
  const show = () => {
    level.value = dips === 'filled' && stillness ? 1 : 0;
    pools.visible = dips === 'filled';
    drops.filled.points.visible = dips === 'filled' && !stillness;
    drops.empty.points.visible = dips === 'empty' && !stillness;
    element('share').textContent = dips === 'filled'
      ? 'Once the dips are full, all the rain runs off.'
      : `The two dips keep ${Math.round(100 * caughtShare)}% of the rain.`;
    stage.draw();
  };
  choice<Dips>('dips', dips, (value) => { dips = value; show(); });
  stage.add(clay(mesh), pools, drops.filled.points, drops.empty.points);
  show();
  setStatus(null);
}

/** A flat sheet of water for each pond, rising from its lowest point to its rim. */
function waterSurfaces(pond: Int32Array, positions: Float32Array, fill: Float64Array, heightAt: (x: number, z: number) => number, level: { value: number }): Mesh {
  const members = new Map<number, number[]>();
  pond.forEach((id, i) => { if (id >= 0) members.set(id, [...(members.get(id) ?? []), i]); });
  const vertices: number[] = [], ground: number[] = [], bottoms: number[] = [];
  const cell = 0.0012;
  for (const surfels of members.values()) {
    const xs = surfels.map((i) => positions[3 * i]), zs = surfels.map((i) => positions[3 * i + 2]);
    const surface = fill[surfels[0]], bottom = Math.min(...surfels.map((i) => positions[3 * i + 1]));
    const near = (x: number, z: number) => surfels.some((i) => Math.hypot(positions[3 * i] - x, positions[3 * i + 2] - z) < 1.6 * SPACING);
    for (let x = Math.min(...xs) - SPACING; x < Math.max(...xs) + SPACING; x += cell) {
      for (let z = Math.min(...zs) - SPACING; z < Math.max(...zs) + SPACING; z += cell) {
        if (!near(x + cell / 2, z + cell / 2)) continue;
        for (const [a, b] of [[0, 0], [0, 1], [1, 0], [1, 0], [0, 1], [1, 1]]) {
          const vx = x + a * cell, vz = z + b * cell;
          vertices.push(vx, surface, vz);
          ground.push(heightAt(vx, vz));
          bottoms.push(bottom);
        }
      }
    }
  }
  const geometry = new BufferGeometry();
  geometry.setAttribute('position', new BufferAttribute(new Float32Array(vertices), 3));
  geometry.setAttribute('ground', new BufferAttribute(new Float32Array(ground), 1));
  geometry.setAttribute('bottom', new BufferAttribute(new Float32Array(bottoms), 1));
  const water = new Mesh(geometry, new ShaderMaterial({
    transparent: true, depthWrite: false, side: 2, uniforms: { level },
    vertexShader: `
      attribute float ground, bottom;
      uniform float level;
      varying float depth;
      void main() {
        float height = mix(bottom, position.y, level);
        depth = height - ground;
        gl_Position = projectionMatrix * modelViewMatrix * vec4(position.x, height, position.z, 1.0);
      }`,
    fragmentShader: `
      varying float depth;
      void main() {
        if (depth <= 0.0) discard;
        gl_FragColor = vec4(mix(vec3(0.36, 0.62, 0.74), vec3(0.05, 0.30, 0.52), smoothstep(0.0, 0.014, depth)), mix(0.55, 0.9, smoothstep(0.0, 0.01, depth)));
      }`,
  }));
  water.frustumCulled = false;
  return water;
}

try { start(); } catch (error) { reportFailure(error); }
