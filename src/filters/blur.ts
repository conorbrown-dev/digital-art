import type { PixelBuffer } from '../core/types';

/** Box sizes that approximate a gaussian of the given sigma with n box passes. */
export function boxesForGauss(sigma: number, n = 3): number[] {
  const wIdeal = Math.sqrt((12 * sigma * sigma) / n + 1);
  let wl = Math.floor(wIdeal);
  if (wl % 2 === 0) wl--;
  const wu = wl + 2;
  const mIdeal = (12 * sigma * sigma - n * wl * wl - 4 * n * wl - 3 * n) / (-4 * wl - 4);
  const m = Math.round(mIdeal);
  const sizes: number[] = [];
  for (let i = 0; i < n; i++) sizes.push(i < m ? wl : wu);
  return sizes;
}

/** One horizontal + vertical box pass over a single-channel float buffer. */
function boxBlurChannel(src: Float32Array, tmp: Float32Array, w: number, h: number, r: number) {
  if (r < 1) return;
  const iarr = 1 / (r + r + 1);
  // horizontal: src -> tmp
  for (let y = 0; y < h; y++) {
    const row = y * w;
    const first = src[row];
    const last = src[row + w - 1];
    let val = (r + 1) * first;
    for (let j = 0; j < r; j++) val += src[row + Math.min(j, w - 1)];
    for (let x = 0; x < w; x++) {
      val += src[row + Math.min(x + r, w - 1)] - (x - r - 1 >= 0 ? src[row + x - r - 1] : first);
      tmp[row + x] = val * iarr;
    }
    void last;
  }
  // vertical: tmp -> src
  for (let x = 0; x < w; x++) {
    const first = tmp[x];
    let val = (r + 1) * first;
    for (let j = 0; j < r; j++) val += tmp[Math.min(j, h - 1) * w + x];
    for (let y = 0; y < h; y++) {
      val += tmp[Math.min(y + r, h - 1) * w + x] - (y - r - 1 >= 0 ? tmp[(y - r - 1) * w + x] : first);
      src[y * w + x] = val * iarr;
    }
  }
}

/**
 * Gaussian-like blur in place. Works on premultiplied colour so transparent edges don't turn dark.
 */
export function gaussianBlur(img: PixelBuffer, radius: number) {
  if (radius <= 0) return;
  const { width: w, height: h, data } = img;
  const n = w * h;
  const ch = [new Float32Array(n), new Float32Array(n), new Float32Array(n), new Float32Array(n)];
  for (let i = 0, p = 0; i < n; i++, p += 4) {
    const a = data[p + 3] / 255;
    ch[0][i] = data[p] * a;
    ch[1][i] = data[p + 1] * a;
    ch[2][i] = data[p + 2] * a;
    ch[3][i] = data[p + 3];
  }
  const tmp = new Float32Array(n);
  const boxes = boxesForGauss(radius / 2, 3);
  for (const b of boxes) {
    const r = (b - 1) / 2;
    for (const c of ch) boxBlurChannel(c, tmp, w, h, r);
  }
  for (let i = 0, p = 0; i < n; i++, p += 4) {
    const a = ch[3][i];
    data[p + 3] = a;
    if (a > 0.5) {
      const inv = 255 / a;
      data[p] = ch[0][i] * inv;
      data[p + 1] = ch[1][i] * inv;
      data[p + 2] = ch[2][i] * inv;
    }
  }
}

/** Blur only the alpha channel (used to feather selections). */
export function boxBlurAlpha(img: PixelBuffer, radius: number) {
  const { width: w, height: h, data } = img;
  const n = w * h;
  const a = new Float32Array(n);
  for (let i = 0; i < n; i++) a[i] = data[i * 4 + 3];
  const tmp = new Float32Array(n);
  for (const b of boxesForGauss(radius / 2, 3)) boxBlurChannel(a, tmp, w, h, (b - 1) / 2);
  for (let i = 0; i < n; i++) data[i * 4 + 3] = a[i];
}
