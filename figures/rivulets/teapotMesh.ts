import { GLSL3, Mesh, ShaderMaterial, Vector2, type DataArrayTexture } from 'three';
import { createTeapot } from '../../src/mesh/teapot.ts';
import { geometryOf } from '../shared/geometry.ts';
import type { FigureScene } from '../shared/scene.ts';
import { FIELD_GLSL, forEachSurfel, SurfelField } from '../shared/surfelField.ts';
import { FRAME_COUNT, type Water } from './messages.ts';

/** The teapot, coloured per pixel from the surfels around it. */
export class TeapotMesh {
  readonly mesh: Mesh;
  private readonly field: SurfelField;
  private readonly material: ShaderMaterial;
  private readonly frames = new Map<Water, DataArrayTexture>();

  constructor(scene: FigureScene) {
    this.field = new SurfelField(scene.positions, scene.normals, scene.spacing, scene.skyVisibility);
    this.material = new ShaderMaterial({
      glslVersion: GLSL3,
      uniforms: { ...this.field.uniforms, colours: { value: null }, frame: { value: new Vector2() } },
      vertexShader: `
        out vec3 at;
        out vec3 modelNormal;
        out vec3 viewNormal;
        out vec3 viewAt;
        void main() {
          at = position;
          modelNormal = normal;
          viewNormal = normalMatrix * normal;
          vec4 view = modelViewMatrix * vec4(position, 1.0);
          viewAt = view.xyz;
          gl_Position = projectionMatrix * view;
        }`,
      fragmentShader: `
        ${FIELD_GLSL}
        uniform sampler2DArray colours;
        /** The frame to show, and how far on to the next. */
        uniform vec2 frame;
        in vec3 at, modelNormal, viewNormal, viewAt;
        out vec4 shown;

        void main() {
          // The mesh's inside shows only in the gap round the lid.
          float side = gl_FrontFacing ? 1.0 : -1.0;
          vec3 n = side * normalize(modelNormal);
          int layer = int(frame.x), next = min(layer + 1, ${FRAME_COUNT - 1});
          vec4 sum = vec4(0.0);
          float sky = 0.0, total = 0.0;
          ${forEachSurfel('at', 'n', `
            sum += w * mix(texelFetch(colours, ivec3(texel, layer), 0), texelFetch(colours, ivec3(texel, next), 0), frame.y);
            sky += w * f.w;
            total += w;`)}
          if (total > 0.0) { sum /= total; sky /= total; }
          vec3 colour = sum.rgb * sum.rgb;
          float bare = sum.a;

          vec3 vn = side * normalize(viewNormal), toEye = normalize(-viewAt);
          vec3 key = normalize(vec3(-0.45, 0.7, 0.65));
          float diffuse = max(dot(vn, key), 0.0);
          vec3 light = vec3(1.9) * diffuse + vec3(0.95, 1.0, 1.08) * (0.35 + 1.0 * sky);
          // A soft studio reflection that fades as the layers dull the metal.
          vec3 mirrored = reflect(-toEye, vn);
          float studio = 0.25 + 0.75 * smoothstep(-0.2, 0.9, mirrored.y) + 2.5 * pow(max(dot(mirrored, key), 0.0), 24.0);
          float edge = pow(1.0 - max(dot(vn, toEye), 0.0), 5.0);
          vec3 lit = colour * light * mix(1.0, 0.3, bare) + bare * colour * studio * 0.8 + (0.02 + 0.10 * edge) * studio;
          shown = vec4(pow(lit / (1.0 + 0.25 * lit), vec3(1.0 / 2.2)), 1.0);
        }`,
      side: 2,
    });

    this.mesh = new Mesh(geometryOf(createTeapot(48)), this.material);
  }

  addFrames(water: Water, frames: Uint8Array): void {
    const texture = this.field.frames(FRAME_COUNT);
    const bytes = frames.length / FRAME_COUNT;
    for (let f = 0; f < FRAME_COUNT; f++) this.field.setFrame(texture, f, frames.subarray(f * bytes, (f + 1) * bytes));
    this.frames.set(water, texture);
  }

  has(water: Water): boolean {
    return this.frames.has(water);
  }

  show(water: Water, frame: number): void {
    const { colours, frame: shown } = this.material.uniforms;
    colours.value = this.frames.get(water);
    shown.value.set(Math.floor(frame), frame - Math.floor(frame));
  }
}
