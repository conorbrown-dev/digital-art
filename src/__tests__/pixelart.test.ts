import { describe, expect, it } from 'vitest';
import type { PixelBuffer, Rig } from '../core/types';
import { buildPalette, encodeGif, lzwDecode, lzwEncode } from '../pixel/gif';
import { bresenham, ditherOn, outlinePixels, PixelPerfect, scale2x, tipOffsets, uniqueColors } from '../pixel/pixel';
import { apply, keyAt, newBone, poseMatrices } from '../pixel/rig';

function buf(w: number, h: number): PixelBuffer {
  return { width: w, height: h, data: new Uint8ClampedArray(w * h * 4) };
}
function set(b: PixelBuffer, x: number, y: number, c: [number, number, number, number]) {
  b.data.set(c, (y * b.width + x) * 4);
}
function alpha(b: PixelBuffer, x: number, y: number) {
  return b.data[(y * b.width + x) * 4 + 3];
}

describe('pixel lines', () => {
  it('bresenham includes both ends and every step', () => {
    const pts = bresenham(0, 0, 5, 2);
    expect(pts[0]).toEqual({ x: 0, y: 0 });
    expect(pts[pts.length - 1]).toEqual({ x: 5, y: 2 });
    expect(pts.length).toBe(6);
    for (let i = 1; i < pts.length; i++) expect(Math.max(Math.abs(pts[i].x - pts[i - 1].x), Math.abs(pts[i].y - pts[i - 1].y))).toBe(1);
  });

  it('pixel-perfect drops the L-corner pixel', () => {
    const pp = new PixelPerfect();
    const drawn = new Set<string>();
    for (const p of [
      { x: 0, y: 0 },
      { x: 1, y: 0 },
      { x: 1, y: 1 },
      { x: 2, y: 1 },
    ]) {
      const removed = pp.add(p);
      drawn.add(`${p.x},${p.y}`);
      if (removed) drawn.delete(`${removed.x},${removed.y}`);
    }
    // The corner (1,0) between (0,0) and (1,1) should not survive.
    expect(drawn.has('1,0')).toBe(false);
    expect(drawn.has('0,0') && drawn.has('1,1')).toBe(true);
  });

  it('tips have the right pixel counts', () => {
    expect(tipOffsets(1, true)).toHaveLength(1);
    expect(tipOffsets(3, false)).toHaveLength(9);
    expect(tipOffsets(4, true).length).toBeLessThan(16);
  });

  it('checker dither alternates', () => {
    expect(ditherOn(0, 0, 'checker')).not.toBe(ditherOn(1, 0, 'checker'));
    expect(ditherOn(0, 0, 'checker')).toBe(ditherOn(1, 1, 'checker'));
    expect(ditherOn(3, 7, 'solid')).toBe(true);
  });
});

describe('pixel helpers', () => {
  it('scale2x doubles size and keeps a solid block solid', () => {
    const b = buf(2, 2);
    for (let y = 0; y < 2; y++) for (let x = 0; x < 2; x++) set(b, x, y, [10, 20, 30, 255]);
    const s = scale2x(b);
    expect(s.width).toBe(4);
    expect(s.height).toBe(4);
    for (let i = 3; i < s.data.length; i += 4) expect(s.data[i]).toBe(255);
  });

  it('scale2x smooths a diagonal step', () => {
    // A 2x2 diagonal: top-left and bottom-right filled.
    const b = buf(3, 3);
    set(b, 0, 0, [255, 0, 0, 255]);
    set(b, 1, 1, [255, 0, 0, 255]);
    set(b, 2, 2, [255, 0, 0, 255]);
    const s = scale2x(b);
    expect(alpha(s, 2, 2)).toBe(255);
    expect(alpha(s, 5, 0)).toBe(0);
  });

  it('outline surrounds pixels, with or without corners', () => {
    const b = buf(5, 5);
    set(b, 2, 2, [255, 255, 255, 255]);
    const plain = outlinePixels(b, [0, 0, 0, 255], false);
    expect(alpha(plain, 2, 1)).toBe(255);
    expect(alpha(plain, 1, 1)).toBe(0);
    const corners = outlinePixels(b, [0, 0, 0, 255], true);
    expect(alpha(corners, 1, 1)).toBe(255);
    expect(alpha(corners, 0, 0)).toBe(0);
  });

  it('lists unique colours', () => {
    const b = buf(3, 1);
    set(b, 0, 0, [255, 0, 0, 255]);
    set(b, 1, 0, [255, 0, 0, 255]);
    set(b, 2, 0, [0, 0, 255, 255]);
    expect(uniqueColors(b).sort()).toEqual(['#0000ff', '#ff0000']);
  });
});

describe('bones', () => {
  const rig = (): Rig => {
    const root = newBone('root', 10, 10, 0, 10, null);
    const arm = newBone('arm', 20, 10, 0, 5, root.id);
    return { source: null as never, bones: [root, arm], groups: [], keys: {}, mode: 'animate', tween: true, ease: false, smooth: false, version: 0 };
  };

  it('interpolates between keyed frames and holds at the ends', () => {
    const r = rig();
    const id = r.bones[0].id;
    const frames = ['a', 'b', 'c', 'd', 'e'];
    r.keys = { a: { [id]: { rot: 0, dx: 0, dy: 0 } }, e: { [id]: { rot: 1, dx: 8, dy: -4 } } };
    const mid = keyAt(r, frames, 2, id);
    expect(mid.rot).toBeCloseTo(0.5);
    expect(mid.dx).toBeCloseTo(4);
    r.keys = { b: { [id]: { rot: 0.3, dx: 2, dy: 0 } } };
    expect(keyAt(r, frames, 0, id).rot).toBeCloseTo(0.3);
    expect(keyAt(r, frames, 4, id).dx).toBeCloseTo(2);
    r.tween = false;
    r.keys = { a: { [id]: { rot: 0, dx: 0, dy: 0 } }, e: { [id]: { rot: 1, dx: 8, dy: -4 } } };
    expect(keyAt(r, frames, 3, id).rot).toBe(0);
  });

  it('turns the shortest way round', () => {
    const r = rig();
    const id = r.bones[0].id;
    r.keys = { a: { [id]: { rot: 3, dx: 0, dy: 0 } }, c: { [id]: { rot: -3, dx: 0, dy: 0 } } };
    const mid = keyAt(r, ['a', 'b', 'c'], 1, id).rot;
    expect(Math.abs(Math.abs(mid) - Math.PI)).toBeLessThan(0.01);
  });

  it('children follow their parent', () => {
    const r = rig();
    const [root, arm] = r.bones;
    r.keys = { a: { [root.id]: { rot: Math.PI / 2, dx: 0, dy: 0 } } };
    const m = poseMatrices(r, ['a'], 0);
    // The arm starts at (20,10); turning the root 90° about (10,10) puts it at (10,20).
    const p = apply(m.get(arm.id)!, 20, 10);
    expect(p.x).toBeCloseTo(10);
    expect(p.y).toBeCloseTo(20);
    // Moving a bone shifts its children too.
    r.keys = { a: { [root.id]: { rot: 0, dx: 3, dy: 4 } } };
    const q = apply(poseMatrices(r, ['a'], 0).get(arm.id)!, 20, 10);
    expect(q).toEqual({ x: 23, y: 14 });
  });
});

describe('GIF', () => {
  it('LZW round-trips, including past the 4096-code reset', () => {
    const data = new Uint8Array(20000);
    let s = 7;
    for (let i = 0; i < data.length; i++) {
      s = (s * 1103515245 + 12345) & 0x7fffffff;
      data[i] = (s >> 8) % 37;
    }
    for (const min of [2, 6, 8]) {
      const src = data.map((v) => v % (1 << min));
      const enc = lzwEncode(src, min);
      expect(lzwDecode(enc, min, src.length)).toEqual(src);
    }
    const flat = new Uint8Array(5000).fill(3);
    expect(lzwDecode(lzwEncode(flat, 2), 2, flat.length)).toEqual(flat);
  });

  it('keeps exact colours when they fit and reduces them when not', () => {
    const d = new Uint8ClampedArray(4 * 3);
    d.set([255, 0, 0, 255, 0, 255, 0, 255, 0, 0, 0, 0]);
    expect(buildPalette([d], 256).sort()).toEqual([0x00ff00, 0xff0000].sort());
    const many = new Uint8ClampedArray(4 * 1000);
    for (let i = 0; i < 1000; i++) many.set([i % 256, (i * 7) % 256, (i * 13) % 256, 255], i * 4);
    expect(buildPalette([many], 16).length).toBe(16);
  });

  it('writes a valid GIF header, loop block and trailer', () => {
    const f = new Uint8ClampedArray(4 * 4);
    f.set([255, 0, 0, 255, 0, 0, 0, 0, 0, 0, 255, 255, 255, 255, 255, 255]);
    const g = encodeGif(2, 2, [
      { data: f, delay: 100 },
      { data: f, delay: 250 },
    ]);
    expect(String.fromCharCode(...g.slice(0, 6))).toBe('GIF89a');
    expect(g[6] | (g[7] << 8)).toBe(2);
    expect(g[g.length - 1]).toBe(0x3b);
    expect(String.fromCharCode(...g)).toContain('NETSCAPE2.0');
  });
});
