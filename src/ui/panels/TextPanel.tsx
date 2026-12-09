import { AlignCenter, AlignLeft, AlignRight, Bold, Italic } from 'lucide-react';
import { useEffect, useRef } from 'react';
import { editor } from '../../core/editor';
import { useApp } from '../../core/store';
import { FONT_FAMILIES, fontString, renderText } from '../../core/text';
import type { Layer, TextData } from '../../core/types';
import { TEXT_FOCUS_EVENT } from '../../tools/text';
import { ColorInput, Section, Select, Slider } from '../controls';

/** Load a web font before drawing with it, then redraw the layer. */
export function ensureFont(layer: Layer) {
  if (!layer.text || !document.fonts) return;
  document.fonts.load(fontString(layer.text), layer.text.text).then(() => {
    renderText(layer);
    editor.changed();
  });
}

export function TextPanel() {
  useApp((s) => s.version);
  const tool = useApp((s) => s.tool);
  const area = useRef<HTMLTextAreaElement>(null);
  const editRef = useRef<ReturnType<typeof editor.beginPropEdit>>(null);
  const idle = useRef<number | undefined>(undefined);
  const doc = editor.doc;
  const layer = doc?.active;

  useEffect(() => {
    const focus = () =>
      requestAnimationFrame(() => {
        area.current?.focus();
        area.current?.select();
      });
    window.addEventListener(TEXT_FOCUS_EVENT, focus);
    return () => window.removeEventListener(TEXT_FOCUS_EVENT, focus);
  }, []);

  if (!layer?.text) {
    if (tool !== 'text') return null;
    return (
      <Section title="Text">
        <p className="hint">Click on the canvas to add a text layer.</p>
      </Section>
    );
  }
  const t = layer.text;

  const live = (patch: Partial<TextData>) => {
    if (!editRef.current) editRef.current = editor.beginPropEdit();
    Object.assign(t, patch);
    renderText(layer);
    editor.changed();
  };
  /** For colour pickers: record one undo step once the user stops dragging. */
  const liveColor = (patch: Partial<TextData>) => {
    live(patch);
    clearTimeout(idle.current);
    idle.current = window.setTimeout(() => commit('Text colour'), 500);
  };
  const commit = (label = 'Edit text') => {
    if (editRef.current) editor.commitPropEdit(editRef.current, label);
    editRef.current = null;
  };
  const set = (patch: Partial<TextData>, label = 'Text style') => {
    editor.setLayerProps(layer.id, { text: { ...t, ...patch } }, label);
    if (patch.fontFamily || patch.bold !== undefined || patch.italic !== undefined) ensureFont(layer);
  };
  const slider = (label: string, key: keyof TextData, min: number, max: number, step = 1, unit?: string) => (
    <Slider
      compact
      label={label}
      value={t[key] as number}
      min={min}
      max={max}
      step={step}
      unit={unit}
      onStart={() => (editRef.current = editor.beginPropEdit())}
      onChange={(v) => live({ [key]: v } as Partial<TextData>)}
      onCommit={() => commit(label)}
    />
  );

  return (
    <Section title="Text">
      <div className="text-panel">
        <textarea
          ref={area}
          value={t.text}
          rows={3}
          aria-label="Text"
          onFocus={() => (editRef.current = editor.beginPropEdit())}
          onChange={(e) => live({ text: e.target.value })}
          onBlur={() => {
            commit('Edit text');
            if (layer.name !== t.text.split('\n')[0].slice(0, 32)) editor.setLayerProps(layer.id, { name: t.text.split('\n')[0].slice(0, 32) || 'Text' }, 'Rename layer');
          }}
        />
        <Select label="Font" value={t.fontFamily} options={FONT_FAMILIES.map((f) => ({ value: f, label: f }))} onChange={(fontFamily) => set({ fontFamily })} />
        <div className="row">
          <button className={'toggle' + (t.bold ? ' on' : '')} onClick={() => set({ bold: !t.bold })} aria-label="Bold">
            <Bold size={13} />
          </button>
          <button className={'toggle' + (t.italic ? ' on' : '')} onClick={() => set({ italic: !t.italic })} aria-label="Italic">
            <Italic size={13} />
          </button>
          <button className={'toggle' + (t.align === 'left' ? ' on' : '')} onClick={() => set({ align: 'left' })} aria-label="Align left">
            <AlignLeft size={13} />
          </button>
          <button className={'toggle' + (t.align === 'center' ? ' on' : '')} onClick={() => set({ align: 'center' })} aria-label="Centre">
            <AlignCenter size={13} />
          </button>
          <button className={'toggle' + (t.align === 'right' ? ' on' : '')} onClick={() => set({ align: 'right' })} aria-label="Align right">
            <AlignRight size={13} />
          </button>
          <ColorInput value={t.color} onChange={(color) => liveColor({ color })} />
        </div>
        {slider('Size', 'fontSize', 6, 800, 1, 'px')}
        {slider('Letter spacing', 'letterSpacing', -20, 100, 0.5, 'px')}
        {slider('Line height', 'lineHeight', 0.6, 3, 0.05)}
        {slider('Arc', 'arc', -360, 360, 1, '°')}
        <div className="mini-label">Outline</div>
        <div className="row">
          <ColorInput value={t.strokeColor} onChange={(strokeColor) => liveColor({ strokeColor })} />
          {slider('Width', 'strokeWidth', 0, 60, 0.5, 'px')}
        </div>
        <div className="mini-label">Shadow / glow</div>
        <div className="row">
          <ColorInput value={t.shadowColor} onChange={(shadowColor) => liveColor({ shadowColor })} />
          {slider('Blur', 'shadowBlur', 0, 100, 1, 'px')}
        </div>
        {slider('Offset X', 'shadowX', -100, 100, 1, 'px')}
        {slider('Offset Y', 'shadowY', -100, 100, 1, 'px')}
        <button
          className="btn ghost"
          title="Turn the text into pixels so you can paint on it or filter it"
          onClick={() => {
            editor.setLayerProps(layer.id, { text: undefined }, 'Rasterize text');
          }}
        >
          Rasterize
        </button>
      </div>
    </Section>
  );
}
