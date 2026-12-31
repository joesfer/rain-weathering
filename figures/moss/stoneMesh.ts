import { GLSL3, Mesh, ShaderMaterial, type DataArrayTexture } from 'three';
import { geometryOf } from '../shared/geometry.ts';
import { FIELD_GLSL, forEachSurfel, SurfelField } from '../shared/surfelField.ts';
import { createLantern } from './lantern.ts';
import { FRAME_COUNT, GROUPS, type FigureShade } from './messages.ts';

/**
 * Draws the lantern as `src/viewer/stonePass.ts` draws a forest stone, in
 * WebGL 2. See there for what each layer of the picture is; the two shaders
 * must stay alike. The lantern's units are metres, and the light stays with
 * the camera.
 */

const unpack = GROUPS.map((group, g) => group.map(([name, low, high], c) =>
  `v.${name} = ${low.toFixed(1)} + ${(high - low).toFixed(1)} * packed${g}.${'xyzw'[c]};`).join(' ')).join('\n    ');
const names = GROUPS.flatMap((group) => group.map(([name]) => name));
const blended = (g: number) => `mix(texelFetch(group${g}, ivec3(texel, before), 0), texelFetch(group${g}, ivec3(texel, after), 0), blend)`;

const SHARED = `
  ${FIELD_GLSL}
  uniform sampler2DArray group0, group1, group2;
  uniform int before, after;
  uniform float blend;

  // A pseudo-random value for each lattice point (pcg3d; Jarzynski & Olano 2020).
  float hash(ivec3 cell) {
    uvec3 v = uvec3(cell) * 1664525u + 1013904223u;
    v.x += v.y * v.z; v.y += v.z * v.x; v.z += v.x * v.y;
    v ^= v >> 16u;
    v.x += v.y * v.z;
    return float(v.x >> 8u) / 16777215.0;
  }

  // Smooth noise from -1 to 1, with bumps about one unit wide.
  float noise(vec3 p) {
    ivec3 cell = ivec3(floor(p));
    vec3 t = fract(p);
    t = t * t * (3.0 - 2.0 * t);
    float x00 = mix(hash(cell), hash(cell + ivec3(1, 0, 0)), t.x);
    float x10 = mix(hash(cell + ivec3(0, 1, 0)), hash(cell + ivec3(1, 1, 0)), t.x);
    float x01 = mix(hash(cell + ivec3(0, 0, 1)), hash(cell + ivec3(1, 0, 1)), t.x);
    float x11 = mix(hash(cell + ivec3(0, 1, 1)), hash(cell + ivec3(1, 1, 1)), t.x);
    return 2.0 * mix(mix(x00, x10, t.y), mix(x01, x11, t.y), t.z) - 1.0;
  }

  // How high the moss stands, in mm, before the tufts: the part the mesh can carry.
  float cushion(float moss, float clumps) {
    return moss * (1.0 + 0.22 * clumps) * smoothstep(0.8, 3.5, moss);
  }
`;

const VERTEX = `
  ${SHARED}
  out vec3 at, moved, modelNormal;
  void main() {
    vec3 n = normalize(normal);
    float sum = 0.0, total = 0.0;
    ${forEachSurfel('position', 'n', `sum += w * ${blended(0)}.x; total += w;`)}
    float moss = ${GROUPS[0][0][2].toFixed(1)} * sum / max(total, 1e-20);
    at = position;
    moved = position + n * (0.001 * cushion(moss, noise(position / 0.012)));
    modelNormal = n;
    gl_Position = projectionMatrix * modelViewMatrix * vec4(moved, 1.0);
  }`;

const FRAGMENT = `
  ${SHARED}
  uniform mat3 normalMatrix;
  in vec3 at, moved, modelNormal;
  out vec4 shown;
  struct Look { float light, ${names.join(', ')}; };

  void main() {
    vec3 n = normalize(modelNormal);
    vec3 p = at;
    // The width of a pixel on the stone, in metres.
    float pixel = max(length(dFdx(p)), length(dFdy(p)));
    vec4 packed0 = vec4(0.0), packed1 = vec4(0.0), packed2 = vec4(0.0);
    float total = 0.0;
    Look v;
    v.light = 0.0;
    ${forEachSurfel('p', 'n', `
      packed0 += w * ${blended(0)};
      packed1 += w * ${blended(1)};
      packed2 += w * ${blended(2)};
      v.light += w * f.w;
      total += w;`)}
    total = max(total, 1e-20);
    packed0 /= total; packed1 /= total; packed2 /= total; v.light /= total;
    ${unpack}

    float n110 = noise(p / 0.110 + 5.0);
    float n30 = noise(p / 0.030 + 7.0);
    float n12 = noise(p / 0.012) * (1.0 - smoothstep(0.004, 0.012, pixel));
    float n7 = noise(p / 0.0075 + 3.0) * (1.0 - smoothstep(0.0025, 0.0075, pixel));
    float n4 = noise(p / 0.004) * (1.0 - smoothstep(0.0014, 0.004, pixel));
    float n2 = noise(p / 0.0017) * (1.0 - smoothstep(0.0006, 0.0017, pixel));
    float n1 = noise(p / 0.0009) * (1.0 - smoothstep(0.0003, 0.0009, pixel));

    // Shoots, longer up and down than across. This noise is taken on the raised
    // surface: on the bare stone it would stretch down the sides of the moss.
    vec3 m = moved;
    vec3 fall = vec3(1.0, 0.55, 1.0);
    vec3 warp = 0.35 * vec3(noise(m / 0.006), 0.0, noise(m / 0.006 + 9.0));
    float shoot3 = noise((m * fall) / 0.0034 + warp) * (1.0 - smoothstep(0.0012, 0.0034, pixel));
    float shoot2 = noise((m * fall) / 0.0016 + 2.0 * warp + 4.0) * (1.0 - smoothstep(0.0006, 0.0016, pixel));
    float shoot1 = noise((m * fall) / 0.0009 + 3.0 * warp + 8.0) * (1.0 - smoothstep(0.0003, 0.0009, pixel));
    float covered = smoothstep(1.0, 2.2, v.moss + (1.3 * shoot3 + 1.2 * shoot2 + 0.8 * n7) * smoothstep(0.3, 2.0, v.moss));
    float pit = max(0.0, -(n4 + 0.7 * n2 + 0.3 * n1));

    // Heights in mm: moss with its tufts, or stone with its pits.
    float tufts = 0.5 * n7 + 0.8 * shoot3 + 0.8 * shoot2 + 0.5 * shoot1;
    float rough = 0.30 * n2 + 0.22 * n1;
    float height = cushion(v.moss, n12) + covered * tufts + (1.0 - covered) * (rough - min(v.grit, 2.5) * (0.9 * pit + 0.12 * (1.0 - n12)));
    vec3 across = dFdx(at);
    vec3 down = dFdy(at);
    vec3 r1 = cross(down, n);
    vec3 r2 = cross(n, across);
    float det = dot(across, r1);
    vec3 slope = sign(det) * (dFdx(height) * r1 + dFdy(height) * r2) * 0.001 / max(abs(det), 1e-20);
    // The steepest tufts would turn black, so the tilt stops at 58 degrees.
    vec3 tilt = 0.75 * slope;
    vec3 bumped = normalize(n - tilt * min(1.0, 1.6 / max(length(tilt), 1e-6)));

    // Grey stone made of pale and dark grains 1 to 2 mm wide, purple-brown in
    // broad patches. The grains show through the film.
    // Two noises at an angle to each other, so that their lattices don't show.
    vec3 turned = vec3(0.36 * p.x + 0.48 * p.y - 0.80 * p.z, 0.60 * p.y - 0.80 * p.x, 0.48 * p.x + 0.64 * p.y + 0.60 * p.z);
    float g13 = noise(turned / 0.0013 + 17.0) * (1.0 - smoothstep(0.0005, 0.0013, pixel));
    float speck = 0.7 * n1 + 0.8 * g13 + 0.3 * n2;
    float grain = 1.0 + 0.26 * smoothstep(0.0, 0.7, speck) - 0.26 * smoothstep(0.0, 0.7, -speck);
    vec3 bare = mix(vec3(0.62, 0.595, 0.555), vec3(0.50, 0.455, 0.44), smoothstep(-0.5, 0.6, n110 + 0.5 * n30));
    vec3 colour = bare * grain * (1.0 - 0.20 * min(v.grit, 2.0) * pit);
    // Film of algae and dirt, darker where rain lands.
    float mottle = 0.45 * n110 + 0.6 * n30 + 0.55 * n7 + 0.45 * n4 + 0.35 * n2;
    float rained = smoothstep(0.05, 0.5, v.landed + 0.18 * n30);
    vec3 film = mix(vec3(0.39, 0.355, 0.28), vec3(0.275, 0.245, 0.235), rained) * grain;
    colour = mix(colour, film, smoothstep(-0.35, 0.45, mottle + 2.3 * (v.film - 0.36)) * (0.70 + 0.16 * rained));
    // Green algae where it stays wettest.
    colour = mix(colour, vec3(0.33, 0.35, 0.18) * grain, 0.55 * smoothstep(0.47, 0.72, v.damp + 0.10 * n30 + 0.07 * n7));
    // Orange algae.
    float orange = smoothstep(0.6, 1.35, v.orange + 0.62 * n30 + 0.5 * n7 + 0.45 * n4 + 0.3 * n2) * smoothstep(0.1, 0.4, v.film);
    colour = mix(colour, vec3(0.50, 0.33, 0.14) * (1.0 + 0.18 * n2 + 0.12 * n1), 0.75 * orange);
    // Dirt in the hollows and the pits.
    float dirt = 0.55 * smoothstep(1.2, 4.5, v.hollow + 0.6 * n12) + 0.45 * smoothstep(0.35, 1.1, pit) * smoothstep(0.15, 0.9, v.grit);
    colour = mix(colour, vec3(0.15, 0.125, 0.09), min(dirt, 0.8));
    // Clean stone where moss came loose.
    colour = mix(colour, vec3(0.69, 0.665, 0.61) * grain, 0.8 * v.clean * (1.0 - smoothstep(0.7, 1.2, n4 + n2)));
    // Powdery lichen: no clear edge, and the grains of the stone show through.
    float powder = smoothstep(-0.2, 0.75, 1.75 * v.powder - 1.45 + 0.95 * n110 + 0.6 * n30 + 0.3 * n12 + 0.2 * n4 + 0.12 * n2) * smoothstep(0.02, 0.3, v.powder);
    colour = mix(colour, vec3(0.618, 0.650, 0.572) * mix(1.0, grain, 0.7), 0.75 * powder * (1.0 - 0.6 * smoothstep(0.35, 1.1, pit)));
    // Lichen: ragged edges, and holes in the crust.
    float crust = smoothstep(0.0, 5.0, v.lichenAge + 3.2 * n4 + 3.0 * n2 + 2.0 * n7) * (1.0 - 0.85 * smoothstep(0.1, 0.6, 0.7 * n4 + 0.8 * n2 + 0.6 * n7));
    vec3 lichen = mix(mix(vec3(0.58, 0.61, 0.54), vec3(0.72, 0.73, 0.70), v.pale), vec3(0.66, 0.61, 0.49), v.warm);
    colour = mix(colour, lichen * (1.0 + 0.10 * n2 + 0.08 * n1 + 0.05 * n4), 0.88 * crust);
    // Moss, brighter where it is thick, with dry brown parts.
    vec3 green = mix(vec3(0.24, 0.26, 0.10), vec3(0.41, 0.415, 0.17), clamp(v.moss / 3.2, 0.0, 1.0));
    float dry = 0.55 * smoothstep(0.25, 1.0, n30 + 0.6 * n7 + 0.5 * n4);
    colour = mix(colour, mix(green, vec3(0.38, 0.30, 0.15), dry) * (1.0 + 0.24 * shoot3 + 0.34 * shoot2 + 0.34 * shoot1), covered);

    // An overcast sky, dimmed by the share of it each point sees, and a weak light that follows the camera.
    float sky = (0.38 + 0.62 * pow(clamp(1.5 * v.light, 0.0, 1.0), 0.7)) * (0.73 + 0.25 * bumped.y);
    float key = 0.30 * max(dot(normalize(normalMatrix * bumped), normalize(vec3(-0.35, 0.6, 1.0))), 0.0) * smoothstep(0.02, 0.3, v.light);
    shown = vec4(clamp(colour * 1.06 * (sky + key), vec3(0.0), vec3(1.0)), 1.0);
  }`;

export class StoneMesh {
  readonly mesh: Mesh;
  private readonly field: SurfelField;
  private readonly material: ShaderMaterial;
  private readonly frames = new Map<FigureShade, readonly DataArrayTexture[]>();

  constructor(scene: { positions: Float32Array; normals: Float32Array; spacing: number; light: Float32Array }) {
    this.field = new SurfelField(scene.positions, scene.normals, scene.spacing, scene.light);
    this.material = new ShaderMaterial({
      glslVersion: GLSL3, vertexShader: VERTEX, fragmentShader: FRAGMENT,
      uniforms: {
        ...this.field.uniforms, before: { value: 0 }, after: { value: 0 }, blend: { value: 0 },
        group0: { value: null }, group1: { value: null }, group2: { value: null },
      },
    });
    this.mesh = new Mesh(geometryOf(createLantern()), this.material);
  }

  addFrame(shade: FigureShade, frame: number, groups: readonly Uint8Array[]): void {
    let textures = this.frames.get(shade);
    if (!textures) this.frames.set(shade, textures = GROUPS.map(() => this.field.frames(FRAME_COUNT)));
    textures.forEach((texture, g) => {
      this.field.setFrame(texture, frame, groups[g]);
      texture.addLayerUpdate(frame);
      texture.needsUpdate = true;
    });
  }

  /** Shows the stone at a frame, which may lie between two. */
  show(shade: FigureShade, frame: number): void {
    const { uniforms } = this.material;
    this.frames.get(shade)!.forEach((texture, g) => { uniforms[`group${g}`].value = texture; });
    uniforms.before.value = Math.floor(frame);
    uniforms.after.value = Math.ceil(frame);
    uniforms.blend.value = frame % 1;
  }
}
