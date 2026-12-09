import { clamp, hexToRgb, luminance } from '../core/color';
import { rng } from '../core/random';
import type { PixelBuffer } from '../core/types';
import { gaussianBlur } from './blur';

function copyOf(img: PixelBuffer): PixelBuffer {
  return { width: img.width, height: img.height, data: new Uint8ClampedArray(img.data) };
}

/** Smear along an angle (degrees) over `distance` pixels. */
export function motionBlur(img: PixelBuffer, angle: number, distance: number) {
  const { width: w, height: h, data } = img;
  const src = new Uint8ClampedArray(data);
  const steps = Math.max(1, Math.round(distance));
  const rad = (angle * Math.PI) / 180;
  const dx = Math.cos(rad);
  const dy = Math.sin(rad);
  for (let y = 0; y < h; y++) {
    for (let x = 0; x < w; x++) {
      let r = 0;
      let g = 0;
      let b = 0;
      let a = 0;
      let n = 0;
      for (let s = -steps; s <= steps; s++) {
        const sx = Math.round(x + dx * s * 0.5);
        const sy = Math.round(y + dy * s * 0.5);
        if (sx < 0 || sy < 0 || sx >= w || sy >= h) continue;
        const p = (sy * w + sx) * 4;
        const pa = src[p + 3];
        r += src[p] * pa;
        g += src[p + 1] * pa;
        b += src[p + 2] * pa;
        a += pa;
        n++;
      }
      const o = (y * w + x) * 4;
      if (a > 0) {
        data[o] = r / a;
        data[o + 1] = g / a;
        data[o + 2] = b / a;
      }
      data[o + 3] = n ? a / n : 0;
    }
  }
}

/** Sharpen: original + amount * (original - blurred), above a threshold. */
export function unsharpMask(img: PixelBuffer, radius: number, amount: number, thresholdLevel: number) {
  const blurred = copyOf(img);
  gaussianBlur(blurred, radius);
  const d = img.data;
  const bd = blurred.data;
  const k = amount / 100;
  for (let i = 0; i < d.length; i += 4) {
    for (let c = 0; c < 3; c++) {
      const diff = d[i + c] - bd[i + c];
      if (Math.abs(diff) >= thresholdLevel) d[i + c] = d[i + c] + diff * k;
    }
  }
}

export function addNoise(img: PixelBuffer, amount: number, monochrome: boolean, seed = 7) {
  const r = rng(seed);
  const d = img.data;
  const a = amount * 2.55;
  for (let i = 0; i < d.length; i += 4) {
    if (monochrome) {
      const n = (r() - 0.5) * 2 * a;
      d[i] += n;
      d[i + 1] += n;
      d[i + 2] += n;
    } else {
      d[i] += (r() - 0.5) * 2 * a;
      d[i + 1] += (r() - 0.5) * 2 * a;
      d[i + 2] += (r() - 0.5) * 2 * a;
    }
  }
}

export function pixelate(img: PixelBuffer, size: number) {
  const s = Math.max(1, Math.round(size));
  const { width: w, height: h, data } = img;
  for (let by = 0; by < h; by += s) {
    for (let bx = 0; bx < w; bx += s) {
      let r = 0;
      let g = 0;
      let b = 0;
      let a = 0;
      let n = 0;
      const ey = Math.min(h, by + s);
      const ex = Math.min(w, bx + s);
      for (let y = by; y < ey; y++)
        for (let x = bx; x < ex; x++) {
          const p = (y * w + x) * 4;
          const pa = data[p + 3];
          r += data[p] * pa;
          g += data[p + 1] * pa;
          b += data[p + 2] * pa;
          a += pa;
          n++;
        }
      const cr = a ? r / a : 0;
      const cg = a ? g / a : 0;
      const cb = a ? b / a : 0;
      const ca = a / n;
      for (let y = by; y < ey; y++)
        for (let x = bx; x < ex; x++) {
          const p = (y * w + x) * 4;
          data[p] = cr;
          data[p + 1] = cg;
          data[p + 2] = cb;
          data[p + 3] = ca;
        }
    }
  }
}

function convolve(img: PixelBuffer, kernel: number[], bias = 0, grey = false) {
  const { width: w, height: h, data } = img;
  const src = new Uint8ClampedArray(data);
  for (let y = 0; y < h; y++) {
    for (let x = 0; x < w; x++) {
      let r = 0;
      let g = 0;
      let b = 0;
      let k = 0;
      for (let ky = -1; ky <= 1; ky++) {
        const sy = clamp(y + ky, 0, h - 1);
        for (let kx = -1; kx <= 1; kx++) {
          const sx = clamp(x + kx, 0, w - 1);
          const p = (sy * w + sx) * 4;
          const kv = kernel[k++];
          r += src[p] * kv;
          g += src[p + 1] * kv;
          b += src[p + 2] * kv;
        }
      }
      const o = (y * w + x) * 4;
      if (grey) {
        const l = luminance(r, g, b) + bias;
        data[o] = data[o + 1] = data[o + 2] = l;
      } else {
        data[o] = r + bias;
        data[o + 1] = g + bias;
        data[o + 2] = b + bias;
      }
    }
  }
}

export function emboss(img: PixelBuffer, angle: number, strength: number) {
  const rad = (angle * Math.PI) / 180;
  const cx = Math.round(Math.cos(rad));
  const cy = Math.round(Math.sin(rad));
  const k = [0, 0, 0, 0, 0, 0, 0, 0, 0];
  k[(1 - cy) * 3 + (1 - cx)] = -strength;
  k[(1 + cy) * 3 + (1 + cx)] = strength;
  convolve(img, k, 128, true);
}

export function findEdges(img: PixelBuffer, invertResult: boolean) {
  const { width: w, height: h, data } = img;
  const src = new Uint8ClampedArray(data);
  const lum = (x: number, y: number) => {
    const p = (clamp(y, 0, h - 1) * w + clamp(x, 0, w - 1)) * 4;
    return luminance(src[p], src[p + 1], src[p + 2]);
  };
  for (let y = 0; y < h; y++) {
    for (let x = 0; x < w; x++) {
      const gx = -lum(x - 1, y - 1) - 2 * lum(x - 1, y) - lum(x - 1, y + 1) + lum(x + 1, y - 1) + 2 * lum(x + 1, y) + lum(x + 1, y + 1);
      const gy = -lum(x - 1, y - 1) - 2 * lum(x, y - 1) - lum(x + 1, y - 1) + lum(x - 1, y + 1) + 2 * lum(x, y + 1) + lum(x + 1, y + 1);
      let v = Math.min(255, Math.hypot(gx, gy));
      if (invertResult) v = 255 - v;
      const o = (y * w + x) * 4;
      data[o] = data[o + 1] = data[o + 2] = v;
    }
  }
}

/** Oil paint look using a Kuwahara filter (picks the calmest of four quadrants). */
export function oilPaint(img: PixelBuffer, radius: number) {
  const r = Math.max(1, Math.round(radius));
  const { width: w, height: h, data } = img;
  const src = new Uint8ClampedArray(data);
  // summed-area tables for r, g, b and luminance squared
  const W = w + 1;
  const sumR = new Float64Array(W * (h + 1));
  const sumG = new Float64Array(W * (h + 1));
  const sumB = new Float64Array(W * (h + 1));
  const sumL = new Float64Array(W * (h + 1));
  const sumL2 = new Float64Array(W * (h + 1));
  for (let y = 0; y < h; y++) {
    let rr = 0;
    let gg = 0;
    let bb = 0;
    let ll = 0;
    let l2 = 0;
    for (let x = 0; x < w; x++) {
      const p = (y * w + x) * 4;
      const l = luminance(src[p], src[p + 1], src[p + 2]);
      rr += src[p];
      gg += src[p + 1];
      bb += src[p + 2];
      ll += l;
      l2 += l * l;
      const o = (y + 1) * W + x + 1;
      sumR[o] = sumR[o - W] + rr;
      sumG[o] = sumG[o - W] + gg;
      sumB[o] = sumB[o - W] + bb;
      sumL[o] = sumL[o - W] + ll;
      sumL2[o] = sumL2[o - W] + l2;
    }
  }
  const area = (t: Float64Array, x0: number, y0: number, x1: number, y1: number) =>
    t[(y1 + 1) * W + x1 + 1] - t[y0 * W + x1 + 1] - t[(y1 + 1) * W + x0] + t[y0 * W + x0];
  for (let y = 0; y < h; y++) {
    for (let x = 0; x < w; x++) {
      let best = Infinity;
      let br = 0;
      let bg = 0;
      let bb = 0;
      for (let q = 0; q < 4; q++) {
        const x0 = clamp(q & 1 ? x : x - r, 0, w - 1);
        const x1 = clamp(q & 1 ? x + r : x, 0, w - 1);
        const y0 = clamp(q & 2 ? y : y - r, 0, h - 1);
        const y1 = clamp(q & 2 ? y + r : y, 0, h - 1);
        const n = (x1 - x0 + 1) * (y1 - y0 + 1);
        const mean = area(sumL, x0, y0, x1, y1) / n;
        const variance = area(sumL2, x0, y0, x1, y1) / n - mean * mean;
        if (variance < best) {
          best = variance;
          br = area(sumR, x0, y0, x1, y1) / n;
          bg = area(sumG, x0, y0, x1, y1) / n;
          bb = area(sumB, x0, y0, x1, y1) / n;
        }
      }
      const o = (y * w + x) * 4;
      data[o] = br;
      data[o + 1] = bg;
      data[o + 2] = bb;
    }
  }
}

/** Darken (or lighten with a light colour) towards the edges. */
export function vignette(img: PixelBuffer, amount: number, size: number, softness: number, color: string) {
  const { width: w, height: h, data } = img;
  const c = hexToRgb(color);
  const cx = w / 2;
  const cy = h / 2;
  const inner = clamp(size / 100, 0, 1);
  const soft = Math.max(0.01, softness / 100);
  const a = amount / 100;
  for (let y = 0; y < h; y++) {
    for (let x = 0; x < w; x++) {
      const d = Math.hypot((x - cx) / cx, (y - cy) / cy) / Math.SQRT2;
      let t = clamp((d - inner) / soft, 0, 1);
      t = t * t * (3 - 2 * t) * a;
      const o = (y * w + x) * 4;
      data[o] += (c.r - data[o]) * t;
      data[o + 1] += (c.g - data[o + 1]) * t;
      data[o + 2] += (c.b - data[o + 2]) * t;
    }
  }
}

/** Shift red and blue channels apart, radially from the centre. */
export function chromaticAberration(img: PixelBuffer, amount: number) {
  const { width: w, height: h, data } = img;
  const src = new Uint8ClampedArray(data);
  const cx = w / 2;
  const cy = h / 2;
  const k = amount / Math.max(w, h);
  const sample = (x: number, y: number, c: number) => {
    const sx = clamp(Math.round(x), 0, w - 1);
    const sy = clamp(Math.round(y), 0, h - 1);
    return src[(sy * w + sx) * 4 + c];
  };
  for (let y = 0; y < h; y++) {
    for (let x = 0; x < w; x++) {
      const dx = (x - cx) * k;
      const dy = (y - cy) * k;
      const o = (y * w + x) * 4;
      data[o] = sample(x - dx, y - dy, 0);
      data[o + 2] = sample(x + dx, y + dy, 2);
    }
  }
}

/** Newspaper / pop-art dots on a rotated grid. Output is dark dots on the background colour. */
export function halftone(img: PixelBuffer, cell: number, angle: number, dotColor: string, paperColor: string) {
  const { width: w, height: h, data } = img;
  const src = new Uint8ClampedArray(data);
  const s = Math.max(2, cell);
  const rad = (angle * Math.PI) / 180;
  const cos = Math.cos(rad);
  const sin = Math.sin(rad);
  const ink = hexToRgb(dotColor);
  const paper = hexToRgb(paperColor);
  const lumAt = (x: number, y: number) => {
    const sx = clamp(Math.round(x), 0, w - 1);
    const sy = clamp(Math.round(y), 0, h - 1);
    const p = (sy * w + sx) * 4;
    return luminance(src[p], src[p + 1], src[p + 2]) / 255;
  };
  for (let y = 0; y < h; y++) {
    for (let x = 0; x < w; x++) {
      // rotate into grid space
      const u = x * cos + y * sin;
      const v = -x * sin + y * cos;
      const cu = (Math.floor(u / s) + 0.5) * s;
      const cv = (Math.floor(v / s) + 0.5) * s;
      // centre back in image space
      const px = cu * cos - cv * sin;
      const py = cu * sin + cv * cos;
      const darkness = 1 - lumAt(px, py);
      const radius = Math.sqrt(darkness) * s * 0.7071;
      const dist = Math.hypot(u - cu, v - cv);
      const t = clamp(radius - dist + 0.5, 0, 1);
      const o = (y * w + x) * 4;
      data[o] = paper.r + (ink.r - paper.r) * t;
      data[o + 1] = paper.g + (ink.g - paper.g) * t;
      data[o + 2] = paper.b + (ink.b - paper.b) * t;
    }
  }
}

/** Value noise with octaves, tiling-free, 0..1. */
function makeNoise(seed: number) {
  const r = rng(seed);
  const perm = new Uint8Array(512);
  const vals = new Float32Array(256);
  for (let i = 0; i < 256; i++) {
    perm[i] = i;
    vals[i] = r();
  }
  for (let i = 255; i > 0; i--) {
    const j = Math.floor(r() * (i + 1));
    [perm[i], perm[j]] = [perm[j], perm[i]];
  }
  for (let i = 0; i < 256; i++) perm[i + 256] = perm[i];
  const lattice = (x: number, y: number) => vals[perm[(perm[x & 255] + y) & 511]];
  const smooth = (t: number) => t * t * (3 - 2 * t);
  return (x: number, y: number) => {
    const x0 = Math.floor(x);
    const y0 = Math.floor(y);
    const fx = smooth(x - x0);
    const fy = smooth(y - y0);
    const a = lattice(x0, y0);
    const b = lattice(x0 + 1, y0);
    const c = lattice(x0, y0 + 1);
    const d = lattice(x0 + 1, y0 + 1);
    return a + (b - a) * fx + (c - a) * fy + (a - b - c + d) * fx * fy;
  };
}

export function fractalNoise(seed: number, scale: number, octaves: number) {
  const n = makeNoise(seed);
  return (x: number, y: number) => {
    let amp = 1;
    let freq = 1 / Math.max(1, scale);
    let sum = 0;
    let norm = 0;
    for (let o = 0; o < octaves; o++) {
      sum += n(x * freq + o * 31.7, y * freq + o * 17.3) * amp;
      norm += amp;
      amp *= 0.5;
      freq *= 2;
    }
    return sum / norm;
  };
}

/** Fill with soft clouds between two colours. */
export function renderClouds(img: PixelBuffer, colorA: string, colorB: string, scale: number, detail: number, seed: number) {
  const { width: w, height: h, data } = img;
  const a = hexToRgb(colorA);
  const b = hexToRgb(colorB);
  const noise = fractalNoise(seed, scale, Math.round(detail));
  for (let y = 0; y < h; y++) {
    for (let x = 0; x < w; x++) {
      const t = clamp((noise(x, y) - 0.5) * 1.6 + 0.5, 0, 1);
      const o = (y * w + x) * 4;
      data[o] = a.r + (b.r - a.r) * t;
      data[o + 1] = a.g + (b.g - a.g) * t;
      data[o + 2] = a.b + (b.b - a.b) * t;
      data[o + 3] = 255;
    }
  }
}

/** Aged paper: warm base, mottled stains, darker burnt edges. */
export function renderParchment(img: PixelBuffer, base: string, stain: string, edge: number, seed: number) {
  const { width: w, height: h, data } = img;
  const p = hexToRgb(base);
  const s = hexToRgb(stain);
  const big = fractalNoise(seed, Math.max(w, h) / 4, 5);
  const fine = fractalNoise(seed + 9, 6, 3);
  const grain = rng(seed + 3);
  const e = edge / 100;
  for (let y = 0; y < h; y++) {
    for (let x = 0; x < w; x++) {
      const nx = (x / w) * 2 - 1;
      const ny = (y / h) * 2 - 1;
      const edgeD = Math.max(Math.abs(nx), Math.abs(ny));
      const wobble = (big(x * 3, y * 3) - 0.5) * 0.25;
      let burn = clamp((edgeD + wobble - (1 - e * 0.35)) / (e * 0.35 + 0.001), 0, 1);
      burn = burn * burn;
      const mottled = clamp((big(x, y) - 0.45) * 2, 0, 1) * 0.55 + (fine(x, y) - 0.5) * 0.12;
      const t = clamp(mottled + burn * 0.9, 0, 1);
      const g = (grain() - 0.5) * 10;
      const o = (y * w + x) * 4;
      data[o] = p.r + (s.r - p.r) * t + g;
      data[o + 1] = p.g + (s.g - p.g) * t + g;
      data[o + 2] = p.b + (s.b - p.b) * t + g;
      data[o + 3] = 255;
    }
  }
}

/** Soft glow: blurred copy of bright areas screened back on top. */
export function glow(img: PixelBuffer, radius: number, strength: number, thresholdLevel: number) {
  const bright = copyOf(img);
  const bd = bright.data;
  for (let i = 0; i < bd.length; i += 4) {
    const l = luminance(bd[i], bd[i + 1], bd[i + 2]);
    if (l < thresholdLevel) {
      bd[i] = bd[i + 1] = bd[i + 2] = 0;
    }
  }
  gaussianBlur(bright, radius);
  const d = img.data;
  const k = strength / 100;
  for (let i = 0; i < d.length; i += 4) {
    for (let c = 0; c < 3; c++) {
      const a = d[i + c] / 255;
      const b = (bd[i + c] / 255) * k;
      d[i + c] = (1 - (1 - a) * (1 - b)) * 255;
    }
  }
}
