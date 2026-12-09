import { useEffect, useMemo, useRef, useState } from 'react';
import { cloneCanvas, createCanvas, ctx2d, getPixels, putPixels } from '../../core/canvas';
import { editor } from '../../core/editor';
import type { Selection } from '../../core/selection';
import { useApp } from '../../core/store';
import type { CurvesValue } from '../../filters/adjust';
import { defaultParams, filterById, type Params } from '../../filters/registry';
import { Check, ColorInput, Modal, Select, Slider } from '../controls';
import { CurvesEditor } from './CurvesEditor';

/** Keep the original outside the selection, the filtered result inside it. */
function masked(orig: HTMLCanvasElement, filtered: HTMLCanvasElement, sel: Selection | null) {
  if (!sel) return filtered;
  const out = cloneCanvas(orig);
  const inside = cloneCanvas(filtered);
  const ic = ctx2d(inside);
  ic.globalCompositeOperation = 'destination-in';
  ic.drawImage(sel.mask, 0, 0);
  const oc = ctx2d(out);
  oc.globalCompositeOperation = 'destination-out';
  oc.drawImage(sel.mask, 0, 0);
  oc.globalCompositeOperation = 'source-over';
  oc.drawImage(inside, 0, 0);
  return out;
}

const lastParams = new Map<string, Params>();

export function FilterDialog({ id }: { id: string }) {
  const def = filterById(id)!;
  const close = useApp((s) => s.closeDialog);
  const st = useApp.getState();
  const ctx = { primary: st.primary, secondary: st.secondary };
  const [params, setParams] = useState<Params>(() => ({ ...defaultParams(def, ctx), ...(lastParams.get(id) ?? {}) }));
  const [preview, setPreview] = useState(true);
  const [busy, setBusy] = useState(false);
  const doc = editor.doc!;
  const layer = useMemo(() => editor.editableLayer(), []);
  const result = useRef<HTMLCanvasElement | null>(null);
  const big = doc.width * doc.height > 4_000_000;

  const compute = (p: Params) => {
    if (!layer) return null;
    const img = getPixels(layer.canvas);
    def.apply(img, p, ctx);
    const out = createCanvas(doc.width, doc.height);
    putPixels(out, img);
    return out;
  };

  useEffect(() => {
    if (!layer) return;
    if (!preview) {
      editor.live.preview = null;
      editor.invalidate();
      return;
    }
    setBusy(true);
    const t = setTimeout(
      () => {
        result.current = compute(params);
        if (result.current) {
          editor.live.preview = { layerId: layer.id, canvas: masked(layer.canvas, result.current, doc.selection) };
          editor.invalidate();
        }
        setBusy(false);
      },
      big ? 350 : 120,
    );
    return () => clearTimeout(t);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [params, preview]);

  useEffect(
    () => () => {
      editor.live.preview = null;
      editor.invalidate();
    },
    [],
  );

  useEffect(() => {
    if (!layer) close();
  }, [layer, close]);
  if (!layer) return null;

  const apply = () => {
    const out = result.current && preview ? result.current : compute(params);
    editor.live.preview = null;
    if (out) editor.applyLayerPixels(def.label, layer, out);
    lastParams.set(id, params);
    close();
  };
  const set = (k: string, v: unknown) => setParams((p) => ({ ...p, [k]: v }));

  return (
    <Modal
      title={def.label}
      onClose={close}
      footer={
        <>
          <Check label="Preview" value={preview} onChange={setPreview} />
          {busy && <span className="hint">Working…</span>}
          <span className="spacer" />
          <button className="btn ghost" onClick={() => setParams(defaultParams(def, ctx))}>
            Reset
          </button>
          <button className="btn ghost" onClick={close}>
            Cancel
          </button>
          <button className="btn primary" onClick={apply}>
            Apply
          </button>
        </>
      }
    >
      <div className="filter-params">
        {doc.selection && <p className="hint">Applies inside the selection on “{layer.name}”.</p>}
        {def.params.map((p) => {
          switch (p.type) {
            case 'slider':
              return (
                <Slider key={p.key} label={p.label} value={Number(params[p.key])} min={p.min} max={p.max} step={p.step} unit={p.unit} onChange={(v) => set(p.key, v)} />
              );
            case 'check':
              return <Check key={p.key} label={p.label} value={Boolean(params[p.key])} onChange={(v) => set(p.key, v)} />;
            case 'color':
              return <ColorInput key={p.key} label={p.label} value={String(params[p.key])} onChange={(v) => set(p.key, v)} />;
            case 'select':
              return <Select key={p.key} label={p.label} value={String(params[p.key])} options={p.options} onChange={(v) => set(p.key, v)} />;
            case 'seed':
              return (
                <div key={p.key} className="row">
                  <span className="mini-label">{p.label}: {String(params[p.key])}</span>
                  <button className="btn ghost" onClick={() => set(p.key, Math.floor(Math.random() * 100000))}>
                    Randomize
                  </button>
                </div>
              );
            case 'curves':
              return <CurvesEditor key={p.key} value={params[p.key] as CurvesValue} onChange={(v) => set(p.key, v)} />;
            case 'colors': {
              const colors = params[p.key] as string[];
              return (
                <div key={p.key} className="colors-param">
                  {p.presets && (
                    <Select
                      label="Preset"
                      value=""
                      options={[{ value: '', label: 'Choose…' }, ...p.presets.map(([name]) => ({ value: name, label: name }))]}
                      onChange={(name) => {
                        const found = p.presets!.find(([n]) => n === name);
                        if (found) set(p.key, [...found[1]]);
                      }}
                    />
                  )}
                  <div className="gradient-preview" style={{ background: `linear-gradient(90deg, ${colors.join(',')})` }} />
                  <div className="row">
                    <span className="mini-label">{p.label}</span>
                    {colors.map((c, i) => (
                      <ColorInput
                        key={i}
                        value={c}
                        onChange={(v) => set(p.key, colors.map((x, j) => (j === i ? v : x)))}
                      />
                    ))}
                    {colors.length < 6 && (
                      <button className="btn ghost" onClick={() => set(p.key, [...colors, colors[colors.length - 1]])}>
                        +
                      </button>
                    )}
                    {colors.length > 2 && (
                      <button className="btn ghost" onClick={() => set(p.key, colors.slice(0, -1))}>
                        −
                      </button>
                    )}
                  </div>
                </div>
              );
            }
          }
        })}
        {def.params.length === 0 && <p className="hint">No settings.</p>}
      </div>
    </Modal>
  );
}
