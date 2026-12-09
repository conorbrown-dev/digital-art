import { cloneCanvas, createCanvas, ctx2d } from '../core/canvas';
import { editor } from '../core/editor';
import { useApp, type ShapeKind } from '../core/store';
import type { Point, Rect } from '../core/types';
import { snapPoint } from './snap';
import { type PointerInfo, type Tool, type ViewInfo } from './types';

export const SHAPES: { value: ShapeKind; label: string }[] = [
  { value: 'rect', label: 'Rectangle' },
  { value: 'rounded', label: 'Rounded rectangle' },
  { value: 'ellipse', label: 'Ellipse' },
  { value: 'line', label: 'Line' },
  { value: 'arrow', label: 'Arrow' },
  { value: 'polygon', label: 'Polygon' },
  { value: 'star', label: 'Star' },
  { value: 'compass', label: 'Compass rose' },
  { value: 'mountain', label: 'Mountain (map)' },
];

export interface ShapeStyle {
  fill: string | null;
  stroke: string | null;
  strokeWidth: number;
  sides: number;
  radius: number;
}

function polygonPath(ctx: CanvasRenderingContext2D, r: Rect, sides: number, inner: number | null) {
  const cx = r.x + r.w / 2;
  const cy = r.y + r.h / 2;
  const n = Math.max(3, sides);
  const count = inner ? n * 2 : n;
  ctx.beginPath();
  for (let i = 0; i < count; i++) {
    const a = (i / count) * Math.PI * 2 - Math.PI / 2;
    const k = inner && i % 2 ? inner : 1;
    const x = cx + (Math.cos(a) * r.w * k) / 2;
    const y = cy + (Math.sin(a) * r.h * k) / 2;
    if (i) ctx.lineTo(x, y);
    else ctx.moveTo(x, y);
  }
  ctx.closePath();
}

/** Draw a shape between two points. Used for both the preview and the final pixels. */
export function drawShape(ctx: CanvasRenderingContext2D, kind: ShapeKind, a: Point, b: Point, st: ShapeStyle) {
  const r: Rect = { x: Math.min(a.x, b.x), y: Math.min(a.y, b.y), w: Math.abs(b.x - a.x), h: Math.abs(b.y - a.y) };
  ctx.save();
  ctx.lineWidth = st.strokeWidth;
  ctx.lineJoin = 'round';
  ctx.lineCap = 'round';
  const paint = () => {
    if (st.fill) {
      ctx.fillStyle = st.fill;
      ctx.fill();
    }
    if (st.stroke) {
      ctx.strokeStyle = st.stroke;
      ctx.stroke();
    }
  };
  switch (kind) {
    case 'rect':
      ctx.beginPath();
      ctx.rect(r.x, r.y, r.w, r.h);
      paint();
      break;
    case 'rounded':
      ctx.beginPath();
      ctx.roundRect(r.x, r.y, r.w, r.h, Math.min(st.radius, r.w / 2, r.h / 2));
      paint();
      break;
    case 'ellipse':
      ctx.beginPath();
      ctx.ellipse(r.x + r.w / 2, r.y + r.h / 2, r.w / 2, r.h / 2, 0, 0, Math.PI * 2);
      paint();
      break;
    case 'line':
    case 'arrow': {
      const color = st.stroke ?? st.fill ?? '#000';
      ctx.strokeStyle = color;
      ctx.fillStyle = color;
      const lw = Math.max(1, st.strokeWidth);
      const ang = Math.atan2(b.y - a.y, b.x - a.x);
      const head = kind === 'arrow' ? lw * 4 + 6 : 0;
      ctx.beginPath();
      ctx.moveTo(a.x, a.y);
      ctx.lineTo(b.x - Math.cos(ang) * head * 0.8, b.y - Math.sin(ang) * head * 0.8);
      ctx.lineWidth = lw;
      ctx.stroke();
      if (kind === 'arrow') {
        ctx.beginPath();
        ctx.moveTo(b.x, b.y);
        ctx.lineTo(b.x - Math.cos(ang - 0.45) * head, b.y - Math.sin(ang - 0.45) * head);
        ctx.lineTo(b.x - Math.cos(ang + 0.45) * head, b.y - Math.sin(ang + 0.45) * head);
        ctx.closePath();
        ctx.fill();
      }
      break;
    }
    case 'polygon':
      polygonPath(ctx, r, st.sides, null);
      paint();
      break;
    case 'star':
      polygonPath(ctx, r, st.sides, 0.45);
      paint();
      break;
    case 'compass': {
      const fill = st.fill ?? '#222';
      const light = st.stroke && st.fill ? st.stroke : '#f4ead2';
      const cx = r.x + r.w / 2;
      const cy = r.y + r.h / 2;
      const R = Math.min(r.w, r.h) / 2;
      ctx.lineWidth = Math.max(1, R / 60);
      ctx.strokeStyle = fill;
      ctx.beginPath();
      ctx.arc(cx, cy, R * 0.62, 0, Math.PI * 2);
      ctx.stroke();
      ctx.beginPath();
      ctx.arc(cx, cy, R * 0.56, 0, Math.PI * 2);
      ctx.stroke();
      const point = (ang: number, len: number, wid: number) => {
        for (const side of [-1, 1]) {
          ctx.beginPath();
          ctx.moveTo(cx, cy);
          ctx.lineTo(cx + Math.cos(ang) * len, cy + Math.sin(ang) * len);
          ctx.lineTo(cx + Math.cos(ang + side * Math.PI / 2) * wid, cy + Math.sin(ang + side * Math.PI / 2) * wid);
          ctx.closePath();
          ctx.fillStyle = side < 0 ? fill : light;
          ctx.fill();
          ctx.stroke();
        }
      };
      for (let i = 0; i < 4; i++) point(Math.PI / 4 + (i * Math.PI) / 2, R * 0.6, R * 0.08);
      for (let i = 0; i < 4; i++) point(-Math.PI / 2 + (i * Math.PI) / 2, R * 0.92, R * 0.12);
      ctx.fillStyle = fill;
      ctx.font = `700 ${Math.round(R * 0.2)}px Cinzel, Georgia, serif`;
      ctx.textAlign = 'center';
      ctx.textBaseline = 'bottom';
      ctx.fillText('N', cx, cy - R * 0.93);
      break;
    }
    case 'mountain': {
      const ink = st.stroke && st.fill ? st.stroke : st.fill ?? '#3b2f22';
      const base = r.y + r.h;
      const peak = { x: r.x + r.w * 0.48, y: r.y };
      ctx.lineWidth = Math.max(1.5, r.w / 30);
      ctx.strokeStyle = ink;
      if (st.fill && st.stroke) {
        ctx.beginPath();
        ctx.moveTo(r.x, base);
        ctx.lineTo(peak.x, peak.y);
        ctx.lineTo(r.x + r.w, base);
        ctx.closePath();
        ctx.fillStyle = st.fill;
        ctx.fill();
      }
      ctx.beginPath();
      ctx.moveTo(r.x, base);
      ctx.lineTo(peak.x, peak.y);
      ctx.lineTo(r.x + r.w, base);
      ctx.stroke();
      // Hatching on the shadow side.
      ctx.lineWidth = Math.max(1, r.w / 60);
      for (let i = 1; i < 6; i++) {
        const t = i / 6;
        const x0 = peak.x + (r.x + r.w - peak.x) * t;
        const y0 = peak.y + (base - peak.y) * t;
        ctx.beginPath();
        ctx.moveTo(x0, y0);
        ctx.lineTo(x0 - r.w * 0.12, Math.min(base, y0 + r.h * 0.22));
        ctx.stroke();
      }
      break;
    }
  }
  ctx.restore();
}

export function currentShapeStyle(): ShapeStyle {
  const s = useApp.getState();
  const o = s.opts.shape;
  return {
    fill: o.fill ? s.primary : null,
    stroke: o.stroke ? (o.fill ? s.secondary : s.primary) : null,
    strokeWidth: o.strokeWidth,
    sides: o.sides,
    radius: o.radius,
  };
}

export class ShapeTool implements Tool {
  private a: Point | null = null;
  private b: Point | null = null;

  cursor() {
    return 'crosshair';
  }

  private constrain(p: PointerInfo): Point {
    const pt = snapPoint(p.x, p.y);
    if (!this.a || !p.shift) return pt;
    const kind = useApp.getState().opts.shape.kind;
    const dx = pt.x - this.a.x;
    const dy = pt.y - this.a.y;
    if (kind === 'line' || kind === 'arrow') {
      const ang = Math.round(Math.atan2(dy, dx) / (Math.PI / 4)) * (Math.PI / 4);
      const d = Math.hypot(dx, dy);
      return { x: this.a.x + Math.cos(ang) * d, y: this.a.y + Math.sin(ang) * d };
    }
    const m = Math.max(Math.abs(dx), Math.abs(dy));
    return { x: this.a.x + Math.sign(dx || 1) * m, y: this.a.y + Math.sign(dy || 1) * m };
  }

  down(p: PointerInfo) {
    const o = useApp.getState().opts.shape;
    if (!o.newLayer && !editor.editableLayer()) return;
    this.a = snapPoint(p.x, p.y);
    this.b = this.a;
    editor.cancelHook = () => {
      this.a = this.b = null;
    };
  }

  move(p: PointerInfo) {
    if (!this.a) return;
    this.b = this.constrain(p);
    editor.invalidate(false);
  }

  up(p: PointerInfo) {
    const doc = editor.doc;
    if (!doc || !this.a) return;
    this.b = this.constrain(p);
    const a = this.a;
    const b = this.b;
    this.a = this.b = null;
    editor.cancelHook = null;
    if (Math.hypot(b.x - a.x, b.y - a.y) < 2) {
      editor.invalidate(false);
      return;
    }
    const o = useApp.getState().opts.shape;
    const shape = createCanvas(doc.width, doc.height);
    const sctx = ctx2d(shape);
    drawShape(sctx, o.kind, a, b, currentShapeStyle());
    if (doc.selection) {
      sctx.globalCompositeOperation = 'destination-in';
      sctx.drawImage(doc.selection.mask, 0, 0);
    }
    const label = SHAPES.find((s) => s.value === o.kind)?.label ?? 'Shape';
    if (o.newLayer) {
      editor.addLayerFromCanvas(label, shape);
      return;
    }
    const layer = editor.editableLayer();
    if (!layer) return;
    const before = cloneCanvas(layer.canvas);
    const ctx = ctx2d(layer.canvas);
    ctx.save();
    if (layer.alphaLock) ctx.globalCompositeOperation = 'source-atop';
    ctx.drawImage(shape, 0, 0);
    ctx.restore();
    const pad = o.strokeWidth + 4;
    doc.pixelChange(label, layer, before, {
      x: Math.min(a.x, b.x) - pad,
      y: Math.min(a.y, b.y) - pad - Math.abs(b.y - a.y) * 0.2,
      w: Math.abs(b.x - a.x) + pad * 2,
      h: Math.abs(b.y - a.y) * 1.4 + pad * 2,
    });
    editor.changed();
  }

  overlay(ctx: CanvasRenderingContext2D, v: ViewInfo) {
    if (!this.a || !this.b) return;
    ctx.save();
    ctx.setTransform(ctx.getTransform().multiply(new DOMMatrix([v.zoom, 0, 0, v.zoom, v.panX, v.panY])));
    drawShape(ctx, useApp.getState().opts.shape.kind, this.a, this.b, currentShapeStyle());
    ctx.restore();
  }
}
