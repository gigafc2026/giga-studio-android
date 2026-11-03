/**
 * Shared audio helpers for the standalone audio editor and the video exporter.
 * All of it is plain PCM math so the live preview and the exported file use
 * exactly the same numbers.
 */

export type AudioSettings = {
  /** Level in percent of the original: 0 = hening, 100 = asli, 200 = +6 dB. */
  volume: number;
  /** Panjang fade-in dalam detik, dihitung dari awal klip. */
  fadeIn: number;
  /** Panjang fade-out dalam detik, dihitung mundur dari akhir klip. */
  fadeOut: number;
};

export const DEFAULT_AUDIO: AudioSettings = {
  volume: 100,
  fadeIn: 0,
  fadeOut: 0,
};

function clamp(value: number, min: number, max: number): number {
  if (!Number.isFinite(value)) return min;
  return Math.min(max, Math.max(min, value));
}

export function normalizeAudio(settings?: Partial<AudioSettings> | null): AudioSettings {
  return {
    volume: clamp(settings?.volume ?? 100, 0, 200),
    fadeIn: clamp(settings?.fadeIn ?? 0, 0, 60),
    fadeOut: clamp(settings?.fadeOut ?? 0, 0, 60),
  };
}

export function isAudioDefault(settings?: Partial<AudioSettings> | null): boolean {
  const value = normalizeAudio(settings);
  return value.volume === 100 && value.fadeIn === 0 && value.fadeOut === 0;
}

/**
 * Gain multiplier at `position` seconds into a clip of `duration` seconds.
 * Fades overlap gracefully: when fade-in + fade-out exceed the clip they are
 * scaled down proportionally so the two ramps meet exactly.
 */
export function audioGainAt(
  position: number,
  duration: number,
  settings: AudioSettings,
): number {
  const base = clamp(settings.volume / 100, 0, 2);
  if (duration <= 0) return base;

  const pos = clamp(position, 0, duration);
  let fadeIn = Math.max(0, settings.fadeIn);
  let fadeOut = Math.max(0, settings.fadeOut);
  const total = fadeIn + fadeOut;
  if (total > duration && total > 0) {
    const scale = duration / total;
    fadeIn *= scale;
    fadeOut *= scale;
  }

  let envelope = 1;
  if (fadeIn > 0) envelope = Math.min(envelope, pos / fadeIn);
  if (fadeOut > 0) envelope = Math.min(envelope, (duration - pos) / fadeOut);
  return base * clamp(envelope, 0, 1);
}

/** Sampled gain envelope, handy for Web Audio automation curves. */
export function audioEnvelopeCurve(
  settings: AudioSettings,
  duration: number,
  points = 96,
): Float32Array {
  const count = Math.max(2, Math.floor(points));
  const normalized = normalizeAudio(settings);
  const curve = new Float32Array(count);
  for (let i = 0; i < count; i++) {
    curve[i] = audioGainAt((i / (count - 1)) * duration, duration, normalized);
  }
  return curve;
}

export type RenderedAudio = {
  channels: Float32Array[];
  sampleRate: number;
  duration: number;
};

/**
 * Decode any audio the platform understands (MP3, WAV, M4A, …) into PCM.
 * The context is closed immediately; decoding does not need playback.
 */
export async function decodeAudioFile(file: File): Promise<AudioBuffer> {
  const bytes = await file.arrayBuffer();
  const context = new AudioContext();
  try {
    return await context.decodeAudioData(bytes);
  } finally {
    void context.close().catch(() => undefined);
  }
}

/**
 * Apply volume and fades to a slice of a decoded buffer. Returns planar PCM
 * ready for WAV encoding; samples are clamped so a boosted track does not wrap.
 */
export function renderAudioPcm(
  source: AudioBuffer,
  settings?: Partial<AudioSettings> | null,
  start = 0,
  end = source.duration,
): RenderedAudio {
  const normalized = normalizeAudio(settings);
  const sampleRate = source.sampleRate;
  const from = Math.max(0, Math.min(source.length - 1, Math.round(start * sampleRate)));
  const to = Math.min(source.length, Math.max(from + 1, Math.round(end * sampleRate)));
  const frames = Math.max(1, to - from);
  const duration = frames / sampleRate;
  const channelCount = Math.min(2, source.numberOfChannels);
  const base = normalized.volume / 100;

  let fadeInFrames = Math.min(frames, Math.round(normalized.fadeIn * sampleRate));
  let fadeOutFrames = Math.min(frames, Math.round(normalized.fadeOut * sampleRate));
  const overlap = fadeInFrames + fadeOutFrames;
  if (overlap > frames) {
    const scale = frames / overlap;
    fadeInFrames = Math.floor(fadeInFrames * scale);
    fadeOutFrames = Math.floor(fadeOutFrames * scale);
  }

  const channels: Float32Array[] = [];
  for (let ch = 0; ch < channelCount; ch++) {
    const data = source.getChannelData(ch);
    const out = new Float32Array(frames);
    for (let i = 0; i < frames; i++) {
      let gain = base;
      if (fadeInFrames > 0 && i < fadeInFrames) gain *= i / fadeInFrames;
      const remaining = frames - 1 - i;
      if (fadeOutFrames > 0 && remaining < fadeOutFrames) gain *= remaining / fadeOutFrames;
      const value = data[from + i] * gain;
      out[i] = value > 1 ? 1 : value < -1 ? -1 : value;
    }
    channels.push(out);
  }

  return { channels, sampleRate, duration };
}

function writeAscii(view: DataView, offset: number, text: string): void {
  for (let i = 0; i < text.length; i++) view.setUint8(offset + i, text.charCodeAt(i));
}

/** 16-bit PCM WAV — lossless, and playable everywhere. */
export function encodeWav(audio: RenderedAudio): Blob {
  const channelCount = Math.max(1, audio.channels.length);
  const frames = audio.channels[0]?.length ?? 0;
  const blockAlign = channelCount * 2;
  const dataSize = frames * blockAlign;
  const buffer = new ArrayBuffer(44 + dataSize);
  const view = new DataView(buffer);

  writeAscii(view, 0, 'RIFF');
  view.setUint32(4, 36 + dataSize, true);
  writeAscii(view, 8, 'WAVE');
  writeAscii(view, 12, 'fmt ');
  view.setUint32(16, 16, true);
  view.setUint16(20, 1, true);
  view.setUint16(22, channelCount, true);
  view.setUint32(24, audio.sampleRate, true);
  view.setUint32(28, audio.sampleRate * blockAlign, true);
  view.setUint16(32, blockAlign, true);
  view.setUint16(34, 16, true);
  writeAscii(view, 36, 'data');
  view.setUint32(40, dataSize, true);

  let offset = 44;
  for (let i = 0; i < frames; i++) {
    for (let ch = 0; ch < channelCount; ch++) {
      const sample = clamp(audio.channels[ch]?.[i] ?? 0, -1, 1);
      view.setInt16(offset, Math.round(sample < 0 ? sample * 0x8000 : sample * 0x7fff), true);
      offset += 2;
    }
  }

  return new Blob([buffer], { type: 'audio/wav' });
}

/** Peak per bar, 0..1, for the waveform strip. */
export function computePeaks(
  source: AudioBuffer,
  bars: number,
  start = 0,
  end = source.duration,
): number[] {
  const count = Math.max(1, Math.floor(bars));
  const sampleRate = source.sampleRate;
  const from = Math.max(0, Math.min(source.length - 1, Math.round(start * sampleRate)));
  const to = Math.min(source.length, Math.max(from + 1, Math.round(end * sampleRate)));
  const span = to - from;
  const channelCount = Math.min(2, source.numberOfChannels);
  const peaks = new Array<number>(count).fill(0);

  for (let ch = 0; ch < channelCount; ch++) {
    const data = source.getChannelData(ch);
    for (let bar = 0; bar < count; bar++) {
      const barStart = from + Math.floor((bar / count) * span);
      const barEnd = Math.max(barStart + 1, from + Math.floor(((bar + 1) / count) * span));
      let peak = peaks[bar];
      for (let i = barStart; i < barEnd && i < to; i++) {
        const value = Math.abs(data[i]);
        if (value > peak) peak = value;
      }
      peaks[bar] = peak;
    }
  }

  return peaks;
}
