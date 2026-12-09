import { ArrowDownToLine, Copy, Eye, EyeOff, Lock, LockOpen, Plus, Trash2, Type } from 'lucide-react';
import { useEffect, useRef, useState } from 'react';
import { editor } from '../../core/editor';
import { useApp } from '../../core/store';
import { BLEND_MODES, type Layer } from '../../core/types';
import { Section, Select, Slider } from '../controls';

function Thumb({ layer, version }: { layer: Layer; version: number }) {
  const ref = useRef<HTMLCanvasElement>(null);
  useEffect(() => {
    const c = ref.current;
    if (!c) return;
    const t = setTimeout(() => {
      const ctx = c.getContext('2d')!;
      const s = Math.min(c.width / layer.canvas.width, c.height / layer.canvas.height);
      const w = layer.canvas.width * s;
      const h = layer.canvas.height * s;
      ctx.clearRect(0, 0, c.width, c.height);
      ctx.drawImage(layer.canvas, (c.width - w) / 2, (c.height - h) / 2, w, h);
    }, 60);
    return () => clearTimeout(t);
  }, [layer, layer.canvas, version]);
  return <canvas ref={ref} width={44} height={44} className="thumb" />;
}

export function LayersPanel() {
  const version = useApp((s) => s.version);
  useApp((s) => s.activeDocId);
  const doc = editor.doc;
  const [renaming, setRenaming] = useState<string | null>(null);
  const [dragId, setDragId] = useState<string | null>(null);
  const editRef = useRef<ReturnType<typeof editor.beginPropEdit>>(null);

  if (!doc) return null;
  const active = doc.active;
  const rows = [...doc.layers].reverse();

  return (
    <Section
      title="Layers"
      actions={
        <>
          <button className="icon-btn" title="New layer (Ctrl+Shift+N)" onClick={() => editor.addLayer()}>
            <Plus size={14} />
          </button>
          <button className="icon-btn" title="Duplicate (Ctrl+J)" onClick={() => editor.duplicateLayer()}>
            <Copy size={14} />
          </button>
          <button className="icon-btn" title="Merge down (Ctrl+E)" onClick={() => editor.mergeDown()}>
            <ArrowDownToLine size={14} />
          </button>
          <button className="icon-btn" title="Delete layer" onClick={() => editor.deleteLayer()}>
            <Trash2 size={14} />
          </button>
        </>
      }
    >
      {active && (
        <div className="layer-props">
          <Select
            value={active.blend}
            options={BLEND_MODES}
            onChange={(blend) => editor.setLayerProps(active.id, { blend }, 'Blend mode')}
          />
          <Slider
            compact
            label="Opacity"
            value={active.opacity}
            min={0}
            max={1}
            step={0.01}
            scale={100}
            unit="%"
            onStart={() => (editRef.current = editor.beginPropEdit())}
            onChange={(opacity) => {
              active.opacity = opacity;
              editor.changed();
            }}
            onCommit={() => {
              editor.commitPropEdit(editRef.current, 'Layer opacity');
              editRef.current = null;
            }}
          />
          <div className="layer-toggles">
            <button
              className={'toggle' + (active.alphaLock ? ' on' : '')}
              title="Lock transparent pixels: paint only where there's already paint (/)"
              onClick={() => editor.setLayerProps(active.id, { alphaLock: !active.alphaLock }, 'Lock transparency')}
            >
              α lock
            </button>
            <button
              className={'toggle' + (active.clip ? ' on' : '')}
              title="Clip to the layer below (Ctrl+Alt+G)"
              onClick={() => editor.setLayerProps(active.id, { clip: !active.clip }, active.clip ? 'Release clipping' : 'Clip to layer below')}
            >
              Clip
            </button>
            <button
              className={'toggle' + (active.locked ? ' on' : '')}
              title="Lock layer"
              onClick={() => editor.setLayerProps(active.id, { locked: !active.locked }, active.locked ? 'Unlock layer' : 'Lock layer')}
            >
              {active.locked ? <Lock size={12} /> : <LockOpen size={12} />} Lock
            </button>
          </div>
        </div>
      )}
      <ul className="layers" role="listbox" aria-label="Layers">
        {rows.map((l) => (
          <li
            key={l.id}
            role="option"
            aria-selected={l.id === active?.id}
            className={'layer' + (l.id === active?.id ? ' active' : '') + (l.clip ? ' clipped' : '') + (dragId === l.id ? ' dragging' : '')}
            draggable={renaming !== l.id}
            onDragStart={(e) => {
              setDragId(l.id);
              e.dataTransfer.effectAllowed = 'move';
            }}
            onDragEnd={() => setDragId(null)}
            onDragOver={(e) => e.preventDefault()}
            onDrop={(e) => {
              e.preventDefault();
              if (dragId && dragId !== l.id) editor.moveLayer(dragId, doc.layerIndex(l.id));
              setDragId(null);
            }}
            onClick={(e) => {
              if (e.ctrlKey || e.metaKey) editor.selectLayerPixels(l.id);
              else editor.selectLayer(l.id);
            }}
            onDoubleClick={() => setRenaming(l.id)}
            title="Click to select. Ctrl-click selects its pixels. Double-click renames. Drag to reorder."
          >
            <button
              className="icon-btn eye"
              aria-label={l.visible ? 'Hide layer' : 'Show layer'}
              onClick={(e) => {
                e.stopPropagation();
                editor.setLayerProps(l.id, { visible: !l.visible }, l.visible ? 'Hide layer' : 'Show layer');
              }}
            >
              {l.visible ? <Eye size={14} /> : <EyeOff size={14} />}
            </button>
            {l.clip && <span className="clip-arrow">↳</span>}
            <Thumb layer={l} version={version} />
            {renaming === l.id ? (
              <input
                autoFocus
                defaultValue={l.name}
                className="rename"
                onClick={(e) => e.stopPropagation()}
                onBlur={(e) => {
                  if (e.target.value.trim() && e.target.value !== l.name) editor.setLayerProps(l.id, { name: e.target.value.trim() }, 'Rename layer');
                  setRenaming(null);
                }}
                onKeyDown={(e) => {
                  if (e.key === 'Enter') (e.target as HTMLInputElement).blur();
                  if (e.key === 'Escape') setRenaming(null);
                }}
              />
            ) : (
              <span className="layer-name">
                {l.text && <Type size={11} />} {l.name}
              </span>
            )}
            <span className="layer-badges">
              {l.locked && <Lock size={11} />}
              {l.alphaLock && <span title="Transparency locked">α</span>}
              {l.blend !== 'source-over' && <span title="Blend mode">{BLEND_MODES.find((b) => b.value === l.blend)?.label}</span>}
              {l.opacity < 1 && <span>{Math.round(l.opacity * 100)}%</span>}
            </span>
          </li>
        ))}
      </ul>
    </Section>
  );
}
