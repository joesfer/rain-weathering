/**
 * The page's WebGPU device and canvas, and buffer creation that checks the
 * device's limits first, so a buffer too large for the GPU stops the page
 * with a message naming the limit instead of failing silently.
 */

/** An error whose message is written for the person looking at the page. */
export class ViewerError extends Error {}

export interface GpuContext {
  readonly device: GPUDevice;
  readonly context: GPUCanvasContext;
  readonly format: GPUTextureFormat;
}

export async function createGpuContext(canvas: HTMLCanvasElement, onLost: (message: string) => void): Promise<GpuContext> {
  if (!navigator.gpu) {
    throw new ViewerError(
      'This page needs WebGPU, and this browser is not offering it. '
      + (window.isSecureContext ? '' : 'This page is not a secure context, and browsers only offer WebGPU over HTTPS or on localhost; open it through tailscale serve. ')
      + 'On iPhone, WebGPU needs iOS 26 with WebGPU turned on in Safari\'s settings.',
    );
  }
  const adapter = await navigator.gpu.requestAdapter();
  if (!adapter) throw new ViewerError('WebGPU is present, but no GPU adapter is available to this page.');
  // The defaults are lower than most GPUs allow; take what the adapter offers.
  const device = await adapter.requestDevice({
    requiredLimits: {
      maxStorageBufferBindingSize: adapter.limits.maxStorageBufferBindingSize,
      maxBufferSize: adapter.limits.maxBufferSize,
    },
  });
  device.lost.then((info) => {
    if (info.reason !== 'destroyed') onLost(`The GPU device was lost: ${info.message}`);
  });
  device.addEventListener('uncapturederror', (event) => onLost(`GPU error: ${(event as GPUUncapturedErrorEvent).error.message}`));

  const context = canvas.getContext('webgpu');
  if (!context) throw new ViewerError('The canvas could not create a WebGPU context.');
  const format = navigator.gpu.getPreferredCanvasFormat();
  // COPY_SRC lets Save PNG copy the frame out.
  context.configure({ device, format, alphaMode: 'opaque', usage: GPUTextureUsage.RENDER_ATTACHMENT | GPUTextureUsage.COPY_SRC });
  return { device, context, format };
}

function megabytes(bytes: number): string {
  return `${(bytes / 2 ** 20).toFixed(1)} MB`;
}

/** Throws a ViewerError naming the limit if a buffer of `bytes` would exceed it. */
export function checkBufferSize(device: GPUDevice, label: string, bytes: number, storage: boolean): void {
  const { maxBufferSize, maxStorageBufferBindingSize } = device.limits;
  if (storage && bytes > maxStorageBufferBindingSize) {
    throw new ViewerError(
      `The ${label} need ${megabytes(bytes)}, over this GPU's maxStorageBufferBindingSize of ${megabytes(maxStorageBufferBindingSize)}. `
      + 'Open a coarser cache with the cache URL parameter.',
    );
  }
  if (bytes > maxBufferSize) {
    throw new ViewerError(
      `The ${label} need ${megabytes(bytes)}, over this GPU's maxBufferSize of ${megabytes(maxBufferSize)}. `
      + 'Open a coarser cache with the cache URL parameter.',
    );
  }
}

/** Creates a buffer holding `data`, padded to a multiple of four bytes and at least four. */
export function createBufferWith(
  device: GPUDevice,
  label: string,
  data: ArrayBufferView,
  usage: GPUBufferUsageFlags,
): GPUBuffer {
  const size = Math.max(4, Math.ceil(data.byteLength / 4) * 4);
  checkBufferSize(device, label, size, (usage & GPUBufferUsage.STORAGE) !== 0);
  const buffer = device.createBuffer({ label, size, usage: usage | GPUBufferUsage.COPY_DST, mappedAtCreation: true });
  new Uint8Array(buffer.getMappedRange()).set(new Uint8Array(data.buffer, data.byteOffset, data.byteLength));
  buffer.unmap();
  return buffer;
}

/** Packs three floats per element into four, the stride WGSL gives `array<vec4f>`. */
export function padToVec4(values: Float32Array, w = 0): Float32Array {
  const count = values.length / 3;
  const padded = new Float32Array(4 * count);
  for (let i = 0; i < count; i++) {
    padded[4 * i] = values[3 * i];
    padded[4 * i + 1] = values[3 * i + 1];
    padded[4 * i + 2] = values[3 * i + 2];
    padded[4 * i + 3] = w;
  }
  return padded;
}
