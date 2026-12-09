import { CanvasPool, createCanvas, ctx2d } from './canvas';
import type { Selection } from './selection';
import type { Layer } from './types';

/**
 * Layer masks are stored as opaque greyscale canvases so every tool and filter works on them
 * exactly as it does on ordinary pixels. To apply a mask, its brightness is turned into alpha.
 */

/** Rec. 709 weights, the same ones the SVG luminanceToAlpha filter uses. */
const LR = 0.2126;
const LG = 0.7152;
const LB = 0.0722;

/**
 * Turn mask pixels into "white with alpha" in place: alpha becomes brightness times the pixel's
 * own alpha (so erased, transparent parts of a mask hide the layer). Pure, so it is unit tested.
 */
export function lumToAlphaPixels(data: Uint8ClampedArray) {
  for (let i = 0; i < data.length; i += 4) {
    const lum = LR * data[i] + LG * data[i + 1] + LB * data[i + 2];
    data[i + 3] = Math.round((lum * data[i + 3]) / 255);
    data[i] = data[i + 1] = data[i + 2] = 255;
  }
}

const FILTER_ID = 'da-mask-lum-to-alpha';
let gpuFilter: boolean | null = null;

/** Set up an SVG filter that does the brightness-to-alpha step on the GPU, if the browser allows. */
function filterSupported(): boolean {
  if (gpuFilter !== null) return gpuFilter;
  gpuFilter = false;
  try {
    if (!document.getElementById(FILTER_ID)) {
      const ns = 'http://www.w3.org/2000/svg';
      const svg = document.createElementNS(ns, 'svg');
      svg.setAttribute('width', '0');
      svg.setAttribute('height', '0');
      svg.setAttribute('aria-hidden', 'true');
      svg.style.position = 'absolute';
      svg.style.pointerEvents = 'none';
      const f = document.createElementNS(ns, 'filter');
      f.setAttribute('id', FILTER_ID);
      f.setAttribute('color-interpolation-filters', 'sRGB');
      const m = document.createElementNS(ns, 'feColorMatrix');
      m.setAttribute('type', 'matrix');
      m.setAttribute('values', `0 0 0 0 1  0 0 0 0 1  0 0 0 0 1  ${LR} ${LG} ${LB} 0 0`);
      f.appendChild(m);
      svg.appendChild(f);
      document.body.appendChild(svg);
    }
    // Check it really works: black should come out fully transparent, grey half transparent.
    const src = createCanvas(2, 1);
    const sctx = ctx2d(src);
    sctx.fillStyle = '#000';
    sctx.fillRect(0, 0, 1, 1);
    sctx.fillStyle = '#808080';
    sctx.fillRect(1, 0, 1, 1);
    const out = createCanvas(2, 1);
    const octx = out.getContext('2d', { willReadFrequently: true })!;
    if (!('filter' in octx)) return false;
    octx.filter = `url(#${FILTER_ID})`;
    octx.drawImage(src, 0, 0);
    octx.filter = 'none';
    const d = octx.getImageData(0, 0, 2, 1).data;
    gpuFilter = d[3] === 0 && d[7] > 100 && d[7] < 160;
  } catch {
    gpuFilter = false;
  }
  return gpuFilter;
}

const pool = new CanvasPool();

/**
 * The mask as "white with alpha", ready for destination-in. Pass a pool key for a temporary canvas
 * (valid until the next call with that key) or null for a fresh canvas you can keep.
 */
export function maskAlpha(mask: HTMLCanvasElement, key: string | null = 'alpha'): HTMLCanvasElement {
  const w = mask.width;
  const h = mask.height;
  const flat = pool.get('flat', w, h);
  const fctx = ctx2d(flat);
  fctx.fillStyle = '#000';
  fctx.fillRect(0, 0, w, h);
  fctx.drawImage(mask, 0, 0);
  const out = key ? pool.get(key, w, h) : createCanvas(w, h);
  const octx = ctx2d(out);
  if (filterSupported()) {
    octx.filter = `url(#${FILTER_ID})`;
    octx.drawImage(flat, 0, 0);
    octx.filter = 'none';
  } else {
    const img = fctx.getImageData(0, 0, w, h);
    lumToAlphaPixels(img.data);
    octx.putImageData(img, 0, 0);
  }
  return out;
}

/** Cut `content` by `mask` into `out` (same size). */
export function applyMask(content: HTMLCanvasElement, mask: HTMLCanvasElement, out: HTMLCanvasElement) {
  const ctx = ctx2d(out);
  ctx.save();
  ctx.setTransform(1, 0, 0, 1, 0, 0);
  ctx.globalAlpha = 1;
  ctx.globalCompositeOperation = 'copy';
  ctx.drawImage(content, 0, 0);
  ctx.globalCompositeOperation = 'destination-in';
  ctx.drawImage(maskAlpha(mask), 0, 0);
  ctx.restore();
  return out;
}

export function maskOn(layer: Layer) {
  return !!layer.mask && layer.maskEnabled !== false;
}

/** True when edits to this layer go to its mask. */
export function editingMask(layer: Layer | undefined | null) {
  return !!layer && !!layer.mask && !!layer.editMask;
}

/**
 * A stand-in layer whose pixels are the mask, so every tool paints, fills and filters the mask
 * without knowing about masks. History records changes against the mask canvas itself.
 */
export function maskTarget(layer: Layer): Layer {
  return { ...layer, canvas: layer.mask!, alphaLock: false, text: undefined };
}

export type NewMaskKind = 'reveal' | 'hide' | 'selection';

/** A new mask: all white (show everything), all black (hide everything) or from a selection. */
export function createMask(w: number, h: number, kind: NewMaskKind, sel: Selection | null): HTMLCanvasElement {
  const m = createCanvas(w, h);
  const ctx = ctx2d(m);
  ctx.fillStyle = kind === 'reveal' ? '#fff' : '#000';
  ctx.fillRect(0, 0, w, h);
  // The selection mask is white with alpha, so drawing it over black gives grey = how selected.
  if (kind === 'selection' && sel) ctx.drawImage(sel.mask, 0, 0);
  return m;
}

/** Draw a mask for display (thumbnails, mask view): transparent parts show as black. */
export function drawMaskVisible(ctx: CanvasRenderingContext2D, mask: CanvasImageSource, x: number, y: number, w: number, h: number) {
  ctx.fillStyle = '#000';
  ctx.fillRect(x, y, w, h);
  ctx.drawImage(mask, x, y, w, h);
}
