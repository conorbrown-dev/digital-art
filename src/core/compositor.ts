import { createCanvas, ctx2d } from './canvas';
import type { ArtDocument } from './document';
import type { Selection } from './selection';
import type { BlendMode, Layer } from './types';

export interface LiveStroke {
  layerId: string;
  canvas: HTMLCanvasElement;
  opacity: number;
  blend: BlendMode;
  erase: boolean;
}

export interface LiveState {
  stroke?: LiveStroke | null;
  /** Replace a layer's pixels while a tool or dialog previews a change. */
  preview?: { layerId: string; canvas: HTMLCanvasElement } | null;
}

class Pool {
  private items = new Map<string, HTMLCanvasElement>();
  get(key: string, w: number, h: number) {
    let c = this.items.get(key);
    if (!c) {
      c = createCanvas(w, h);
      this.items.set(key, c);
    } else if (c.width !== w || c.height !== h) {
      c.width = w;
      c.height = h;
    } else {
      const ctx = ctx2d(c);
      ctx.setTransform(1, 0, 0, 1, 0, 0);
      ctx.globalAlpha = 1;
      ctx.globalCompositeOperation = 'source-over';
      ctx.clearRect(0, 0, w, h);
    }
    return c;
  }
}

const pool = new Pool();

/** Mask a stroke buffer by the selection (if any). Returns the canvas to draw. */
export function maskedStroke(stroke: HTMLCanvasElement, selection: Selection | null, poolKey = 'masked'): HTMLCanvasElement {
  if (!selection) return stroke;
  const out = pool.get(poolKey, stroke.width, stroke.height);
  const ctx = ctx2d(out);
  ctx.drawImage(stroke, 0, 0);
  ctx.globalCompositeOperation = 'destination-in';
  ctx.drawImage(selection.mask, 0, 0);
  ctx.globalCompositeOperation = 'source-over';
  return out;
}

/** Apply a finished or in-progress stroke onto a layer-sized context. */
export function applyStroke(ctx: CanvasRenderingContext2D, stroke: LiveStroke, selection: Selection | null, alphaLock: boolean) {
  const src = maskedStroke(stroke.canvas, selection);
  ctx.save();
  ctx.globalAlpha = stroke.opacity;
  if (stroke.erase) ctx.globalCompositeOperation = 'destination-out';
  else if (alphaLock) ctx.globalCompositeOperation = 'source-atop';
  else ctx.globalCompositeOperation = stroke.blend;
  ctx.drawImage(src, 0, 0);
  ctx.restore();
}

/** Flatten the document (plus any live preview) into `out`, which must be document sized. */
export function composite(doc: ArtDocument, out: HTMLCanvasElement, live: LiveState = {}, background?: string) {
  const ctx = ctx2d(out);
  ctx.setTransform(1, 0, 0, 1, 0, 0);
  ctx.globalAlpha = 1;
  ctx.globalCompositeOperation = 'source-over';
  ctx.clearRect(0, 0, out.width, out.height);
  if (background) {
    ctx.fillStyle = background;
    ctx.fillRect(0, 0, out.width, out.height);
  }
  const contents = new Map<string, HTMLCanvasElement>();
  const contentOf = (layer: Layer): HTMLCanvasElement => {
    const cached = contents.get(layer.id);
    if (cached) return cached;
    let c = layer.canvas;
    if (live.preview && live.preview.layerId === layer.id) c = live.preview.canvas;
    else if (live.stroke && live.stroke.layerId === layer.id) {
      c = pool.get('stroke-layer', doc.width, doc.height);
      const lctx = ctx2d(c);
      lctx.drawImage(layer.canvas, 0, 0);
      applyStroke(lctx, live.stroke, doc.selection, layer.alphaLock);
    }
    contents.set(layer.id, c);
    return c;
  };

  for (let i = 0; i < doc.layers.length; i++) {
    const layer = doc.layers[i];
    if (!layer.visible || layer.opacity <= 0) continue;
    let src = contentOf(layer);
    if (layer.clip) {
      let b = i - 1;
      while (b >= 0 && doc.layers[b].clip) b--;
      if (b < 0) continue;
      const base = doc.layers[b];
      if (!base.visible) continue;
      const clipped = pool.get('clip', doc.width, doc.height);
      const cctx = ctx2d(clipped);
      cctx.drawImage(src, 0, 0);
      cctx.globalCompositeOperation = 'destination-in';
      cctx.drawImage(contentOf(base), 0, 0);
      cctx.globalCompositeOperation = 'source-over';
      src = clipped;
    }
    ctx.globalAlpha = layer.opacity;
    ctx.globalCompositeOperation = layer.blend;
    ctx.drawImage(src, 0, 0);
  }
  ctx.globalAlpha = 1;
  ctx.globalCompositeOperation = 'source-over';
}

/** A fresh canvas with the flattened image. */
export function flatten(doc: ArtDocument, background?: string): HTMLCanvasElement {
  const out = createCanvas(doc.width, doc.height);
  composite(doc, out, {}, background);
  return out;
}
