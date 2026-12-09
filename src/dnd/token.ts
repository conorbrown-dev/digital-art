import { createCanvas, ctx2d } from '../core/canvas';

export type TokenShape = 'circle' | 'square' | 'hex';

export interface TokenOptions {
  size: number;
  shape: TokenShape;
  ringColor: string;
  ringWidth: number;
  /** Background behind the art (shows through transparent areas). */
  background: string | null;
  /** Art placement: scale relative to "cover" and offset in token pixels. */
  scale: number;
  offsetX: number;
  offsetY: number;
  /** Add a soft drop shadow inside the ring for depth. */
  innerShadow: boolean;
}

export const DEFAULT_TOKEN: TokenOptions = {
  size: 512,
  shape: 'circle',
  ringColor: '#c9a24a',
  ringWidth: 18,
  background: '#2a2a30',
  scale: 1,
  offsetX: 0,
  offsetY: 0,
  innerShadow: true,
};

function shapePath(ctx: CanvasRenderingContext2D, shape: TokenShape, cx: number, cy: number, r: number) {
  ctx.beginPath();
  if (shape === 'circle') ctx.arc(cx, cy, r, 0, Math.PI * 2);
  else if (shape === 'square') ctx.roundRect(cx - r, cy - r, r * 2, r * 2, r * 0.12);
  else {
    for (let i = 0; i < 6; i++) {
      const a = (Math.PI / 3) * i - Math.PI / 2;
      const x = cx + Math.cos(a) * r;
      const y = cy + Math.sin(a) * r;
      if (i) ctx.lineTo(x, y);
      else ctx.moveTo(x, y);
    }
    ctx.closePath();
  }
}

/** Render a VTT token from any image source. */
export function renderToken(src: CanvasImageSource & { width: number; height: number }, o: TokenOptions): HTMLCanvasElement {
  const out = createCanvas(o.size, o.size);
  const ctx = ctx2d(out);
  const cx = o.size / 2;
  const cy = o.size / 2;
  const r = o.size / 2 - 2;
  const inner = r - o.ringWidth;

  ctx.save();
  shapePath(ctx, o.shape, cx, cy, inner);
  ctx.clip();
  if (o.background) {
    ctx.fillStyle = o.background;
    ctx.fillRect(0, 0, o.size, o.size);
  }
  const cover = Math.max((inner * 2) / src.width, (inner * 2) / src.height) * o.scale;
  const dw = src.width * cover;
  const dh = src.height * cover;
  ctx.drawImage(src, cx - dw / 2 + o.offsetX, cy - dh / 2 + o.offsetY, dw, dh);
  if (o.innerShadow) {
    const g = ctx.createRadialGradient(cx, cy, inner * 0.7, cx, cy, inner);
    g.addColorStop(0, 'rgba(0,0,0,0)');
    g.addColorStop(1, 'rgba(0,0,0,0.45)');
    ctx.fillStyle = g;
    ctx.fillRect(0, 0, o.size, o.size);
  }
  ctx.restore();

  if (o.ringWidth > 0) {
    ctx.save();
    shapePath(ctx, o.shape, cx, cy, r - o.ringWidth / 2);
    ctx.lineWidth = o.ringWidth;
    const g = ctx.createLinearGradient(0, 0, o.size, o.size);
    g.addColorStop(0, lighten(o.ringColor, 0.35));
    g.addColorStop(0.5, o.ringColor);
    g.addColorStop(1, lighten(o.ringColor, -0.35));
    ctx.strokeStyle = g;
    ctx.stroke();
    ctx.lineWidth = Math.max(1, o.ringWidth * 0.12);
    ctx.strokeStyle = 'rgba(0,0,0,0.55)';
    shapePath(ctx, o.shape, cx, cy, r);
    ctx.stroke();
    shapePath(ctx, o.shape, cx, cy, inner);
    ctx.stroke();
    ctx.restore();
  }
  return out;
}

function lighten(hex: string, k: number) {
  const n = parseInt(hex.slice(1), 16);
  const ch = (v: number) => Math.round(Math.max(0, Math.min(255, k >= 0 ? v + (255 - v) * k : v * (1 + k))));
  const r = ch((n >> 16) & 255);
  const g = ch((n >> 8) & 255);
  const b = ch(n & 255);
  return `rgb(${r},${g},${b})`;
}
