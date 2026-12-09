import { editor } from '../core/editor';
import { useApp } from '../core/store';
import { DEFAULT_TEXT, renderText, textBounds } from '../core/text';
import type { Layer } from '../core/types';
import { toScreen, type PointerInfo, type Tool, type ViewInfo } from './types';

export const TEXT_FOCUS_EVENT = 'digital-art:focus-text';

function hitText(x: number, y: number): Layer | null {
  const doc = editor.doc;
  if (!doc) return null;
  for (let i = doc.layers.length - 1; i >= 0; i--) {
    const l = doc.layers[i];
    if (!l.text || !l.visible) continue;
    const b = textBounds(l);
    if (b && x >= b.x && x <= b.x + b.w && y >= b.y && y <= b.y + b.h) return l;
  }
  return null;
}

export class TextTool implements Tool {
  private drag: { layer: Layer; sx: number; sy: number; x: number; y: number; moved: boolean; before: ReturnType<typeof editor.beginPropEdit> } | null = null;

  cursor() {
    return 'text';
  }

  down(p: PointerInfo) {
    const doc = editor.doc;
    if (!doc) return;
    const hit = hitText(p.x, p.y);
    if (hit) {
      editor.selectLayer(hit.id);
      this.drag = { layer: hit, sx: p.x, sy: p.y, x: hit.text!.x, y: hit.text!.y, moved: false, before: editor.beginPropEdit() };
      window.dispatchEvent(new Event(TEXT_FOCUS_EVENT));
      return;
    }
    const st = useApp.getState();
    const last = doc.layers.slice().reverse().find((l) => l.text)?.text;
    const size = Math.round(Math.max(16, Math.min(400, doc.height / 12)));
    const layer = doc.newLayer('Text');
    layer.text = {
      ...DEFAULT_TEXT,
      ...(last ? { fontFamily: last.fontFamily, bold: last.bold, italic: last.italic, strokeColor: last.strokeColor, strokeWidth: last.strokeWidth, shadowBlur: last.shadowBlur, shadowColor: last.shadowColor } : {}),
      fontSize: last?.fontSize ?? size,
      color: st.primary,
      x: Math.round(p.x),
      y: Math.round(p.y),
    };
    renderText(layer);
    doc.structural('Add text', () => {
      doc.layers.splice(doc.layerIndex(doc.activeId) + 1, 0, layer);
      doc.activeId = layer.id;
    });
    editor.changed();
    setTimeout(() => window.dispatchEvent(new Event(TEXT_FOCUS_EVENT)), 30);
  }

  move(p: PointerInfo) {
    const d = this.drag;
    if (!d) return;
    d.moved = true;
    d.layer.text!.x = Math.round(d.x + p.x - d.sx);
    d.layer.text!.y = Math.round(d.y + p.y - d.sy);
    renderText(d.layer);
    editor.invalidate();
  }

  up() {
    if (this.drag?.moved) editor.commitPropEdit(this.drag.before, 'Move text');
    this.drag = null;
  }

  overlay(ctx: CanvasRenderingContext2D, v: ViewInfo) {
    const layer = editor.doc?.active;
    if (!layer?.text) return;
    const b = textBounds(layer);
    if (!b) return;
    const a = toScreen(v, b.x, b.y);
    ctx.save();
    ctx.strokeStyle = '#ff9138';
    ctx.setLineDash([5, 4]);
    ctx.strokeRect(a.x, a.y, b.w * v.zoom, b.h * v.zoom);
    ctx.restore();
  }
}
