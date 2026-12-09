import { editor } from '../core/editor';

/** Snap a document point to the grid when grid snapping is on (square grids only). */
export function snapPoint(x: number, y: number) {
  const doc = editor.doc;
  if (!doc || !doc.grid.snap || doc.grid.type !== 'square') return { x, y };
  const g = doc.grid;
  return {
    x: Math.round((x - g.offsetX) / g.size) * g.size + g.offsetX,
    y: Math.round((y - g.offsetY) / g.size) * g.size + g.offsetY,
  };
}
