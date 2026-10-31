/**
 * Artifact removal — automatic blemish / spot cleanup, plus a manual brush.
 *
 * The pipeline works in two resolutions:
 *
 *  1. An analysis pass on a downscaled copy (max 1200 px) computes a local
 *     colour average with a box blur, a Sobel edge map of that average, and a
 *     feathered "blemish" mask from the deviation between the pixel and its
 *     surroundings. Real edges survive the box blur, so the edge map reliably
 *     marks structure (hair, eyes, object outlines) that must not be touched,
 *     while spots dissolve into the average and get flagged.
 *  2. The blend runs at full resolution, bilinearly sampling the mask and the
 *     local averages. Pixels outside the mask are skipped, so a clean photo
 *     costs almost nothing.
 *
 * Manual strokes are kept in normalized image space (0–1 on both axes) and
 * rasterized into the same mask, so a brush mark made on the small preview
 * lands on the exact same spot in a full-resolution export.
 */

import { clamp, sourceSize } from './editor';

/** Longest side of the analysis copy. */
const ANALYSIS_MAX = 1200;

export type ArtifactRadius = 'kecil' | 'sedang' | 'besar';

export type ArtifactSettings = {
  /** 0 = off, 100 = strongest cleanup. */
  strength: number;
  radius: ArtifactRadius;
  /** Edge detection: protect outlines and fine detail from the smoothing. */
  edgeGuard: boolean;
};

/** A brush stroke painted by the user, in normalized image space. */
export type ManualStroke = {
  points: { x: number; y: number }[];
  /** Brush radius as a fraction of the image's short side. */
  radius: number;
  /** Removes earlier strokes instead of adding to the mask. */
  erase?: boolean;
};

/** Default brush radius (2.5% of the short side). */
export const DEFAULT_BRUSH_SIZE = 2.5;

/** Blemishes under the brush are filled almost completely. */
const MANUAL_AMOUNT = 0.94;

export const DEFAULT_ARTIFACTS: ArtifactSettings = {
  strength: 0,
  radius: 'sedang',
  edgeGuard: true,
};

/** Radius is a fraction of the image's short side, so it is resolution independent. */
export const ARTIFACT_RADII: { id: ArtifactRadius; label: string; factor: number }[] = [
  { id: 'kecil', label: 'Kecil', factor: 0.008 },
  { id: 'sedang', label: 'Sedang', factor: 0.017 },
  { id: 'besar', label: 'Besar', factor: 0.03 },
];

export type ArtifactStats = {
  /** Share of the analysis pixels flagged as blemish (0–1). */
  coverage: number;
  /** Share of the analysis pixels that came from manual strokes (0–1). */
  manual: number;
  /** Strongest mask value found (0–1). */
  peak: number;
  /** Wall-clock time of the last run, in milliseconds. */
  ms: number;
  /** Radius used by the local average, in analysis pixels. */
  blurRadius: number;
};

export type ArtifactResult = {
  canvas: HTMLCanvasElement;
  /** Red tinted mask for the "sorot bercak" overlay. */
  mask: HTMLCanvasElement;
  stats: ArtifactStats;
};

function smoothstep(edge0: number, edge1: number, x: number): number {
  if (edge1 <= edge0) return x >= edge1 ? 1 : 0;
  const t = clamp((x - edge0) / (edge1 - edge0), 0, 1);
  return t * t * (3 - 2 * t);
}

/**
 * Separable box blur with clipped borders. Uses a per-row prefix sum plus a
 * ring buffer of horizontal passes, so it needs O(width) extra memory instead
 * of a full integral image — the difference between 40 MB and 400 MB on a
 * 12 MP photo.
 */
function boxBlurPlane(
  src: Float32Array,
  width: number,
  height: number,
  radius: number,
  dst: Float32Array,
): void {
  if (radius < 1) {
    dst.set(src);
    return;
  }
  const ringSize = Math.min(2 * radius + 1, height);
  const ring = new Float32Array(ringSize * width);
  const rowMean = new Float32Array(width);
  const column = new Float64Array(width);
  const prefix = new Float64Array(width + 1);

  for (let y = 0; y < height; y++) {
    const base = y * width;
    prefix[0] = 0;
    for (let x = 0; x < width; x++) prefix[x + 1] = prefix[x] + src[base + x];

    for (let x = 0; x < width; x++) {
      const x0 = x - radius < 0 ? 0 : x - radius;
      const x1 = x + radius > width - 1 ? width - 1 : x + radius;
      rowMean[x] = (prefix[x1 + 1] - prefix[x0]) / (x1 - x0 + 1);
    }

    // The row leaving the window shares its ring slot with the row being
    // written, so subtract it before the overwrite.
    const leaving = y - 2 * radius - 1;
    if (leaving >= 0) {
      const out = (leaving % ringSize) * width;
      for (let x = 0; x < width; x++) column[x] -= ring[out + x];
    }

    const slot = (y % ringSize) * width;
    for (let x = 0; x < width; x++) {
      ring[slot + x] = rowMean[x];
      column[x] += rowMean[x];
    }

    const target = y - radius;
    if (target >= 0) {
      const rows = Math.min(y, height - 1) - Math.max(0, target - radius) + 1;
      const dstBase = target * width;
      for (let x = 0; x < width; x++) dst[dstBase + x] = column[x] / rows;
    }
  }
}

function sobelMagnitude(src: Float32Array, width: number, height: number): Float32Array {
  const out = new Float32Array(width * height);
  for (let y = 0; y < height; y++) {
    const rowUp = (y > 0 ? y - 1 : 0) * width;
    const rowMid = y * width;
    const rowDown = (y < height - 1 ? y + 1 : height - 1) * width;
    for (let x = 0; x < width; x++) {
      const left = x > 0 ? x - 1 : 0;
      const right = x < width - 1 ? x + 1 : width - 1;
      const tl = src[rowUp + left];
      const tc = src[rowUp + x];
      const tr = src[rowUp + right];
      const ml = src[rowMid + left];
      const mr = src[rowMid + right];
      const bl = src[rowDown + left];
      const bc = src[rowDown + x];
      const br = src[rowDown + right];
      const gx = tr + 2 * mr + br - (tl + 2 * ml + bl);
      const gy = bl + 2 * bc + br - (tl + 2 * tc + tr);
      out[rowMid + x] = Math.sqrt(gx * gx + gy * gy);
    }
  }
  return out;
}

function makeCanvas(width: number, height: number, readFrequently = false) {
  const canvas = document.createElement('canvas');
  canvas.width = width;
  canvas.height = height;
  const ctx = canvas.getContext('2d', readFrequently ? { willReadFrequently: true } : undefined);
  return { canvas, ctx };
}

/**
 * Draws manual strokes onto any 2D context. Used both for the white mask that
 * feeds the inpainting and for the red brush preview on screen.
 */
export function paintStrokes(
  ctx: CanvasRenderingContext2D,
  strokes: ManualStroke[],
  width: number,
  height: number,
  color: string,
): void {
  const short = Math.min(width, height);
  ctx.lineCap = 'round';
  ctx.lineJoin = 'round';
  ctx.strokeStyle = color;
  ctx.fillStyle = color;

  for (const stroke of strokes) {
    const [first, ...rest] = stroke.points;
    if (!first) continue;
    ctx.globalCompositeOperation = stroke.erase ? 'destination-out' : 'source-over';
    ctx.lineWidth = Math.max(1, stroke.radius * 2 * short);
    if (!rest.length) {
      // A single tap still marks a spot.
      ctx.beginPath();
      ctx.arc(first.x * width, first.y * height, ctx.lineWidth / 2, 0, Math.PI * 2);
      ctx.fill();
      continue;
    }
    ctx.beginPath();
    ctx.moveTo(first.x * width, first.y * height);
    for (const point of rest) ctx.lineTo(point.x * width, point.y * height);
    ctx.stroke();
  }
  ctx.globalCompositeOperation = 'source-over';
}

/**
 * Paints the manual strokes into a mask at `width × height`, using the 2D
 * canvas as the stroke rasterizer. Returns one 0–1 value per pixel.
 */
function rasterizeStrokes(
  strokes: ManualStroke[],
  width: number,
  height: number,
): Float32Array | null {
  const plane = new Float32Array(width * height);
  if (!strokes.length) return plane;
  const { ctx } = makeCanvas(width, height, true);
  if (!ctx) return null;

  paintStrokes(ctx, strokes, width, height, '#ffffff');

  const data = ctx.getImageData(0, 0, width, height).data;
  for (let i = 0; i < plane.length; i++) plane[i] = data[i * 4 + 3] / 255;
  return plane;
}

/**
 * Returns a cleaned copy of `source` at the same pixel size, plus the blemish
 * mask. `null` when the filter is off or the source cannot be read.
 */
export function removeArtifacts(
  source: CanvasImageSource,
  settings: ArtifactSettings,
  strokes: ManualStroke[] = [],
): ArtifactResult | null {
  const strength = clamp(Math.round(settings.strength), 0, 100);
  // Manual strokes work on their own, even with the automatic filter off.
  if (strength <= 0 && !strokes.length) return null;

  const { width: sw, height: sh } = sourceSize(source as Parameters<typeof sourceSize>[0]);
  if (!sw || !sh) return null;

  const started = typeof performance !== 'undefined' ? performance.now() : Date.now();
  const s = strength / 100;

  /* ---------------------------------------------------------------- */
  /* 1. Analysis copy                                                  */
  /* ---------------------------------------------------------------- */

  const scale = Math.min(1, ANALYSIS_MAX / Math.max(sw, sh));
  const aw = Math.max(1, Math.round(sw * scale));
  const ah = Math.max(1, Math.round(sh * scale));
  const analysis = makeCanvas(aw, ah, true);
  if (!analysis.ctx) return null;
  analysis.ctx.imageSmoothingEnabled = true;
  analysis.ctx.imageSmoothingQuality = 'high';
  analysis.ctx.drawImage(source, 0, 0, aw, ah);

  const image = analysis.ctx.getImageData(0, 0, aw, ah);
  const px = image.data;
  const count = aw * ah;

  const factor = ARTIFACT_RADII.find((item) => item.id === settings.radius)?.factor ?? 0.017;
  const blurRadius = Math.max(1, Math.round(factor * Math.min(aw, ah)));

  /* ---------------------------------------------------------------- */
  /* 2. Local averages (alpha weighted, so cut-outs keep clean edges)   */
  /* ---------------------------------------------------------------- */

  const alphaPlane = new Float32Array(count);
  const alphaBlur = new Float32Array(count);
  for (let i = 0, p = 3; i < count; i++, p += 4) alphaPlane[i] = px[p] / 255;
  boxBlurPlane(alphaPlane, aw, ah, blurRadius, alphaBlur);

  const means: Float32Array[] = [];
  const work = new Float32Array(count);
  const workBlur = new Float32Array(count);
  for (let channel = 0; channel < 3; channel++) {
    for (let i = 0; i < count; i++) {
      const p = i * 4 + channel;
      work[i] = (px[p] * px[i * 4 + 3]) / 255;
    }
    boxBlurPlane(work, aw, ah, blurRadius, workBlur);
    const mean = new Float32Array(count);
    for (let i = 0; i < count; i++) {
      const a = alphaBlur[i];
      mean[i] = a > 0.02 ? workBlur[i] / a : px[i * 4 + channel];
    }
    means.push(mean);
  }

  const meanLuma = new Float32Array(count);
  for (let i = 0; i < count; i++) {
    meanLuma[i] = 0.2126 * means[0][i] + 0.7152 * means[1][i] + 0.0722 * means[2][i];
  }

  /* ---------------------------------------------------------------- */
  /* 3. Edge map + blemish mask                                        */
  /* ---------------------------------------------------------------- */

  const maskPlane = new Float32Array(count);

  if (strength > 0) {
    const edges = settings.edgeGuard ? sobelMagnitude(meanLuma, aw, ah) : null;
    const thresholdHigh = 30 - 22 * s;
    const thresholdLow = thresholdHigh * 0.4;

    for (let i = 0, p = 0; i < count; i++, p += 4) {
      const luma = 0.2126 * px[p] + 0.7152 * px[p + 1] + 0.0722 * px[p + 2];
      let weight = smoothstep(thresholdLow, thresholdHigh, Math.abs(luma - meanLuma[i]));
      if (weight <= 0) continue;
      if (edges) {
        // Structure survives the box blur, blemishes do not: high gradient means
        // a real edge, so keep the original pixels there.
        weight *= 1 - smoothstep(12, 44, edges[i]);
      }
      if (weight > 0) maskPlane[i] = weight;
    }

    const feather = Math.max(1, Math.round(blurRadius * 0.6));
    const maskBlur = new Float32Array(count);
    boxBlurPlane(maskPlane, aw, ah, feather, maskBlur);
    // Two passes keep the transition smooth without letting it creep too far.
    boxBlurPlane(maskBlur, aw, ah, feather, maskPlane);

    for (let i = 0; i < count; i++) {
      // Curved response: blemish cores are filled completely, faint halos stay
      // subtle, and untouched pixels remain exactly zero.
      const m = clamp(maskPlane[i], 0, 1);
      maskPlane[i] = 1 - (1 - m) * (1 - m);
    }
  }

  /* ---------------------------------------------------------------- */
  /* 3b. Manual brush mask                                             */
  /* ---------------------------------------------------------------- */

  let manualPlane: Float32Array | null = null;
  const manualRadius =
    strokes.reduce((widest, stroke) => Math.max(widest, stroke.radius), 0) * Math.min(aw, ah);

  if (strokes.length) {
    const painted = rasterizeStrokes(strokes, aw, ah);
    if (painted) {
      // A light feather replaces the hard disc edge with a soft transition, so
      // a painted patch never shows a visible rim against the surroundings.
      const paintFeather = Math.max(1, Math.round(manualRadius * 0.22));
      const feathered = new Float32Array(count);
      boxBlurPlane(painted, aw, ah, paintFeather, feathered);
      manualPlane = feathered;
      for (let i = 0; i < count; i++) {
        if (feathered[i] > maskPlane[i]) maskPlane[i] = feathered[i];
      }
    }
  }

  const autoAmount = 0.55 + 0.45 * s;
  const amountPlane = new Float32Array(count);
  let flagged = 0;
  let manualFlagged = 0;
  let peak = 0;
  for (let i = 0; i < count; i++) {
    const m = clamp(maskPlane[i], 0, 1);
    const painted = manualPlane ? manualPlane[i] : 0;
    if (m > 0.35) flagged++;
    if (painted > 0.35) manualFlagged++;
    if (m > peak) peak = m;
    amountPlane[i] = Math.max(m * autoAmount, painted * MANUAL_AMOUNT);
  }

  /* ---------------------------------------------------------------- */
  /* 4. Clean-context averages                                         */
  /* ---------------------------------------------------------------- */

  // The first pass averages include the blemish itself, which drags the fill
  // colour toward the spot. Recompute the averages while ignoring every
  // flagged pixel, so the spot is filled from intact surroundings.
  // A wider radius is required here: at the spot's own scale the window is
  // almost entirely blemish, leaving nothing clean to sample from.
  // Manual paint can be wider than the automatic radius, so the clean context
  // grows with it — otherwise a broad stroke would only sample the patch.
  const shortSide = Math.min(aw, ah);
  const fillRadius = Math.max(
    blurRadius + 2,
    Math.min(
      Math.round(shortSide * 0.2),
      Math.max(Math.round(blurRadius * 1.9), Math.round(manualRadius * 1.8)),
    ),
  );
  const keep = new Float32Array(count);
  const keepBlur = new Float32Array(count);
  const weightAt = (i: number) => {
    const excluded = 1 - maskPlane[i];
    return (px[i * 4 + 3] / 255) * excluded * excluded;
  };
  for (let i = 0; i < count; i++) keep[i] = weightAt(i);
  boxBlurPlane(keep, aw, ah, fillRadius, keepBlur);

  for (let channel = 0; channel < 3; channel++) {
    for (let i = 0; i < count; i++) work[i] = weightAt(i) * px[i * 4 + channel];
    boxBlurPlane(work, aw, ah, fillRadius, workBlur);
    const mean = means[channel];
    for (let i = 0; i < count; i++) {
      mean[i] = keepBlur[i] > 0.02 ? workBlur[i] / keepBlur[i] : px[i * 4 + channel];
    }
  }

  /* ---------------------------------------------------------------- */
  /* 5. Full resolution blend                                          */
  /* ---------------------------------------------------------------- */

  const full = makeCanvas(sw, sh, true);
  if (!full.ctx) return null;
  full.ctx.drawImage(source, 0, 0, sw, sh);
  const output = full.ctx.getImageData(0, 0, sw, sh);
  const out = output.data;

  const ix0 = new Int32Array(sw);
  const ix1 = new Int32Array(sw);
  const wx0 = new Float32Array(sw);
  const wx1 = new Float32Array(sw);
  for (let x = 0; x < sw; x++) {
    const fx = ((x + 0.5) * aw) / sw - 0.5;
    const clampedX = clamp(fx, 0, aw - 1);
    const i0 = Math.floor(clampedX);
    ix0[x] = i0;
    ix1[x] = Math.min(aw - 1, i0 + 1);
    wx1[x] = clampedX - i0;
    wx0[x] = 1 - wx1[x];
  }

  for (let y = 0; y < sh; y++) {
    const fy = clamp(((y + 0.5) * ah) / sh - 0.5, 0, ah - 1);
    const y0 = Math.floor(fy);
    const y1 = Math.min(ah - 1, y0 + 1);
    const wy1 = fy - y0;
    const wy0 = 1 - wy1;
    const rowA = y0 * aw;
    const rowB = y1 * aw;
    let idx = y * sw * 4;

    for (let x = 0; x < sw; x++, idx += 4) {
      const a0 = ix0[x];
      const a1 = ix1[x];
      const bx0 = wx0[x];
      const bx1 = wx1[x];

      const blend =
        (amountPlane[rowA + a0] * bx0 + amountPlane[rowA + a1] * bx1) * wy0 +
        (amountPlane[rowB + a0] * bx0 + amountPlane[rowB + a1] * bx1) * wy1;
      if (blend <= 0.004) continue;

      const alpha = out[idx + 3];
      if (alpha < 6) continue;

      let t = blend * (alpha / 255);
      if (t > 0.95) t = 0.95;

      for (let c = 0; c < 3; c++) {
        const plane = means[c];
        const local =
          (plane[rowA + a0] * bx0 + plane[rowA + a1] * bx1) * wy0 +
          (plane[rowB + a0] * bx0 + plane[rowB + a1] * bx1) * wy1;
        out[idx + c] = out[idx + c] + (local - out[idx + c]) * t;
      }
    }
  }
  full.ctx.putImageData(output, 0, 0);

  /* Mask overlay (analysis resolution is plenty: it is a tint). */
  const overlay = makeCanvas(aw, ah);
  if (overlay.ctx) {
    const maskImage = overlay.ctx.createImageData(aw, ah);
    const md = maskImage.data;
    for (let i = 0, p = 0; i < count; i++, p += 4) {
      md[p] = 255;
      md[p + 1] = 74;
      md[p + 2] = 118;
      md[p + 3] = Math.round(maskPlane[i] * 225);
    }
    overlay.ctx.putImageData(maskImage, 0, 0);
  }

  const finished = typeof performance !== 'undefined' ? performance.now() : Date.now();
  return {
    canvas: full.canvas,
    mask: overlay.canvas,
    stats: {
      coverage: flagged / count,
      manual: manualFlagged / count,
      peak,
      ms: Math.round(finished - started),
      blurRadius,
    },
  };
}
