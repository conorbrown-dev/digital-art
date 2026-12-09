import { rgbToHex } from '../core/color';
import { editor } from '../core/editor';

/** Read the colour at a document point, from the merged image or the active layer. */
export function sampleColor(x: number, y: number, merged: boolean): string | null {
  const doc = editor.doc;
  if (!doc) return null;
  const ix = Math.floor(x);
  const iy = Math.floor(y);
  if (ix < 0 || iy < 0 || ix >= doc.width || iy >= doc.height) return null;
  const src = merged ? editor.getComposite(doc) : doc.active?.canvas;
  if (!src) return null;
  const d = src.getContext('2d', { willReadFrequently: true })!.getImageData(ix, iy, 1, 1).data;
  if (d[3] === 0) return null;
  return rgbToHex({ r: d[0], g: d[1], b: d[2] });
}
