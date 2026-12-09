import type { PixelBuffer, Point } from '../core/types';

/** Every whole pixel on the line from (x0,y0) to (x1,y1), ends included. */
export function bresenham(x0: number, y0: number, x1: number, y1: number): Point[] {
  const pts: Point[] = [];
  let x = x0;
  let y = y0;
  const dx = Math.abs(x1 - x0);
  const dy = -Math.abs(y1 - y0);
  const sx = x0 < x1 ? 1 : -1;
  const sy = y0 < y1 ? 1 : -1;
  let err = dx + dy;
  for (;;) {
    pts.push({ x, y });
    if (x === x1 && y === y1) break;
    const e2 = 2 * err;
    if (e2 >= dy) {
      err += dy;
      x += sx;
    }
    if (e2 <= dx) {
      err += dx;
      y += sy;
    }
  }
  return pts;
}

/**
 * Pixel-perfect stroke filter (as in Aseprite): when three pixels in a row make an "L" corner, the
 * middle one is dropped so freehand lines stay one pixel thin.
 */
export class PixelPerfect {
  pts: Point[] = [];
  /** Add a pixel. Returns a pixel that should be removed again, if any. */
  add(p: Point): Point | null {
    const last = this.pts[this.pts.length - 1];
    if (last && last.x === p.x && last.y === p.y) return null;
    this.pts.push(p);
    const n = this.pts.length;
    if (n < 3) return null;
    const a = this.pts[n - 3];
    const b = this.pts[n - 2];
    const c = this.pts[n - 1];
    const corner = (a.x === b.x || a.y === b.y) && (c.x === b.x || c.y === b.y) && a.x !== c.x && a.y !== c.y;
    if (!corner) return null;
    this.pts.splice(n - 2, 1);
    return b;
  }
}

/** Pixel offsets for a pencil tip of `size` pixels, square or round, centred on (0,0). */
export function tipOffsets(size: number, round: boolean): Point[] {
  const n = Math.max(1, Math.round(size));
  const out: Point[] = [];
  const o = Math.floor(n / 2);
  const r = n / 2;
  for (let y = 0; y < n; y++)
    for (let x = 0; x < n; x++) {
      if (round && n > 2) {
        const cx = x + 0.5 - r;
        const cy = y + 0.5 - r;
        if (cx * cx + cy * cy > r * r) continue;
      }
      out.push({ x: x - o, y: y - o });
    }
  return out;
}

export type DitherPattern = 'solid' | 'checker' | 'quarter' | 'three-quarter' | 'lines-h' | 'lines-v';

/** Whether a pixel is painted under a dither pattern. Patterns line up with the document. */
export function ditherOn(x: number, y: number, p: DitherPattern): boolean {
  switch (p) {
    case 'checker':
      return ((x + y) & 1) === 0;
    case 'quarter':
      return (x & 1) === 0 && (y & 1) === 0;
    case 'three-quarter':
      return !((x & 1) === 1 && (y & 1) === 1);
    case 'lines-h':
      return (y & 1) === 0;
    case 'lines-v':
      return (x & 1) === 0;
    default:
      return true;
  }
}

/** Scale2x (EPX): doubles pixel art while keeping edges crisp instead of blocky. */
export function scale2x(src: PixelBuffer): PixelBuffer {
  const { width: w, height: h } = src;
  const s = new Uint32Array(src.data.buffer, src.data.byteOffset, w * h);
  const out = new Uint8ClampedArray(w * h * 16);
  const d = new Uint32Array(out.buffer);
  const W = w * 2;
  for (let y = 0; y < h; y++) {
    for (let x = 0; x < w; x++) {
      const E = s[y * w + x];
      const B = s[(y > 0 ? y - 1 : y) * w + x];
      const H = s[(y < h - 1 ? y + 1 : y) * w + x];
      const D = s[y * w + (x > 0 ? x - 1 : x)];
      const F = s[y * w + (x < w - 1 ? x + 1 : x)];
      let e0 = E, e1 = E, e2 = E, e3 = E;
      if (B !== H && D !== F) {
        if (D === B) e0 = D;
        if (B === F) e1 = F;
        if (D === H) e2 = D;
        if (H === F) e3 = F;
      }
      const o = y * 2 * W + x * 2;
      d[o] = e0;
      d[o + 1] = e1;
      d[o + W] = e2;
      d[o + W + 1] = e3;
    }
  }
  return { data: out, width: W, height: h * 2 };
}

/**
 * Add a one-pixel outline in `rgba` around the opaque pixels. `diagonal` also fills corner
 * neighbours, which gives a thicker, rounder outline.
 */
export function outlinePixels(src: PixelBuffer, rgba: [number, number, number, number], diagonal: boolean): PixelBuffer {
  const { width: w, height: h, data } = src;
  const out = new Uint8ClampedArray(data);
  const solid = (x: number, y: number) => x >= 0 && y >= 0 && x < w && y < h && data[(y * w + x) * 4 + 3] >= 128;
  for (let y = 0; y < h; y++)
    for (let x = 0; x < w; x++) {
      if (solid(x, y)) continue;
      let near = solid(x - 1, y) || solid(x + 1, y) || solid(x, y - 1) || solid(x, y + 1);
      if (!near && diagonal) near = solid(x - 1, y - 1) || solid(x + 1, y - 1) || solid(x - 1, y + 1) || solid(x + 1, y + 1);
      if (!near) continue;
      const i = (y * w + x) * 4;
      out[i] = rgba[0];
      out[i + 1] = rgba[1];
      out[i + 2] = rgba[2];
      out[i + 3] = rgba[3];
    }
  return { data: out, width: w, height: h };
}

/** Distinct opaque colours in an image, most used first, up to `max`. */
export function uniqueColors(src: PixelBuffer, max = 256): string[] {
  const counts = new Map<number, number>();
  const d = src.data;
  for (let i = 0; i < d.length; i += 4) {
    if (d[i + 3] < 128) continue;
    const key = (d[i] << 16) | (d[i + 1] << 8) | d[i + 2];
    counts.set(key, (counts.get(key) ?? 0) + 1);
  }
  return [...counts.entries()]
    .sort((a, b) => b[1] - a[1])
    .slice(0, max)
    .map(([k]) => '#' + k.toString(16).padStart(6, '0'));
}

export const PALETTES: { name: string; colors: string[] }[] = [
  {
    name: 'PICO-8',
    colors: ['#000000', '#1d2b53', '#7e2553', '#008751', '#ab5236', '#5f574f', '#c2c3c7', '#fff1e8', '#ff004d', '#ffa300', '#ffec27', '#00e436', '#29adff', '#83769c', '#ff77a8', '#ffccaa'],
  },
  {
    name: 'DawnBringer 16',
    colors: ['#140c1c', '#442434', '#30346d', '#4e4a4e', '#854c30', '#346524', '#d04648', '#757161', '#597dce', '#d27d2c', '#8595a1', '#6daa2c', '#d2aa99', '#6dc2ca', '#dad45e', '#deeed6'],
  },
  { name: 'Game Boy', colors: ['#0f380f', '#306230', '#8bac0f', '#9bbc0f'] },
  {
    name: 'Dungeon (warm ramps)',
    colors: ['#1a1220', '#3b2a3a', '#5e3b3b', '#8a5a3c', '#b98552', '#e2c08a', '#f4ead0', '#2a3a2e', '#3f5e3a', '#6b8a4a', '#a3b86c', '#22304a', '#35547a', '#5a86a8', '#9cc4d8', '#7a1f2a', '#b8323a', '#e8624a'],
  },
  { name: 'Greyscale 8', colors: ['#000000', '#242424', '#494949', '#6d6d6d', '#929292', '#b6b6b6', '#dbdbdb', '#ffffff'] },
];
