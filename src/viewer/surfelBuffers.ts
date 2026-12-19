import { MAPPING_BYTES, mappingUniforms } from './colourMappingShader.ts';
import type { ColourMapping } from './colourMapping.ts';
import { createBufferWith } from './gpuContext.ts';
import { reorderValues, type LookupGrid } from './lookupGrid.ts';

/**
 * The surfels on the GPU, in the lookup grid's sorted order, shared by every
 * pass that reads them: the grid's cell offsets, positions with each
 * surfel's disc radius, normals, the shown quantity's values and its colour
 * mapping.
 *
 * The grid and geometry are uploaded on load and when the kernel radius
 * changes; a new quantity or parameter re-uploads only the values.
 */
export class SurfelBuffers {
  cellStart!: GPUBuffer;
  /** xyz, and w the radius of a disc with the surfel's area. */
  positions!: GPUBuffer;
  normals!: GPUBuffer;
  values!: GPUBuffer;
  readonly mapping: GPUBuffer;
  grid!: LookupGrid;
  components = 1;
  categorical = false;
  readonly count: number;
  /** Bumped whenever a buffer is replaced, so passes know to rebind. */
  version = 0;

  constructor(private readonly device: GPUDevice, private readonly areas: Float32Array) {
    this.count = areas.length;
    this.mapping = device.createBuffer({ label: 'colour mapping', size: MAPPING_BYTES, usage: GPUBufferUsage.UNIFORM | GPUBufferUsage.COPY_DST });
  }

  setGrid(grid: LookupGrid): void {
    const storage = GPUBufferUsage.STORAGE;
    const radii = reorderValues(grid, this.areas, 1);
    const positions = new Float32Array(4 * this.count);
    const normals = new Float32Array(4 * this.count);
    for (let k = 0; k < this.count; k++) {
      for (let a = 0; a < 3; a++) {
        positions[4 * k + a] = grid.positions[3 * k + a];
        normals[4 * k + a] = grid.normals[3 * k + a];
      }
      positions[4 * k + 3] = Math.sqrt(radii[k] / Math.PI);
    }
    const uploaded = [
      createBufferWith(this.device, 'lookup grid cell offsets', grid.cellStart, storage),
      createBufferWith(this.device, 'surfel positions', positions, storage),
      createBufferWith(this.device, 'surfel normals', normals, storage),
    ];
    this.cellStart?.destroy();
    this.positions?.destroy();
    this.normals?.destroy();
    [this.cellStart, this.positions, this.normals] = uploaded;
    this.grid = grid;
    this.version++;
  }

  /** Uploads one quantity's values, given in the surfels' original order. */
  setValues(values: Float32Array, components: number, mapping: ColourMapping): void {
    const uploaded = createBufferWith(this.device, 'surfel values', reorderValues(this.grid, values, components), GPUBufferUsage.STORAGE);
    this.values?.destroy();
    this.values = uploaded;
    this.components = components;
    this.categorical = mapping.kind === 'categorical';
    this.device.queue.writeBuffer(this.mapping, 0, mappingUniforms(mapping));
    this.version++;
  }
}
