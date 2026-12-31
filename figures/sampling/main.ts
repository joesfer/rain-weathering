import { BufferAttribute, BufferGeometry, Points, ShaderMaterial } from 'three';
import { createTeapot } from '../../src/mesh/teapot.ts';
import { surfaceArea } from '../../src/mesh/triangleMesh.ts';
import { createRandom } from '../../src/random.ts';
import { distanceSquared, normalsAgree } from '../../src/surfels/surfels.ts';
import { samplePointsOnSurface, sampleSurfels } from '../../src/surfels/sampling.ts';
import { buildGrid } from '../../src/surfels/spatialGrid.ts';
import { choice, element, Player, reportFailure, setStatus, stillness } from '../shared/controls.ts';
import { clay } from '../shared/geometry.ts';
import { pixelsPerUnit, Stage } from '../shared/stage.ts';
import { TEAPOT_FRAMING } from '../shared/teapotFraming.ts';

/**
 * Dart throwing on the teapot. Replaying the sampler's own stream of random
 * points shows which it kept; then every point goes to its nearest surfel,
 * which measures the area each one stands for.
 */
const SPACING = 0.012;
const SEED = 1;
/** Candidates per spacing squared, as in `sampleSurfels`. */
const DENSITY = 16;

type Chosen = 'spaced' | 'random';
let chosen: Chosen = 'spaced';

const mesh = createTeapot();
const surfels = sampleSurfels(mesh, { spacing: SPACING, seed: SEED, candidateDensity: DENSITY });
const total = Math.ceil((DENSITY * surfaceArea(mesh)) / SPACING ** 2);
const candidates = samplePointsOnSurface(mesh, total, createRandom(SEED));

// The surfels are the kept candidates, in the order they came.
const kept = new Float32Array(total);
const keptUpTo = new Uint32Array(total + 1);
for (let c = 0, s = 0; c < total; c++) {
  if (s < surfels.count && distanceSquared(candidates.positions, c, surfels.positions, s) === 0) { kept[c] = 1; s++; }
  keptUpTo[c + 1] = s;
}
if (keptUpTo[total] !== surfels.count) reportFailure('the points do not match the surfels');

const PATCH_COLOURS = [[0.12, 0.44, 0.39], [0.80, 0.44, 0.20], [0.24, 0.42, 0.66], [0.72, 0.60, 0.16], [0.56, 0.30, 0.50], [0.42, 0.58, 0.28]];
/** A colour for each surfel's patch, of the nearest surfel to each candidate. */
const patch = new Float32Array(3 * total);
const grid = buildGrid(SPACING, surfels.positions, surfels.count);
for (let c = 0; c < total; c++) {
  let nearest = -1, least = Infinity;
  const p = candidates.positions;
  grid.forEachNear(p[3 * c], p[3 * c + 1], p[3 * c + 2], (s) => {
    const d = distanceSquared(p, c, surfels.positions, s);
    if (d < least && normalsAgree(candidates.normals, c, surfels.normals, s)) { least = d; nearest = s; }
  });
  patch.set(PATCH_COLOURS[nearest % PATCH_COLOURS.length], 3 * c);
}

const geometry = new BufferGeometry();
geometry.setAttribute('position', new BufferAttribute(candidates.positions, 3));
geometry.setAttribute('facing', new BufferAttribute(candidates.normals, 3));
geometry.setAttribute('patchColour', new BufferAttribute(patch, 3));
geometry.setAttribute('kept', new BufferAttribute(kept, 1));
const material = new ShaderMaterial({
  transparent: true,
  uniforms: { pixelsPerUnit, thrown: { value: 0 }, fresh: { value: 1 }, measured: { value: 0 }, random: { value: 0 } },
  vertexShader: `
    attribute vec3 facing, patchColour;
    attribute float kept;
    /** How many points are thrown, how many of those are recent, and how many are measured. */
    uniform float pixelsPerUnit, thrown, fresh, measured, random;
    varying vec4 colour;
    void main() {
      float index = float(gl_VertexID);
      float age = (thrown - index) / fresh;
      float size = 0.0;
      colour = vec4(0.0);
      if (age > 0.0) {
        if (kept > 0.5 || random > 0.5) {
          colour = vec4(0.10, 0.20, 0.24, 1.0);
          size = 0.0042 * (1.0 + 1.2 * max(0.0, 1.0 - age));
        } else if (index < measured) {
          colour = vec4(patchColour, 1.0);
          size = 0.0056;
        } else if (age < 1.0) {
          colour = vec4(0.80, 0.18, 0.12, 1.0 - age);
          size = 0.0036;
        }
      }
      vec4 view = modelViewMatrix * vec4(position + (kept > 0.5 ? 0.0022 : 0.0006) * facing, 1.0);
      gl_Position = projectionMatrix * view;
      gl_PointSize = size * pixelsPerUnit / gl_Position.w;
      if (size == 0.0) gl_Position = vec4(2.0, 2.0, 2.0, 1.0);
    }`,
  fragmentShader: `
    varying vec4 colour;
    void main() {
      float r = 2.0 * length(gl_PointCoord - 0.5);
      if (r > 1.0) discard;
      gl_FragColor = vec4(colour.rgb, colour.a * smoothstep(1.0, 0.75, r));
    }`,
});
const points = new Points(geometry, material);
points.frustumCulled = false;

/** Share of the slider given to throwing points; the rest measures areas. */
const THROWING = 0.65;
const format = new Intl.NumberFormat('en-GB');

const stage = new Stage(TEAPOT_FRAMING, (seconds) => player.tick(seconds));
const player = new Player({
  end: 1, perSecond: 1 / 20, start: stillness ? THROWING : 0, playing: !stillness, hold: 4,
  changed(at) {
    const u = material.uniforms;
    if (chosen === 'random') {
      // As many points as the sampler keeps, for a fair comparison.
      const thrown = Math.round(surfels.count * Math.min(1, at / THROWING));
      u.random.value = 1;
      u.thrown.value = thrown;
      u.fresh.value = 25;
      u.measured.value = 0;
      element('at').textContent = `${format.format(thrown)} points`;
    } else {
      // Slow at first, to follow single points, then faster and faster.
      const t = Math.min(1, at / THROWING);
      const thrown = Math.round(total * t ** 3);
      u.random.value = 0;
      u.thrown.value = t < 1 ? thrown : 2 * total;
      u.fresh.value = Math.max(6, (total * 3 * t * t) / (THROWING * 20) * 0.4);
      u.measured.value = total * Math.max(0, (at - THROWING) / (1 - THROWING));
      element('at').textContent = at <= THROWING
        ? `${format.format(keptUpTo[Math.min(total, thrown)])} of ${format.format(thrown)} kept`
        : 'Measuring areas';
    }
    stage?.draw();
  },
});
choice<Chosen>('points', chosen, (value) => { chosen = value; player.restart(); });
stage.add(clay(mesh), points);
setStatus(null);
