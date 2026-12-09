import { clampRect, cloneCanvas, createCanvas, ctx2d, getPixels, putPixels, unionRect } from '../core/canvas';
import { editor } from '../core/editor';
import { maskBounds } from '../core/outline';
import { Selection } from '../core/selection';
import { renderText } from '../core/text';
import type { Layer, Point, Rect } from '../core/types';
import { toScreen, type PointerInfo, type Tool, type ViewInfo } from './types';

interface Lift {
  layer: Layer;
  before: HTMLCanvasElement;
  base: HTMLCanvasElement;
  float: HTMLCanvasElement;
  preview: HTMLCanvasElement;
  sel: Selection | null;
}

/** Lift the selected pixels (or the whole layer) off a layer. */
function lift(layer: Layer, sel: Selection | null, duplicate: boolean): Lift {
  const before = cloneCanvas(layer.canvas);
  const float = cloneCanvas(before);
  const base = createCanvas(before.width, before.height);
  if (sel) {
    const f = ctx2d(float);
    f.globalCompositeOperation = 'destination-in';
    f.drawImage(sel.mask, 0, 0);
    const b = ctx2d(base);
    b.drawImage(before, 0, 0);
    if (!duplicate) {
      b.globalCompositeOperation = 'destination-out';
      b.drawImage(sel.mask, 0, 0);
    }
  } else if (duplicate) ctx2d(base).drawImage(before, 0, 0);
  return { layer, before, base, float, preview: createCanvas(before.width, before.height), sel };
}

/** Write the result to the layer and record one undo step covering pixels and selection. */
function commitLift(l: Lift, label: string, result: HTMLCanvasElement, newSel: Selection | null, dirty: Rect) {
  const doc = editor.doc;
  if (!doc) return;
  const r = clampRect(dirty, doc.width, doc.height) ?? { x: 0, y: 0, w: doc.width, h: doc.height };
  const beforeImg = getPixels(l.before, r);
  const ctx = ctx2d(l.layer.canvas);
  ctx.save();
  ctx.globalCompositeOperation = 'copy';
  ctx.drawImage(result, 0, 0);
  ctx.restore();
  const afterImg = getPixels(l.layer.canvas, r);
  const target = l.layer.canvas;
  const selBefore = doc.selection;
  doc.selection = newSel;
  doc.history.push({
    label,
    bytes: r.w * r.h * 8,
    undo: () => {
      putPixels(target, beforeImg, r.x, r.y);
      doc.selection = selBefore;
    },
    redo: () => {
      putPixels(target, afterImg, r.x, r.y);
      doc.selection = newSel;
    },
  });
  doc.dirty = true;
}

export class MoveTool implements Tool {
  private lift: Lift | null = null;
  private start: Point | null = null;
  private dx = 0;
  private dy = 0;
  private text: { layer: Layer; x: number; y: number; before: ReturnType<typeof editor.beginPropEdit> } | null = null;

  cursor() {
    return 'move';
  }

  down(p: PointerInfo) {
    const doc = editor.doc;
    const layer = editor.editableLayer({ allowText: true });
    if (!doc || !layer) return;
    this.start = { x: p.x, y: p.y };
    this.dx = this.dy = 0;
    if (layer.text && !doc.selection) {
      this.text = { layer, x: layer.text.x, y: layer.text.y, before: editor.beginPropEdit() };
      return;
    }
    const l = editor.editableLayer();
    if (!l) return;
    this.lift = lift(l, doc.selection, p.alt);
    editor.cancelHook = () => this.reset();
  }

  private render() {
    const l = this.lift!;
    const ctx = ctx2d(l.preview);
    ctx.globalCompositeOperation = 'copy';
    ctx.drawImage(l.base, 0, 0);
    ctx.globalCompositeOperation = 'source-over';
    ctx.drawImage(l.float, this.dx, this.dy);
  }

  move(p: PointerInfo) {
    if (!this.start) return;
    let dx = Math.round(p.x - this.start.x);
    let dy = Math.round(p.y - this.start.y);
    if (p.shift) {
      if (Math.abs(dx) > Math.abs(dy)) dy = 0;
      else dx = 0;
    }
    this.dx = dx;
    this.dy = dy;
    if (this.text) {
      this.text.layer.text!.x = this.text.x + dx;
      this.text.layer.text!.y = this.text.y + dy;
      renderText(this.text.layer);
      editor.invalidate();
      return;
    }
    if (!this.lift) return;
    this.render();
    editor.live.preview = { layerId: this.lift.layer.id, canvas: this.lift.preview };
    editor.selectionOffset = this.lift.sel ? { x: dx, y: dy } : null;
    editor.invalidate();
  }

  up() {
    if (this.text) {
      if (this.dx || this.dy) editor.commitPropEdit(this.text.before, 'Move text');
      this.text = null;
      this.start = null;
      return;
    }
    if (this.lift && (this.dx || this.dy)) this.apply('Move');
    this.reset();
    editor.changed();
  }

  private apply(label: string) {
    const l = this.lift!;
    const doc = editor.doc!;
    this.render();
    const sel = l.sel ? l.sel.translated(this.dx, this.dy) : null;
    const dirty = l.sel
      ? unionRect(l.sel.bounds, { ...l.sel.bounds, x: l.sel.bounds.x + this.dx, y: l.sel.bounds.y + this.dy })!
      : { x: 0, y: 0, w: doc.width, h: doc.height };
    commitLift(l, label, l.preview, sel, dirty);
  }

  private reset() {
    this.lift = null;
    this.start = null;
    editor.live.preview = null;
    editor.selectionOffset = null;
    editor.cancelHook = null;
  }

  key(e: KeyboardEvent) {
    const step = e.shiftKey ? 10 : 1;
    const dirs: Record<string, [number, number]> = { ArrowLeft: [-step, 0], ArrowRight: [step, 0], ArrowUp: [0, -step], ArrowDown: [0, step] };
    const d = dirs[e.key];
    if (!d) return false;
    const doc = editor.doc;
    const layer = editor.editableLayer({ allowText: true });
    if (!doc || !layer) return true;
    if (layer.text && !doc.selection) {
      editor.setLayerProps(layer.id, { text: { ...layer.text, x: layer.text.x + d[0], y: layer.text.y + d[1] } }, 'Nudge text');
      return true;
    }
    const l = editor.editableLayer();
    if (!l) return true;
    this.lift = lift(l, doc.selection, false);
    this.dx = d[0];
    this.dy = d[1];
    this.apply('Nudge');
    this.reset();
    editor.changed();
    return true;
  }
}

type Handle = { hx: number; hy: number } | 'move' | 'rotate';

/** Free transform: scale, rotate and move the selection or layer with handles. */
export class TransformTool implements Tool {
  private lift: Lift | null = null;
  private src: HTMLCanvasElement | null = null;
  private orig: Rect | null = null;
  private box = { cx: 0, cy: 0, w: 0, h: 0, angle: 0, flipX: false, flipY: false };
  private drag: { handle: Handle; start: Point; box: TransformTool['box'] } | null = null;
  private zoom = 1;

  /** Called by the editor command (Ctrl+T). Returns false if nothing to transform. */
  begin(): boolean {
    const doc = editor.doc;
    const layer = editor.editableLayer();
    if (!doc || !layer) return false;
    const l = lift(layer, doc.selection, false);
    const img = getPixels(l.float);
    const b = maskBounds(img.data, img.width, img.height, 4, 3, 1);
    if (!b) {
      editor.cancelHook = null;
      return false;
    }
    this.lift = l;
    this.orig = b;
    this.src = createCanvas(b.w, b.h);
    ctx2d(this.src).drawImage(l.float, -b.x, -b.y);
    this.box = { cx: b.x + b.w / 2, cy: b.y + b.h / 2, w: b.w, h: b.h, angle: 0, flipX: false, flipY: false };
    editor.cancelHook = () => this.cancel();
    this.render();
    return true;
  }

  get active() {
    return !!this.lift;
  }

  get state() {
    return this.box;
  }

  setBox(patch: Partial<TransformTool['box']>) {
    if (!this.lift) return;
    Object.assign(this.box, patch);
    this.render();
  }

  private draw(ctx: CanvasRenderingContext2D) {
    const b = this.box;
    ctx.save();
    ctx.imageSmoothingQuality = 'high';
    ctx.translate(b.cx, b.cy);
    ctx.rotate(b.angle);
    ctx.scale(b.flipX ? -1 : 1, b.flipY ? -1 : 1);
    ctx.drawImage(this.src!, -b.w / 2, -b.h / 2, b.w, b.h);
    ctx.restore();
  }

  private render() {
    const l = this.lift;
    if (!l) return;
    const ctx = ctx2d(l.preview);
    ctx.save();
    ctx.globalCompositeOperation = 'copy';
    ctx.drawImage(l.base, 0, 0);
    ctx.restore();
    this.draw(ctx);
    editor.live.preview = { layerId: l.layer.id, canvas: l.preview };
    editor.selectionOffset = null;
    editor.hideSelection = true;
    editor.invalidate();
  }

  apply() {
    const l = this.lift;
    const doc = editor.doc;
    if (!l || !doc || !this.orig) return;
    let sel: Selection | null = null;
    if (l.sel) {
      const m = createCanvas(doc.width, doc.height);
      this.draw(ctx2d(m));
      sel = Selection.fromMask(m);
    }
    const corners = this.corners();
    const xs = corners.map((c) => c.x);
    const ys = corners.map((c) => c.y);
    const nb = { x: Math.min(...xs) - 2, y: Math.min(...ys) - 2, w: Math.max(...xs) - Math.min(...xs) + 4, h: Math.max(...ys) - Math.min(...ys) + 4 };
    commitLift(l, 'Transform', l.preview, sel, unionRect(this.orig, nb)!);
    this.end();
    editor.changed();
  }

  cancel() {
    this.end();
    editor.invalidate();
  }

  private end() {
    this.lift = null;
    this.src = null;
    this.drag = null;
    editor.live.preview = null;
    editor.hideSelection = false;
    editor.cancelHook = null;
  }

  private corners(): Point[] {
    const b = this.box;
    const cos = Math.cos(b.angle);
    const sin = Math.sin(b.angle);
    return [
      [-1, -1],
      [1, -1],
      [1, 1],
      [-1, 1],
    ].map(([x, y]) => {
      const lx = (x * b.w) / 2;
      const ly = (y * b.h) / 2;
      return { x: b.cx + lx * cos - ly * sin, y: b.cy + lx * sin + ly * cos };
    });
  }

  private toLocal(p: Point, b = this.box): Point {
    const dx = p.x - b.cx;
    const dy = p.y - b.cy;
    const cos = Math.cos(-b.angle);
    const sin = Math.sin(-b.angle);
    return { x: dx * cos - dy * sin, y: dx * sin + dy * cos };
  }

  private hit(p: Point): Handle {
    const b = this.box;
    const q = this.toLocal(p);
    const tol = 8 / this.zoom;
    for (const hx of [-1, 0, 1])
      for (const hy of [-1, 0, 1]) {
        if (!hx && !hy) continue;
        if (Math.abs(q.x - (hx * b.w) / 2) < tol && Math.abs(q.y - (hy * b.h) / 2) < tol) return { hx, hy };
      }
    if (Math.abs(q.x) <= b.w / 2 && Math.abs(q.y) <= b.h / 2) return 'move';
    return 'rotate';
  }

  cursor() {
    return 'default';
  }

  down(p: PointerInfo) {
    if (!this.lift) {
      if (!this.begin()) return;
    }
    if (p.doubleClick) {
      this.apply();
      return;
    }
    this.drag = { handle: this.hit(p), start: { x: p.x, y: p.y }, box: { ...this.box } };
  }

  move(p: PointerInfo) {
    const d = this.drag;
    if (!d) return;
    const b0 = d.box;
    if (d.handle === 'move') {
      this.box.cx = b0.cx + (p.x - d.start.x);
      this.box.cy = b0.cy + (p.y - d.start.y);
    } else if (d.handle === 'rotate') {
      const a0 = Math.atan2(d.start.y - b0.cy, d.start.x - b0.cx);
      const a1 = Math.atan2(p.y - b0.cy, p.x - b0.cx);
      let a = b0.angle + (a1 - a0);
      if (p.shift) a = Math.round(a / (Math.PI / 12)) * (Math.PI / 12);
      this.box.angle = a;
    } else {
      const { hx, hy } = d.handle;
      const q = this.toLocal(p, b0);
      const ax = (-hx * b0.w) / 2;
      const ay = (-hy * b0.h) / 2;
      let w = hx ? Math.max(1, (q.x - ax) * hx) : b0.w;
      let h = hy ? Math.max(1, (q.y - ay) * hy) : b0.h;
      // Corners keep proportions unless Shift is held (like current Photoshop).
      if (hx && hy && !p.shift) {
        const f = Math.max(w / b0.w, h / b0.h);
        w = b0.w * f;
        h = b0.h * f;
      }
      if (p.alt) {
        // Scale from the centre.
        this.box.w = hx ? Math.max(1, b0.w + 2 * (w - b0.w)) : b0.w;
        this.box.h = hy ? Math.max(1, b0.h + 2 * (h - b0.h)) : b0.h;
        this.box.cx = b0.cx;
        this.box.cy = b0.cy;
      } else {
        const clx = hx ? ax + (hx * w) / 2 : 0;
        const cly = hy ? ay + (hy * h) / 2 : 0;
        const cos = Math.cos(b0.angle);
        const sin = Math.sin(b0.angle);
        this.box.cx = b0.cx + clx * cos - cly * sin;
        this.box.cy = b0.cy + clx * sin + cly * cos;
        this.box.w = w;
        this.box.h = h;
      }
    }
    this.render();
  }

  up() {
    this.drag = null;
    editor.changed();
  }

  key(e: KeyboardEvent) {
    if (!this.lift) return false;
    if (e.key === 'Enter') {
      this.apply();
      return true;
    }
    if (e.key === 'Escape') {
      this.cancel();
      return true;
    }
    return false;
  }

  deactivate() {
    if (this.lift) this.apply();
  }

  overlay(ctx: CanvasRenderingContext2D, v: ViewInfo) {
    this.zoom = v.zoom;
    if (!this.lift) return;
    const pts = this.corners().map((c) => toScreen(v, c.x, c.y));
    ctx.save();
    ctx.strokeStyle = '#ff9138';
    ctx.lineWidth = 1.5;
    ctx.beginPath();
    pts.forEach((p, i) => (i ? ctx.lineTo(p.x, p.y) : ctx.moveTo(p.x, p.y)));
    ctx.closePath();
    ctx.stroke();
    const mids = pts.map((p, i) => ({ x: (p.x + pts[(i + 1) % 4].x) / 2, y: (p.y + pts[(i + 1) % 4].y) / 2 }));
    ctx.fillStyle = '#fff';
    for (const h of [...pts, ...mids]) {
      ctx.fillRect(h.x - 4, h.y - 4, 8, 8);
      ctx.strokeRect(h.x - 4, h.y - 4, 8, 8);
    }
    ctx.restore();
  }
}
