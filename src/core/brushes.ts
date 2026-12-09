import { createCanvas, ctx2d } from './canvas';
import { rng } from './random';
import type { BlendMode } from './types';

export type TipShape =
  | 'round'
  | 'square'
  | 'chalk'
  | 'charcoal'
  | 'splatter'
  | 'foliage'
  | 'grass'
  | 'rock'
  | 'leaf'
  | 'star'
  | 'bristle';

export const TIP_SHAPES: { value: TipShape; label: string }[] = [
  { value: 'round', label: 'Round' },
  { value: 'square', label: 'Square' },
  { value: 'chalk', label: 'Chalk' },
  { value: 'charcoal', label: 'Charcoal' },
  { value: 'bristle', label: 'Bristle' },
  { value: 'splatter', label: 'Splatter' },
  { value: 'foliage', label: 'Foliage' },
  { value: 'leaf', label: 'Leaf' },
  { value: 'grass', label: 'Grass' },
  { value: 'rock', label: 'Rock' },
  { value: 'star', label: 'Sparkle' },
];

export interface BrushSettings {
  tip: TipShape;
  size: number;
  /** Maximum opacity of the whole stroke (0..1). */
  opacity: number;
  /** Opacity of each dab (0..1); low flow builds up like an airbrush. */
  flow: number;
  hardness: number;
  /** Distance between dabs as a fraction of size. */
  spacing: number;
  /** Lazy-mouse smoothing 0..1. */
  smoothing: number;
  pressureSize: boolean;
  pressureOpacity: boolean;
  /** Smallest size at zero pressure, as a fraction of size. */
  minSize: number;
  scatter: number;
  sizeJitter: number;
  angleJitter: number;
  hueJitter: number;
  /** Fixed tip angle in degrees. */
  angle: number;
  /** Rotate the tip to follow the stroke direction. */
  followDirection: boolean;
  blend: BlendMode;
}

export const DEFAULT_BRUSH: BrushSettings = {
  tip: 'round',
  size: 24,
  opacity: 1,
  flow: 1,
  hardness: 0.8,
  spacing: 0.12,
  smoothing: 0.35,
  pressureSize: true,
  pressureOpacity: false,
  minSize: 0.15,
  scatter: 0,
  sizeJitter: 0,
  angleJitter: 0,
  hueJitter: 0,
  angle: 0,
  followDirection: false,
  blend: 'source-over',
};

export interface BrushPreset {
  name: string;
  settings: Partial<BrushSettings>;
}

export const BRUSH_PRESETS: BrushPreset[] = [
  { name: 'Hard round', settings: { tip: 'round', hardness: 0.95, flow: 1, spacing: 0.08, pressureSize: true, pressureOpacity: false } },
  { name: 'Soft round', settings: { tip: 'round', hardness: 0.1, flow: 0.35, spacing: 0.08, pressureSize: false, pressureOpacity: true } },
  { name: 'Ink pen', settings: { tip: 'round', hardness: 1, flow: 1, spacing: 0.05, smoothing: 0.6, pressureSize: true, minSize: 0.05, size: 6 } },
  { name: 'Airbrush', settings: { tip: 'round', hardness: 0, flow: 0.08, spacing: 0.05, pressureOpacity: true, pressureSize: false, size: 120 } },
  { name: 'Painterly', settings: { tip: 'bristle', hardness: 0.7, flow: 0.7, spacing: 0.06, followDirection: true, pressureOpacity: true, size: 40 } },
  { name: 'Watercolor wash', settings: { tip: 'round', hardness: 0.2, flow: 0.12, opacity: 0.6, spacing: 0.1, sizeJitter: 0.25, pressureOpacity: true, size: 90, blend: 'multiply' } },
  { name: 'Chalk', settings: { tip: 'chalk', hardness: 0.6, flow: 0.8, spacing: 0.15, angleJitter: 1, pressureOpacity: true, size: 30 } },
  { name: 'Charcoal', settings: { tip: 'charcoal', flow: 0.6, spacing: 0.1, angleJitter: 1, pressureOpacity: true, size: 26 } },
  { name: 'Splatter', settings: { tip: 'splatter', flow: 1, spacing: 0.6, angleJitter: 1, sizeJitter: 0.5, scatter: 0.6, size: 60, pressureSize: false } },
  { name: 'Foliage (maps)', settings: { tip: 'foliage', flow: 1, spacing: 0.45, angleJitter: 1, sizeJitter: 0.4, scatter: 0.5, hueJitter: 0.08, size: 70, pressureSize: false, hardness: 0.8 } },
  { name: 'Leaves', settings: { tip: 'leaf', flow: 1, spacing: 0.35, angleJitter: 1, sizeJitter: 0.5, scatter: 0.8, hueJitter: 0.1, size: 30, pressureSize: false } },
  { name: 'Grass tufts', settings: { tip: 'grass', flow: 1, spacing: 0.4, angleJitter: 0.15, sizeJitter: 0.4, scatter: 0.7, hueJitter: 0.06, size: 40, pressureSize: false } },
  { name: 'Rocks & rubble', settings: { tip: 'rock', flow: 1, spacing: 0.7, angleJitter: 1, sizeJitter: 0.6, scatter: 1, hueJitter: 0.03, size: 28, pressureSize: false } },
  { name: 'Stars & sparkles', settings: { tip: 'star', flow: 1, spacing: 1.2, angleJitter: 0.2, sizeJitter: 0.7, scatter: 2, size: 24, pressureSize: false } },
];

const TIP_RES = 256;
const tipCache = new Map<string, HTMLCanvasElement>();

/** White-on-transparent mask for a brush tip. */
export function tipMask(tip: TipShape, hardness: number): HTMLCanvasElement {
  const hb = Math.round(hardness * 20) / 20;
  const key = `${tip}|${tip === 'round' || tip === 'chalk' ? hb : 0}`;
  const hit = tipCache.get(key);
  if (hit) return hit;
  const c = createCanvas(TIP_RES, TIP_RES);
  const ctx = ctx2d(c);
  const R = TIP_RES / 2;
  ctx.fillStyle = '#fff';
  ctx.strokeStyle = '#fff';
  const rand = rng(tip.length * 977 + 13);
  switch (tip) {
    case 'round':
    case 'chalk': {
      const g = ctx.createRadialGradient(R, R, 0, R, R, R);
      const inner = Math.min(0.999, Math.max(0, hb));
      g.addColorStop(0, 'rgba(255,255,255,1)');
      g.addColorStop(inner, 'rgba(255,255,255,1)');
      g.addColorStop(1, 'rgba(255,255,255,0)');
      ctx.fillStyle = g;
      ctx.beginPath();
      ctx.arc(R, R, R, 0, Math.PI * 2);
      ctx.fill();
      if (tip === 'chalk') {
        // Punch random holes so the paper "shows through".
        ctx.globalCompositeOperation = 'destination-out';
        for (let i = 0; i < 900; i++) {
          ctx.globalAlpha = 0.3 + rand() * 0.7;
          const a = rand() * Math.PI * 2;
          const d = Math.sqrt(rand()) * R;
          ctx.fillRect(R + Math.cos(a) * d, R + Math.sin(a) * d, 2 + rand() * 5, 2 + rand() * 5);
        }
      }
      break;
    }
    case 'square':
      ctx.fillRect(TIP_RES * 0.05, TIP_RES * 0.05, TIP_RES * 0.9, TIP_RES * 0.9);
      break;
    case 'charcoal': {
      for (let i = 0; i < 2500; i++) {
        const x = (rand() - 0.5) * TIP_RES * 0.9;
        const y = (rand() - 0.5) * TIP_RES * 0.35;
        if ((x * x) / (R * R * 0.8) + (y * y) / (R * R * 0.12) > 1) continue;
        ctx.globalAlpha = 0.15 + rand() * 0.5;
        ctx.fillRect(R + x, R + y, 1 + rand() * 4, 1 + rand() * 3);
      }
      break;
    }
    case 'bristle': {
      for (let i = 0; i < 40; i++) {
        const y = R + (rand() - 0.5) * TIP_RES * 0.8;
        ctx.globalAlpha = 0.4 + rand() * 0.6;
        const r = 3 + rand() * 7;
        const len = TIP_RES * (0.06 + rand() * 0.08);
        ctx.beginPath();
        ctx.ellipse(R + (rand() - 0.5) * 20, y, len, r, 0, 0, Math.PI * 2);
        ctx.fill();
      }
      break;
    }
    case 'splatter': {
      for (let i = 0; i < 60; i++) {
        const a = rand() * Math.PI * 2;
        const d = Math.pow(rand(), 0.7) * R * 0.9;
        const r = (1 - d / R) * 14 * rand() + 2;
        ctx.globalAlpha = 0.6 + rand() * 0.4;
        ctx.beginPath();
        ctx.arc(R + Math.cos(a) * d, R + Math.sin(a) * d, r, 0, Math.PI * 2);
        ctx.fill();
      }
      break;
    }
    case 'foliage': {
      // A clumpy canopy outline made from overlapping blobs.
      for (let i = 0; i < 26; i++) {
        const a = rand() * Math.PI * 2;
        const d = Math.sqrt(rand()) * R * 0.6;
        const r = R * (0.18 + rand() * 0.2);
        ctx.beginPath();
        ctx.arc(R + Math.cos(a) * d, R + Math.sin(a) * d, r, 0, Math.PI * 2);
        ctx.fill();
      }
      // Darker inner detail by cutting thin arcs.
      ctx.globalCompositeOperation = 'destination-out';
      ctx.lineWidth = 3;
      for (let i = 0; i < 12; i++) {
        ctx.globalAlpha = 0.35;
        const a = rand() * Math.PI * 2;
        const d = rand() * R * 0.5;
        ctx.beginPath();
        ctx.arc(R + Math.cos(a) * d, R + Math.sin(a) * d, 10 + rand() * 18, a, a + 1.6);
        ctx.stroke();
      }
      break;
    }
    case 'leaf': {
      ctx.beginPath();
      ctx.moveTo(R, TIP_RES * 0.05);
      ctx.quadraticCurveTo(TIP_RES * 0.85, R, R, TIP_RES * 0.95);
      ctx.quadraticCurveTo(TIP_RES * 0.15, R, R, TIP_RES * 0.05);
      ctx.fill();
      ctx.globalCompositeOperation = 'destination-out';
      ctx.lineWidth = 4;
      ctx.beginPath();
      ctx.moveTo(R, TIP_RES * 0.12);
      ctx.lineTo(R, TIP_RES * 0.9);
      ctx.stroke();
      break;
    }
    case 'grass': {
      ctx.lineCap = 'round';
      for (let i = 0; i < 18; i++) {
        const bx = R + (rand() - 0.5) * TIP_RES * 0.5;
        const h = TIP_RES * (0.35 + rand() * 0.55);
        const lean = (rand() - 0.5) * TIP_RES * 0.4;
        ctx.lineWidth = 3 + rand() * 5;
        ctx.globalAlpha = 0.7 + rand() * 0.3;
        ctx.beginPath();
        ctx.moveTo(bx, TIP_RES * 0.95);
        ctx.quadraticCurveTo(bx + lean * 0.3, TIP_RES * 0.95 - h * 0.6, bx + lean, TIP_RES * 0.95 - h);
        ctx.stroke();
      }
      break;
    }
    case 'rock': {
      const pts = 7 + Math.floor(rand() * 4);
      ctx.beginPath();
      for (let i = 0; i < pts; i++) {
        const a = (i / pts) * Math.PI * 2;
        const d = R * (0.55 + rand() * 0.35);
        const x = R + Math.cos(a) * d;
        const y = R + Math.sin(a) * d * 0.8;
        if (i) ctx.lineTo(x, y);
        else ctx.moveTo(x, y);
      }
      ctx.closePath();
      ctx.fill();
      // A highlight edge cut keeps the shape readable when stamped in one colour.
      ctx.globalCompositeOperation = 'destination-out';
      ctx.globalAlpha = 0.35;
      ctx.beginPath();
      ctx.ellipse(R + R * 0.15, R + R * 0.2, R * 0.45, R * 0.3, 0.3, 0, Math.PI * 2);
      ctx.fill();
      break;
    }
    case 'star': {
      const g = ctx.createRadialGradient(R, R, 0, R, R, R * 0.35);
      g.addColorStop(0, 'rgba(255,255,255,1)');
      g.addColorStop(1, 'rgba(255,255,255,0)');
      ctx.fillStyle = g;
      ctx.fillRect(0, 0, TIP_RES, TIP_RES);
      ctx.fillStyle = '#fff';
      ctx.beginPath();
      const arms = 4;
      for (let i = 0; i < arms * 2; i++) {
        const a = (i / (arms * 2)) * Math.PI * 2 - Math.PI / 2;
        const d = i % 2 === 0 ? R * 0.95 : R * 0.12;
        const x = R + Math.cos(a) * d;
        const y = R + Math.sin(a) * d;
        if (i) ctx.lineTo(x, y);
        else ctx.moveTo(x, y);
      }
      ctx.closePath();
      ctx.fill();
      break;
    }
  }
  tipCache.set(key, c);
  return c;
}

const stampCache = new Map<string, HTMLCanvasElement>();

/** A coloured stamp for a tip. Cached; the cache is small and evicts oldest entries. */
export function coloredStamp(tip: TipShape, hardness: number, color: string): HTMLCanvasElement {
  const key = `${tip}|${Math.round(hardness * 20)}|${color}`;
  const hit = stampCache.get(key);
  if (hit) {
    stampCache.delete(key);
    stampCache.set(key, hit);
    return hit;
  }
  const mask = tipMask(tip, hardness);
  const c = createCanvas(mask.width, mask.height);
  const ctx = ctx2d(c);
  ctx.fillStyle = color;
  ctx.fillRect(0, 0, c.width, c.height);
  ctx.globalCompositeOperation = 'destination-in';
  ctx.drawImage(mask, 0, 0);
  stampCache.set(key, c);
  if (stampCache.size > 96) stampCache.delete(stampCache.keys().next().value as string);
  return c;
}

export interface Dab {
  x: number;
  y: number;
  pressure: number;
  /** Direction of travel in radians. */
  dir: number;
}

/**
 * Turns a stream of pointer samples into evenly spaced dabs.
 */
export class DabSpacer {
  private last: Dab | null = null;
  private carry = 0;

  constructor(private spacing: (pressure: number) => number) {}

  reset() {
    this.last = null;
    this.carry = 0;
  }

  add(x: number, y: number, pressure: number, emit: (d: Dab) => void) {
    if (!this.last) {
      this.last = { x, y, pressure, dir: 0 };
      emit(this.last);
      return;
    }
    const lx = this.last.x;
    const ly = this.last.y;
    const lp = this.last.pressure;
    const dx = x - lx;
    const dy = y - ly;
    const dist = Math.hypot(dx, dy);
    if (dist < 1e-6) return;
    const dir = Math.atan2(dy, dx);
    let t = this.carry;
    let step = Math.max(0.5, this.spacing(lp));
    while (t + step <= dist) {
      t += step;
      const f = t / dist;
      const p = lp + (pressure - lp) * f;
      emit({ x: lx + dx * f, y: ly + dy * f, pressure: p, dir });
      step = Math.max(0.5, this.spacing(p));
    }
    this.carry = t - dist;
    this.last = { x, y, pressure, dir };
  }
}

export type SymmetryMode = 'none' | 'vertical' | 'horizontal' | 'quad' | 'radial';

/** Mirror a point according to the symmetry setting around the document centre. */
export function symmetryPoints(x: number, y: number, mode: SymmetryMode, cx: number, cy: number, radialCount: number) {
  const pts: { x: number; y: number; rot: number; flip: boolean }[] = [{ x, y, rot: 0, flip: false }];
  if (mode === 'vertical' || mode === 'quad') pts.push({ x: 2 * cx - x, y, rot: 0, flip: true });
  if (mode === 'horizontal' || mode === 'quad') pts.push({ x, y: 2 * cy - y, rot: 0, flip: true });
  if (mode === 'quad') pts.push({ x: 2 * cx - x, y: 2 * cy - y, rot: Math.PI, flip: false });
  if (mode === 'radial') {
    const n = Math.max(2, radialCount);
    for (let i = 1; i < n; i++) {
      const a = (i / n) * Math.PI * 2;
      const dx = x - cx;
      const dy = y - cy;
      pts.push({ x: cx + dx * Math.cos(a) - dy * Math.sin(a), y: cy + dx * Math.sin(a) + dy * Math.cos(a), rot: a, flip: false });
    }
  }
  return pts;
}
