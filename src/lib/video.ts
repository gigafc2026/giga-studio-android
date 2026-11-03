import { ArrayBufferTarget, Muxer } from 'mp4-muxer';
import {
  audioEnvelopeCurve,
  audioGainAt,
  normalizeAudio,
  type AudioSettings,
} from './audio';
import { drawCover, renderComposite, type Adjustments, type BackgroundSpec } from './editor';
import { removeImageBackground, type SegmentQuality } from './segmenter';

export type VideoExportOptions = {
  file: File;
  start: number;
  end: number;
  width: number;
  height: number;
  fps: number;
  adjustments: Adjustments;
  background: BackgroundSpec;
  aiBackground: boolean;
  quality: SegmentQuality;
  /** Defaults to true; turn off for a silent export. */
  includeAudio?: boolean;
  /** Volume and fade in/out applied to the original audio track. */
  audio?: AudioSettings;
  onProgress?: (progress: { ratio: number; stage: string }) => void;
  signal?: AbortSignal;
};

export type VideoExportResult = {
  blob: Blob;
  extension: 'mp4' | 'webm';
  usedAi: boolean;
};

export function canUseWebCodecs(): boolean {
  return typeof window !== 'undefined' && 'VideoEncoder' in window;
}

export function loadVideoElement(file: File): Promise<{ video: HTMLVideoElement; url: string }> {
  return new Promise((resolve, reject) => {
    const url = URL.createObjectURL(file);
    const video = document.createElement('video');
    video.preload = 'auto';
    video.muted = true;
    video.playsInline = true;
    video.src = url;

    const cleanup = () => {
      video.removeEventListener('loadedmetadata', onLoaded);
      video.removeEventListener('error', onError);
    };
    const onLoaded = () => {
      cleanup();
      if (!video.videoWidth || !video.videoHeight) {
        reject(new Error('Video tidak memiliki gambar yang bisa dibaca.'));
        return;
      }
      resolve({ video, url });
    };
    const onError = () => {
      cleanup();
      reject(new Error('Format video ini tidak didukung browser. Coba MP4 (H.264) atau WebM.'));
    };

    video.addEventListener('loadedmetadata', onLoaded);
    video.addEventListener('error', onError);
  });
}

export function seekVideo(video: HTMLVideoElement, time: number): Promise<void> {
  return new Promise((resolve, reject) => {
    const target = Math.max(0, Math.min(time, Math.max(0, video.duration - 0.001)));
    if (Math.abs(video.currentTime - target) < 0.001 && video.readyState >= 2) {
      resolve();
      return;
    }
    let settled = false;
    const timer = window.setTimeout(() => {
      if (settled) return;
      settled = true;
      video.removeEventListener('seeked', onSeeked);
      // A seek timeout is not fatal: draw whatever frame is available.
      resolve();
    }, 4000);

    const onSeeked = () => {
      if (settled) return;
      settled = true;
      window.clearTimeout(timer);
      video.removeEventListener('seeked', onSeeked);
      resolve();
    };

    video.addEventListener('seeked', onSeeked);
    try {
      video.currentTime = target;
    } catch (error) {
      window.clearTimeout(timer);
      video.removeEventListener('seeked', onSeeked);
      reject(error);
    }
  });
}

/**
 * Some containers (MediaRecorder WebM, streamed MP4) report `Infinity` as
 * duration until the browser scans to the end. Seeking far ahead forces the
 * real duration to resolve so trims and exports stay bounded.
 */
export async function resolveDuration(video: HTMLVideoElement): Promise<number> {
  if (Number.isFinite(video.duration) && video.duration > 0) return video.duration;

  return new Promise<number>((resolve) => {
    let settled = false;
    const finish = (value: number) => {
      if (settled) return;
      settled = true;
      video.removeEventListener('durationchange', onDuration);
      resolve(Number.isFinite(value) && value > 0 ? value : 0);
    };
    const onDuration = () => {
      if (Number.isFinite(video.duration) && video.duration > 0) finish(video.duration);
    };
    video.addEventListener('durationchange', onDuration);
    try {
      video.currentTime = 1e101;
    } catch {
      finish(video.duration);
    }
    window.setTimeout(() => finish(video.duration), 4000);
  });
}

function throwIfAborted(signal?: AbortSignal): void {
  if (signal?.aborted) throw new DOMException('Ekspor dibatalkan.', 'AbortError');
}

async function waitForEncoderQueue(encoder: VideoEncoder, threshold: number): Promise<void> {
  while (encoder.encodeQueueSize > threshold) {
    await new Promise((resolve) => setTimeout(resolve, 8));
  }
}

type AudioSource = {
  buffer: AudioBuffer;
  sampleRate: number;
  channels: number;
  startSample: number;
  frames: number;
};

async function prepareAudio(file: File, start: number, end: number): Promise<AudioSource | null> {
  try {
    const buffer = await file.arrayBuffer();
    const context = new AudioContext();
    const decoded = await context.decodeAudioData(buffer);
    await context.close();

    const sampleRate = decoded.sampleRate;
    const startSample = Math.floor(Math.max(0, start) * sampleRate);
    const endSample = Math.min(decoded.length, Math.floor(Math.max(start, end) * sampleRate));
    const frames = Math.max(0, endSample - startSample);
    if (frames < 1024) return null;

    return {
      buffer: decoded,
      sampleRate,
      channels: Math.min(2, decoded.numberOfChannels),
      startSample,
      frames,
    };
  } catch {
    // Audio is optional: a silent video beats a failed export.
    return null;
  }
}

async function pickVideoCodec(
  width: number,
  height: number,
  fps: number,
): Promise<{ codec: string; muxCodec: 'avc' | 'vp9'; bitrate: number } | null> {
  const bitrate = Math.round(Math.min(14_000_000, Math.max(1_200_000, width * height * fps * 0.11)));
  const candidates =
    height > 1200
      ? ['avc1.640034', 'avc1.640033', 'avc1.4d0034']
      : height > 720
        ? ['avc1.640028', 'avc1.4d0028', 'avc1.42e028']
        : ['avc1.42001f', 'avc1.42e01e', 'avc1.4d001f'];

  for (const codec of candidates) {
    try {
      const support = await VideoEncoder.isConfigSupported({ codec, width, height, bitrate, framerate: fps });
      if (support.supported) return { codec, muxCodec: 'avc', bitrate };
    } catch {
      /* try the next profile */
    }
  }

  for (const codec of ['vp09.00.10.08', 'vp09.00.51.08']) {
    try {
      const support = await VideoEncoder.isConfigSupported({
        codec,
        width,
        height,
        bitrate,
        framerate: fps,
      });
      if (support.supported) return { codec, muxCodec: 'vp9', bitrate };
    } catch {
      /* keep looking */
    }
  }
  return null;
}

async function pickAudioConfig(
  sampleRate: number,
  channels: number,
): Promise<AudioEncoderConfig | null> {
  if (typeof AudioEncoder === 'undefined') return null;
  const config: AudioEncoderConfig = {
    codec: 'mp4a.40.2',
    sampleRate,
    numberOfChannels: channels,
    bitrate: 128_000,
  };
  try {
    const support = await AudioEncoder.isConfigSupported(config);
    return support.supported ? config : null;
  } catch {
    return null;
  }
}

/**
 * Frame-accurate, offline export: every frame is seeked, optionally cut out by
 * the AI model, composited with the chosen background and encoded to H.264.
 */
export async function exportVideo(options: VideoExportOptions): Promise<VideoExportResult> {
  if (!canUseWebCodecs()) {
    return exportVideoFallback(options);
  }

  const { file, width, height, fps, adjustments, background, aiBackground, quality } = options;
  const audioSettings = normalizeAudio(options.audio);
  const report = options.onProgress ?? (() => {});

  const codecInfo = await pickVideoCodec(width, height, fps);
  if (!codecInfo) {
    // No H.264/VP9 encoder available — fall back to MediaRecorder.
    return exportVideoFallback(options);
  }

  const { video, url } = await loadVideoElement(file);
  const totalDuration = await resolveDuration(video);
  const start = Math.max(0, Math.min(options.start, Math.max(0, totalDuration - 0.05)));
  const end = Math.max(start + 0.05, Math.min(options.end, totalDuration || options.end));
  const duration = Math.max(0.05, end - start);
  const totalFrames = Math.max(1, Math.round(duration * fps));

  video.currentTime = start;
  await seekVideo(video, start);

  const audio = options.includeAudio === false ? null : await prepareAudio(file, start, end);
  const audioConfig = audio ? await pickAudioConfig(audio.sampleRate, audio.channels) : null;

  const muxer = new Muxer({
    target: new ArrayBufferTarget(),
    video: { codec: codecInfo.muxCodec, width, height, frameRate: fps },
    audio:
      audio && audioConfig
        ? {
            codec: 'aac',
            numberOfChannels: audioConfig.numberOfChannels,
            sampleRate: audioConfig.sampleRate,
          }
        : undefined,
    fastStart: 'in-memory',
  });

  let encoderError: Error | null = null;
  const videoEncoder = new VideoEncoder({
    output: (chunk, meta) => muxer.addVideoChunk(chunk, meta),
    error: (error) => {
      encoderError = error instanceof Error ? error : new Error(String(error));
    },
  });
  videoEncoder.configure({
    codec: codecInfo.codec,
    width,
    height,
    bitrate: codecInfo.bitrate,
    framerate: fps,
    latencyMode: 'quality',
  });

  const canvas = document.createElement('canvas');
  canvas.width = width;
  canvas.height = height;
  const ctx = canvas.getContext('2d', { willReadFrequently: aiBackground });
  if (!ctx) {
    videoEncoder.close();
    URL.revokeObjectURL(url);
    throw new Error('Canvas 2D tidak tersedia di browser ini.');
  }

  const aiLongSide = Math.min(720, Math.max(width, height));
  const aiScale = aiLongSide / Math.max(width, height);
  const aiWidth = Math.max(2, Math.round(width * aiScale));
  const aiHeight = Math.max(2, Math.round(height * aiScale));

  const aiInput = document.createElement('canvas');
  aiInput.width = aiWidth;
  aiInput.height = aiHeight;
  const aiInputCtx = aiInput.getContext('2d', { willReadFrequently: true });

  const aiCutout = document.createElement('canvas');
  aiCutout.width = aiWidth;
  aiCutout.height = aiHeight;
  const aiCutoutCtx = aiCutout.getContext('2d');

  const useAi = aiBackground && !!aiInputCtx && !!aiCutoutCtx;

  try {
    for (let i = 0; i < totalFrames; i++) {
      throwIfAborted(options.signal);
      if (encoderError) throw encoderError;

      const time = start + i / fps;
      await seekVideo(video, Math.min(time, end));
      throwIfAborted(options.signal);

      if (useAi && aiInputCtx && aiCutoutCtx) {
        aiInputCtx.clearRect(0, 0, aiWidth, aiHeight);
        drawCover(aiInputCtx, video, aiWidth, aiHeight);
        const frameData = aiInputCtx.getImageData(0, 0, aiWidth, aiHeight);
        const cut = await removeImageBackground(frameData, { quality });
        aiCutoutCtx.putImageData(cut, 0, 0);

        renderComposite(ctx, {
          width,
          height,
          source: video,
          foreground: aiCutout,
          background,
          adjustments,
          sharpen: false,
          fit: 'cover',
        });
      } else {
        renderComposite(ctx, {
          width,
          height,
          source: video,
          background,
          adjustments,
          sharpen: false,
          fit: 'cover',
        });
      }

      const frame = new VideoFrame(canvas, {
        timestamp: Math.round((i * 1e6) / fps),
        duration: Math.round(1e6 / fps),
      });
      videoEncoder.encode(frame, { keyFrame: i % Math.max(1, fps * 2) === 0 });
      frame.close();

      report({
        ratio: ((i + 1) / totalFrames) * (audioConfig ? 0.94 : 0.98),
        stage: useAi
          ? `Memproses frame ${i + 1}/${totalFrames} (AI)`
          : `Merender frame ${i + 1}/${totalFrames}`,
      });

      if (videoEncoder.encodeQueueSize > 6) {
        await waitForEncoderQueue(videoEncoder, 3);
      }
    }

    throwIfAborted(options.signal);
    await videoEncoder.flush();
    if (encoderError) throw encoderError;
    videoEncoder.close();

    if (audio && audioConfig) {
      const audioEncoder = new AudioEncoder({
        output: (chunk, meta) => muxer.addAudioChunk(chunk, meta),
        error: (error) => {
          console.warn('Audio encode error', error);
        },
      });
      audioEncoder.configure(audioConfig);
      const chunkSize = 1024;
      const channels = audio.buffer.numberOfChannels;
      const channelData: Float32Array[] = [];
      for (let ch = 0; ch < channels; ch++) channelData.push(audio.buffer.getChannelData(ch));
      const clipSeconds = audio.frames / audio.sampleRate;

      for (let offset = 0; offset < audio.frames; offset += chunkSize) {
        throwIfAborted(options.signal);
        const count = Math.min(chunkSize, audio.frames - offset);
        const planar = new Float32Array(count * audio.channels);
        const gain = audioGainAt(offset / audio.sampleRate, clipSeconds, audioSettings);
        for (let ch = 0; ch < audio.channels; ch++) {
          const slice = channelData[ch].subarray(
            audio.startSample + offset,
            audio.startSample + offset + count,
          );
          const base = ch * count;
          for (let i = 0; i < count; i++) {
            const value = slice[i] * gain;
            planar[base + i] = value > 1 ? 1 : value < -1 ? -1 : value;
          }
        }
        const audioData = new AudioData({
          format: 'f32-planar',
          sampleRate: audio.sampleRate,
          numberOfFrames: count,
          numberOfChannels: audio.channels,
          timestamp: Math.round((offset / audio.sampleRate) * 1e6),
          data: planar,
        });
        audioEncoder.encode(audioData);
        audioData.close();
        if (audioEncoder.encodeQueueSize > 24) {
          await new Promise((resolve) => setTimeout(resolve, 4));
        }
      }
      await audioEncoder.flush();
      audioEncoder.close();
      report({ ratio: 0.99, stage: 'Menggabungkan audio' });
    }

    muxer.finalize();
    const buffer = (muxer.target as ArrayBufferTarget).buffer;
    report({ ratio: 1, stage: 'Selesai' });

    return {
      blob: new Blob([buffer], { type: 'video/mp4' }),
      extension: 'mp4',
      usedAi: useAi,
    };
  } finally {
    try {
      if (videoEncoder.state !== 'closed') videoEncoder.close();
    } catch {
      /* already closed */
    }
    URL.revokeObjectURL(url);
    video.removeAttribute('src');
    video.load();
  }
}

/**
 * Real-time MediaRecorder capture. Used when WebCodecs is unavailable
 * (for example Firefox); AI per-frame cut-out is too slow for real-time
 * capture, so it degrades to filters + solid/gradient backgrounds.
 */
export async function exportVideoFallback(
  options: VideoExportOptions,
): Promise<VideoExportResult> {
  const { file, width, height, fps, adjustments, background } = options;
  const audioSettings = normalizeAudio(options.audio);
  const report = options.onProgress ?? (() => {});

  if (options.aiBackground) {
    report({
      ratio: 0,
      stage: 'Browser ini belum mendukung ekspor AI per frame — memakai mode tanpa AI',
    });
  }

  const { video, url } = await loadVideoElement(file);
  const totalDuration = await resolveDuration(video);
  const start = Math.max(0, Math.min(options.start, Math.max(0, totalDuration - 0.05)));
  const end = Math.max(start + 0.05, Math.min(options.end, totalDuration || options.end));
  const duration = Math.max(0.05, end - start);

  const canvas = document.createElement('canvas');
  canvas.width = width;
  canvas.height = height;
  const ctx = canvas.getContext('2d');
  if (!ctx) throw new Error('Canvas 2D tidak tersedia di browser ini.');

  const mimeCandidates = [
    'video/webm;codecs=vp9,opus',
    'video/webm;codecs=vp8,opus',
    'video/webm',
    'video/mp4',
  ];
  const mimeType = mimeCandidates.find((type) => MediaRecorder.isTypeSupported(type)) ?? 'video/webm';

  const stream = canvas.captureStream(fps);
  const needsGain =
    audioSettings.volume !== 100 || audioSettings.fadeIn > 0 || audioSettings.fadeOut > 0;
  let gainContext: AudioContext | null = null;
  let gainNode: GainNode | null = null;

  if (options.includeAudio !== false) {
    if (needsGain) {
      // Volume/fade need a Web Audio graph; the graph feeds the recorder only,
      // so the export stays silent on the speakers.
      try {
        gainContext = new AudioContext();
        const elementSource = gainContext.createMediaElementSource(video);
        gainNode = gainContext.createGain();
        gainNode.gain.value = audioSettings.volume / 100;
        const destination = gainContext.createMediaStreamDestination();
        elementSource.connect(gainNode);
        gainNode.connect(destination);
        destination.stream.getAudioTracks().forEach((track) => stream.addTrack(track));
        video.muted = false;
        video.volume = 1;
      } catch {
        if (gainContext) await gainContext.close().catch(() => undefined);
        gainContext = null;
        gainNode = null;
      }
    }
    if (!gainNode) {
      try {
        const capturable = video as HTMLVideoElement & { captureStream?: () => MediaStream };
        const mediaStream = capturable.captureStream?.();
        mediaStream?.getAudioTracks().forEach((track: MediaStreamTrack) => stream.addTrack(track));
      } catch {
        /* no audio track available */
      }
    }
  }

  const recorder = new MediaRecorder(stream, {
    mimeType,
    videoBitsPerSecond: Math.round(width * height * fps * 0.1),
  });
  const chunks: BlobPart[] = [];
  recorder.ondataavailable = (event) => {
    if (event.data.size > 0) chunks.push(event.data);
  };

  const stopped = new Promise<void>((resolve) => {
    recorder.onstop = () => resolve();
  });

  video.currentTime = Math.max(0, start);
  await seekVideo(video, start);
  recorder.start(120);
  await video.play();

  if (gainContext && gainNode) {
    await gainContext.resume().catch(() => undefined);
    try {
      gainNode.gain.setValueCurveAtTime(
        audioEnvelopeCurve(audioSettings, duration),
        gainContext.currentTime,
        duration,
      );
    } catch {
      gainNode.gain.value = audioSettings.volume / 100;
    }
  }

  await new Promise<void>((resolve) => {
    const tick = () => {
      if (options.signal?.aborted) {
        resolve();
        return;
      }
      if (video.currentTime >= end || video.ended) {
        resolve();
        return;
      }
      const elapsed = Math.min(duration, Math.max(0, video.currentTime - start));
      renderComposite(ctx, {
        width,
        height,
        source: video,
        background,
        adjustments,
        sharpen: false,
        fit: 'cover',
      });
      report({ ratio: Math.min(0.97, elapsed / duration), stage: 'Merekam video…' });
      requestAnimationFrame(tick);
    };
    requestAnimationFrame(tick);
  });

  video.pause();
  recorder.stop();
  await stopped;
  stream.getTracks().forEach((track) => track.stop());
  if (gainContext) await gainContext.close().catch(() => undefined);
  URL.revokeObjectURL(url);

  report({ ratio: 1, stage: 'Selesai' });
  return {
    blob: new Blob(chunks, { type: mimeType.split(';')[0] }),
    extension: mimeType.includes('mp4') ? 'mp4' : 'webm',
    usedAi: false,
  };
}
