import { editor } from '../core/editor';
import type { Point, Rect } from '../core/types';
import { toScreen, type PointerInfo, type Tool, type ViewInfo } from './types';

type Grip = 'move' | 'new' | { gx: number; gy: number };

export class CropTool implements Tool {
  rect: Rect | null = null;
  private drag: { grip: Grip; start: Point; rect: Rect | null } | null = null;
  private zoom = 1;
  /** Width / height, or 0 for free. */
  aspect = 0;

  cursor() {
    return 'crosshair';
  }

  private grip(p: Point): Grip {
    const r = this.rect;
    if (!r) return 'new';
    const tol = 10 / this.zoom;
    for (const gx of [0, 0.5, 1])
      for (const gy of [0, 0.5, 1]) {
        if (gx === 0.5 && gy === 0.5) continue;
        if (Math.abs(p.x - (r.x + r.w * gx)) < tol && Math.abs(p.y - (r.y + r.h * gy)) < tol) return { gx, gy };
      }
    if (p.x > r.x && p.x < r.x + r.w && p.y > r.y && p.y < r.y + r.h) return 'move';
    return 'new';
  }

  down(p: PointerInfo) {
    if (!editor.doc) return;
    if (p.doubleClick && this.rect) {
      this.apply();
      return;
    }
    this.drag = { grip: this.grip(p), start: { x: p.x, y: p.y }, rect: this.rect ? { ...this.rect } : null };
    editor.cancelHook = () => this.cancel();
  }

  move(p: PointerInfo) {
    const d = this.drag;
    if (!d) return;
    const dx = p.x - d.start.x;
    const dy = p.y - d.start.y;
    if (d.grip === 'new') {
      let w = dx;
      let h = dy;
      if (this.aspect) h = (Math.sign(dy || 1) * Math.abs(w)) / this.aspect;
      this.rect = { x: Math.min(d.start.x, d.start.x + w), y: Math.min(d.start.y, d.start.y + h), w: Math.abs(w), h: Math.abs(h) };
    } else if (d.grip === 'move' && d.rect) {
      this.rect = { ...d.rect, x: d.rect.x + dx, y: d.rect.y + dy };
    } else if (typeof d.grip === 'object' && d.rect) {
      const r = { ...d.rect };
      const { gx, gy } = d.grip;
      let x0 = r.x, y0 = r.y, x1 = r.x + r.w, y1 = r.y + r.h;
      if (gx === 0) x0 += dx;
      if (gx === 1) x1 += dx;
      if (gy === 0) y0 += dy;
      if (gy === 1) y1 += dy;
      let w = Math.abs(x1 - x0);
      let h = Math.abs(y1 - y0);
      if (this.aspect && gx !== 0.5 && gy !== 0.5) {
        h = w / this.aspect;
        if (gy === 0) y0 = y1 - h;
        else y1 = y0 + h;
      }
      this.rect = { x: Math.min(x0, x1), y: Math.min(y0, y1), w, h };
    }
    editor.invalidate(false);
  }

  up() {
    this.drag = null;
    if (this.rect && (this.rect.w < 2 || this.rect.h < 2)) this.rect = null;
    editor.changed();
  }

  apply() {
    if (this.rect) editor.crop(this.rect);
    this.cancel();
  }

  cancel() {
    this.rect = null;
    this.drag = null;
    editor.cancelHook = null;
    editor.changed();
  }

  key(e: KeyboardEvent) {
    if (!this.rect) return false;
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
    this.rect = null;
  }

  overlay(ctx: CanvasRenderingContext2D, v: ViewInfo) {
    this.zoom = v.zoom;
    const doc = editor.doc;
    const r = this.rect;
    if (!doc || !r) return;
    const a = toScreen(v, r.x, r.y);
    const w = r.w * v.zoom;
    const h = r.h * v.zoom;
    const tl = toScreen(v, 0, 0);
    ctx.save();
    ctx.fillStyle = 'rgba(0,0,0,0.55)';
    ctx.beginPath();
    ctx.rect(tl.x, tl.y, doc.width * v.zoom, doc.height * v.zoom);
    ctx.rect(a.x, a.y, w, h);
    ctx.fill('evenodd');
    ctx.strokeStyle = '#fff';
    ctx.lineWidth = 1;
    ctx.strokeRect(a.x + 0.5, a.y + 0.5, w, h);
    // Rule of thirds.
    ctx.strokeStyle = 'rgba(255,255,255,0.35)';
    ctx.beginPath();
    for (const t of [1 / 3, 2 / 3]) {
      ctx.moveTo(a.x + w * t, a.y);
      ctx.lineTo(a.x + w * t, a.y + h);
      ctx.moveTo(a.x, a.y + h * t);
      ctx.lineTo(a.x + w, a.y + h * t);
    }
    ctx.stroke();
    ctx.fillStyle = '#fff';
    for (const gx of [0, 0.5, 1])
      for (const gy of [0, 0.5, 1]) {
        if (gx === 0.5 && gy === 0.5) continue;
        ctx.fillRect(a.x + w * gx - 4, a.y + h * gy - 4, 8, 8);
      }
    ctx.font = '11px Inter, sans-serif';
    ctx.fillText(`${Math.round(r.w)} × ${Math.round(r.h)}  ·  Enter to crop, Esc to cancel`, a.x, a.y - 8);
    ctx.restore();
  }
}
