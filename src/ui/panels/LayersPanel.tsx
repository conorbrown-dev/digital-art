import { ArrowDownToLine, CircleDot, Copy, Eye, EyeOff, Lock, LockOpen, Plus, Trash2, Type } from 'lucide-react';
import { useEffect, useRef, useState } from 'react';
import { editor } from '../../core/editor';
import { drawMaskVisible } from '../../core/mask';
import { useApp } from '../../core/store';
import { BLEND_MODES, type Layer } from '../../core/types';
import { Section, Select, Slider } from '../controls';

function Thumb({
  layer,
  version,
  mask = false,
  className = '',
  title,
  onClick,
}: {
  layer: Layer;
  version: number;
  mask?: boolean;
  className?: string;
  title?: string;
  onClick?: (e: React.MouseEvent) => void;
}) {
  const ref = useRef<HTMLCanvasElement>(null);
  const src = mask ? layer.mask : layer.canvas;
  useEffect(() => {
    const c = ref.current;
    if (!c || !src) return;
    const t = setTimeout(() => {
      const ctx = c.getContext('2d')!;
      const s = Math.min(c.width / src.width, c.height / src.height);
      const w = src.width * s;
      const h = src.height * s;
      const x = (c.width - w) / 2;
      const y = (c.height - h) / 2;
      ctx.clearRect(0, 0, c.width, c.height);
      if (mask) drawMaskVisible(ctx, src, x, y, w, h);
      else ctx.drawImage(src, x, y, w, h);
    }, 60);
    return () => clearTimeout(t);
  }, [layer, src, mask, version]);
  return <canvas ref={ref} width={44} height={44} className={'thumb ' + className} title={title} onClick={onClick} />;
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
          <button
            className="icon-btn"
            title={doc.selection ? 'Add layer mask from the selection' : 'Add layer mask (Alt-click: hide all)'}
            disabled={!!active?.mask}
            onClick={(e) => editor.addMask(e.altKey ? 'hide' : doc.selection ? 'selection' : 'reveal')}
          >
            <CircleDot size={14} />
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
          {active.mask && (
            <div className="mask-bar">
              <div className="seg" role="group" aria-label="Paint on">
                <button className={!active.editMask ? 'on' : ''} title="Paint on the layer's pixels" onClick={() => editor.setEditMask(active.id, false)}>
                  Layer
                </button>
                <button className={active.editMask ? 'on' : ''} title="Paint on the mask: black hides, white shows (Ctrl+\)" onClick={() => editor.setEditMask(active.id, true)}>
                  Mask
                </button>
              </div>
              <button className={'toggle' + (doc.maskViewId === active.id ? ' on' : '')} title="Show the mask in black and white (\ or Alt-click the mask)" onClick={() => editor.toggleMaskView(active.id)}>
                View
              </button>
              <button className={'toggle' + (active.maskEnabled === false ? ' on' : '')} title="Turn the mask off without deleting it (Shift-click the mask)" onClick={() => editor.toggleMaskEnabled(active.id)}>
                Off
              </button>
              <button className="toggle" title="Swap what the mask shows and hides" onClick={() => editor.invertMask()}>
                Invert
              </button>
              <button className="toggle" title="Bake the mask into the layer's pixels" onClick={() => editor.applyMask()}>
                Apply
              </button>
              <button className="icon-btn" title="Delete mask" aria-label="Delete mask" onClick={() => editor.deleteMask()}>
                <Trash2 size={12} />
              </button>
            </div>
          )}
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
            <Thumb
              layer={l}
              version={version}
              className={l.mask && l.id === active?.id && !l.editMask ? 'target' : ''}
              title={l.mask ? 'Click to paint on the layer' : undefined}
              onClick={(e) => {
                if (!l.mask || e.ctrlKey || e.metaKey) return;
                e.stopPropagation();
                editor.setEditMask(l.id, false);
              }}
            />
            {l.mask && (
              <Thumb
                layer={l}
                version={version}
                mask
                className={'mask-thumb' + (l.id === active?.id && l.editMask ? ' target' : '') + (l.maskEnabled === false ? ' disabled' : '')}
                title="Layer mask. Click to paint on it. Alt-click to view it, Shift-click to turn it off, Ctrl-click to select from it."
                onClick={(e) => {
                  e.stopPropagation();
                  if (e.ctrlKey || e.metaKey) editor.maskToSelection(l.id);
                  else if (e.shiftKey) editor.toggleMaskEnabled(l.id);
                  else if (e.altKey) editor.toggleMaskView(l.id);
                  else editor.setEditMask(l.id, true);
                }}
              />
            )}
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
