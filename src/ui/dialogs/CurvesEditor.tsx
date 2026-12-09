import { useRef, useState } from 'react';
import { curveLut, type CurvesValue } from '../../filters/adjust';

type Channel = keyof CurvesValue;
const COLORS: Record<Channel, string> = { rgb: 'var(--text)', r: '#ff5a5a', g: '#5ad65a', b: '#5a8cff' };
const SIZE = 220;

export function CurvesEditor({ value, onChange }: { value: CurvesValue; onChange: (v: CurvesValue) => void }) {
  const [ch, setCh] = useState<Channel>('rgb');
  const svg = useRef<SVGSVGElement>(null);
  const drag = useRef<number | null>(null);
  const pts = value[ch];
  const lut = curveLut(pts);
  let path = '';
  for (let x = 0; x < 256; x += 2) path += `${x === 0 ? 'M' : 'L'}${(x / 255) * SIZE},${SIZE - (lut[x] / 255) * SIZE}`;

  const toVal = (e: React.PointerEvent): [number, number] => {
    const r = svg.current!.getBoundingClientRect();
    return [
      Math.round(Math.min(255, Math.max(0, ((e.clientX - r.left) / r.width) * 255))),
      Math.round(Math.min(255, Math.max(0, (1 - (e.clientY - r.top) / r.height) * 255))),
    ];
  };
  const setPts = (next: [number, number][]) => onChange({ ...value, [ch]: next });

  return (
    <div className="curves">
      <div className="row">
        {(['rgb', 'r', 'g', 'b'] as Channel[]).map((c) => (
          <button key={c} className={'toggle' + (c === ch ? ' on' : '')} onClick={() => setCh(c)}>
            {c === 'rgb' ? 'RGB' : c.toUpperCase()}
          </button>
        ))}
        <button className="btn ghost" onClick={() => setPts([[0, 0], [255, 255]])}>
          Reset
        </button>
      </div>
      <svg
        ref={svg}
        width={SIZE}
        height={SIZE}
        viewBox={`0 0 ${SIZE} ${SIZE}`}
        className="curves-graph"
        onPointerDown={(e) => {
          (e.target as Element).setPointerCapture?.(e.pointerId);
          const [x, y] = toVal(e);
          let i = pts.findIndex((p) => Math.abs(p[0] - x) < 10 && Math.abs(p[1] - y) < 14);
          if (i < 0) {
            const next = [...pts, [x, y] as [number, number]].sort((a, b) => a[0] - b[0]);
            i = next.findIndex((p) => p[0] === x && p[1] === y);
            setPts(next);
          }
          drag.current = i;
        }}
        onPointerMove={(e) => {
          if (drag.current === null) return;
          const [x, y] = toVal(e);
          const next = pts.map((p) => [...p] as [number, number]);
          const i = drag.current;
          const lo = i > 0 ? next[i - 1][0] + 1 : 0;
          const hi = i < next.length - 1 ? next[i + 1][0] - 1 : 255;
          next[i] = [Math.min(hi, Math.max(lo, x)), y];
          setPts(next);
        }}
        onPointerUp={() => (drag.current = null)}
        onDoubleClick={(e) => {
          const [x, y] = toVal(e as unknown as React.PointerEvent);
          const i = pts.findIndex((p) => Math.abs(p[0] - x) < 10 && Math.abs(p[1] - y) < 14);
          if (i > 0 && i < pts.length - 1) setPts(pts.filter((_, j) => j !== i));
        }}
      >
        {[1, 2, 3].map((k) => (
          <g key={k} stroke="var(--border)" strokeWidth={1}>
            <line x1={(SIZE * k) / 4} y1={0} x2={(SIZE * k) / 4} y2={SIZE} />
            <line x1={0} y1={(SIZE * k) / 4} x2={SIZE} y2={(SIZE * k) / 4} />
          </g>
        ))}
        <line x1={0} y1={SIZE} x2={SIZE} y2={0} stroke="var(--border)" strokeDasharray="3 3" />
        <path d={path} fill="none" stroke={COLORS[ch]} strokeWidth={2} />
        {pts.map((p, i) => (
          <circle key={i} cx={(p[0] / 255) * SIZE} cy={SIZE - (p[1] / 255) * SIZE} r={5} fill="var(--panel)" stroke={COLORS[ch]} strokeWidth={2} />
        ))}
      </svg>
      <p className="hint">Click to add a point, drag to bend, double-click a point to remove it.</p>
    </div>
  );
}
