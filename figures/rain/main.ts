import { BufferAttribute, BufferGeometry, DynamicDrawUsage, LineSegments, ShaderMaterial } from 'three';
import { createTeapot } from '../../src/mesh/teapot.ts';
import { WIND_DIRECTION_COUNT, WIND_TILT_DEGREES } from '../../src/rain/rainPrecompute.ts';
import { blendRainFlux, rainDirection } from '../../src/rain/windDirections.ts';
import { offsetFromSurface, RAY_ORIGIN_OFFSET_IN_SPACINGS, RayCaster } from '../../src/rays/rayCaster.ts';
import { choice, element, Player, reportFailure, setStatus, stillness } from '../shared/controls.ts';
import { wetClay } from '../shared/fieldMesh.ts';
import { loadScene } from '../shared/scene.ts';
import { Stage } from '../shared/stage.ts';
import { SurfelField } from '../shared/surfelField.ts';
import { TEAPOT_FRAMING } from '../shared/teapotFraming.ts';

/**
 * Gathering rain: each surfel looks back along the direction the rain comes
 * from. The colours are the rain the simulation gathered; the lines are rays
 * cast here, from a few of the surfels.
 */
type Air = 'wind' | 'calm';
/** Rays to draw, and how far one is drawn if nothing stops it. */
const RAYS = 170;
const RAY_LENGTH = 0.13;

function start(scene: Awaited<ReturnType<typeof loadScene>>): void {
  const { positions, normals, spacing, areas } = scene;
  const mesh = createTeapot();
  const caster = new RayCaster(mesh);
  const field = new SurfelField(positions, normals, spacing);
  const wetness = field.values();
  // Surfels that some rain could reach, spread evenly through the list.
  const facing: number[] = [];
  for (let i = 0; i < areas.length; i++) {
    let most = scene.calmRain![i];
    for (let k = 0; k < WIND_DIRECTION_COUNT; k++) most = Math.max(most, scene.windRain![WIND_DIRECTION_COUNT * i + k]);
    if (most > 0.02) facing.push(i);
  }
  const asking = Array.from({ length: RAYS }, (_, r) => facing[Math.floor(((r + 0.5) * facing.length) / RAYS)]);

  const ends = new Float32Array(6 * RAYS), kinds = new Float32Array(4 * RAYS);
  const geometry = new BufferGeometry();
  geometry.setAttribute('position', new BufferAttribute(ends, 3).setUsage(DynamicDrawUsage));
  geometry.setAttribute('kind', new BufferAttribute(kinds, 2).setUsage(DynamicDrawUsage));
  const time = { value: 0 };
  const lines = new LineSegments(geometry, new ShaderMaterial({
    transparent: true, depthWrite: false, uniforms: { time },
    // `kind` holds 1 for a blocked ray, and how far along the ray each end is.
    vertexShader: 'attribute vec2 kind; varying vec2 k; varying float shift; void main() { k = kind; shift = fract(0.618 * float(gl_VertexID / 2)); gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }',
    fragmentShader: `
      uniform float time;
      varying vec2 k;
      varying float shift;
      void main() {
        if (k.x > 0.5) { gl_FragColor = vec4(0.78, 0.17, 0.10, 0.9); return; }
        // A drop comes down each clear ray.
        float drop = fract(k.y + 0.8 * time + shift);
        gl_FragColor = vec4(0.10, 0.38, 0.62, (0.22 + 0.78 * smoothstep(0.75, 1.0, drop)) * (1.0 - 0.75 * k.y));
      }`,
  }));
  lines.frustumCulled = false;

  let air: Air = 'wind';
  const stage = new Stage({ ...TEAPOT_FRAMING, halfHeight: 0.15, lookAt: 0.115, rise: 0.22 }, (seconds) => {
    const moved = player.tick(seconds);
    if (stillness) return moved;
    time.value += seconds;
    return true;
  });
  const origin = new Float32Array(3);
  const blended = new Float32Array(areas.length);
  const show = (degrees: number) => {
    const rain = air === 'calm' ? scene.calmRain! : blendRainFlux(scene.windRain!, WIND_DIRECTION_COUNT, degrees, blended);
    wetness.set(rain);
    const falling = rainDirection(degrees, air === 'calm' ? 0 : WIND_TILT_DEGREES);
    const back = falling.map((v) => -v);
    asking.forEach((i, r) => {
      const towards = back[0] * normals[3 * i] + back[1] * normals[3 * i + 1] + back[2] * normals[3 * i + 2];
      offsetFromSurface(positions, normals, i, RAY_ORIGIN_OFFSET_IN_SPACINGS * spacing, origin);
      const hit = towards > 0 ? caster.firstHit(origin, back) : null;
      // Surfels that face away from the rain don't ask.
      const length = towards <= 0 ? 0 : hit ? hit.distance : RAY_LENGTH;
      for (let c = 0; c < 3; c++) {
        ends[6 * r + c] = origin[c];
        ends[6 * r + 3 + c] = origin[c] + length * back[c];
      }
      kinds.set([hit ? 1 : 0, 0, hit ? 1 : 0, 1], 4 * r);
    });
    for (const name of ['position', 'kind']) geometry.getAttribute(name).needsUpdate = true;
    element('at').textContent = air === 'calm' ? 'No wind' : `${Math.round(degrees)}°`;
    stage?.draw();
  };
  const player = new Player({ end: 360, perSecond: 24, start: 40, playing: !stillness, hold: 0, changed: show });
  choice<Air>('air', air, (value) => {
    air = value;
    element('slider').toggleAttribute('disabled', air === 'calm');
    element('play').toggleAttribute('disabled', air === 'calm');
    show(player.at);
  });
  stage.add(wetClay(mesh, field, wetness.texture), lines);
  setStatus(null);
}

loadScene('./teapot-winds.json').then(start).catch(reportFailure);
