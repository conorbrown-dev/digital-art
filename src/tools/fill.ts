import { cloneCanvas, createCanvas, ctx2d, getPixels } from '../core/canvas';
import { editor } from '../core/editor';
import { dilate, floodMask } from '../core/floodfill';
import { maskBounds } from '../core/outline';
import { Selection } from '../core/selection';
import { useApp } from '../core/store';
import { sampleColor } from './sample';
import { toScreen, type PointerInfo, type Tool, type ViewInfo } from './types';

/** Paint bucket. */
export class FillTool implements Tool {
  cursor() {
    return 'crosshair';
  }
  down(p: PointerInfo) {
    const doc = editor.doc;
    const layer = editor.editableLayer();
    if (!doc || !layer) return;
    const st = useApp.getState();
    const o = st.opts.fill;
    const color = p.button === 2 ? st.secondary : st.primary;
    const src = o.sampleMerged ? editor.getComposite(doc) : layer.canvas;
    let mask = floodMask(getPixels(src), p.x, p.y, { tolerance: o.tolerance, contiguous: o.contiguous });
    if (o.grow > 0) mask = dilate(mask, doc.width, doc.height, o.grow);
    if (doc.selection) {
      const sel = doc.selection.alpha();
      for (let i = 0; i < mask.length; i++) mask[i] = (mask[i] * sel[i]) / 255;
    }
    const bounds = maskBounds(mask, doc.width, doc.height);
    if (!bounds) return;
    const fill = Selection.fromAlpha(doc.width, doc.height, mask);
    const fctx = ctx2d(fill);
    fctx.globalCompositeOperation = 'source-in';
    fctx.fillStyle = color;
    fctx.fillRect(0, 0, doc.width, doc.height);
    doc.editLayer('Fill', layer, (ctx) => {
      ctx.globalAlpha = o.opacity;
      if (layer.alphaLock) ctx.globalCompositeOperation = 'source-atop';
      ctx.drawImage(fill, 0, 0);
    }, bounds);
    st.pushRecent(color);
    editor.changed();
  }
}

export class EyedropperTool implements Tool {
  cursor() {
    return 'crosshair';
  }
  private pick(p: PointerInfo) {
    const st = useApp.getState();
    const c = sampleColor(p.x, p.y, st.opts.eyedropper.sampleMerged);
    if (!c) return;
    if (p.button === 2 || p.alt) st.setSecondary(c);
    else st.setPrimary(c);
  }
  down(p: PointerInfo) {
    this.pick(p);
  }
  move(p: PointerInfo) {
    this.pick(p);
  }
}

export function drawGradient(
  ctx: CanvasRenderingContext2D,
  a: { x: number; y: number },
  b: { x: number; y: number },
  type: 'linear' | 'radial' | 'reflected',
  c1: string,
  c2: string,
  w: number,
  h: number,
) {
  let g: CanvasGradient;
  if (type === 'radial') {
    g = ctx.createRadialGradient(a.x, a.y, 0, a.x, a.y, Math.max(1, Math.hypot(b.x - a.x, b.y - a.y)));
    g.addColorStop(0, c1);
    g.addColorStop(1, c2);
  } else if (type === 'reflected') {
    g = ctx.createLinearGradient(2 * a.x - b.x, 2 * a.y - b.y, b.x, b.y);
    g.addColorStop(0, c2);
    g.addColorStop(0.5, c1);
    g.addColorStop(1, c2);
  } else {
    g = ctx.createLinearGradient(a.x, a.y, b.x, b.y);
    g.addColorStop(0, c1);
    g.addColorStop(1, c2);
  }
  ctx.fillStyle = g;
  ctx.fillRect(0, 0, w, h);
}

/** Linear, radial or reflected gradient between the primary and secondary colours. */
export class GradientTool implements Tool {
  private a: { x: number; y: number } | null = null;
  private b: { x: number; y: number } | null = null;
  private preview: HTMLCanvasElement | null = null;

  cursor() {
    return 'crosshair';
  }

  private render(target: HTMLCanvasElement, base: HTMLCanvasElement) {
    const doc = editor.doc!;
    const layer = editor.targetLayer()!;
    const st = useApp.getState();
    const o = st.opts.gradient;
    let c1 = st.primary;
    let c2 = o.transparent ? hexAlpha(st.primary, 0) : st.secondary;
    if (o.reverse) [c1, c2] = [c2, c1];
    const g = createCanvas(doc.width, doc.height);
    const gctx = ctx2d(g);
    drawGradient(gctx, this.a!, this.b!, o.type, c1, c2, doc.width, doc.height);
    if (doc.selection) {
      gctx.globalCompositeOperation = 'destination-in';
      gctx.drawImage(doc.selection.mask, 0, 0);
    }
    const ctx = ctx2d(target);
    ctx.save();
    ctx.globalCompositeOperation = 'copy';
    ctx.drawImage(base, 0, 0);
    ctx.globalCompositeOperation = layer.alphaLock ? 'source-atop' : 'source-over';
    ctx.globalAlpha = o.opacity;
    ctx.drawImage(g, 0, 0);
    ctx.restore();
  }

  down(p: PointerInfo) {
    const doc = editor.doc;
    const layer = editor.editableLayer();
    if (!doc || !layer) return;
    this.a = { x: p.x, y: p.y };
    this.b = { x: p.x, y: p.y };
    this.preview = createCanvas(doc.width, doc.height);
    editor.cancelHook = () => this.reset();
  }

  move(p: PointerInfo) {
    const doc = editor.doc;
    if (!this.a || !doc || !this.preview) return;
    let { x, y } = p;
    if (p.shift) {
      // Snap to 15° steps.
      const ang = Math.round(Math.atan2(y - this.a.y, x - this.a.x) / (Math.PI / 12)) * (Math.PI / 12);
      const d = Math.hypot(x - this.a.x, y - this.a.y);
      x = this.a.x + Math.cos(ang) * d;
      y = this.a.y + Math.sin(ang) * d;
    }
    this.b = { x, y };
    const target = editor.targetLayer()!;
    this.render(this.preview, target.canvas);
    editor.live.preview = { layerId: target.id, canvas: this.preview };
    editor.invalidate();
  }

  up() {
    const doc = editor.doc;
    const layer = editor.targetLayer();
    if (doc && layer && this.a && this.b && Math.hypot(this.b.x - this.a.x, this.b.y - this.a.y) > 1) {
      const before = cloneCanvas(layer.canvas);
      this.render(layer.canvas, before);
      doc.pixelChange('Gradient', layer, before, doc.selection?.bounds ?? { x: 0, y: 0, w: doc.width, h: doc.height });
    }
    this.reset();
    editor.changed();
  }

  private reset() {
    this.a = this.b = null;
    this.preview = null;
    editor.live.preview = null;
    editor.cancelHook = null;
  }

  overlay(ctx: CanvasRenderingContext2D, v: ViewInfo) {
    if (!this.a || !this.b) return;
    const a = toScreen(v, this.a.x, this.a.y);
    const b = toScreen(v, this.b.x, this.b.y);
    ctx.save();
    ctx.lineWidth = 3;
    ctx.strokeStyle = 'rgba(0,0,0,0.6)';
    ctx.beginPath();
    ctx.moveTo(a.x, a.y);
    ctx.lineTo(b.x, b.y);
    ctx.stroke();
    ctx.lineWidth = 1;
    ctx.strokeStyle = '#fff';
    ctx.stroke();
    for (const pt of [a, b]) {
      ctx.beginPath();
      ctx.arc(pt.x, pt.y, 4, 0, Math.PI * 2);
      ctx.fillStyle = '#fff';
      ctx.fill();
      ctx.stroke();
    }
    ctx.restore();
  }
}

export function hexAlpha(hex: string, a: number) {
  const h = hex.replace('#', '');
  const n = parseInt(h, 16);
  return `rgba(${(n >> 16) & 255},${(n >> 8) & 255},${n & 255},${a})`;
}

/** Pan the view. */
export class HandTool implements Tool {
  private start: { sx: number; sy: number; panX: number; panY: number } | null = null;
  cursor() {
    return this.start ? 'grabbing' : 'grab';
  }
  down(p: PointerInfo) {
    const doc = editor.doc;
    if (!doc) return;
    this.start = { sx: p.sx, sy: p.sy, panX: doc.view.panX, panY: doc.view.panY };
  }
  move(p: PointerInfo) {
    const doc = editor.doc;
    if (!doc || !this.start) return;
    doc.view.panX = this.start.panX + (p.sx - this.start.sx);
    doc.view.panY = this.start.panY + (p.sy - this.start.sy);
    editor.invalidate(false);
  }
  up() {
    this.start = null;
    editor.changed();
  }
}

export class ZoomTool implements Tool {
  cursor() {
    return 'zoom-in';
  }
  down(p: PointerInfo) {
    const doc = editor.doc;
    if (!doc) return;
    const f = p.alt || p.button === 2 ? 1 / 1.5 : 1.5;
    editor.setZoom(doc.view.zoom * f, { x: p.sx, y: p.sy });
  }
}

