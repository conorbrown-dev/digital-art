import { symmetryPoints } from '../core/brushes';
import { applyStroke } from '../core/compositor';
import { cloneCanvas, createCanvas, ctx2d, getPixels, unionRect } from '../core/canvas';
import { editor } from '../core/editor';
import { useApp } from '../core/store';
import type { Layer, Point, Rect } from '../core/types';
import { bresenham, ditherOn, PixelPerfect, tipOffsets } from '../pixel/pixel';
import { sampleColor } from './sample';
import { toScreen, type PointerInfo, type Tool, type ViewInfo } from './types';

let buffer: HTMLCanvasElement | null = null;

function hexOf(d: Uint8ClampedArray, i: number) {
  return '#' + ((1 << 24) | (d[i] << 16) | (d[i + 1] << 8) | d[i + 2]).toString(16).slice(1);
}

/**
 * Pixel pencil (as in Aseprite): hard square or round tips snapped to whole pixels, pixel-perfect
 * lines, dither patterns and palette shading. Right button paints the secondary colour.
 */
export class PixelPencilTool implements Tool {
  private layer: Layer | null = null;
  private ctx: CanvasRenderingContext2D | null = null;
  private last: Point | null = null;
  private lastEnd: Point | null = null;
  private pp = new PixelPerfect();
  private color = '#000';
  private dirty: Rect | null = null;
  private picking = false;
  private hoverPt: Point | null = null;
  private base: ImageData | null = null;
  private shaded = new Set<number>();

  private get o() {
    return useApp.getState().opts.pencil;
  }
  cursor() {
    return 'crosshair';
  }
  brushSize() {
    return null;
  }

  private stampAt(cx: number, cy: number, erase: boolean) {
    const doc = editor.doc;
    const ctx = this.ctx;
    if (!doc || !ctx) return;
    const o = this.o;
    const sym = useApp.getState().opts.symmetry;
    const tip = tipOffsets(o.size, o.round);
    const palette = useApp.getState().swatches.map((c) => c.toLowerCase());
    for (const pt of symmetryPoints(cx + 0.5, cy + 0.5, sym.mode, doc.width / 2, doc.height / 2, sym.count)) {
      const px = Math.floor(pt.x);
      const py = Math.floor(pt.y);
      for (const t of tip) {
        const x = px + t.x;
        const y = py + t.y;
        if (x < 0 || y < 0 || x >= doc.width || y >= doc.height) continue;
        if (erase) {
          ctx.clearRect(x, y, 1, 1);
          continue;
        }
        if (!ditherOn(x, y, o.pattern)) continue;
        let fill = this.color;
        if (o.ink !== 'normal') {
          const key = y * doc.width + x;
          if (this.shaded.has(key) || !this.base) continue;
          const i = key * 4;
          if (this.base.data[i + 3] < 128) continue;
          const idx = palette.indexOf(hexOf(this.base.data, i));
          if (idx < 0) continue;
          const j = Math.max(0, Math.min(palette.length - 1, idx + (o.ink === 'shade-light' ? 1 : -1)));
          fill = palette[j];
          this.shaded.add(key);
        }
        ctx.fillStyle = fill;
        ctx.fillRect(x, y, 1, 1);
      }
      this.dirty = unionRect(this.dirty, { x: px - o.size, y: py - o.size, w: o.size * 2 + 1, h: o.size * 2 + 1 });
    }
  }

  private plot(p: Point) {
    const usePP = this.o.pixelPerfect && Math.round(this.o.size) <= 1 && this.o.ink === 'normal';
    if (usePP) {
      const removed = this.pp.add(p);
      if (removed) this.stampAt(removed.x, removed.y, true);
      const last = this.pp.pts[this.pp.pts.length - 1];
      if (last !== p) return;
    }
    this.stampAt(p.x, p.y, false);
  }

  private lineTo(p: Point) {
    const from = this.last ?? p;
    const pts = bresenham(from.x, from.y, p.x, p.y);
    for (const q of this.last ? pts.slice(1) : pts) this.plot(q);
    this.last = p;
  }

  down(p: PointerInfo) {
    const st = useApp.getState();
    if (p.alt) {
      this.picking = true;
      this.pick(p);
      return;
    }
    const doc = editor.doc;
    const layer = editor.editableLayer();
    if (!doc || !layer) return;
    this.layer = layer;
    if (!buffer || buffer.width !== doc.width || buffer.height !== doc.height) buffer = createCanvas(doc.width, doc.height);
    else ctx2d(buffer).clearRect(0, 0, buffer.width, buffer.height);
    this.ctx = ctx2d(buffer);
    this.color = p.button === 2 ? st.secondary : st.primary;
    this.pp = new PixelPerfect();
    this.dirty = null;
    this.shaded.clear();
    this.base = this.o.ink !== 'normal' ? getPixels(layer.canvas) : null;
    editor.live.stroke = { layerId: layer.id, canvas: buffer, opacity: this.o.opacity, blend: 'source-over', erase: false };
    editor.cancelHook = () => this.finish();
    const pt = { x: Math.floor(p.x), y: Math.floor(p.y) };
    this.last = null;
    if (p.shift && this.lastEnd) {
      this.last = this.lastEnd;
      this.stampAt(this.last.x, this.last.y, false);
    }
    this.lineTo(pt);
    this.lastEnd = pt;
    editor.invalidate();
  }

  move(p: PointerInfo) {
    if (this.picking) {
      this.pick(p);
      return;
    }
    if (!this.ctx) {
      this.hoverPt = { x: Math.floor(p.x), y: Math.floor(p.y) };
      editor.invalidate(false);
      return;
    }
    const samples = p.coalesced && p.coalesced.length ? p.coalesced : [{ x: p.x, y: p.y }];
    for (const s of samples) {
      const pt = { x: Math.floor(s.x), y: Math.floor(s.y) };
      if (this.last && pt.x === this.last.x && pt.y === this.last.y) continue;
      this.lineTo(pt);
      this.lastEnd = pt;
    }
    this.hoverPt = this.lastEnd;
    editor.invalidate();
  }

  up() {
    if (this.picking) {
      this.picking = false;
      return;
    }
    const doc = editor.doc;
    const live = editor.live.stroke;
    if (doc && this.layer && live && this.dirty) {
      const before = cloneCanvas(this.layer.canvas);
      applyStroke(ctx2d(this.layer.canvas), live, doc.selection, this.layer.alphaLock);
      doc.pixelChange('Pencil', this.layer, before, this.dirty);
    }
    this.finish();
    editor.changed();
  }

  hover(p: PointerInfo) {
    this.hoverPt = { x: Math.floor(p.x), y: Math.floor(p.y) };
    editor.invalidate(false);
  }

  private finish() {
    editor.live.stroke = null;
    editor.cancelHook = null;
    this.layer = null;
    this.ctx = null;
    this.base = null;
    this.last = null;
  }

  private pick(p: PointerInfo) {
    const s = useApp.getState();
    const c = sampleColor(p.x, p.y, s.opts.eyedropper.sampleMerged);
    if (c) (p.button === 2 ? s.setSecondary : s.setPrimary)(c);
  }

  overlay(ctx: CanvasRenderingContext2D, v: ViewInfo) {
    // Outline the pixels the tip covers.
    const h = this.hoverPt;
    if (!h || v.zoom < 3) return;
    const tip = tipOffsets(this.o.size, this.o.round);
    ctx.save();
    ctx.strokeStyle = 'rgba(0,0,0,0.75)';
    ctx.lineWidth = 1;
    for (const t of tip) {
      const s = toScreen(v, h.x + t.x, h.y + t.y);
      ctx.strokeRect(Math.round(s.x) + 0.5, Math.round(s.y) + 0.5, Math.round(v.zoom) - 1, Math.round(v.zoom) - 1);
    }
    ctx.restore();
  }
}
