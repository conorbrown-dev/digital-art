import { createCanvas, ctx2d, getPixels } from './canvas';
import { maskBounds, maskOutline } from './outline';
import type { Point, Rect } from './types';
import { boxBlurAlpha } from '../filters/blur';

export type SelectMode = 'replace' | 'add' | 'subtract' | 'intersect';

/**
 * An immutable pixel selection. The mask is a document-sized canvas whose alpha channel is the
 * selection strength (255 = fully selected). Create a new Selection for every change so history
 * can hold references safely.
 */
export class Selection {
  readonly mask: HTMLCanvasElement;
  readonly bounds: Rect;
  readonly outline: Path2D;

  private constructor(mask: HTMLCanvasElement, bounds: Rect, outline: Path2D) {
    this.mask = mask;
    this.bounds = bounds;
    this.outline = outline;
  }

  /** Build from a mask canvas. Returns null when nothing is selected. */
  static fromMask(mask: HTMLCanvasElement): Selection | null {
    const img = getPixels(mask);
    const bounds = maskBounds(img.data, mask.width, mask.height, 4, 3, 1);
    if (!bounds) return null;
    const segs = maskOutline(img.data, mask.width, mask.height, 4, 3, 128);
    const path = new Path2D();
    for (let i = 0; i < segs.length; i += 4) {
      path.moveTo(segs[i], segs[i + 1]);
      path.lineTo(segs[i + 2], segs[i + 3]);
    }
    return new Selection(mask, bounds, path);
  }

  static fromShape(w: number, h: number, draw: (ctx: CanvasRenderingContext2D) => void): HTMLCanvasElement {
    const m = createCanvas(w, h);
    const ctx = ctx2d(m);
    ctx.fillStyle = '#fff';
    draw(ctx);
    return m;
  }

  static rectMask(w: number, h: number, r: Rect) {
    return Selection.fromShape(w, h, (ctx) => ctx.fillRect(Math.round(r.x), Math.round(r.y), Math.round(r.w), Math.round(r.h)));
  }

  static ellipseMask(w: number, h: number, r: Rect) {
    return Selection.fromShape(w, h, (ctx) => {
      ctx.beginPath();
      ctx.ellipse(r.x + r.w / 2, r.y + r.h / 2, Math.abs(r.w / 2), Math.abs(r.h / 2), 0, 0, Math.PI * 2);
      ctx.fill();
    });
  }

  static polygonMask(w: number, h: number, pts: Point[]) {
    return Selection.fromShape(w, h, (ctx) => {
      ctx.beginPath();
      pts.forEach((p, i) => (i ? ctx.lineTo(p.x, p.y) : ctx.moveTo(p.x, p.y)));
      ctx.closePath();
      ctx.fill();
    });
  }

  static fromAlpha(w: number, h: number, alpha: Uint8Array): HTMLCanvasElement {
    const m = createCanvas(w, h);
    const img = new ImageData(w, h);
    for (let i = 0, j = 3; i < alpha.length; i++, j += 4) {
      img.data[j - 3] = 255;
      img.data[j - 2] = 255;
      img.data[j - 1] = 255;
      img.data[j] = alpha[i];
    }
    ctx2d(m).putImageData(img, 0, 0);
    return m;
  }

  /** Combine an existing selection with a new mask. */
  static combine(prev: Selection | null, mask: HTMLCanvasElement, mode: SelectMode): Selection | null {
    if (mode === 'replace' || !prev) {
      if (mode === 'subtract' || mode === 'intersect') return mode === 'intersect' ? null : prev;
      return Selection.fromMask(mask);
    }
    const out = createCanvas(mask.width, mask.height);
    const ctx = ctx2d(out);
    ctx.drawImage(prev.mask, 0, 0);
    ctx.globalCompositeOperation =
      mode === 'add' ? 'source-over' : mode === 'subtract' ? 'destination-out' : 'destination-in';
    ctx.drawImage(mask, 0, 0);
    return Selection.fromMask(out);
  }

  invert(w: number, h: number): Selection | null {
    const out = createCanvas(w, h);
    const ctx = ctx2d(out);
    ctx.fillStyle = '#fff';
    ctx.fillRect(0, 0, w, h);
    ctx.globalCompositeOperation = 'destination-out';
    ctx.drawImage(this.mask, 0, 0);
    return Selection.fromMask(out);
  }

  feather(radius: number): Selection | null {
    if (radius <= 0) return this;
    const img = getPixels(this.mask);
    boxBlurAlpha(img, radius);
    const out = createCanvas(this.mask.width, this.mask.height);
    ctx2d(out).putImageData(img, 0, 0);
    return Selection.fromMask(out);
  }

  /** Grow (positive) or shrink (negative) the selection by n pixels. */
  grow(n: number): Selection | null {
    const w = this.mask.width;
    const h = this.mask.height;
    const out = createCanvas(w, h);
    const ctx = ctx2d(out);
    if (n > 0) {
      // Stamp the mask around a circle of radius n.
      const steps = Math.max(8, Math.ceil(n * 4));
      ctx.drawImage(this.mask, 0, 0);
      for (let i = 0; i < steps; i++) {
        const a = (i / steps) * Math.PI * 2;
        ctx.drawImage(this.mask, Math.round(Math.cos(a) * n), Math.round(Math.sin(a) * n));
      }
      for (let r = 1; r < n; r++) {
        ctx.drawImage(this.mask, r, 0);
        ctx.drawImage(this.mask, -r, 0);
        ctx.drawImage(this.mask, 0, r);
        ctx.drawImage(this.mask, 0, -r);
      }
      return Selection.fromMask(out);
    }
    const inv = this.invert(w, h);
    if (!inv) return null;
    const grown = inv.grow(-n);
    return grown ? grown.invert(w, h) : this;
  }

  /** Selected strength per pixel (0..255), document sized. */
  alpha(): Uint8Array {
    const img = getPixels(this.mask);
    const out = new Uint8Array(this.mask.width * this.mask.height);
    for (let i = 0, j = 3; i < out.length; i++, j += 4) out[i] = img.data[j];
    return out;
  }

  translated(dx: number, dy: number): Selection | null {
    const out = createCanvas(this.mask.width, this.mask.height);
    ctx2d(out).drawImage(this.mask, Math.round(dx), Math.round(dy));
    return Selection.fromMask(out);
  }
}
