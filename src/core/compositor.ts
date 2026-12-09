import { CanvasPool, cloneCanvas, createCanvas, ctx2d } from './canvas';
import { applyMask, drawMaskVisible, editingMask, maskOn } from './mask';
import type { ArtDocument } from './document';
import type { Selection } from './selection';
import type { BlendMode, Layer } from './types';
import { refreshRig } from '../pixel/rig';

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

const pool = new CanvasPool();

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

/**
 * Flatten the document (plus any live preview) into `out`, which must be document sized. With
 * `maskView`, a layer chosen for mask view is shown as its greyscale mask instead (viewport only).
 */
export function composite(doc: ArtDocument, out: HTMLCanvasElement, live: LiveState = {}, background?: string, maskView = false) {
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
  const keep = new Set<string>();

  /** `base` with any live stroke or preview aimed at it for this layer. */
  const withLive = (layer: Layer, base: HTMLCanvasElement, key: string, alphaLock: boolean): HTMLCanvasElement => {
    if (live.preview && live.preview.layerId === layer.id) return live.preview.canvas;
    if (live.stroke && live.stroke.layerId === layer.id) {
      const c = pool.get(key, doc.width, doc.height);
      const lctx = ctx2d(c);
      lctx.drawImage(base, 0, 0);
      applyStroke(lctx, live.stroke, doc.selection, alphaLock);
      return c;
    }
    return base;
  };

  const contentOf = (layer: Layer): HTMLCanvasElement => {
    const cached = contents.get(layer.id);
    if (cached) return cached;
    const toMask = editingMask(layer);
    let own = layer.canvas;
    if (layer.rig) {
      refreshRig(doc, layer);
      if (layer.rig.mode === 'setup') own = layer.rig.source;
    }
    let c = toMask ? own : withLive(layer, own, 'stroke-layer', layer.alphaLock);
    if (layer.mask && maskOn(layer)) {
      const m = toMask ? withLive(layer, layer.mask, 'stroke-mask', false) : layer.mask;
      const key = `masked-${layer.id}`;
      keep.add(key);
      c = applyMask(c, m, pool.get(key, doc.width, doc.height));
    }
    contents.set(layer.id, c);
    return c;
  };

  // Mask view: show just the chosen layer's mask in greyscale.
  const viewed = maskView && doc.maskViewId ? doc.layers.find((l) => l.id === doc.maskViewId && l.mask) : undefined;
  if (viewed) {
    const m = editingMask(viewed) ? withLive(viewed, viewed.mask!, 'stroke-mask', false) : viewed.mask!;
    drawMaskVisible(ctx, m, 0, 0, out.width, out.height);
    return;
  }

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
  pool.prune('masked-', keep);
}

/** A layer's pixels with its mask applied (a new canvas), or its own canvas when it has no mask on. */
export function maskedLayerCanvas(layer: Layer): HTMLCanvasElement {
  if (!layer.mask || !maskOn(layer)) return layer.canvas;
  return applyMask(layer.canvas, layer.mask, cloneCanvas(layer.canvas));
}

/** A fresh canvas with the flattened image. */
export function flatten(doc: ArtDocument, background?: string): HTMLCanvasElement {
  const out = createCanvas(doc.width, doc.height);
  composite(doc, out, {}, background);
  return out;
}
