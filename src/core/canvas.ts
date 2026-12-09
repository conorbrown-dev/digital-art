import type { Rect } from './types';

export function createCanvas(w: number, h: number): HTMLCanvasElement {
  const c = document.createElement('canvas');
  c.width = Math.max(1, Math.round(w));
  c.height = Math.max(1, Math.round(h));
  return c;
}

export function ctx2d(c: HTMLCanvasElement): CanvasRenderingContext2D {
  const ctx = c.getContext('2d', { willReadFrequently: false });
  if (!ctx) throw new Error('Canvas 2D is not available in this browser');
  return ctx;
}

export function cloneCanvas(src: HTMLCanvasElement): HTMLCanvasElement {
  const c = createCanvas(src.width, src.height);
  ctx2d(c).drawImage(src, 0, 0);
  return c;
}

export function clearCanvas(c: HTMLCanvasElement) {
  const ctx = ctx2d(c);
  ctx.setTransform(1, 0, 0, 1, 0, 0);
  ctx.globalAlpha = 1;
  ctx.globalCompositeOperation = 'source-over';
  ctx.clearRect(0, 0, c.width, c.height);
}

/** Copy `src` into `dst` (same size), replacing everything. */
export function copyInto(dst: HTMLCanvasElement, src: HTMLCanvasElement) {
  const ctx = ctx2d(dst);
  ctx.save();
  ctx.setTransform(1, 0, 0, 1, 0, 0);
  ctx.globalAlpha = 1;
  ctx.globalCompositeOperation = 'copy';
  ctx.drawImage(src, 0, 0);
  ctx.restore();
}

export function intersectRect(a: Rect, b: Rect): Rect | null {
  const x = Math.max(a.x, b.x);
  const y = Math.max(a.y, b.y);
  const r = Math.min(a.x + a.w, b.x + b.w);
  const btm = Math.min(a.y + a.h, b.y + b.h);
  if (r <= x || btm <= y) return null;
  return { x, y, w: r - x, h: btm - y };
}

export function unionRect(a: Rect | null, b: Rect | null): Rect | null {
  if (!a) return b;
  if (!b) return a;
  const x = Math.min(a.x, b.x);
  const y = Math.min(a.y, b.y);
  return { x, y, w: Math.max(a.x + a.w, b.x + b.w) - x, h: Math.max(a.y + a.h, b.y + b.h) - y };
}

/** Round a rect outwards to whole pixels and clamp it to the canvas. */
export function clampRect(r: Rect, w: number, h: number): Rect | null {
  const x0 = Math.max(0, Math.floor(r.x));
  const y0 = Math.max(0, Math.floor(r.y));
  const x1 = Math.min(w, Math.ceil(r.x + r.w));
  const y1 = Math.min(h, Math.ceil(r.y + r.h));
  if (x1 <= x0 || y1 <= y0) return null;
  return { x: x0, y: y0, w: x1 - x0, h: y1 - y0 };
}

export function getPixels(c: HTMLCanvasElement, r?: Rect): ImageData {
  const ctx = c.getContext('2d', { willReadFrequently: true })!;
  const rect = r ?? { x: 0, y: 0, w: c.width, h: c.height };
  return ctx.getImageData(rect.x, rect.y, rect.w, rect.h);
}

export function putPixels(c: HTMLCanvasElement, img: ImageData, x = 0, y = 0) {
  ctx2d(c).putImageData(img, x, y);
}

let scratch: HTMLCanvasElement | null = null;
/** A reusable scratch canvas, resized as needed. Do not hold on to it across calls. */
export function scratchCanvas(w: number, h: number): HTMLCanvasElement {
  if (!scratch) scratch = createCanvas(w, h);
  if (scratch.width !== w || scratch.height !== h) {
    scratch.width = w;
    scratch.height = h;
  } else clearCanvas(scratch);
  return scratch;
}

export function canvasToBlob(c: HTMLCanvasElement, type = 'image/png', quality?: number): Promise<Blob> {
  return new Promise((resolve, reject) =>
    c.toBlob((b) => (b ? resolve(b) : reject(new Error('Could not encode image'))), type, quality),
  );
}

export function loadImage(src: string): Promise<HTMLImageElement> {
  return new Promise((resolve, reject) => {
    const img = new Image();
    img.onload = () => resolve(img);
    img.onerror = () => reject(new Error('Could not load image'));
    img.src = src;
  });
}

export async function blobToImage(blob: Blob): Promise<HTMLImageElement> {
  const url = URL.createObjectURL(blob);
  try {
    return await loadImage(url);
  } finally {
    setTimeout(() => URL.revokeObjectURL(url), 1000);
  }
}

let idCounter = 0;
export function uid(prefix = 'id'): string {
  idCounter += 1;
  return `${prefix}_${Date.now().toString(36)}_${idCounter.toString(36)}`;
}

/** Named, reusable document-sized canvases for compositing. `get` hands back a cleared canvas. */
export class CanvasPool {
  private items = new Map<string, HTMLCanvasElement>();
  get(key: string, w: number, h: number) {
    let c = this.items.get(key);
    if (!c) {
      c = createCanvas(w, h);
      this.items.set(key, c);
    } else if (c.width !== w || c.height !== h) {
      c.width = w;
      c.height = h;
    } else clearCanvas(c);
    return c;
  }
  /** Drop canvases whose key starts with `prefix` and isn't in `keep`, to free memory. */
  prune(prefix: string, keep: Set<string>) {
    for (const k of [...this.items.keys()]) if (k.startsWith(prefix) && !keep.has(k)) this.items.delete(k);
  }
}
