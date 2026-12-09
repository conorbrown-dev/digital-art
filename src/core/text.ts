import { clearCanvas, ctx2d } from './canvas';
import type { Layer, Rect, TextData } from './types';

export const FONT_FAMILIES = [
  'Inter',
  'Georgia',
  'Cinzel',
  'Cinzel Decorative',
  'MedievalSharp',
  'Uncial Antiqua',
  'Pirata One',
  'IM Fell English',
  'Almendra',
  'Metamorphous',
  'Grenze Gotisch',
  'Bebas Neue',
  'Oswald',
  'Anton',
  'Playfair Display',
  'Abril Fatface',
  'Monoton',
  'Orbitron',
  'Audiowide',
  'Permanent Marker',
  'Rock Salt',
  'Special Elite',
  'Creepster',
  'Nosifer',
  'Courier New',
];

export const DEFAULT_TEXT: Omit<TextData, 'x' | 'y'> = {
  text: 'Your text',
  fontFamily: 'Cinzel',
  fontSize: 64,
  color: '#1b1b1f',
  bold: false,
  italic: false,
  align: 'left',
  lineHeight: 1.2,
  letterSpacing: 0,
  strokeColor: '#ffffff',
  strokeWidth: 0,
  shadowColor: '#000000',
  shadowBlur: 0,
  shadowX: 0,
  shadowY: 0,
  arc: 0,
};

const bounds = new WeakMap<Layer, Rect>();

export function fontString(t: TextData) {
  return `${t.italic ? 'italic ' : ''}${t.bold ? '700 ' : '400 '}${t.fontSize}px "${t.fontFamily}", serif`;
}

function measure(ctx: CanvasRenderingContext2D, s: string, spacing: number) {
  if (!spacing) return ctx.measureText(s).width;
  let w = 0;
  for (const ch of s) w += ctx.measureText(ch).width + spacing;
  return Math.max(0, w - spacing);
}

/** Draw (fill or stroke) a line of text, char by char when letter spacing is set. */
function drawLine(ctx: CanvasRenderingContext2D, s: string, x: number, y: number, spacing: number, mode: 'fill' | 'stroke') {
  if (!spacing) {
    if (mode === 'fill') ctx.fillText(s, x, y);
    else ctx.strokeText(s, x, y);
    return;
  }
  let cx = x;
  for (const ch of s) {
    if (mode === 'fill') ctx.fillText(ch, cx, y);
    else ctx.strokeText(ch, cx, y);
    cx += ctx.measureText(ch).width + spacing;
  }
}

function drawArcLine(ctx: CanvasRenderingContext2D, s: string, cx: number, cy: number, radius: number, sweep: number, spacing: number, mode: 'fill' | 'stroke', up: boolean) {
  const widths = [...s].map((ch) => ctx.measureText(ch).width + spacing);
  const total = widths.reduce((a, b) => a + b, 0) - spacing;
  const angleFor = (w: number) => w / radius;
  let a = -angleFor(total) / 2;
  void sweep;
  [...s].forEach((ch, i) => {
    const cw = widths[i] - spacing;
    const mid = a + angleFor(cw) / 2;
    ctx.save();
    if (up) {
      ctx.translate(cx + Math.sin(mid) * radius, cy - Math.cos(mid) * radius);
      ctx.rotate(mid);
    } else {
      ctx.translate(cx + Math.sin(mid) * radius, cy + Math.cos(mid) * radius);
      ctx.rotate(-mid);
    }
    if (mode === 'fill') ctx.fillText(ch, -cw / 2, 0);
    else ctx.strokeText(ch, -cw / 2, 0);
    ctx.restore();
    a += angleFor(widths[i]);
  });
}

/** Re-render a text layer's pixels from its text data. */
export function renderText(layer: Layer) {
  const t = layer.text;
  if (!t) return;
  const c = layer.canvas;
  clearCanvas(c);
  const ctx = ctx2d(c);
  ctx.font = fontString(t);
  ctx.textBaseline = 'top';
  ctx.textAlign = 'left';
  const lines = t.text.split('\n');
  const lh = t.fontSize * t.lineHeight;
  const widths = lines.map((l) => measure(ctx, l, t.letterSpacing));
  const maxW = Math.max(1, ...widths);

  const passes: ('stroke' | 'fill')[] = t.strokeWidth > 0 ? ['stroke', 'fill'] : ['fill'];
  passes.forEach((mode, pass) => {
    ctx.save();
    if (pass === 0 && (t.shadowBlur > 0 || t.shadowX || t.shadowY)) {
      ctx.shadowColor = t.shadowColor;
      ctx.shadowBlur = t.shadowBlur;
      ctx.shadowOffsetX = t.shadowX;
      ctx.shadowOffsetY = t.shadowY;
    }
    if (mode === 'stroke') {
      ctx.strokeStyle = t.strokeColor;
      ctx.lineWidth = t.strokeWidth * 2;
      ctx.lineJoin = 'round';
      ctx.miterLimit = 2;
    } else ctx.fillStyle = t.color;

    if (t.arc) {
      const sweep = (Math.abs(t.arc) * Math.PI) / 180;
      const radius = Math.max(t.fontSize, maxW / Math.max(0.05, sweep));
      const up = t.arc > 0;
      const sag = radius * (1 - Math.cos(Math.min(Math.PI, sweep) / 2));
      const cy = up ? t.y + radius : t.y - radius + sag;
      lines.forEach((line, i) => {
        const r = up ? radius - i * lh : radius + i * lh;
        drawArcLine(ctx, line, t.x, cy, r, sweep, t.letterSpacing, mode, up);
      });
    } else {
      lines.forEach((line, i) => {
        const w = widths[i];
        const lx = t.align === 'center' ? t.x - w / 2 : t.align === 'right' ? t.x - w : t.x;
        drawLine(ctx, line, lx, t.y + i * lh, t.letterSpacing, mode);
      });
    }
    ctx.restore();
  });

  let bx: number;
  if (t.arc) bx = t.x - maxW / 2;
  else bx = t.align === 'center' ? t.x - maxW / 2 : t.align === 'right' ? t.x - maxW : t.x;
  const pad = t.strokeWidth + 4 + t.shadowBlur;
  let arcExtra = 0;
  if (t.arc) {
    const sweep = (Math.abs(t.arc) * Math.PI) / 180;
    const radius = Math.max(t.fontSize, maxW / Math.max(0.05, sweep));
    arcExtra = radius * (1 - Math.cos(Math.min(Math.PI, sweep) / 2)) + t.fontSize * 0.5;
  }
  bounds.set(layer, {
    x: bx - pad,
    y: t.y - pad,
    w: maxW + pad * 2,
    h: lh * lines.length + pad * 2 + arcExtra,
  });
}

export function textBounds(layer: Layer): Rect | null {
  if (!layer.text) return null;
  if (!bounds.has(layer)) renderText(layer);
  return bounds.get(layer) ?? null;
}
