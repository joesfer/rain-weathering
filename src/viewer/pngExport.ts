/**
 * Saves the frame as a PNG with a caption strip beneath it naming the
 * quantity and the parameters behind the picture.
 *
 * The frame is copied from the canvas texture into a buffer in the same
 * command encoder that draws it, and read back from there: a WebGPU canvas's
 * image is otherwise only reachable until the frame is presented.
 */

export interface FrameCopy {
  readonly buffer: GPUBuffer;
  readonly width: number;
  readonly height: number;
  readonly bytesPerRow: number;
  readonly bgra: boolean;
}

/** Encodes a copy of `texture` (which needs COPY_SRC usage) into a readable buffer. */
export function encodeFrameCopy(device: GPUDevice, encoder: GPUCommandEncoder, texture: GPUTexture): FrameCopy {
  const { width, height } = texture;
  const bytesPerRow = Math.ceil((4 * width) / 256) * 256;
  const buffer = device.createBuffer({ label: 'frame copy', size: bytesPerRow * height, usage: GPUBufferUsage.COPY_DST | GPUBufferUsage.MAP_READ });
  encoder.copyTextureToBuffer({ texture }, { buffer, bytesPerRow }, [width, height]);
  return { buffer, width, height, bytesPerRow, bgra: texture.format.startsWith('bgra') };
}

/** Reads a submitted frame copy back and downloads it as a captioned PNG. */
export async function savePng(copy: FrameCopy, caption: readonly string[], fileName: string): Promise<void> {
  const { buffer, width, height, bytesPerRow, bgra } = copy;
  await buffer.mapAsync(GPUMapMode.READ);
  const source = new Uint8Array(buffer.getMappedRange());
  const pixels = new ImageData(width, height);
  for (let y = 0; y < height; y++) {
    for (let x = 0; x < width; x++) {
      const from = y * bytesPerRow + 4 * x;
      const to = 4 * (y * width + x);
      pixels.data[to] = source[from + (bgra ? 2 : 0)];
      pixels.data[to + 1] = source[from + 1];
      pixels.data[to + 2] = source[from + (bgra ? 0 : 2)];
      pixels.data[to + 3] = 255;
    }
  }
  buffer.unmap();
  buffer.destroy();

  const scale = Math.max(1, width / 900);
  const lineHeight = Math.round(18 * scale);
  const padding = Math.round(10 * scale);
  const image = document.createElement('canvas');
  image.width = width;
  image.height = height + 2 * padding + caption.length * lineHeight;
  const g = image.getContext('2d');
  if (!g) return;
  g.fillStyle = '#15171a';
  g.fillRect(0, 0, image.width, image.height);
  g.putImageData(pixels, 0, 0);
  g.fillStyle = '#d6d9de';
  g.font = `${Math.round(14 * scale)}px -apple-system, system-ui, sans-serif`;
  g.textBaseline = 'top';
  caption.forEach((line, i) => g.fillText(line, padding, height + padding + i * lineHeight));

  const blob = await new Promise<Blob | null>((resolve) => image.toBlob(resolve, 'image/png'));
  if (!blob) return;
  const link = document.createElement('a');
  link.href = URL.createObjectURL(blob);
  link.download = fileName;
  link.click();
  setTimeout(() => URL.revokeObjectURL(link.href), 10_000);
}
