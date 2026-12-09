import { createCanvas, ctx2d, getPixels } from '../core/canvas';
import type { ArtDocument } from '../core/document';
import { frameImage, playRange } from './anim';
import { encodeGif } from './gif';

export interface AnimExportOptions {
  /** Whole-number scale, drawn with hard pixel edges. */
  scale: number;
  /** Tag id, or null for every frame. */
  tagId: string | null;
}

/** Frame indices to export, in play order for the tag's direction. */
export function exportFrames(doc: ArtDocument, tagId: string | null): number[] {
  const r = playRange(doc, tagId);
  const fwd: number[] = [];
  for (let i = r.from; i <= r.to; i++) fwd.push(i);
  if (r.direction === 'reverse') return fwd.reverse();
  if (r.direction === 'pingpong') return [...fwd, ...fwd.slice(1, -1).reverse()];
  return fwd;
}

function scaled(src: HTMLCanvasElement, scale: number) {
  if (scale === 1) return src;
  const c = createCanvas(src.width * scale, src.height * scale);
  const ctx = ctx2d(c);
  ctx.imageSmoothingEnabled = false;
  ctx.drawImage(src, 0, 0, c.width, c.height);
  return c;
}

export function exportGif(doc: ArtDocument, o: AnimExportOptions & { loop: 'forever' | 'once' }): Blob {
  const frames = exportFrames(doc, o.tagId).map((i) => {
    const c = scaled(frameImage(doc, i), o.scale);
    return { data: getPixels(c).data, delay: doc.frames[i].duration };
  });
  const bytes = encodeGif(doc.width * o.scale, doc.height * o.scale, frames, o.loop === 'forever' ? 0 : -1);
  return new Blob([bytes as BlobPart], { type: 'image/gif' });
}

export type SheetLayout = 'row' | 'column' | 'grid';

export interface SheetOptions extends AnimExportOptions {
  layout: SheetLayout;
  padding: number;
}

/** Draw the frames into one sprite sheet, and describe it in Aseprite's JSON format. */
export function buildSpriteSheet(doc: ArtDocument, o: SheetOptions, imageName: string) {
  const ids = exportFrames(doc, o.tagId);
  const fw = doc.width * o.scale;
  const fh = doc.height * o.scale;
  const n = ids.length;
  const cols = o.layout === 'row' ? n : o.layout === 'column' ? 1 : Math.ceil(Math.sqrt(n));
  const rows = Math.ceil(n / cols);
  const pad = Math.max(0, Math.round(o.padding));
  const sheet = createCanvas(cols * fw + (cols + 1) * pad, rows * fh + (rows + 1) * pad);
  const ctx = ctx2d(sheet);
  ctx.imageSmoothingEnabled = false;
  const frames: Record<string, unknown> = {};
  ids.forEach((fi, k) => {
    const x = pad + (k % cols) * (fw + pad);
    const y = pad + Math.floor(k / cols) * (fh + pad);
    ctx.drawImage(frameImage(doc, fi), x, y, fw, fh);
    frames[`${doc.name} ${fi}.png`] = {
      frame: { x, y, w: fw, h: fh },
      rotated: false,
      trimmed: false,
      spriteSourceSize: { x: 0, y: 0, w: fw, h: fh },
      sourceSize: { w: fw, h: fh },
      duration: doc.frames[fi].duration,
    };
  });
  const first = ids[0] ?? 0;
  const json = {
    frames,
    meta: {
      app: 'https://digital-art.orangecastle.net',
      version: '1',
      image: imageName,
      format: 'RGBA8888',
      size: { w: sheet.width, h: sheet.height },
      scale: String(o.scale),
      frameTags: doc.tags
        .filter((t) => !o.tagId || t.id === o.tagId)
        .map((t) => ({ name: t.name, from: Math.max(0, t.from - first), to: Math.max(0, t.to - first), direction: t.direction === 'pingpong' ? 'pingpong' : t.direction })),
    },
  };
  return { sheet, json };
}
