import { describe, expect, it } from 'vitest';
import { hexToRgb, hsvToRgb, rgbToHex, rgbToHsv, shiftHue } from '../core/color';
import { dilate, floodMask } from '../core/floodfill';
import { lumToAlphaPixels } from '../core/mask';
import { maskBounds, maskOutline } from '../core/outline';
import type { PixelBuffer } from '../core/types';
import * as A from '../filters/adjust';
import { gaussianBlur } from '../filters/blur';
import { pixelate } from '../filters/effects';
import { FILTERS, defaultParams } from '../filters/registry';

function buf(w: number, h: number, fill: [number, number, number, number] = [0, 0, 0, 255]): PixelBuffer {
  const data = new Uint8ClampedArray(w * h * 4);
  for (let i = 0; i < w * h; i++) data.set(fill, i * 4);
  return { width: w, height: h, data };
}
const px = (b: PixelBuffer, x: number, y: number) => Array.from(b.data.slice((y * b.width + x) * 4, (y * b.width + x) * 4 + 4));

describe('colour maths', () => {
  it('round-trips hex and hsv', () => {
    for (const hex of ['#000000', '#ffffff', '#ff9138', '#3f6e8c', '#123456']) {
      expect(rgbToHex(hsvToRgb(rgbToHsv(hexToRgb(hex))))).toBe(hex);
    }
  });
  it('shifts hue by 120 degrees', () => {
    expect(shiftHue('#ff0000', 120)).toBe('#00ff00');
  });
});

describe('flood fill', () => {
  it('stops at a wall and respects tolerance', () => {
    const b = buf(10, 10, [255, 255, 255, 255]);
    for (let y = 0; y < 10; y++) b.data.set([0, 0, 0, 255], (y * 10 + 5) * 4); // vertical wall at x=5
    const m = floodMask(b, 1, 1, { tolerance: 10, contiguous: true });
    const filled = m.reduce((n, v) => n + (v ? 1 : 0), 0);
    expect(filled).toBe(50);
    expect(m[1 * 10 + 7]).toBe(0);
    const all = floodMask(b, 1, 1, { tolerance: 10, contiguous: false });
    expect(all.reduce((n, v) => n + (v ? 1 : 0), 0)).toBe(90);
  });
  it('dilate grows a single pixel', () => {
    const m = new Uint8Array(25);
    m[12] = 255;
    const d = dilate(m, 5, 5, 1);
    expect(d.reduce((n, v) => n + (v ? 1 : 0), 0)).toBeGreaterThanOrEqual(5);
  });
});

describe('mask outline', () => {
  it('finds the bounds and a closed outline of a square', () => {
    const w = 8;
    const h = 8;
    const a = new Uint8ClampedArray(w * h * 4);
    for (let y = 2; y < 5; y++) for (let x = 3; x < 7; x++) a[(y * w + x) * 4 + 3] = 255;
    expect(maskBounds(a, w, h, 4, 3, 1)).toEqual({ x: 3, y: 2, w: 4, h: 3 });
    const segs = maskOutline(a, w, h, 4, 3, 1);
    // perimeter of a 4x3 rectangle drawn as merged runs = 4 segments
    expect(segs.length / 4).toBe(4);
  });
});

describe('adjustments', () => {
  it('invert flips channels and keeps alpha', () => {
    const b = buf(1, 1, [10, 100, 200, 128]);
    A.invert(b);
    expect(px(b, 0, 0)).toEqual([245, 155, 55, 128]);
  });
  it('threshold makes pure black and white', () => {
    const b = buf(2, 1);
    b.data.set([30, 30, 30, 255, 220, 220, 220, 255]);
    A.threshold(b, 128);
    expect(px(b, 0, 0)).toEqual([0, 0, 0, 255]);
    expect(px(b, 1, 0)).toEqual([255, 255, 255, 255]);
  });
  it('identity curve leaves pixels alone', () => {
    const lut = A.curveLut(A.IDENTITY_CURVE);
    for (let i = 0; i < 256; i += 17) expect(lut[i]).toBe(i);
  });
  it('curves through a midpoint brighten midtones and stay monotone', () => {
    const lut = A.curveLut([
      [0, 0],
      [128, 180],
      [255, 255],
    ]);
    expect(lut[128]).toBe(180);
    for (let i = 1; i < 256; i++) expect(lut[i]).toBeGreaterThanOrEqual(lut[i - 1]);
  });
  it('posterize to 2 levels', () => {
    const b = buf(1, 1, [100, 140, 250, 255]);
    A.posterize(b, 2);
    expect(px(b, 0, 0)).toEqual([0, 255, 255, 255]);
  });
  it('gradient map uses the end colours for black and white', () => {
    const b = buf(2, 1);
    b.data.set([0, 0, 0, 255, 255, 255, 255, 255]);
    A.gradientMap(b, ['#102030', '#a0b0c0']);
    expect(px(b, 0, 0)).toEqual([16, 32, 48, 255]);
    expect(px(b, 1, 0)).toEqual([160, 176, 192, 255]);
  });
});

describe('filters', () => {
  it('gaussian blur keeps a flat image flat and spreads a dot', () => {
    const flat = buf(9, 9, [50, 60, 70, 255]);
    gaussianBlur(flat, 3);
    expect(px(flat, 4, 4)).toEqual([50, 60, 70, 255]);
    const dot = buf(9, 9, [0, 0, 0, 0]);
    dot.data.set([255, 255, 255, 255], (4 * 9 + 4) * 4);
    gaussianBlur(dot, 3);
    expect(dot.data[(4 * 9 + 4) * 4 + 3]).toBeLessThan(255);
    expect(dot.data[(4 * 9 + 5) * 4 + 3]).toBeGreaterThan(0);
  });
  it('pixelate averages each cell', () => {
    const b = buf(2, 2);
    b.data.set([0, 0, 0, 255, 200, 200, 200, 255, 0, 0, 0, 255, 200, 200, 200, 255]);
    pixelate(b, 2);
    expect(px(b, 0, 0)).toEqual([100, 100, 100, 255]);
    expect(px(b, 1, 1)).toEqual([100, 100, 100, 255]);
  });
  it('every registered filter runs with its default settings', () => {
    const ctx = { primary: '#000000', secondary: '#ffffff' };
    for (const f of FILTERS) {
      const b = buf(16, 12, [120, 80, 40, 255]);
      b.data[0] = 250;
      expect(() => f.apply(b, defaultParams(f, ctx), ctx), f.id).not.toThrow();
      expect(b.data.length).toBe(16 * 12 * 4);
    }
  });
});


describe('layer masks', () => {
  it('turns mask brightness into alpha: white shows, black hides, grey half', () => {
    const d = new Uint8ClampedArray([255, 255, 255, 255, 0, 0, 0, 255, 128, 128, 128, 255, 255, 255, 255, 0]);
    lumToAlphaPixels(d);
    expect(d[3]).toBe(255);
    expect(d[7]).toBe(0);
    expect(d[11]).toBe(128);
    // Transparent (erased) mask pixels hide the layer.
    expect(d[15]).toBe(0);
    // Output colour is always white so destination-in only uses the alpha.
    expect([d[4], d[5], d[6]]).toEqual([255, 255, 255]);
  });

  it('uses perceived brightness, so pure green shows more than pure blue', () => {
    const d = new Uint8ClampedArray([0, 255, 0, 255, 0, 0, 255, 255]);
    lumToAlphaPixels(d);
    expect(d[3]).toBeGreaterThan(150);
    expect(d[7]).toBeLessThan(30);
  });
});
