import type { PixelBuffer } from './types';

export interface FillOptions {
  tolerance: number; // 0..255
  contiguous: boolean;
}

function similar(d: Uint8ClampedArray, i: number, r: number, g: number, b: number, a: number, tol: number) {
  const da = Math.abs(d[i + 3] - a);
  // Fully transparent pixels match each other regardless of their hidden colour.
  if (a === 0 && d[i + 3] === 0) return true;
  return (
    Math.abs(d[i] - r) <= tol && Math.abs(d[i + 1] - g) <= tol && Math.abs(d[i + 2] - b) <= tol && da <= tol
  );
}

/**
 * Pixels similar to the one at (x, y). Returns a mask of 0/255 values, one per pixel.
 */
export function floodMask(img: PixelBuffer, x: number, y: number, opts: FillOptions): Uint8Array {
  const { width: w, height: h, data: d } = img;
  const mask = new Uint8Array(w * h);
  x = Math.floor(x);
  y = Math.floor(y);
  if (x < 0 || y < 0 || x >= w || y >= h) return mask;
  const si = (y * w + x) * 4;
  const r = d[si];
  const g = d[si + 1];
  const b = d[si + 2];
  const a = d[si + 3];
  const tol = opts.tolerance;
  if (!opts.contiguous) {
    for (let i = 0, p = 0; i < w * h; i++, p += 4) if (similar(d, p, r, g, b, a, tol)) mask[i] = 255;
    return mask;
  }
  // Scanline fill.
  const stack: number[] = [x, y];
  while (stack.length) {
    const sy = stack.pop()!;
    let sx = stack.pop()!;
    let idx = sy * w + sx;
    while (sx >= 0 && !mask[idx] && similar(d, idx * 4, r, g, b, a, tol)) {
      sx--;
      idx--;
    }
    sx++;
    idx++;
    let spanUp = false;
    let spanDown = false;
    while (sx < w && !mask[idx] && similar(d, idx * 4, r, g, b, a, tol)) {
      mask[idx] = 255;
      if (sy > 0) {
        const up = idx - w;
        const ok = !mask[up] && similar(d, up * 4, r, g, b, a, tol);
        if (!spanUp && ok) {
          stack.push(sx, sy - 1);
          spanUp = true;
        } else if (spanUp && !ok) spanUp = false;
      }
      if (sy < h - 1) {
        const dn = idx + w;
        const ok = !mask[dn] && similar(d, dn * 4, r, g, b, a, tol);
        if (!spanDown && ok) {
          stack.push(sx, sy + 1);
          spanDown = true;
        } else if (spanDown && !ok) spanDown = false;
      }
      sx++;
      idx++;
    }
  }
  return mask;
}

/** Grow a 0/255 mask by n pixels (square neighbourhood), used to tuck fills under line art. */
export function dilate(mask: Uint8Array, w: number, h: number, n: number): Uint8Array {
  let src = mask;
  for (let k = 0; k < n; k++) {
    const out = new Uint8Array(src);
    for (let y = 0; y < h; y++) {
      for (let x = 0; x < w; x++) {
        const i = y * w + x;
        if (src[i]) continue;
        if (
          (x > 0 && src[i - 1]) ||
          (x < w - 1 && src[i + 1]) ||
          (y > 0 && src[i - w]) ||
          (y < h - 1 && src[i + w])
        )
          out[i] = 255;
      }
    }
    src = out;
  }
  return src;
}
