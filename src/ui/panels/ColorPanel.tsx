import { Plus } from 'lucide-react';
import { useEffect, useRef, useState } from 'react';
import { hexToRgb, hsvToRgb, rgbToHex, rgbToHsv, shiftHue } from '../../core/color';
import { useApp } from '../../core/store';
import { Section } from '../controls';
import { getPixels } from '../../core/canvas';
import { flatten } from '../../core/compositor';
import { editor } from '../../core/editor';
import { DEFAULT_SWATCHES } from '../../core/store';
import { PALETTES, uniqueColors } from '../../pixel/pixel';

function SVSquare({ h, s, v, onChange }: { h: number; s: number; v: number; onChange: (s: number, v: number) => void }) {
  const ref = useRef<HTMLDivElement>(null);
  const pick = (e: React.PointerEvent) => {
    const r = ref.current!.getBoundingClientRect();
    onChange(Math.min(1, Math.max(0, (e.clientX - r.left) / r.width)), Math.min(1, Math.max(0, 1 - (e.clientY - r.top) / r.height)));
  };
  return (
    <div
      ref={ref}
      className="sv-square"
      style={{ background: `hsl(${h * 360}, 100%, 50%)` }}
      onPointerDown={(e) => {
        (e.target as HTMLElement).setPointerCapture(e.pointerId);
        pick(e);
      }}
      onPointerMove={(e) => e.buttons && pick(e)}
    >
      <div className="sv-white" />
      <div className="sv-black" />
      <div className="sv-knob" style={{ left: `${s * 100}%`, top: `${(1 - v) * 100}%` }} />
    </div>
  );
}

function HueBar({ h, onChange }: { h: number; onChange: (h: number) => void }) {
  const ref = useRef<HTMLDivElement>(null);
  const pick = (e: React.PointerEvent) => {
    const r = ref.current!.getBoundingClientRect();
    onChange(Math.min(0.9999, Math.max(0, (e.clientX - r.left) / r.width)));
  };
  return (
    <div
      ref={ref}
      className="hue-bar"
      onPointerDown={(e) => {
        (e.target as HTMLElement).setPointerCapture(e.pointerId);
        pick(e);
      }}
      onPointerMove={(e) => e.buttons && pick(e)}
    >
      <div className="hue-knob" style={{ left: `${h * 100}%` }} />
    </div>
  );
}

export function ColorPanel() {
  const primary = useApp((s) => s.primary);
  const secondary = useApp((s) => s.secondary);
  const swatches = useApp((s) => s.swatches);
  const recent = useApp((s) => s.recent);
  const { setPrimary, setSecondary, addSwatch, removeSwatch, pushRecent } = useApp.getState();
  const [hsv, setHsv] = useState(() => rgbToHsv(hexToRgb(primary)));
  const [hex, setHex] = useState(primary);
  const ownChange = useRef(false);

  useEffect(() => {
    if (ownChange.current) {
      ownChange.current = false;
      return;
    }
    const next = rgbToHsv(hexToRgb(primary));
    // keep hue when the colour is grey so the square doesn't jump to red
    setHsv((prev) => ({ h: next.s < 0.001 || next.v < 0.001 ? prev.h : next.h, s: next.v < 0.001 ? prev.s : next.s, v: next.v }));
    setHex(primary);
  }, [primary]);

  // remember colours actually used, after the user stops picking
  useEffect(() => {
    const t = setTimeout(() => pushRecent(primary), 1200);
    return () => clearTimeout(t);
  }, [primary, pushRecent]);

  const apply = (n: { h: number; s: number; v: number }) => {
    setHsv(n);
    const c = rgbToHex(hsvToRgb(n));
    ownChange.current = true;
    setHex(c);
    setPrimary(c);
  };

  const harmonies = [shiftHue(primary, 180), shiftHue(primary, 30), shiftHue(primary, -30), shiftHue(primary, 120), shiftHue(primary, -120)];

  return (
    <Section title="Colour">
      <div className="color-panel">
        <SVSquare h={hsv.h} s={hsv.s} v={hsv.v} onChange={(s, v) => apply({ ...hsv, s, v })} />
        <HueBar h={hsv.h} onChange={(h) => apply({ ...hsv, h })} />
        <div className="color-row">
          <div className="color-pair">
            <span className="chip big" style={{ background: primary }} title="Primary" />
            <span className="chip small" style={{ background: secondary }} title="Secondary (click to swap)" onClick={() => useApp.getState().swapColors()} />
          </div>
          <input
            className="hex"
            value={hex}
            aria-label="Hex colour"
            onChange={(e) => {
              setHex(e.target.value);
              if (/^#?[0-9a-f]{6}$/i.test(e.target.value)) setPrimary(e.target.value.startsWith('#') ? e.target.value : '#' + e.target.value);
            }}
          />
          <button className="icon-btn" title="Add to swatches" onClick={() => addSwatch(primary)}>
            <Plus size={14} />
          </button>
        </div>
        <div className="mini-label">Harmonies</div>
        <div className="swatches">
          {harmonies.map((c, i) => (
            <button key={i} className="swatch" style={{ background: c }} title={['Complement', 'Analogous +30°', 'Analogous -30°', 'Triad', 'Triad'][i]} onClick={() => setPrimary(c)} />
          ))}
        </div>
        {recent.length > 0 && (
          <>
            <div className="mini-label">Recent</div>
            <div className="swatches">
              {recent.map((c) => (
                <button key={c} className="swatch" style={{ background: c }} title={c} onClick={() => setPrimary(c)} />
              ))}
            </div>
          </>
        )}
        <div className="palette-row">
          <select
            className="tl-select"
            value=""
            aria-label="Load a palette"
            onChange={(e) => {
              const v = e.target.value;
              if (v === 'image') {
                const doc = editor.doc;
                if (!doc) return;
                const cols = uniqueColors(getPixels(flatten(doc)), 256);
                if (!cols.length) useApp.getState().showToast('The image has no colours yet.');
                else {
                  useApp.setState({ swatches: cols });
                  useApp.getState().showToast(`Swatches now hold the image's ${cols.length} colour${cols.length === 1 ? '' : 's'}.`);
                }
              } else if (v === 'default') useApp.setState({ swatches: DEFAULT_SWATCHES });
              else {
                const p = PALETTES.find((x) => x.name === v);
                if (p) useApp.setState({ swatches: [...p.colors] });
              }
            }}
          >
            <option value="">Load palette…</option>
            {PALETTES.map((p) => (
              <option key={p.name} value={p.name}>
                {p.name} ({p.colors.length})
              </option>
            ))}
            <option value="image">Colours used in this image</option>
            <option value="default">Default swatches</option>
          </select>
        </div>
        <div className="mini-label">Swatches · right-click for secondary, Alt-click removes</div>
        <div className="swatches">
          {swatches.map((c, i) => (
            <button
              key={i}
              className="swatch"
              style={{ background: c }}
              title={c}
              onClick={(e) => (e.altKey ? removeSwatch(i) : setPrimary(c))}
              onContextMenu={(e) => {
                e.preventDefault();
                setSecondary(c);
              }}
            />
          ))}
        </div>
      </div>
    </Section>
  );
}
