import { clamp, hexToRgb, hslToRgb, luminance, rgbToHsl } from '../core/color';
import type { PixelBuffer } from '../core/types';

function mapLut(img: PixelBuffer, r: Uint8Array, g = r, b = r) {
  const d = img.data;
  for (let i = 0; i < d.length; i += 4) {
    d[i] = r[d[i]];
    d[i + 1] = g[d[i + 1]];
    d[i + 2] = b[d[i + 2]];
  }
}

function lut(fn: (v: number) => number) {
  const t = new Uint8Array(256);
  for (let i = 0; i < 256; i++) t[i] = clamp(Math.round(fn(i)), 0, 255);
  return t;
}

/** brightness and contrast are -100..100. */
export function brightnessContrast(img: PixelBuffer, brightness: number, contrast: number) {
  const b = brightness * 1.5;
  const c = contrast / 100;
  const k = c >= 0 ? 1 / (1 - c * 0.99) : 1 + c;
  mapLut(img, lut((v) => (v - 128) * k + 128 + b));
}

/** hue -180..180, saturation and lightness -100..100. */
export function hueSaturation(img: PixelBuffer, hue: number, saturation: number, lightness: number, colorize: boolean) {
  const d = img.data;
  const hs = hue / 360;
  const s = saturation / 100;
  const l = lightness / 100;
  for (let i = 0; i < d.length; i += 4) {
    if (d[i + 3] === 0) continue;
    let [h, ss, ll] = rgbToHsl(d[i], d[i + 1], d[i + 2]);
    if (colorize) {
      h = ((hue + 360) % 360) / 360;
      ss = clamp(0.25 + s * 0.75, 0, 1);
    } else {
      h = (h + hs + 1) % 1;
      ss = s >= 0 ? ss + (1 - ss) * s * ss : ss * (1 + s);
      ss = clamp(ss, 0, 1);
    }
    ll = l >= 0 ? ll + (1 - ll) * l : ll * (1 + l);
    const [r, g, b] = hslToRgb(h, ss, clamp(ll, 0, 1));
    d[i] = r;
    d[i + 1] = g;
    d[i + 2] = b;
  }
}

export function levels(img: PixelBuffer, inBlack: number, inWhite: number, gamma: number, outBlack: number, outWhite: number) {
  const range = Math.max(1, inWhite - inBlack);
  mapLut(
    img,
    lut((v) => {
      const t = clamp((v - inBlack) / range, 0, 1);
      return outBlack + Math.pow(t, 1 / Math.max(0.01, gamma)) * (outWhite - outBlack);
    }),
  );
}

/** Monotone cubic interpolation through control points (x, y in 0..255). */
export function curveLut(points: [number, number][]): Uint8Array {
  const pts = [...points].sort((a, b) => a[0] - b[0]);
  if (pts.length < 2) return lut((v) => v);
  const n = pts.length;
  const xs = pts.map((p) => p[0]);
  const ys = pts.map((p) => p[1]);
  const dx: number[] = [];
  const m: number[] = [];
  for (let i = 0; i < n - 1; i++) {
    dx.push(Math.max(1e-6, xs[i + 1] - xs[i]));
    m.push((ys[i + 1] - ys[i]) / dx[i]);
  }
  const t: number[] = [m[0]];
  for (let i = 1; i < n - 1; i++) t.push(m[i - 1] * m[i] <= 0 ? 0 : (m[i - 1] + m[i]) / 2);
  t.push(m[n - 2]);
  for (let i = 0; i < n - 1; i++) {
    if (m[i] === 0) {
      t[i] = 0;
      t[i + 1] = 0;
      continue;
    }
    const a = t[i] / m[i];
    const b = t[i + 1] / m[i];
    const h = a * a + b * b;
    if (h > 9) {
      const k = 3 / Math.sqrt(h);
      t[i] = k * a * m[i];
      t[i + 1] = k * b * m[i];
    }
  }
  return lut((v) => {
    if (v <= xs[0]) return ys[0];
    if (v >= xs[n - 1]) return ys[n - 1];
    let i = 0;
    while (i < n - 2 && v > xs[i + 1]) i++;
    const h = dx[i];
    const s = (v - xs[i]) / h;
    const s2 = s * s;
    const s3 = s2 * s;
    return (
      (2 * s3 - 3 * s2 + 1) * ys[i] + (s3 - 2 * s2 + s) * h * t[i] + (-2 * s3 + 3 * s2) * ys[i + 1] + (s3 - s2) * h * t[i + 1]
    );
  });
}

export interface CurvesValue {
  rgb: [number, number][];
  r: [number, number][];
  g: [number, number][];
  b: [number, number][];
}

export const IDENTITY_CURVE: [number, number][] = [
  [0, 0],
  [255, 255],
];

export function curves(img: PixelBuffer, c: CurvesValue) {
  const master = curveLut(c.rgb);
  const r = curveLut(c.r);
  const g = curveLut(c.g);
  const b = curveLut(c.b);
  const rr = lut((v) => r[master[v]]);
  const gg = lut((v) => g[master[v]]);
  const bb = lut((v) => b[master[v]]);
  mapLut(img, rr, gg, bb);
}

/**
 * Colour balance. Each tonal range takes [cyan-red, magenta-green, yellow-blue] in -100..100.
 */
export function colorBalance(img: PixelBuffer, shadows: number[], midtones: number[], highlights: number[], preserveLuminosity: boolean) {
  const d = img.data;
  for (let i = 0; i < d.length; i += 4) {
    const r = d[i];
    const g = d[i + 1];
    const b = d[i + 2];
    const l = luminance(r, g, b) / 255;
    const ws = clamp(1 - l * 3, 0, 1);
    const wh = clamp(l * 3 - 2, 0, 1);
    const wm = 1 - ws - wh;
    const shift = (k: number) => (shadows[k] * ws + midtones[k] * wm + highlights[k] * wh) * 1.2;
    let nr = r + shift(0);
    let ng = g + shift(1);
    let nb = b + shift(2);
    if (preserveLuminosity) {
      const nl = luminance(nr, ng, nb);
      const diff = l * 255 - nl;
      nr += diff;
      ng += diff;
      nb += diff;
    }
    d[i] = nr;
    d[i + 1] = ng;
    d[i + 2] = nb;
  }
}

/** Warm/cool and green/magenta shifts, -100..100. */
export function temperature(img: PixelBuffer, temp: number, tint: number) {
  const d = img.data;
  const t = temp * 0.6;
  const g = tint * 0.5;
  for (let i = 0; i < d.length; i += 4) {
    d[i] = d[i] + t;
    d[i + 1] = d[i + 1] - g;
    d[i + 2] = d[i + 2] - t;
  }
}

export function vibrance(img: PixelBuffer, amount: number) {
  const d = img.data;
  const a = amount / 100;
  for (let i = 0; i < d.length; i += 4) {
    const r = d[i];
    const g = d[i + 1];
    const b = d[i + 2];
    const max = Math.max(r, g, b);
    const avg = (r + g + b) / 3;
    const sat = (max - avg) / 255;
    const k = a * (1 - sat * 2) * 1.5;
    d[i] = r + (r - avg) * k;
    d[i + 1] = g + (g - avg) * k;
    d[i + 2] = b + (b - avg) * k;
  }
}

export function invert(img: PixelBuffer) {
  mapLut(img, lut((v) => 255 - v));
}

export function desaturate(img: PixelBuffer) {
  const d = img.data;
  for (let i = 0; i < d.length; i += 4) {
    const l = luminance(d[i], d[i + 1], d[i + 2]);
    d[i] = d[i + 1] = d[i + 2] = l;
  }
}

export function sepia(img: PixelBuffer, amount: number) {
  const d = img.data;
  const a = amount / 100;
  for (let i = 0; i < d.length; i += 4) {
    const r = d[i];
    const g = d[i + 1];
    const b = d[i + 2];
    const sr = r * 0.393 + g * 0.769 + b * 0.189;
    const sg = r * 0.349 + g * 0.686 + b * 0.168;
    const sb = r * 0.272 + g * 0.534 + b * 0.131;
    d[i] = r + (sr - r) * a;
    d[i + 1] = g + (sg - g) * a;
    d[i + 2] = b + (sb - b) * a;
  }
}

export function posterize(img: PixelBuffer, levelsCount: number) {
  const n = Math.max(2, Math.round(levelsCount));
  const step = 255 / (n - 1);
  mapLut(img, lut((v) => Math.round(v / step) * step));
}

export function threshold(img: PixelBuffer, level: number) {
  const d = img.data;
  for (let i = 0; i < d.length; i += 4) {
    const v = luminance(d[i], d[i + 1], d[i + 2]) >= level ? 255 : 0;
    d[i] = d[i + 1] = d[i + 2] = v;
  }
}

/** Stretch each channel so the darkest 0.5% becomes black and the brightest becomes white. */
export function autoContrast(img: PixelBuffer) {
  const d = img.data;
  const hist = [new Uint32Array(256), new Uint32Array(256), new Uint32Array(256)];
  let count = 0;
  for (let i = 0; i < d.length; i += 4) {
    if (d[i + 3] < 8) continue;
    hist[0][d[i]]++;
    hist[1][d[i + 1]]++;
    hist[2][d[i + 2]]++;
    count++;
  }
  if (!count) return;
  const clip = count * 0.005;
  const luts = hist.map((h) => {
    let lo = 0;
    let acc = 0;
    while (lo < 255 && acc + h[lo] <= clip) acc += h[lo++];
    let hi = 255;
    acc = 0;
    while (hi > 0 && acc + h[hi] <= clip) acc += h[hi--];
    const span = Math.max(1, hi - lo);
    return lut((v) => ((v - lo) / span) * 255);
  });
  mapLut(img, luts[0], luts[1], luts[2]);
}

/** Map brightness onto a gradient of colours (dark to light). Two colours make a duotone. */
export function gradientMap(img: PixelBuffer, colors: string[]) {
  const stops = colors.map(hexToRgb);
  const table = new Uint8Array(256 * 3);
  for (let v = 0; v < 256; v++) {
    const t = (v / 255) * (stops.length - 1);
    const i = Math.min(stops.length - 2, Math.floor(t));
    const f = t - i;
    const a = stops[i];
    const b = stops[i + 1];
    table[v * 3] = a.r + (b.r - a.r) * f;
    table[v * 3 + 1] = a.g + (b.g - a.g) * f;
    table[v * 3 + 2] = a.b + (b.b - a.b) * f;
  }
  const d = img.data;
  for (let i = 0; i < d.length; i += 4) {
    const l = Math.round(luminance(d[i], d[i + 1], d[i + 2]));
    d[i] = table[l * 3];
    d[i + 1] = table[l * 3 + 1];
    d[i + 2] = table[l * 3 + 2];
  }
}
