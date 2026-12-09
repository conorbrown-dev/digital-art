import { coloredStamp, DabSpacer, symmetryPoints, tipMask, type BrushSettings, type Dab } from '../core/brushes';
import { applyStroke } from '../core/compositor';
import { cloneCanvas, createCanvas, ctx2d, unionRect } from '../core/canvas';
import { shiftHue } from '../core/color';
import { editor } from '../core/editor';
import { useApp } from '../core/store';
import type { Layer, Rect } from '../core/types';
import { sampleColor } from './sample';
import { normPressure, toScreen, type PointerInfo, type Tool, type ViewInfo } from './types';

let strokeCanvas: HTMLCanvasElement | null = null;
function strokeBuffer(w: number, h: number) {
  if (!strokeCanvas || strokeCanvas.width !== w || strokeCanvas.height !== h) strokeCanvas = createCanvas(w, h);
  else ctx2d(strokeCanvas).clearRect(0, 0, w, h);
  return strokeCanvas;
}

/** Lazy-mouse smoothing: the brush trails the pointer like it's on a short string. */
class Smoother {
  x = 0;
  y = 0;
  p = 1;
  reset(x: number, y: number, p: number) {
    this.x = x;
    this.y = y;
    this.p = p;
  }
  step(x: number, y: number, p: number, amount: number) {
    const k = 1 - Math.min(0.95, amount * 0.92);
    this.x += (x - this.x) * k;
    this.y += (y - this.y) * k;
    this.p += (p - this.p) * Math.max(k, 0.3);
    return { x: this.x, y: this.y, p: this.p };
  }
}

const lastPoints = new Map<string, { x: number; y: number }>();

function pickColor(p: PointerInfo) {
  const s = useApp.getState();
  const c = sampleColor(p.x, p.y, s.opts.eyedropper.sampleMerged);
  if (c) {
    if (p.button === 2) s.setSecondary(c);
    else s.setPrimary(c);
  }
}

/** Shared machinery for tools that paint into a stroke buffer which is applied on release. */
abstract class StrokeTool implements Tool {
  protected layer: Layer | null = null;
  protected buffer: HTMLCanvasElement | null = null;
  protected ctx: CanvasRenderingContext2D | null = null;
  protected spacer: DabSpacer | null = null;
  protected smoother = new Smoother();
  protected dirty: Rect | null = null;
  protected picking = false;
  protected hoverPt: { x: number; y: number } | null = null;

  abstract id: string;
  abstract label: string;
  abstract cursor(): string;
  abstract brushSize(): number | null;
  protected abstract spacing(pressure: number): number;
  protected abstract smoothing(): number;
  protected abstract dab(d: Dab, button: number): void;
  protected abstract strokeOpacity(): number;
  protected abstract erase(): boolean;
  protected blend(): GlobalCompositeOperation {
    return 'source-over';
  }
  protected beginStroke(_p: PointerInfo): boolean {
    return true;
  }

  down(p: PointerInfo) {
    if (p.alt) {
      this.picking = true;
      pickColor(p);
      return;
    }
    const doc = editor.doc;
    const layer = editor.editableLayer();
    if (!doc || !layer) return;
    if (!this.beginStroke(p)) return;
    this.layer = layer;
    this.buffer = strokeBuffer(doc.width, doc.height);
    this.ctx = ctx2d(this.buffer);
    this.dirty = null;
    editor.live.stroke = {
      layerId: layer.id,
      canvas: this.buffer,
      opacity: this.strokeOpacity(),
      blend: this.blend() as never,
      erase: this.erase(),
    };
    editor.cancelHook = () => this.abort();
    this.spacer = new DabSpacer((pr) => this.spacing(pr));
    const pressure = normPressure(p.pointerType, p.pressure);
    const last = lastPoints.get(this.id);
    const btn = p.button;
    if (p.shift && last) {
      // Shift-click draws a straight line from the end of the previous stroke.
      this.spacer.add(last.x, last.y, pressure, (d) => this.dab(d, btn));
      this.spacer.add(p.x, p.y, pressure, (d) => this.dab(d, btn));
      this.smoother.reset(p.x, p.y, pressure);
    } else {
      this.smoother.reset(p.x, p.y, pressure);
      this.spacer.add(p.x, p.y, pressure, (d) => this.dab(d, btn));
    }
    lastPoints.set(this.id, { x: p.x, y: p.y });
    editor.invalidate();
  }

  move(p: PointerInfo) {
    if (this.picking) {
      pickColor(p);
      return;
    }
    if (!this.spacer) return;
    this.hoverPt = { x: p.x, y: p.y };
    const samples = p.coalesced && p.coalesced.length ? p.coalesced : [{ x: p.x, y: p.y, pressure: p.pressure }];
    const sm = this.smoothing();
    for (const s of samples) {
      const pr = normPressure(p.pointerType, s.pressure);
      const pt = sm > 0 ? this.smoother.step(s.x, s.y, pr, sm) : { x: s.x, y: s.y, p: pr };
      this.spacer.add(pt.x, pt.y, pt.p, (d) => this.dab(d, p.button));
      lastPoints.set(this.id, { x: pt.x, y: pt.y });
    }
    editor.invalidate();
  }

  up(p: PointerInfo) {
    if (this.picking) {
      this.picking = false;
      return;
    }
    if (!this.spacer || !this.layer || !this.buffer) return;
    // Catch up with the pointer so smoothing doesn't leave the stroke short.
    const sm = this.smoothing();
    if (sm > 0) {
      const pr = this.smoother.p;
      for (let i = 0; i < 6; i++) {
        const pt = this.smoother.step(p.x, p.y, pr, sm);
        this.spacer.add(pt.x, pt.y, pt.p, (d) => this.dab(d, p.button));
      }
    }
    this.commit();
  }

  protected commit() {
    const doc = editor.doc;
    const live = editor.live.stroke;
    if (doc && this.layer && live && this.dirty) {
      const before = cloneCanvas(this.layer.canvas);
      applyStroke(ctx2d(this.layer.canvas), live, doc.selection, this.layer.alphaLock);
      doc.pixelChange(this.label, this.layer, before, this.dirty);
    }
    this.finish();
    editor.changed();
  }

  protected abort() {
    this.finish();
    editor.invalidate();
  }

  private finish() {
    editor.live.stroke = null;
    editor.cancelHook = null;
    this.spacer = null;
    this.layer = null;
    this.buffer = null;
    this.ctx = null;
  }

  hover(p: PointerInfo) {
    this.hoverPt = { x: p.x, y: p.y };
  }

  protected grow(x: number, y: number, r: number) {
    this.dirty = unionRect(this.dirty, { x: x - r, y: y - r, w: r * 2, h: r * 2 });
  }

  overlay(ctx: CanvasRenderingContext2D, v: ViewInfo) {
    const sym = useApp.getState().opts.symmetry;
    const doc = editor.doc;
    if (!doc || sym.mode === 'none') return;
    // Show the symmetry axes.
    const c = toScreen(v, doc.width / 2, doc.height / 2);
    const tl = toScreen(v, 0, 0);
    const br = toScreen(v, doc.width, doc.height);
    ctx.save();
    ctx.strokeStyle = 'rgba(255,145,56,0.7)';
    ctx.setLineDash([6, 6]);
    ctx.beginPath();
    if (sym.mode === 'vertical' || sym.mode === 'quad') {
      ctx.moveTo(c.x, tl.y);
      ctx.lineTo(c.x, br.y);
    }
    if (sym.mode === 'horizontal' || sym.mode === 'quad') {
      ctx.moveTo(tl.x, c.y);
      ctx.lineTo(br.x, c.y);
    }
    if (sym.mode === 'radial') {
      const n = Math.max(2, sym.count);
      const len = Math.hypot(br.x - tl.x, br.y - tl.y);
      for (let i = 0; i < n; i++) {
        const a = (i / n) * Math.PI * 2 - Math.PI / 2;
        ctx.moveTo(c.x, c.y);
        ctx.lineTo(c.x + Math.cos(a) * len, c.y + Math.sin(a) * len);
      }
    }
    ctx.stroke();
    ctx.restore();
  }
}

/** Round, textured and scatter brushes; the eraser is the same engine. */
export class BrushTool extends StrokeTool {
  id: 'brush' | 'eraser';
  label: string;
  private seed = 1;
  private color = '#000';

  constructor(kind: 'brush' | 'eraser') {
    super();
    this.id = kind;
    this.label = kind === 'brush' ? 'Brush stroke' : 'Erase';
  }

  private get s(): BrushSettings {
    return useApp.getState().opts[this.id];
  }

  cursor() {
    return 'none';
  }
  brushSize() {
    return this.s.size;
  }
  protected spacing(pressure: number) {
    const s = this.s;
    const f = s.pressureSize ? s.minSize + (1 - s.minSize) * pressure : 1;
    return Math.max(0.5, s.size * f * s.spacing);
  }
  protected smoothing() {
    return this.s.smoothing;
  }
  protected strokeOpacity() {
    return this.s.opacity;
  }
  protected erase() {
    return this.id === 'eraser';
  }
  protected blend(): GlobalCompositeOperation {
    return this.id === 'eraser' ? 'source-over' : this.s.blend;
  }
  protected beginStroke(p: PointerInfo) {
    const st = useApp.getState();
    this.color = this.id === 'eraser' ? '#000000' : p.button === 2 ? st.secondary : st.primary;
    if (this.id === 'brush') st.pushRecent(this.color);
    return true;
  }

  private rand() {
    // xorshift, reseeded each dab sequence
    let x = this.seed || 1;
    x ^= x << 13;
    x ^= x >>> 17;
    x ^= x << 5;
    this.seed = x >>> 0;
    return this.seed / 4294967296;
  }

  protected dab(d: Dab) {
    const ctx = this.ctx;
    const doc = editor.doc;
    if (!ctx || !doc) return;
    const s = this.s;
    const sym = useApp.getState().opts.symmetry;
    const pts = symmetryPoints(d.x, d.y, sym.mode, doc.width / 2, doc.height / 2, sym.count);
    const pf = s.pressureSize ? s.minSize + (1 - s.minSize) * d.pressure : 1;
    const alpha = s.flow * (s.pressureOpacity ? d.pressure : 1);
    for (const pt of pts) {
      const size = Math.max(0.5, s.size * pf * (1 - s.sizeJitter * this.rand()));
      let x = pt.x;
      let y = pt.y;
      if (s.scatter > 0) {
        const a = this.rand() * Math.PI * 2;
        const r = this.rand() * s.scatter * s.size;
        x += Math.cos(a) * r;
        y += Math.sin(a) * r;
      }
      let angle = (s.angle * Math.PI) / 180 + pt.rot;
      if (s.followDirection) angle += d.dir;
      if (s.angleJitter > 0) angle += (this.rand() - 0.5) * 2 * Math.PI * s.angleJitter;
      let color = this.color;
      if (s.hueJitter > 0 && this.id === 'brush') {
        const shift = Math.round((this.rand() - 0.5) * 2 * s.hueJitter * 18) * 10;
        if (shift) color = shiftHue(color, shift);
      }
      const stamp = coloredStamp(s.tip, s.hardness, color);
      ctx.save();
      ctx.globalAlpha = alpha;
      ctx.translate(x, y);
      if (angle) ctx.rotate(angle);
      if (pt.flip) ctx.scale(-1, 1);
      ctx.drawImage(stamp, -size / 2, -size / 2, size, size);
      ctx.restore();
      this.grow(x, y, size * 0.75 + 2);
    }
  }
}

/** Hard, aliased pixels for pixel art and crisp map lines. */
export class PencilTool extends StrokeTool {
  id = 'pencil';
  label = 'Pencil';
  private color = '#000';
  cursor() {
    return 'crosshair';
  }
  brushSize() {
    return null;
  }
  protected spacing() {
    return 0.5;
  }
  protected smoothing() {
    return 0;
  }
  protected strokeOpacity() {
    return useApp.getState().opts.pencil.opacity;
  }
  protected erase() {
    return false;
  }
  protected beginStroke(p: PointerInfo) {
    const st = useApp.getState();
    this.color = p.button === 2 ? st.secondary : st.primary;
    return true;
  }
  protected dab(d: Dab) {
    const ctx = this.ctx;
    const doc = editor.doc;
    if (!ctx || !doc) return;
    const n = Math.max(1, Math.round(useApp.getState().opts.pencil.size));
    const sym = useApp.getState().opts.symmetry;
    ctx.fillStyle = this.color;
    for (const pt of symmetryPoints(d.x, d.y, sym.mode, doc.width / 2, doc.height / 2, sym.count)) {
      const x = Math.floor(pt.x - n / 2 + 0.5);
      const y = Math.floor(pt.y - n / 2 + 0.5);
      ctx.fillRect(x, y, n, n);
      this.grow(x + n / 2, y + n / 2, n);
    }
  }
}

/** Clone stamp: Alt-click to set the source, then paint. */
export class CloneTool extends StrokeTool {
  id = 'clone';
  label = 'Clone stamp';
  private source: { x: number; y: number } | null = null;
  private offset: { x: number; y: number } | null = null;
  private snapshot: HTMLCanvasElement | null = null;
  private stamp: HTMLCanvasElement | null = null;

  private get s() {
    return useApp.getState().opts.clone;
  }
  cursor() {
    return 'none';
  }
  brushSize() {
    return this.s.size;
  }
  protected spacing() {
    return Math.max(1, this.s.size * 0.1);
  }
  protected smoothing() {
    return 0.15;
  }
  protected strokeOpacity() {
    return this.s.opacity;
  }
  protected erase() {
    return false;
  }

  down(p: PointerInfo) {
    if (p.alt) {
      this.source = { x: p.x, y: p.y };
      this.offset = null;
      useApp.getState().showToast('Clone source set. Now paint where you want the copy.');
      editor.invalidate(false);
      return;
    }
    super.down(p);
  }

  protected beginStroke(p: PointerInfo) {
    const doc = editor.doc;
    if (!doc) return false;
    if (!this.source) {
      useApp.getState().showToast('Alt-click (Option-click) to choose where to clone from first.');
      return false;
    }
    if (!this.offset || !this.s.aligned) this.offset = { x: this.source.x - p.x, y: this.source.y - p.y };
    this.snapshot = this.s.sampleMerged ? cloneCanvas(editor.getComposite(doc)) : cloneCanvas(editor.targetLayer()!.canvas);
    const size = Math.ceil(this.s.size);
    this.stamp = createCanvas(size, size);
    return true;
  }

  protected dab(d: Dab) {
    const ctx = this.ctx;
    if (!ctx || !this.snapshot || !this.offset || !this.stamp) return;
    const size = this.stamp.width;
    const sc = ctx2d(this.stamp);
    sc.globalCompositeOperation = 'copy';
    sc.drawImage(this.snapshot, -(d.x + this.offset.x - size / 2), -(d.y + this.offset.y - size / 2));
    sc.globalCompositeOperation = 'destination-in';
    sc.drawImage(tipMask('round', this.s.hardness), 0, 0, size, size);
    ctx.globalAlpha = this.s.flow * d.pressure;
    ctx.drawImage(this.stamp, d.x - size / 2, d.y - size / 2);
    this.grow(d.x, d.y, size);
  }

  overlay(ctx: CanvasRenderingContext2D, v: ViewInfo) {
    let src: { x: number; y: number } | null = this.source;
    if (this.offset && this.hoverPt) src = { x: this.hoverPt.x + this.offset.x, y: this.hoverPt.y + this.offset.y };
    if (!src) return;
    const s = toScreen(v, src.x, src.y);
    ctx.save();
    ctx.strokeStyle = '#fff';
    ctx.lineWidth = 3;
    const draw = () => {
      ctx.beginPath();
      ctx.moveTo(s.x - 8, s.y);
      ctx.lineTo(s.x + 8, s.y);
      ctx.moveTo(s.x, s.y - 8);
      ctx.lineTo(s.x, s.y + 8);
      ctx.stroke();
    };
    draw();
    ctx.strokeStyle = '#111';
    ctx.lineWidth = 1;
    draw();
    ctx.restore();
  }
}

/** Smudge pushes existing paint along the stroke. Works directly on the layer. */
export class SmudgeTool implements Tool {
  private layer: Layer | null = null;
  private before: HTMLCanvasElement | null = null;
  private carry: HTMLCanvasElement | null = null;
  private temp: HTMLCanvasElement | null = null;
  private spacer: DabSpacer | null = null;
  private dirty: Rect | null = null;

  private get s() {
    return useApp.getState().opts.smudge;
  }
  cursor() {
    return 'none';
  }
  brushSize() {
    return this.s.size;
  }

  down(p: PointerInfo) {
    const doc = editor.doc;
    const layer = editor.editableLayer();
    if (!doc || !layer) return;
    this.layer = layer;
    this.before = cloneCanvas(layer.canvas);
    const size = Math.max(2, Math.ceil(this.s.size));
    this.carry = createCanvas(size, size);
    this.temp = createCanvas(size, size);
    this.dirty = null;
    this.pick(p.x, p.y);
    this.spacer = new DabSpacer(() => Math.max(1, size * 0.08));
    this.spacer.add(p.x, p.y, normPressure(p.pointerType, p.pressure), () => {});
    editor.cancelHook = () => this.cancel();
  }

  private pick(x: number, y: number) {
    if (!this.carry || !this.layer) return;
    const size = this.carry.width;
    const c = ctx2d(this.carry);
    c.globalCompositeOperation = 'copy';
    c.drawImage(this.layer.canvas, -(x - size / 2), -(y - size / 2));
  }

  private dab(d: Dab) {
    const doc = editor.doc;
    if (!doc || !this.layer || !this.carry || !this.temp) return;
    const size = this.carry.width;
    const x0 = d.x - size / 2;
    const y0 = d.y - size / 2;
    const t = ctx2d(this.temp);
    t.globalCompositeOperation = 'copy';
    t.drawImage(this.carry, 0, 0);
    t.globalCompositeOperation = 'destination-in';
    t.drawImage(tipMask('round', this.s.hardness), 0, 0, size, size);
    if (doc.selection) t.drawImage(doc.selection.mask, -x0, -y0);
    const lctx = ctx2d(this.layer.canvas);
    lctx.save();
    lctx.globalAlpha = this.s.strength * (this.s.pressure ? d.pressure : 1);
    if (this.layer.alphaLock) lctx.globalCompositeOperation = 'source-atop';
    lctx.drawImage(this.temp, x0, y0);
    lctx.restore();
    this.pick(d.x, d.y);
    this.dirty = unionRect(this.dirty, { x: x0 - 1, y: y0 - 1, w: size + 2, h: size + 2 });
  }

  move(p: PointerInfo) {
    if (!this.spacer) return;
    const samples = p.coalesced && p.coalesced.length ? p.coalesced : [{ x: p.x, y: p.y, pressure: p.pressure }];
    for (const s of samples) this.spacer.add(s.x, s.y, normPressure(p.pointerType, s.pressure), (d) => this.dab(d));
    editor.invalidate();
  }

  up() {
    const doc = editor.doc;
    if (doc && this.layer && this.before && this.dirty) doc.pixelChange('Smudge', this.layer, this.before, this.dirty);
    this.reset();
    editor.changed();
  }

  private cancel() {
    if (this.layer && this.before) {
      const c = ctx2d(this.layer.canvas);
      c.save();
      c.globalCompositeOperation = 'copy';
      c.drawImage(this.before, 0, 0);
      c.restore();
    }
    this.reset();
  }

  private reset() {
    this.spacer = null;
    this.layer = null;
    this.before = null;
    editor.cancelHook = null;
  }
}
