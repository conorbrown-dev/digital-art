import { getPixels } from '../core/canvas';
import { editor } from '../core/editor';
import { floodMask } from '../core/floodfill';
import { Selection, type SelectMode } from '../core/selection';
import { useApp } from '../core/store';
import type { Point, Rect } from '../core/types';
import { snapPoint } from './snap';
import { toScreen, type PointerInfo, type Tool, type ViewInfo } from './types';

function modeFor(p: PointerInfo): SelectMode {
  if (p.shift && p.alt) return 'intersect';
  if (p.shift) return 'add';
  if (p.alt) return 'subtract';
  return useApp.getState().opts.select.mode;
}

function commit(mask: HTMLCanvasElement, mode: SelectMode, label: string) {
  const doc = editor.doc;
  if (!doc) return;
  let sel = Selection.combine(doc.selection, mask, mode);
  const feather = useApp.getState().opts.select.feather;
  if (sel && feather > 0) sel = sel.feather(feather);
  editor.setSelection(label, sel);
}

function dashed(ctx: CanvasRenderingContext2D, draw: () => void) {
  ctx.save();
  ctx.lineWidth = 1;
  ctx.strokeStyle = '#000';
  draw();
  ctx.stroke();
  ctx.setLineDash([4, 4]);
  ctx.strokeStyle = '#fff';
  ctx.stroke();
  ctx.restore();
}

/** Rectangle and ellipse marquee. */
export class MarqueeTool implements Tool {
  private start: Point | null = null;
  private end: Point | null = null;
  private mode: SelectMode = 'replace';
  private shiftAtStart = false;
  private moving: { last: Point; before: Selection | null } | null = null;

  constructor(private shape: 'rect' | 'ellipse') {}

  cursor() {
    return 'crosshair';
  }

  private rect(p?: PointerInfo): Rect | null {
    if (!this.start || !this.end) return null;
    let w = this.end.x - this.start.x;
    let h = this.end.y - this.start.y;
    if (p && p.shift && !this.shiftAtStart) {
      const m = Math.max(Math.abs(w), Math.abs(h));
      w = Math.sign(w || 1) * m;
      h = Math.sign(h || 1) * m;
    }
    return { x: Math.min(this.start.x, this.start.x + w), y: Math.min(this.start.y, this.start.y + h), w: Math.abs(w), h: Math.abs(h) };
  }

  down(p: PointerInfo) {
    const doc = editor.doc;
    if (!doc) return;
    this.mode = modeFor(p);
    this.shiftAtStart = p.shift;
    // Drag inside an existing selection (with no modifier) moves the outline.
    if (this.mode === 'replace' && doc.selection && !p.shift && !p.alt) {
      const a = doc.selection.alpha();
      const ix = Math.floor(p.x);
      const iy = Math.floor(p.y);
      if (ix >= 0 && iy >= 0 && ix < doc.width && iy < doc.height && a[iy * doc.width + ix] > 127) {
        this.moving = { last: { x: p.x, y: p.y }, before: doc.selection };
        return;
      }
    }
    const s = snapPoint(p.x, p.y);
    this.start = s;
    this.end = s;
  }

  move(p: PointerInfo) {
    const doc = editor.doc;
    if (this.moving && doc?.selection) {
      const dx = Math.round(p.x - this.moving.last.x);
      const dy = Math.round(p.y - this.moving.last.y);
      if (dx || dy) {
        doc.selection = doc.selection.translated(dx, dy);
        this.moving.last = { x: this.moving.last.x + dx, y: this.moving.last.y + dy };
        editor.invalidate(false);
      }
      return;
    }
    if (!this.start) return;
    this.end = snapPoint(p.x, p.y);
    editor.invalidate(false);
  }

  up(p: PointerInfo) {
    const doc = editor.doc;
    if (!doc) return;
    if (this.moving) {
      const before = this.moving.before;
      const after = doc.selection;
      this.moving = null;
      if (before !== after) {
        doc.history.push({
          label: 'Move selection',
          bytes: doc.width * doc.height * 4,
          undo: () => (doc.selection = before),
          redo: () => (doc.selection = after),
        });
      }
      editor.changed();
      return;
    }
    const r = this.rect(p);
    this.start = this.end = null;
    if (!r || r.w < 1 || r.h < 1) {
      if (this.mode === 'replace') editor.deselect();
      editor.invalidate(false);
      return;
    }
    const mask = this.shape === 'rect' ? Selection.rectMask(doc.width, doc.height, r) : Selection.ellipseMask(doc.width, doc.height, r);
    commit(mask, this.mode, this.shape === 'rect' ? 'Rectangle select' : 'Ellipse select');
  }

  overlay(ctx: CanvasRenderingContext2D, v: ViewInfo) {
    const r = this.rect();
    if (!r) return;
    const a = toScreen(v, r.x, r.y);
    const w = r.w * v.zoom;
    const h = r.h * v.zoom;
    dashed(ctx, () => {
      ctx.beginPath();
      if (this.shape === 'rect') ctx.rect(a.x + 0.5, a.y + 0.5, w, h);
      else ctx.ellipse(a.x + w / 2, a.y + h / 2, w / 2, h / 2, 0, 0, Math.PI * 2);
    });
    ctx.save();
    ctx.font = '11px Inter, sans-serif';
    ctx.fillStyle = 'rgba(0,0,0,0.7)';
    const label = `${Math.round(r.w)} × ${Math.round(r.h)}`;
    ctx.fillRect(a.x + w + 6, a.y + h + 6, ctx.measureText(label).width + 8, 16);
    ctx.fillStyle = '#fff';
    ctx.fillText(label, a.x + w + 10, a.y + h + 18);
    ctx.restore();
  }
}

/** Freehand lasso, or polygonal lasso when `polygon` is set. */
export class LassoTool implements Tool {
  private pts: Point[] = [];
  private mode: SelectMode = 'replace';
  private hoverPt: Point | null = null;
  constructor(private polygon: boolean) {}

  cursor() {
    return 'crosshair';
  }

  down(p: PointerInfo) {
    if (this.polygon) {
      if (!this.pts.length) {
        this.mode = modeFor(p);
        editor.cancelHook = () => this.reset();
      } else {
        const first = this.pts[0];
        const doc = editor.doc!;
        const closeDist = 8 / doc.view.zoom;
        if (p.doubleClick || (this.pts.length > 2 && Math.hypot(p.x - first.x, p.y - first.y) < closeDist)) {
          this.close();
          return;
        }
      }
      this.pts.push({ x: p.x, y: p.y });
      editor.invalidate(false);
      return;
    }
    this.mode = modeFor(p);
    this.pts = [{ x: p.x, y: p.y }];
  }

  move(p: PointerInfo) {
    if (this.polygon) return;
    if (!this.pts.length) return;
    this.pts.push({ x: p.x, y: p.y });
    editor.invalidate(false);
  }

  hover(p: PointerInfo) {
    if (this.polygon && this.pts.length) {
      this.hoverPt = { x: p.x, y: p.y };
      editor.invalidate(false);
    }
  }

  up() {
    if (this.polygon) return;
    if (this.pts.length < 3) {
      if (this.mode === 'replace') editor.deselect();
      this.reset();
      return;
    }
    this.close();
  }

  private close() {
    const doc = editor.doc;
    if (doc && this.pts.length > 2) commit(Selection.polygonMask(doc.width, doc.height, this.pts), this.mode, 'Lasso select');
    this.reset();
  }

  private reset() {
    this.pts = [];
    this.hoverPt = null;
    editor.cancelHook = null;
    editor.invalidate(false);
  }

  key(e: KeyboardEvent) {
    if (!this.polygon || !this.pts.length) return false;
    if (e.key === 'Enter') {
      this.close();
      return true;
    }
    if (e.key === 'Escape') {
      this.reset();
      return true;
    }
    if (e.key === 'Backspace') {
      this.pts.pop();
      editor.invalidate(false);
      return true;
    }
    return false;
  }

  deactivate() {
    this.reset();
  }

  overlay(ctx: CanvasRenderingContext2D, v: ViewInfo) {
    if (!this.pts.length) return;
    dashed(ctx, () => {
      ctx.beginPath();
      this.pts.forEach((pt, i) => {
        const s = toScreen(v, pt.x, pt.y);
        if (i) ctx.lineTo(s.x, s.y);
        else ctx.moveTo(s.x, s.y);
      });
      if (this.hoverPt) {
        const s = toScreen(v, this.hoverPt.x, this.hoverPt.y);
        ctx.lineTo(s.x, s.y);
      }
    });
    if (this.polygon) {
      const s = toScreen(v, this.pts[0].x, this.pts[0].y);
      ctx.save();
      ctx.strokeStyle = '#ff9138';
      ctx.beginPath();
      ctx.arc(s.x, s.y, 5, 0, Math.PI * 2);
      ctx.stroke();
      ctx.restore();
    }
  }
}

/** Magic wand: select similar colours. */
export class WandTool implements Tool {
  cursor() {
    return 'crosshair';
  }
  down(p: PointerInfo) {
    const doc = editor.doc;
    if (!doc) return;
    const o = useApp.getState().opts.wand;
    const src = o.sampleMerged ? editor.getComposite(doc) : doc.active?.canvas;
    if (!src) return;
    const mask = floodMask(getPixels(src), p.x, p.y, { tolerance: o.tolerance, contiguous: o.contiguous });
    commit(Selection.fromAlpha(doc.width, doc.height, mask), modeFor(p), 'Magic wand');
  }
}
