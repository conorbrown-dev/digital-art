import { useEffect, useState } from 'react';
import { editor } from '../core/editor';
import { useApp } from '../core/store';
import { TOOL_META } from '../tools';
import { onCursorPos } from './status';

export function StatusBar() {
  useApp((s) => s.version);
  const tool = useApp((s) => s.tool);
  const [pos, setPos] = useState<{ x: number; y: number } | null>(null);
  useEffect(() => {
    const off = onCursorPos((x, y) => setPos({ x, y }));
    return () => {
      off();
    };
  }, []);
  const doc = editor.doc;
  if (!doc) return <footer className="statusbar" />;
  const sel = doc.selection?.bounds;
  const cell = doc.grid.type !== 'none' ? doc.grid.size : 0;
  return (
    <footer className="statusbar">
      <span>
        {doc.width} × {doc.height} px
      </span>
      <span className="zoom-control">
        <button className="icon-btn" onClick={() => editor.setZoom(doc.view.zoom / 1.25, undefined, false)} aria-label="Zoom out">
          −
        </button>
        <button className="zoom-readout" onClick={() => editor.fitToScreen()} title="Fit on screen">
          {Math.round(doc.view.zoom * 1000) / 10}%
        </button>
        <button className="icon-btn" onClick={() => editor.setZoom(doc.view.zoom * 1.25, undefined, false)} aria-label="Zoom in">
          +
        </button>
      </span>
      {pos && (
        <span>
          {Math.floor(pos.x)}, {Math.floor(pos.y)}
          {cell > 0 && doc.grid.type === 'square' && ` · square ${Math.floor((pos.x - doc.grid.offsetX) / cell) + 1}, ${Math.floor((pos.y - doc.grid.offsetY) / cell) + 1}`}
        </span>
      )}
      {sel && (
        <span>
          Selection {sel.w} × {sel.h}
          {cell > 0 && ` (${(sel.w / cell).toFixed(1)} × ${(sel.h / cell).toFixed(1)} squares)`}
        </span>
      )}
      {doc.maskViewId ? (
        <span className="status-mask">Viewing mask (press \ to go back)</span>
      ) : (
        doc.active?.mask &&
        doc.active.editMask && <span className="status-mask">Painting on mask: black hides, white shows</span>
      )}
      <span className="spacer" />
      <span className="hint">{TOOL_META[tool]?.hint}</span>
    </footer>
  );
}
