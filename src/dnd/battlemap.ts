import { clamp, hexToRgb } from '../core/color';
import { rng } from '../core/random';
import { fractalNoise } from '../filters/effects';

export type MapTerrain = 'grass' | 'dirt' | 'stone-floor' | 'dungeon' | 'wood-planks' | 'sand' | 'water' | 'snow' | 'cave' | 'parchment' | 'blank';

export const MAP_TERRAINS: { value: MapTerrain; label: string }[] = [
  { value: 'grass', label: 'Grassland' },
  { value: 'dirt', label: 'Dirt / road' },
  { value: 'stone-floor', label: 'Flagstone floor' },
  { value: 'dungeon', label: 'Dungeon tiles' },
  { value: 'wood-planks', label: 'Wooden planks (tavern, ship)' },
  { value: 'cave', label: 'Cave floor' },
  { value: 'sand', label: 'Desert sand' },
  { value: 'snow', label: 'Snow' },
  { value: 'water', label: 'Water' },
  { value: 'parchment', label: 'Parchment (world map)' },
  { value: 'blank', label: 'Plain white' },
];

function noiseFill(ctx: CanvasRenderingContext2D, w: number, h: number, a: string, b: string, scale: number, seed: number, contrast = 1.4) {
  const img = ctx.createImageData(w, h);
  const d = img.data;
  const n1 = fractalNoise(seed, scale, 5);
  const n2 = fractalNoise(seed + 11, scale / 6, 3);
  const g = rng(seed + 5);
  const ca = hexToRgb(a);
  const cb = hexToRgb(b);
  for (let y = 0; y < h; y++)
    for (let x = 0; x < w; x++) {
      const t = clamp((n1(x, y) * 0.75 + n2(x, y) * 0.25 - 0.5) * contrast + 0.5, 0, 1);
      const grain = (g() - 0.5) * 14;
      const o = (y * w + x) * 4;
      d[o] = ca.r + (cb.r - ca.r) * t + grain;
      d[o + 1] = ca.g + (cb.g - ca.g) * t + grain;
      d[o + 2] = ca.b + (cb.b - ca.b) * t + grain;
      d[o + 3] = 255;
    }
  ctx.putImageData(img, 0, 0);
}

function tiles(ctx: CanvasRenderingContext2D, w: number, h: number, cell: number, seed: number, base: string, mortar: string, jitter: number) {
  const r = rng(seed);
  ctx.fillStyle = mortar;
  ctx.fillRect(0, 0, w, h);
  const c = hexToRgb(base);
  const gap = Math.max(1, cell * 0.04);
  for (let y = 0; y < h; y += cell)
    for (let x = 0; x < w; x += cell) {
      const v = (r() - 0.5) * jitter;
      ctx.fillStyle = `rgb(${clamp(c.r + v, 0, 255)},${clamp(c.g + v, 0, 255)},${clamp(c.b + v, 0, 255)})`;
      ctx.fillRect(x + gap, y + gap, cell - gap * 2, cell - gap * 2);
      // a few cracks
      if (r() < 0.25) {
        ctx.strokeStyle = 'rgba(0,0,0,0.25)';
        ctx.lineWidth = Math.max(1, cell * 0.015);
        ctx.beginPath();
        let px = x + gap + r() * (cell - gap * 2);
        let py = y + gap;
        ctx.moveTo(px, py);
        for (let i = 0; i < 4; i++) {
          px = clamp(px + (r() - 0.5) * cell * 0.3, x + gap, x + cell - gap);
          py += (cell - gap * 2) / 4;
          ctx.lineTo(px, py);
        }
        ctx.stroke();
      }
    }
}

function flagstones(ctx: CanvasRenderingContext2D, w: number, h: number, cell: number, seed: number) {
  const r = rng(seed);
  ctx.fillStyle = '#3d3a36';
  ctx.fillRect(0, 0, w, h);
  const half = cell / 2;
  for (let y = 0; y < h; y += half) {
    const shift = (Math.floor(y / half) % 2) * half * 0.5;
    for (let x = -half; x < w; ) {
      const sw = half * (0.8 + r() * 0.9);
      const v = Math.round((r() - 0.5) * 30);
      ctx.fillStyle = `rgb(${120 + v},${116 + v},${108 + v})`;
      const gap = Math.max(1.5, cell * 0.03);
      ctx.beginPath();
      ctx.roundRect(x + shift + gap, y + gap, sw - gap * 2, half - gap * 2, cell * 0.04);
      ctx.fill();
      x += sw;
    }
  }
}

function planks(ctx: CanvasRenderingContext2D, w: number, h: number, cell: number, seed: number) {
  const r = rng(seed);
  const ph = cell / 3;
  for (let y = 0; y < h; y += ph) {
    let x = -r() * cell * 2;
    while (x < w) {
      const len = cell * (2 + r() * 3);
      const v = Math.round((r() - 0.5) * 36);
      ctx.fillStyle = `rgb(${128 + v},${86 + v * 0.7},${50 + v * 0.5})`;
      ctx.fillRect(x, y, len, ph);
      ctx.strokeStyle = 'rgba(40,22,8,0.18)';
      ctx.lineWidth = 1;
      for (let i = 0; i < 4; i++) {
        const gy = y + ph * (0.2 + r() * 0.6);
        ctx.beginPath();
        ctx.moveTo(x, gy);
        ctx.bezierCurveTo(x + len * 0.3, gy + (r() - 0.5) * 4, x + len * 0.7, gy + (r() - 0.5) * 4, x + len, gy);
        ctx.stroke();
      }
      ctx.strokeStyle = 'rgba(30,15,5,0.7)';
      ctx.lineWidth = Math.max(1, cell * 0.025);
      ctx.strokeRect(x, y, len, ph);
      // nails
      ctx.fillStyle = 'rgba(30,30,30,0.6)';
      for (const nx of [x + cell * 0.15, x + len - cell * 0.15]) {
        ctx.beginPath();
        ctx.arc(nx, y + ph * 0.3, cell * 0.02, 0, Math.PI * 2);
        ctx.arc(nx, y + ph * 0.7, cell * 0.02, 0, Math.PI * 2);
        ctx.fill();
      }
      x += len;
    }
  }
}

function speckle(ctx: CanvasRenderingContext2D, w: number, h: number, count: number, colors: string[], size: [number, number], seed: number) {
  const r = rng(seed);
  for (let i = 0; i < count; i++) {
    ctx.fillStyle = colors[Math.floor(r() * colors.length)];
    const s = size[0] + r() * (size[1] - size[0]);
    ctx.globalAlpha = 0.3 + r() * 0.5;
    ctx.beginPath();
    ctx.ellipse(r() * w, r() * h, s, s * (0.5 + r() * 0.5), r() * Math.PI, 0, Math.PI * 2);
    ctx.fill();
  }
  ctx.globalAlpha = 1;
}

/** Paint a terrain background for a battle map onto ctx. */
export function paintTerrain(ctx: CanvasRenderingContext2D, terrain: MapTerrain, w: number, h: number, cell: number, seed = 1) {
  ctx.save();
  switch (terrain) {
    case 'grass':
      noiseFill(ctx, w, h, '#4d6b2c', '#7d9a45', cell * 3, seed);
      speckle(ctx, w, h, (w * h) / (cell * 6), ['#3e5a22', '#9bb35a', '#5f7d33'], [cell * 0.03, cell * 0.09], seed + 1);
      break;
    case 'dirt':
      noiseFill(ctx, w, h, '#6b4f33', '#9c7b55', cell * 2.5, seed);
      speckle(ctx, w, h, (w * h) / (cell * 8), ['#4e3a25', '#b49670', '#7d7468'], [cell * 0.02, cell * 0.07], seed + 1);
      break;
    case 'stone-floor':
      flagstones(ctx, w, h, cell, seed);
      break;
    case 'dungeon':
      tiles(ctx, w, h, cell, seed, '#77736c', '#2c2a27', 34);
      break;
    case 'wood-planks':
      planks(ctx, w, h, cell, seed);
      break;
    case 'cave':
      noiseFill(ctx, w, h, '#2f2b28', '#5a544c', cell * 2, seed, 1.8);
      speckle(ctx, w, h, (w * h) / (cell * 10), ['#1e1b19', '#6e675d'], [cell * 0.03, cell * 0.12], seed + 1);
      break;
    case 'sand':
      noiseFill(ctx, w, h, '#c9a66b', '#e8cf98', cell * 4, seed, 1.1);
      break;
    case 'snow':
      noiseFill(ctx, w, h, '#cfd9e3', '#f7fbff', cell * 4, seed, 1.1);
      break;
    case 'water':
      noiseFill(ctx, w, h, '#1d4e6b', '#3f86a6', cell * 2, seed, 1.6);
      break;
    case 'parchment':
      noiseFill(ctx, w, h, '#d9c08c', '#efe0b8', cell * 5, seed, 1.2);
      break;
    case 'blank':
      ctx.fillStyle = '#ffffff';
      ctx.fillRect(0, 0, w, h);
      break;
  }
  ctx.restore();
}
