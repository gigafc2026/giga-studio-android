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

/**
 * Published builds of @imgly/background-removal disagree on model names: some
 * only accept `small` / `medium`, older ones only `isnet_quint8` / `isnet_fp16`.
 * Each quality therefore carries a list of candidates, tried in order, and the
 * first one the installed build accepts is remembered.
 */
const MODEL_CANDIDATES: Record<SegmentQuality, string[]> = {
  fast: ['small', 'isnet_quint8'],
  standard: ['medium', 'isnet_fp16', 'isnet'],
};

const resolvedModel: Partial<Record<SegmentQuality, string>> = {};

/**
 * Windows/Electron serves the ONNX runtime and the model blobs from the app
 * itself (`app://bundle/onnxruntime-web/...`, `app://bundle/models/...`). Inside
 * a browser the library keeps using its CDN default, which is what the Android
 * build relies on.
 */
const desktopPublicPath =
  typeof window !== 'undefined' && window.giga ? 'app://bundle/' : undefined;

/**
 * A model name this build does not ship fails in two different ways: the zod
 * schema rejects the name (`invalid_enum_value`), or the resource lookup reports
 * it missing (`Resource /models/medium not found`). Both mean "try the next
 * candidate" — retrying is what makes the app work across library versions.
 */
function isModelNameError(error: unknown): boolean {
  const message = error instanceof Error ? error.message : String(error);
  if (
    /invalid_enum_value|invalid enum value|unrecognized key/i.test(message) &&
    /model/i.test(message)
  ) {
    return true;
  }
  return /model|resource/i.test(message) && /not found|metadata|publicPath/i.test(message);
}

/**
 * Model names the packaged manifest actually contains. The Windows build ships
 * `resources.json` next to the app, so the real list can be read instead of
 * guessed: 1.7.0 only has isnet_quint8 / isnet_fp16 / isnet, with no `medium`.
 */
let availableModels: Promise<string[] | null> | null = null;

function modelNamesInBundle(): Promise<string[] | null> {
  if (!desktopPublicPath) return Promise.resolve(null);
  availableModels ??= (async () => {
    try {
      const response = await fetch(`${desktopPublicPath}resources.json`);
      if (!response.ok) return null;
      const manifest = (await response.json()) as Record<string, unknown>;
      const names = Object.keys(manifest)
        .filter((key) => key.startsWith('/models/'))
        .map((key) => key.slice('/models/'.length));
      return names.length > 0 ? names : null;
    } catch {
      return null;
    }
  })();
  return availableModels;
}

/**
 * Candidate models for `quality`: the naming schemes in order, then any extra
 * name the bundled manifest ships. Order matters — an installed 1.4.x build only
 * accepts `small`/`medium`, while 1.5+ accepts `isnet_*`, so the first candidate
 * is rejected instantly by zod (no download) and the next one is tried.
 */
async function candidatesFor(quality: SegmentQuality): Promise<string[]> {
  const pinned = resolvedModel[quality];
  if (pinned) return [pinned];

  const preferred = MODEL_CANDIDATES[quality];
  const available = await modelNamesInBundle();
  if (!available) return preferred;

  // Names that are both preferred and present in the manifest come first: they
  // succeed on the first try when the data package matches the library version.
  const present = preferred.filter((name) => available.includes(name));
  const rest = preferred.filter((name) => !present.includes(name));
  const extra = available.filter((name) => !preferred.includes(name));
  return [...present, ...rest, ...extra];
}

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
  // 1.4.x has no `device` option (CPU only) while 1.5+ requires it, so it is
  // spread in from a wider type: a typed object literal would fail to compile
  // against the older .d.ts. The older runtime ignores the extra key.
  const config: Omit<Config, 'model'> = {
    ...({ device } as { device: 'gpu' | 'cpu' }),
    ...(desktopPublicPath ? { publicPath: desktopPublicPath } : {}),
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
  const candidates = await candidatesFor(quality);
  let blob: Blob | null = null;
  let failure: unknown = null;

  for (const candidate of candidates) {
    try {
      blob = await removeBackground(input, { ...config, model: candidate as Config['model'] });
      resolvedModel[quality] = candidate;
      break;
    } catch (error) {
      // Wrong model name for this build: try the next naming scheme.
      if (!isModelNameError(error)) throw error;
      failure = error;
    }
  }

  if (!blob) {
    throw failure instanceof Error ? failure : new Error('Model segmentasi tidak dikenali.');
  }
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
  const candidates = await candidatesFor(quality);
  const attempt = async (device: 'gpu' | 'cpu') => {
    for (const candidate of candidates) {
      const config = {
        ...({ device } as { device: 'gpu' | 'cpu' }),
        model: candidate as Config['model'],
        ...(desktopPublicPath ? { publicPath: desktopPublicPath } : {}),
        output: { format: 'image/x-rgba8' },
      } as Config;
      try {
        await preloadModel(config);
        resolvedModel[quality] = candidate;
        return;
      } catch (error) {
        if (!isModelNameError(error)) throw error;
      }
    }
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
