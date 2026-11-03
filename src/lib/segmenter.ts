import { removeBackground, type Config } from '@imgly/background-removal';

export type SegmentQuality = 'fast' | 'standard';

export type SegmentProgress = {
  /** `download` saat model AI pertama kali diunduh, `compute` saat inferensi. */
  stage: 'download' | 'compute';
  /** 0..1 */
  ratio: number;
  message: string;
};

type RemoveOptions = {
  quality?: SegmentQuality;
  onProgress?: (progress: SegmentProgress) => void;
};

let resolvedDevice: 'gpu' | 'cpu' | null = null;
let gpuRejected = false;
let gpuChecked: boolean | null = null;
let lastInferenceMs = 0;

function webGpuAvailable(): boolean {
  return typeof navigator !== 'undefined' && 'gpu' in navigator;
}

type GpuAdapterLike = { features: { has: (feature: string) => boolean } };
type GpuLike = { requestAdapter: () => Promise<GpuAdapterLike | null> };

/**
 * The fp16 model needs the WebGPU `shader-f16` feature. Without it the runtime
 * floods the console with shader validation errors and returns empty masks, so
 * ask the adapter first and stay on (correct) CPU inference when unavailable.
 */
async function gpuUsable(): Promise<boolean> {
  if (!webGpuAvailable()) return false;
  try {
    const gpu = (navigator as Navigator & { gpu?: GpuLike }).gpu;
    const adapter = await gpu?.requestAdapter();
    return !!adapter && adapter.features.has('shader-f16');
  } catch {
    return false;
  }
}

async function canUseGpu(): Promise<boolean> {
  if (resolvedDevice === 'cpu' || gpuRejected) return false;
  if (gpuChecked === null) gpuChecked = await gpuUsable();
  return gpuChecked;
}

/** Wall-clock duration of the most recent model run, in milliseconds. */
export function getLastInferenceMs(): number {
  return lastInferenceMs;
}

/**
 * Some GPUs/drivers make the fp16 model return an all-zero mask. A completely
 * empty result on an image is never useful, so treat it as a broken backend.
 */
function hasForegroundPixels(data: ImageData): boolean {
  const pixels = data.data;
  const step = 4 * 13;
  for (let i = 3; i < pixels.length; i += step) {
    if (pixels[i] > 127) return true;
  }
  return false;
}

/**
 * Runs the IMG.LY / IS-Net segmentation model fully on-device.
 *
 * Returns RGBA pixels with the background made transparent. Raw RGBA is used
 * (instead of PNG) so video frames do not pay an encode + decode round trip per
 * frame — this keeps the export pipeline roughly twice as fast.
 */
export async function removeImageBackground(
  imageData: ImageData,
  options: RemoveOptions = {},
): Promise<ImageData> {
  const quality: SegmentQuality = options.quality ?? 'standard';
  const preferred: 'gpu' | 'cpu' = resolvedDevice ?? ((await canUseGpu()) ? 'gpu' : 'cpu');

  try {
    const result = await runOnce(imageData, preferred, quality, options.onProgress);
    if (preferred === 'gpu' && !hasForegroundPixels(result)) {
      throw new Error('GPU menghasilkan mask kosong');
    }
    resolvedDevice = preferred;
    return result;
  } catch (error) {
    if (preferred === 'gpu') {
      // WebGPU sessions can fail to initialise or return empty masks on some
      // drivers — retry once on CPU and remember the GPU is unusable.
      gpuRejected = true;
      resolvedDevice = 'cpu';
      return runOnce(imageData, 'cpu', quality, options.onProgress);
    }
    throw error;
  }
}

async function runOnce(
  imageData: ImageData,
  device: 'gpu' | 'cpu',
  quality: SegmentQuality,
  onProgress?: (progress: SegmentProgress) => void,
): Promise<ImageData> {
  const startedAt = performance.now();
  const config: Config = {
    device,
    model: quality === 'fast' ? 'isnet_quint8' : 'isnet_fp16',
    output: { format: 'image/x-rgba8' },
    progress: (key: string, current: number, total: number) => {
      const ratio = total > 0 ? Math.min(1, current / total) : 0;
      if (key.startsWith('fetch')) {
        onProgress?.({
          stage: 'download',
          ratio,
          message: 'Mengunduh model AI (sekali saja)',
        });
      } else {
        onProgress?.({
          stage: 'compute',
          ratio,
          message: 'Memisahkan subjek dari latar',
        });
      }
    },
  };

  // The model expects an ndarray. Handing it a Blob tagged `image/x-rgba8`
  // makes the library build that ndarray directly from our pixels, skipping
  // a PNG/JPEG round trip. Plain `ImageData` objects are passed straight
  // through by the library and would break the resize step.
  const input = new Blob([imageData.data], {
    type: `image/x-rgba8;width=${imageData.width};height=${imageData.height}`,
  });
  const blob = await removeBackground(input, config);
  lastInferenceMs = Math.round(performance.now() - startedAt);

  // `image/x-rgba8` blobs carry raw pixels: width & height come from the MIME
  // params and the payload length should match exactly.
  const buffer = await blob.arrayBuffer();
  const expected = imageData.width * imageData.height * 4;
  if (buffer.byteLength === expected) {
    return new ImageData(new Uint8ClampedArray(buffer), imageData.width, imageData.height);
  }

  throw new Error(
    `Keluaran segmentasi tidak valid (${buffer.byteLength} byte, seharusnya ${expected}).`,
  );
}

/**
 * Crops an image source into RGBA pixels, optionally capped to `maxSide`.
 * Capping matters: the model always runs at 1024px internally, so feeding it
 * a 8K photo only costs memory.
 */
export function imageSourceToImageData(source: CanvasImageSource, maxSide = Infinity): ImageData {
  const el = source as HTMLImageElement & HTMLVideoElement & { width: number; height: number };
  const sourceWidth = el.videoWidth || el.naturalWidth || el.width;
  const sourceHeight = el.videoHeight || el.naturalHeight || el.height;
  const factor = Math.min(1, maxSide / Math.max(sourceWidth, sourceHeight));
  const canvas = document.createElement('canvas');
  canvas.width = Math.max(1, Math.round(sourceWidth * factor));
  canvas.height = Math.max(1, Math.round(sourceHeight * factor));
  const ctx = canvas.getContext('2d', { willReadFrequently: true });
  if (!ctx) throw new Error('Canvas 2D tidak tersedia di browser ini.');
  ctx.drawImage(source, 0, 0, canvas.width, canvas.height);
  return ctx.getImageData(0, 0, canvas.width, canvas.height);
}

/** Converts cut-out pixels into a drawable bitmap for the canvas pipeline. */
export async function imageDataToBitmap(data: ImageData): Promise<ImageBitmap> {
  return createImageBitmap(data);
}

/**
 * `preload` is exported by recent builds of @imgly/background-removal but not by
 * every published release, and a named import breaks `tsc` ("has no exported
 * member 'preload'") as soon as the installed build lacks it. Look it up at
 * runtime instead, and fall back to a tiny inference that warms the runtime and
 * pulls the model into cache exactly the same way.
 */
async function preloadModel(config: Config): Promise<void> {
  const module = (await import('@imgly/background-removal')) as unknown as {
    preload?: (configuration?: Config) => Promise<void>;
  };
  if (typeof module.preload === 'function') {
    await module.preload(config);
    return;
  }
  const pixels = new Uint8ClampedArray(32 * 32 * 4).fill(128);
  const probe = new Blob([pixels], { type: 'image/x-rgba8;width=32;height=32' });
  await removeBackground(probe, config);
}

/**
 * Downloads and initialises the model ahead of time so the first real
 * inference (and the per-frame time estimate) is not skewed by model load.
 */
export async function warmUpSegmentation(quality: SegmentQuality = 'standard'): Promise<void> {
  const model = quality === 'fast' ? 'isnet_quint8' : 'isnet_fp16';
  const attempt = async (device: 'gpu' | 'cpu') => {
    const config: Config = { device, model, output: { format: 'image/x-rgba8' } };
    await preloadModel(config);
  };

  if (!(await canUseGpu())) {
    await attempt('cpu').catch(() => undefined);
    return;
  }

  try {
    await attempt('gpu');
  } catch {
    gpuRejected = true;
    resolvedDevice = 'cpu';
    await attempt('cpu').catch(() => undefined);
  }
}
