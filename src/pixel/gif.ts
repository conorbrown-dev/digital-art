/**
 * A small animated GIF encoder: palette building (exact for pixel art, median cut otherwise),
 * LZW compression and GIF89a framing with per-frame delays and transparency.
 */

export interface GifFrame {
  /** RGBA pixels, width * height * 4. */
  data: Uint8ClampedArray;
  /** Delay in milliseconds (GIF stores hundredths of a second). */
  delay: number;
}

const ALPHA_CUTOFF = 128;

/** LZW-compress palette indices the way GIF expects (variable code size, clear at 4096). */
export function lzwEncode(indices: Uint8Array, minCodeSize: number): Uint8Array {
  const clear = 1 << minCodeSize;
  const eoi = clear + 1;
  let codeSize = minCodeSize + 1;
  let next = eoi + 1;
  let dict = new Map<number, number>();
  const out: number[] = [];
  let acc = 0;
  let bits = 0;
  const emit = (code: number) => {
    acc |= code << bits;
    bits += codeSize;
    while (bits >= 8) {
      out.push(acc & 0xff);
      acc >>>= 8;
      bits -= 8;
    }
  };
  emit(clear);
  if (indices.length === 0) {
    emit(eoi);
    if (bits > 0) out.push(acc & 0xff);
    return Uint8Array.from(out);
  }
  let prefix = indices[0];
  for (let i = 1; i < indices.length; i++) {
    const k = indices[i];
    const key = (prefix << 8) | k;
    const hit = dict.get(key);
    if (hit !== undefined) {
      prefix = hit;
      continue;
    }
    emit(prefix);
    if (next === 4096) {
      emit(clear);
      dict = new Map();
      next = eoi + 1;
      codeSize = minCodeSize + 1;
    } else {
      if (next >= 1 << codeSize) codeSize++;
      dict.set(key, next++);
    }
    prefix = k;
  }
  emit(prefix);
  emit(eoi);
  if (bits > 0) out.push(acc & 0xff);
  return Uint8Array.from(out);
}

/** Decode GIF LZW data (used by the tests to check the encoder). */
export function lzwDecode(data: Uint8Array, minCodeSize: number, count: number): Uint8Array {
  const clear = 1 << minCodeSize;
  const eoi = clear + 1;
  let codeSize = minCodeSize + 1;
  let table: number[][] = [];
  const reset = () => {
    table = [];
    for (let i = 0; i < clear; i++) table.push([i]);
    table.push([], []);
    codeSize = minCodeSize + 1;
  };
  reset();
  const out = new Uint8Array(count);
  let o = 0;
  let pos = 0;
  let prev: number[] | null = null;
  const read = () => {
    let code = 0;
    for (let i = 0; i < codeSize; i++) {
      const byte = data[(pos + i) >> 3];
      if (byte === undefined) return eoi;
      code |= ((byte >> ((pos + i) & 7)) & 1) << i;
    }
    pos += codeSize;
    return code;
  };
  for (;;) {
    const code = read();
    if (code === clear) {
      reset();
      prev = null;
      continue;
    }
    if (code === eoi) break;
    let entry: number[];
    if (code < table.length) entry = table[code];
    else if (prev) entry = [...prev, prev[0]];
    else break;
    for (const v of entry) if (o < count) out[o++] = v;
    if (prev && table.length < 4096) table.push([...prev, entry[0]]);
    prev = entry;
    if (table.length >= 1 << codeSize && codeSize < 12) codeSize++;
  }
  return out;
}

/** Build a palette of at most `max` colours from opaque pixels (exact if they fit, else median cut). */
export function buildPalette(frames: Uint8ClampedArray[], max: number): number[] {
  const counts = new Map<number, number>();
  for (const d of frames)
    for (let i = 0; i < d.length; i += 4) {
      if (d[i + 3] < ALPHA_CUTOFF) continue;
      const c = (d[i] << 16) | (d[i + 1] << 8) | d[i + 2];
      counts.set(c, (counts.get(c) ?? 0) + 1);
    }
  const colors = [...counts.keys()];
  if (colors.length <= max) return colors.length ? colors : [0];
  // Median cut on the colour histogram, weighted by pixel count.
  type Box = { cols: number[] };
  const boxes: Box[] = [{ cols: colors }];
  const range = (b: Box) => {
    let lo = [255, 255, 255];
    let hi = [0, 0, 0];
    for (const c of b.cols) {
      const v = [(c >> 16) & 255, (c >> 8) & 255, c & 255];
      lo = lo.map((x, i) => Math.min(x, v[i]));
      hi = hi.map((x, i) => Math.max(x, v[i]));
    }
    const span = hi.map((x, i) => x - lo[i]);
    const axis = span.indexOf(Math.max(...span));
    return { axis, span: span[axis] };
  };
  while (boxes.length < max) {
    let best = -1;
    let bestScore = 0;
    let bestAxis = 0;
    boxes.forEach((b, i) => {
      if (b.cols.length < 2) return;
      const r = range(b);
      const weight = b.cols.reduce((n, c) => n + counts.get(c)!, 0);
      const score = r.span * Math.sqrt(weight);
      if (score > bestScore) {
        bestScore = score;
        best = i;
        bestAxis = r.axis;
      }
    });
    if (best < 0) break;
    const b = boxes[best];
    const shift = 16 - bestAxis * 8;
    b.cols.sort((x, y) => ((x >> shift) & 255) - ((y >> shift) & 255));
    const total = b.cols.reduce((n, c) => n + counts.get(c)!, 0);
    let acc = 0;
    let cut = 1;
    for (; cut < b.cols.length - 1; cut++) {
      acc += counts.get(b.cols[cut - 1])!;
      if (acc >= total / 2) break;
    }
    boxes.splice(best, 1, { cols: b.cols.slice(0, cut) }, { cols: b.cols.slice(cut) });
  }
  return boxes.map((b) => {
    let r = 0;
    let g = 0;
    let bl = 0;
    let n = 0;
    for (const c of b.cols) {
      const w = counts.get(c)!;
      r += ((c >> 16) & 255) * w;
      g += ((c >> 8) & 255) * w;
      bl += (c & 255) * w;
      n += w;
    }
    return (Math.round(r / n) << 16) | (Math.round(g / n) << 8) | Math.round(bl / n);
  });
}

/** Encode frames of the same size as an animated GIF. loop: 0 = forever, n = repeat n times, -1 = play once. */
export function encodeGif(width: number, height: number, frames: GifFrame[], loop = 0): Uint8Array {
  const hasAlpha = frames.some((f) => {
    for (let i = 3; i < f.data.length; i += 4) if (f.data[i] < ALPHA_CUTOFF) return true;
    return false;
  });
  const palette = buildPalette(
    frames.map((f) => f.data),
    hasAlpha ? 255 : 256,
  );
  const transparent = hasAlpha ? palette.length : -1;
  const tableSize = Math.max(2, 1 << Math.ceil(Math.log2(palette.length + (hasAlpha ? 1 : 0))));
  const sizeBits = Math.log2(tableSize) - 1;
  const minCode = Math.max(2, Math.log2(tableSize));
  const exact = new Map<number, number>();
  palette.forEach((c, i) => exact.set(c, i));
  const nearest = (c: number) => {
    const hit = exact.get(c);
    if (hit !== undefined) return hit;
    const r = (c >> 16) & 255;
    const g = (c >> 8) & 255;
    const b = c & 255;
    let best = 0;
    let bestD = Infinity;
    for (let i = 0; i < palette.length; i++) {
      const p = palette[i];
      const dr = r - ((p >> 16) & 255);
      const dg = g - ((p >> 8) & 255);
      const db = b - (p & 255);
      const d = dr * dr * 2 + dg * dg * 4 + db * db * 3;
      if (d < bestD) {
        bestD = d;
        best = i;
      }
    }
    exact.set(c, best);
    return best;
  };

  const out: number[] = [];
  const u8 = (v: number) => out.push(v & 255);
  const u16 = (v: number) => out.push(v & 255, (v >> 8) & 255);
  const str = (s: string) => {
    for (const ch of s) out.push(ch.charCodeAt(0));
  };
  str('GIF89a');
  u16(width);
  u16(height);
  u8(0x80 | 0x70 | sizeBits); // global table, 8-bit colour resolution
  u8(0);
  u8(0);
  for (let i = 0; i < tableSize; i++) {
    const c = palette[i] ?? 0;
    u8(c >> 16);
    u8(c >> 8);
    u8(c);
  }
  if (frames.length > 1 && loop >= 0) {
    u8(0x21);
    u8(0xff);
    u8(11);
    str('NETSCAPE2.0');
    u8(3);
    u8(1);
    u16(loop);
    u8(0);
  }
  for (const f of frames) {
    // Graphic control: delay, and clear to transparent between frames when there is transparency.
    u8(0x21);
    u8(0xf9);
    u8(4);
    u8(((hasAlpha ? 2 : 1) << 2) | (hasAlpha ? 1 : 0));
    u16(Math.max(2, Math.round(f.delay / 10)));
    u8(hasAlpha ? transparent : 0);
    u8(0);
    // Image descriptor.
    u8(0x2c);
    u16(0);
    u16(0);
    u16(width);
    u16(height);
    u8(0);
    const idx = new Uint8Array(width * height);
    const d = f.data;
    for (let p = 0, i = 0; p < idx.length; p++, i += 4) idx[p] = d[i + 3] < ALPHA_CUTOFF ? transparent : nearest((d[i] << 16) | (d[i + 1] << 8) | d[i + 2]);
    u8(minCode);
    const lzw = lzwEncode(idx, minCode);
    for (let i = 0; i < lzw.length; i += 255) {
      const n = Math.min(255, lzw.length - i);
      u8(n);
      for (let j = 0; j < n; j++) out.push(lzw[i + j]);
    }
    u8(0);
  }
  u8(0x3b);
  return Uint8Array.from(out);
}
