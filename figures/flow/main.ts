import { BufferAttribute, BufferGeometry, DynamicDrawUsage, Mesh, ShaderMaterial } from 'three';
import { SurfelFate } from '../../src/flow/flowGraph.ts';
import { createTeapot } from '../../src/mesh/teapot.ts';
import { element, Player, reportFailure, setStatus, stillness } from '../shared/controls.ts';
import { flowGraphOf } from '../shared/flow.ts';
import { clay } from '../shared/geometry.ts';
import { loadScene } from '../shared/scene.ts';
import { Stage } from '../shared/stage.ts';
import { TEAPOT_FRAMING } from '../shared/teapotFraming.ts';

/**
 * The sweep that adds water up: surfels take their turn from the top down,
 * each passing on its own rain and everything that reached it. The slider
 * stops the sweep part way, so what is drawn is the sum as it stands then.
 */
function start(scene: Awaited<ReturnType<typeof loadScene>>): void {
  const { positions: p, normals: n, areas, landedRain, spacing } = scene;
  const graph = flowGraphOf(scene);
  const { order, offsets, targets, fractions, fate } = graph;
  const count = areas.length, links = targets.length;
  const rain = landedRain.map((perArea, i) => perArea * areas[i]);

  // Each link is a flat strip on the surface, as wide as its water asks for.
  const corners = new Float32Array(12 * links), across = new Float32Array(12 * links), widths = new Float32Array(4 * links), kinds = new Float32Array(4 * links);
  const indices = new Uint32Array(6 * links);
  for (let i = 0; i < count; i++) {
    for (let k = offsets[i]; k < offsets[i + 1]; k++) {
      const j = targets[k];
      const d = [0, 1, 2].map((c) => p[3 * j + c] - p[3 * i + c]);
      const m = [0, 1, 2].map((c) => n[3 * i + c] + n[3 * j + c]);
      const s = [m[1] * d[2] - m[2] * d[1], m[2] * d[0] - m[0] * d[2], m[0] * d[1] - m[1] * d[0]];
      const length = Math.hypot(...s) || 1;
      for (let v = 0; v < 4; v++) {
        const end = v < 2 ? i : j, side = v % 2 ? 1 : -1;
        for (let c = 0; c < 3; c++) {
          corners[12 * k + 3 * v + c] = p[3 * end + c] + 0.12 * spacing * n[3 * end + c];
          across[12 * k + 3 * v + c] = (side * s[c]) / length;
        }
        // Drops through the air are not part of the net on the surface.
        kinds[4 * k + v] = fate[i] === SurfelFate.drip ? 1 : 0;
      }
      indices.set([0, 1, 2, 2, 1, 3].map((v) => 4 * k + v), 6 * k);
    }
  }
  const geometry = new BufferGeometry();
  geometry.setAttribute('position', new BufferAttribute(corners, 3));
  geometry.setAttribute('across', new BufferAttribute(across, 3));
  geometry.setAttribute('water', new BufferAttribute(widths, 1).setUsage(DynamicDrawUsage));
  geometry.setAttribute('falls', new BufferAttribute(kinds, 1));
  geometry.setIndex(new BufferAttribute(indices, 1));

  /** Water carried by a link that counts as a full-width strip: about the most on the teapot's body. */
  const totalRain = rain.reduce((a, b) => a + b, 0);
  const net = new Mesh(geometry, new ShaderMaterial({
    side: 2, transparent: true, uniforms: { spacing: { value: spacing }, full: { value: totalRain / 55 } },
    vertexShader: `
      attribute vec3 across;
      attribute float water, falls;
      uniform float spacing, full;
      varying vec4 colour;
      void main() {
        float share = sqrt(clamp(max(water, 0.0) / full, 0.0, 1.0));
        float width = falls > 0.5 || water < 0.0 ? (falls > 0.5 ? 0.0 : 0.02) : mix(0.03, 0.36, share);
        colour = water < 0.0 ? vec4(0.45, 0.42, 0.36, 0.45) : vec4(mix(vec3(0.36, 0.62, 0.74), vec3(0.03, 0.24, 0.48), share), 1.0);
        gl_Position = projectionMatrix * modelViewMatrix * vec4(position + width * spacing * across, 1.0);
      }`,
    fragmentShader: 'varying vec4 colour; void main() { gl_FragColor = colour; }',
  }));
  net.frustumCulled = false;

  const water = new Float64Array(count);
  const stage = new Stage({ ...TEAPOT_FRAMING, rise: 0.2 }, (seconds) => player.tick(seconds));
  const player = new Player({
    end: 1, perSecond: 1 / 11, start: stillness ? 1 : 0, playing: !stillness, hold: 3,
    changed(at) {
      const done = Math.round(at * count);
      water.set(rain);
      // Links not reached yet carry nothing, marked by -1.
      widths.fill(-1);
      for (let r = 0; r < done; r++) {
        const i = order[r];
        for (let k = offsets[i]; k < offsets[i + 1]; k++) {
          const passed = water[i] * fractions[k];
          water[targets[k]] += passed;
          widths.fill(passed, 4 * k, 4 * k + 4);
        }
      }
      geometry.getAttribute('water').needsUpdate = true;
      element('at').textContent = `${Math.round(100 * at)}% of surfels`;
      stage?.draw();
    },
  });
  stage.add(clay(createTeapot()), net);
  setStatus(null);
}

loadScene('./teapot-coarse.json').then(start).catch(reportFailure);
