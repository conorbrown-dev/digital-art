import type { GridSettings } from './types';

const SQRT3 = Math.sqrt(3);

/** Trace grid lines in document coordinates onto ctx (caller sets the transform and stroke). */
export function traceGrid(ctx: CanvasRenderingContext2D, g: GridSettings, w: number, h: number) {
  const s = g.size;
  if (s < 2) return;
  ctx.beginPath();
  if (g.type === 'square') {
    const x0 = (((g.offsetX % s) + s) % s);
    const y0 = (((g.offsetY % s) + s) % s);
    for (let x = x0; x <= w + 0.01; x += s) {
      ctx.moveTo(x, 0);
      ctx.lineTo(x, h);
    }
    for (let y = y0; y <= h + 0.01; y += s) {
      ctx.moveTo(0, y);
      ctx.lineTo(w, y);
    }
    return;
  }
  if (g.type === 'hex-pointy') {
    // Pointy-top: flat-to-flat width = s.
    const r = s / SQRT3; // circumradius
    const rowH = r * 1.5;
    for (let row = -1; row * rowH < h + r * 2; row++) {
      const cy = g.offsetY + row * rowH + r;
      const shift = row % 2 ? s / 2 : 0;
      for (let col = -1; col * s < w + s; col++) {
        const cx = g.offsetX + col * s + shift + s / 2;
        hexPath(ctx, cx, cy, r, -Math.PI / 2);
      }
    }
    return;
  }
  if (g.type === 'hex-flat') {
    // Flat-top: flat-to-flat height = s.
    const r = s / SQRT3;
    const colW = r * 1.5;
    for (let col = -1; col * colW < w + r * 2; col++) {
      const cx = g.offsetX + col * colW + r;
      const shift = col % 2 ? s / 2 : 0;
      for (let row = -1; row * s < h + s; row++) {
        const cy = g.offsetY + row * s + shift + s / 2;
        hexPath(ctx, cx, cy, r, 0);
      }
    }
  }
}

function hexPath(ctx: CanvasRenderingContext2D, cx: number, cy: number, r: number, rot: number) {
  // Only three edges per hex are needed to tile without drawing every line twice.
  for (let i = 0; i < 6; i++) {
    const a0 = rot + (i * Math.PI) / 3;
    const a1 = rot + ((i + 1) * Math.PI) / 3;
    if (i > 2) continue;
    ctx.moveTo(cx + Math.cos(a0) * r, cy + Math.sin(a0) * r);
    ctx.lineTo(cx + Math.cos(a1) * r, cy + Math.sin(a1) * r);
  }
}

/** Draw the grid into a document-sized context (used when baking to a layer). */
export function drawGridLayer(ctx: CanvasRenderingContext2D, g: GridSettings, w: number, h: number) {
  ctx.save();
  ctx.strokeStyle = g.color;
  ctx.globalAlpha = g.opacity;
  ctx.lineWidth = g.lineWidth;
  traceGrid(ctx, g, w, h);
  ctx.stroke();
  ctx.restore();
}
