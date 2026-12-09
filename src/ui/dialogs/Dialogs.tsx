import { useEffect, useMemo, useRef, useState } from 'react';
import { blobToImage, canvasToBlob, ctx2d } from '../../core/canvas';
import { flatten } from '../../core/compositor';
import { editor } from '../../core/editor';
import { SIZE_PRESETS, VTT_CELL_SIZES } from '../../core/presets';
import { useApp } from '../../core/store';
import type { GridType } from '../../core/types';
import { MAP_TERRAINS, paintTerrain, type MapTerrain } from '../../dnd/battlemap';
import { DEFAULT_TOKEN, renderToken, type TokenOptions, type TokenShape } from '../../dnd/token';
import { buildMenus, download, exportImage, featherSelection, growSelection, pickFiles, type MenuItem } from '../commands';
import { Check, ColorInput, Modal, NumberField, Select, Slider } from '../controls';
import { FilterDialog } from './FilterDialog';
import { buildSpriteSheet, exportFrames, exportGif, type SheetLayout } from '../../pixel/export';

const MAX_SIDE = 12000;
const clampSide = (v: number) => Math.max(1, Math.min(MAX_SIDE, Math.round(v)));

// ---------------------------------------------------------------- new document

export function NewDocForm({ onDone }: { onDone?: () => void }) {
  const [name, setName] = useState('Untitled');
  const [w, setW] = useState(3000);
  const [h, setH] = useState(3000);
  const [bg, setBg] = useState<'white' | 'transparent' | 'black' | 'custom'>('white');
  const [custom, setCustom] = useState('#e8d8b0');
  const groups = useMemo(() => [...new Set(SIZE_PRESETS.map((p) => p.group))], []);

  const create = () => {
    const background = bg === 'white' ? '#ffffff' : bg === 'black' ? '#000000' : bg === 'custom' ? custom : null;
    editor.createDoc(name || 'Untitled', clampSide(w), clampSide(h), background);
    onDone?.();
  };

  return (
    <div className="new-doc">
      <div className="presets">
        {groups.map((g) => (
          <div key={g} className="preset-group">
            <h4>{g}</h4>
            {SIZE_PRESETS.filter((p) => p.group === g).map((p) => (
              <button
                key={p.name}
                className={'preset' + (p.w === w && p.h === h ? ' on' : '')}
                onClick={() => {
                  setW(p.w);
                  setH(p.h);
                  setName(p.name);
                  if (p.transparent) setBg('transparent');
                }}
                title={p.note}
              >
                <span className="preset-shape" style={{ aspectRatio: `${p.w} / ${p.h}` }} />
                <span>
                  {p.name}
                  <small>
                    {p.w} × {p.h}
                    {p.note ? ` · ${p.note}` : ''}
                  </small>
                </span>
              </button>
            ))}
          </div>
        ))}
      </div>
      <div className="new-doc-form">
        <label className="number-field">
          <span>Name</span>
          <input value={name} onChange={(e) => setName(e.target.value)} />
        </label>
        <NumberField label="Width" value={w} onChange={setW} min={1} max={MAX_SIDE} suffix="px" />
        <NumberField label="Height" value={h} onChange={setH} min={1} max={MAX_SIDE} suffix="px" />
        <Select
          label="Background"
          value={bg}
          options={[
            { value: 'white', label: 'White' },
            { value: 'transparent', label: 'Transparent' },
            { value: 'black', label: 'Black' },
            { value: 'custom', label: 'Custom colour' },
          ]}
          onChange={setBg}
        />
        {bg === 'custom' && <ColorInput label="Colour" value={custom} onChange={setCustom} />}
        {w * h > 36_000_000 && <p className="hint warn">Very large canvases use a lot of memory and filters get slow.</p>}
        <button className="btn primary" onClick={create}>
          Create
        </button>
      </div>
    </div>
  );
}

function NewDocDialog() {
  const close = useApp((s) => s.closeDialog);
  return (
    <Modal title="New image" onClose={close} wide>
      <NewDocForm onDone={close} />
    </Modal>
  );
}

// ---------------------------------------------------------------- image / canvas size

function ResizeDialog() {
  const close = useApp((s) => s.closeDialog);
  const doc = editor.doc!;
  const [w, setW] = useState(doc.width);
  const [h, setH] = useState(doc.height);
  const [lock, setLock] = useState(true);
  const ratio = doc.width / doc.height;
  return (
    <Modal
      title="Image size"
      onClose={close}
      footer={
        <>
          <span className="spacer" />
          <button className="btn ghost" onClick={close}>
            Cancel
          </button>
          <button
            className="btn primary"
            onClick={() => {
              editor.resizeImage(clampSide(w), clampSide(h));
              close();
            }}
          >
            Resize
          </button>
        </>
      }
    >
      <NumberField label="Width" value={w} suffix="px" onChange={(v) => (setW(v), lock && setH(Math.round(v / ratio)))} />
      <NumberField label="Height" value={h} suffix="px" onChange={(v) => (setH(v), lock && setW(Math.round(v * ratio)))} />
      <Check label="Keep proportions" value={lock} onChange={setLock} />
      <div className="row">
        {[0.25, 0.5, 2].map((k) => (
          <button key={k} className="btn ghost" onClick={() => (setW(Math.round(doc.width * k)), setH(Math.round(doc.height * k)))}>
            {k * 100}%
          </button>
        ))}
      </div>
    </Modal>
  );
}

function CanvasSizeDialog() {
  const close = useApp((s) => s.closeDialog);
  const doc = editor.doc!;
  const [w, setW] = useState(doc.width);
  const [h, setH] = useState(doc.height);
  const [anchor, setAnchor] = useState({ x: 0.5, y: 0.5 });
  return (
    <Modal
      title="Canvas size"
      onClose={close}
      footer={
        <>
          <span className="spacer" />
          <button className="btn ghost" onClick={close}>
            Cancel
          </button>
          <button
            className="btn primary"
            onClick={() => {
              editor.resizeCanvas(clampSide(w), clampSide(h), anchor.x, anchor.y);
              close();
            }}
          >
            Apply
          </button>
        </>
      }
    >
      <NumberField label="Width" value={w} suffix="px" onChange={setW} />
      <NumberField label="Height" value={h} suffix="px" onChange={setH} />
      <div className="mini-label">Anchor</div>
      <div className="anchor-grid">
        {[0, 0.5, 1].flatMap((y) =>
          [0, 0.5, 1].map((x) => (
            <button key={`${x}-${y}`} className={anchor.x === x && anchor.y === y ? 'on' : ''} onClick={() => setAnchor({ x, y })} aria-label={`Anchor ${x},${y}`} />
          )),
        )}
      </div>
    </Modal>
  );
}

// ---------------------------------------------------------------- export

function ExportDialog() {
  const close = useApp((s) => s.closeDialog);
  const doc = editor.doc!;
  const [type, setType] = useState<'image/png' | 'image/jpeg' | 'image/webp'>('image/png');
  const [scale, setScale] = useState(1);
  const [quality, setQuality] = useState(0.92);
  return (
    <Modal
      title="Export image"
      onClose={close}
      footer={
        <>
          <span className="spacer" />
          <button className="btn ghost" onClick={close}>
            Cancel
          </button>
          <button
            className="btn primary"
            onClick={async () => {
              await exportImage(type, scale, quality);
              close();
            }}
          >
            Export
          </button>
        </>
      }
    >
      <Select
        label="Format"
        value={type}
        options={[
          { value: 'image/png', label: 'PNG (lossless, keeps transparency)' },
          { value: 'image/jpeg', label: 'JPEG (smaller, no transparency)' },
          { value: 'image/webp', label: 'WebP (small, keeps transparency)' },
        ]}
        onChange={setType}
      />
      <Slider label="Scale" value={scale} min={0.1} max={4} step={0.05} scale={100} unit="%" onChange={setScale} />
      <p className="hint">
        Output: {Math.round(doc.width * scale)} × {Math.round(doc.height * scale)} px
      </p>
      {type !== 'image/png' && <Slider label="Quality" value={quality} min={0.4} max={1} step={0.01} scale={100} unit="%" onChange={setQuality} />}
      <p className="hint">Album art stores usually want 3000 × 3000 JPEG or PNG. Tabletop apps take PNG or WebP.</p>
    </Modal>
  );
}

// ---------------------------------------------------------------- animation export

function ExportAnimDialog() {
  const close = useApp((s) => s.closeDialog);
  const doc = editor.doc!;
  const [format, setFormat] = useState<'gif' | 'sheet'>('gif');
  const [scale, setScale] = useState(doc.width <= 64 ? 8 : doc.width <= 256 ? 4 : 1);
  const [tagId, setTagId] = useState<string>('');
  const [loop, setLoop] = useState<'forever' | 'once'>('forever');
  const [layout, setLayout] = useState<SheetLayout>('row');
  const [padding, setPadding] = useState(0);
  const [withJson, setWithJson] = useState(true);
  const [busy, setBusy] = useState(false);
  const frames = exportFrames(doc, tagId || null);
  const big = doc.width * scale * doc.height * scale * frames.length > 80_000_000;
  const base = (doc.name.replace(/[^\w\- ]+/g, '').trim() || 'animation') + (tagId ? ` ${doc.tags.find((t) => t.id === tagId)?.name ?? ''}` : '');
  const run = async () => {
    setBusy(true);
    await new Promise((r) => setTimeout(r, 30));
    try {
      if (format === 'gif') download(exportGif(doc, { scale, tagId: tagId || null, loop }), `${base}.gif`);
      else {
        const { sheet, json } = buildSpriteSheet(doc, { scale, tagId: tagId || null, layout, padding }, `${base}.png`);
        download(await canvasToBlob(sheet, 'image/png'), `${base}.png`);
        if (withJson) download(new Blob([JSON.stringify(json, null, 2)], { type: 'application/json' }), `${base}.json`);
      }
      close();
    } finally {
      setBusy(false);
    }
  };
  return (
    <Modal
      title="Export animation"
      onClose={close}
      footer={
        <>
          <span className="spacer" />
          <button className="btn ghost" onClick={close}>
            Cancel
          </button>
          <button className="btn primary" disabled={busy || big} onClick={run}>
            {busy ? 'Exporting…' : 'Export'}
          </button>
        </>
      }
    >
      <Select
        label="Format"
        value={format}
        options={[
          { value: 'gif', label: 'Animated GIF' },
          { value: 'sheet', label: 'Sprite sheet (PNG + JSON)' },
        ]}
        onChange={setFormat}
      />
      <Select
        label="Frames"
        value={tagId}
        options={[{ value: '', label: `All frames (${doc.frames.length})` }, ...doc.tags.map((t) => ({ value: t.id, label: `${t.name} (${t.from + 1} to ${t.to + 1})` }))]}
        onChange={setTagId}
      />
      <Slider label="Scale" value={scale} min={1} max={16} unit="×" onChange={(v) => setScale(Math.round(v))} />
      {format === 'gif' ? (
        <Select
          label="Repeat"
          value={loop}
          options={[
            { value: 'forever', label: 'Loop forever' },
            { value: 'once', label: 'Play once' },
          ]}
          onChange={setLoop}
        />
      ) : (
        <>
          <Select
            label="Layout"
            value={layout}
            options={[
              { value: 'row', label: 'One row' },
              { value: 'column', label: 'One column' },
              { value: 'grid', label: 'Grid' },
            ]}
            onChange={setLayout}
          />
          <NumberField label="Padding" value={padding} min={0} max={64} suffix="px" onChange={(v) => setPadding(Math.max(0, Math.min(64, Math.round(v))))} />
          <Check label="Also save JSON data (Aseprite format, works with Phaser, Godot, Unity importers)" value={withJson} onChange={setWithJson} />
        </>
      )}
      <p className="hint">
        {frames.length} frame{frames.length === 1 ? '' : 's'} at {doc.width * scale} × {doc.height * scale} px
        {format === 'gif' ? '. GIF keeps up to 256 colours and on/off transparency.' : '.'}
      </p>
      {big && <p className="hint">That's too large to export at once. Lower the scale or pick fewer frames.</p>}
    </Modal>
  );
}

// ---------------------------------------------------------------- grid

function GridDialog() {
  const close = useApp((s) => s.closeDialog);
  useApp((s) => s.version);
  const doc = editor.doc!;
  const g = doc.grid;
  const set = (patch: Partial<typeof g>) => {
    doc.grid = { ...doc.grid, ...patch };
    editor.changed();
  };
  const cols = (doc.width / g.size).toFixed(1);
  const rows = (doc.height / g.size).toFixed(1);
  return (
    <Modal
      title="Map grid"
      onClose={close}
      footer={
        <>
          <span className="spacer" />
          <button className="btn primary" onClick={close}>
            Done
          </button>
        </>
      }
    >
      <Select<GridType>
        label="Type"
        value={g.type}
        options={[
          { value: 'none', label: 'Off' },
          { value: 'square', label: 'Square' },
          { value: 'hex-pointy', label: 'Hex (pointy top, columns)' },
          { value: 'hex-flat', label: 'Hex (flat top, rows)' },
        ]}
        onChange={(type) => set({ type })}
      />
      <Slider label="Cell size" value={g.size} min={10} max={400} unit="px" onChange={(size) => set({ size })} />
      <div className="row">
        {VTT_CELL_SIZES.map(([v, label]) => (
          <button key={v} className={'btn ghost' + (g.size === v ? ' on' : '')} onClick={() => set({ size: v })}>
            {label}
          </button>
        ))}
      </div>
      <p className="hint">
        {g.type === 'square' ? `${cols} × ${rows} squares (${(Number(cols) * 5).toFixed(0)} × ${(Number(rows) * 5).toFixed(0)} ft)` : ''}
      </p>
      <Slider label="Offset X" value={g.offsetX} min={-g.size} max={g.size} unit="px" onChange={(offsetX) => set({ offsetX })} />
      <Slider label="Offset Y" value={g.offsetY} min={-g.size} max={g.size} unit="px" onChange={(offsetY) => set({ offsetY })} />
      <div className="row">
        <ColorInput label="Colour" value={g.color} onChange={(color) => set({ color })} />
        <Slider compact label="Opacity" value={g.opacity} min={0.05} max={1} step={0.01} scale={100} unit="%" onChange={(opacity) => set({ opacity })} />
      </div>
      <Slider label="Line width" value={g.lineWidth} min={0.5} max={8} step={0.5} unit="px" onChange={(lineWidth) => set({ lineWidth })} />
      <Check label="Snap shapes and selections to the grid (square only)" value={g.snap} onChange={(snap) => set({ snap })} />
      <p className="hint">The grid is a guide only. Use Map › Bake grid into a layer to include it in exports.</p>
    </Modal>
  );
}

// ---------------------------------------------------------------- battle map

function BattleMapDialog() {
  const close = useApp((s) => s.closeDialog);
  const [cols, setCols] = useState(24);
  const [rows, setRows] = useState(18);
  const [cell, setCell] = useState(100);
  const [terrain, setTerrain] = useState<MapTerrain>('grass');
  const [grid, setGrid] = useState<GridType>('square');
  const [seed, setSeed] = useState(1);
  const preview = useRef<HTMLCanvasElement>(null);
  const w = cols * cell;
  const h = rows * cell;

  useEffect(() => {
    const c = preview.current;
    if (!c) return;
    const t = setTimeout(() => {
      const s = Math.min(320 / w, 220 / h);
      c.width = Math.max(1, Math.round(w * s));
      c.height = Math.max(1, Math.round(h * s));
      const ctx = c.getContext('2d')!;
      ctx.save();
      paintTerrain(ctx, terrain, c.width, c.height, cell * s, seed);
      ctx.restore();
    }, 80);
    return () => clearTimeout(t);
  }, [w, h, cell, terrain, seed]);

  const create = () => {
    const doc = editor.createDoc(`Battle map ${cols}x${rows}`, clampSide(w), clampSide(h), null);
    const bg = doc.layers[0];
    bg.name = 'Terrain';
    paintTerrain(ctx2d(bg.canvas), terrain, doc.width, doc.height, cell, seed);
    for (const n of ['Details', 'Walls & objects', 'Lighting']) {
      const l = doc.newLayer(n, n === 'Lighting' ? { blend: 'multiply' } : {});
      doc.layers.push(l);
    }
    doc.activeId = doc.layers[1].id;
    doc.grid = { ...doc.grid, type: grid, size: cell, snap: grid === 'square', opacity: 0.3 };
    editor.changed();
    close();
  };

  return (
    <Modal
      title="New battle map"
      onClose={close}
      footer={
        <>
          <span className="hint">
            {w} × {h} px · {cols * 5} × {rows * 5} ft
          </span>
          <span className="spacer" />
          <button className="btn ghost" onClick={close}>
            Cancel
          </button>
          <button className="btn primary" onClick={create}>
            Create map
          </button>
        </>
      }
    >
      <div className="split">
        <div>
          <NumberField label="Columns" value={cols} min={1} max={200} onChange={(v) => setCols(Math.max(1, Math.min(200, v)))} />
          <NumberField label="Rows" value={rows} min={1} max={200} onChange={(v) => setRows(Math.max(1, Math.min(200, v)))} />
          <Select
            label="Pixels per square"
            value={String(cell)}
            options={VTT_CELL_SIZES.map(([v, l]) => ({ value: String(v), label: l }))}
            onChange={(v) => setCell(Number(v))}
          />
          <Select label="Terrain" value={terrain} options={MAP_TERRAINS} onChange={setTerrain} />
          <Select<GridType>
            label="Grid"
            value={grid}
            options={[
              { value: 'square', label: 'Square' },
              { value: 'hex-pointy', label: 'Hex (pointy top)' },
              { value: 'hex-flat', label: 'Hex (flat top)' },
              { value: 'none', label: 'None' },
            ]}
            onChange={setGrid}
          />
          <button className="btn ghost" onClick={() => setSeed(Math.floor(Math.random() * 100000))}>
            New variation
          </button>
        </div>
        <div className="map-preview">
          <canvas ref={preview} />
          <p className="hint">You get Terrain, Details, Walls & objects and Lighting layers. Try the Foliage, Rocks and Grass brushes.</p>
        </div>
      </div>
    </Modal>
  );
}

// ---------------------------------------------------------------- token maker

function TokenDialog({ fromCanvas }: { fromCanvas: boolean }) {
  const close = useApp((s) => s.closeDialog);
  const [src, setSrc] = useState<(CanvasImageSource & { width: number; height: number }) | null>(null);
  const [o, setO] = useState<TokenOptions>({ ...DEFAULT_TOKEN });
  const preview = useRef<HTMLCanvasElement>(null);
  const drag = useRef<{ x: number; y: number; ox: number; oy: number } | null>(null);

  useEffect(() => {
    if (fromCanvas && editor.doc) setSrc(flatten(editor.doc));
  }, [fromCanvas]);

  const out = useMemo(() => (src ? renderToken(src, o) : null), [src, o]);
  useEffect(() => {
    const c = preview.current;
    if (!c || !out) return;
    const ctx = c.getContext('2d')!;
    ctx.clearRect(0, 0, c.width, c.height);
    ctx.drawImage(out, 0, 0, c.width, c.height);
  }, [out]);

  const set = (p: Partial<TokenOptions>) => setO((x) => ({ ...x, ...p }));
  const choose = async () => {
    const [f] = await pickFiles('image/*', false);
    if (f) setSrc(await blobToImage(f));
  };

  return (
    <Modal
      title="Token maker"
      onClose={close}
      footer={
        <>
          <span className="spacer" />
          <button className="btn ghost" onClick={close}>
            Cancel
          </button>
          <button
            className="btn"
            disabled={!out}
            onClick={() => {
              if (!out) return;
              const doc = editor.createDoc('Token', out.width, out.height, null);
              ctx2d(doc.layers[0].canvas).drawImage(out, 0, 0);
              editor.changed();
              close();
            }}
          >
            Open as image
          </button>
          <button
            className="btn primary"
            disabled={!out}
            onClick={async () => {
              if (!out) return;
              download(await canvasToBlob(out, 'image/png'), 'token.png');
            }}
          >
            Download PNG
          </button>
        </>
      }
    >
      <div className="split">
        <div className="token-preview">
          <canvas
            ref={preview}
            width={256}
            height={256}
            className="checker"
            onPointerDown={(e) => {
              (e.target as HTMLElement).setPointerCapture(e.pointerId);
              drag.current = { x: e.clientX, y: e.clientY, ox: o.offsetX, oy: o.offsetY };
            }}
            onPointerMove={(e) => {
              if (!drag.current) return;
              const k = o.size / 256;
              set({ offsetX: drag.current.ox + (e.clientX - drag.current.x) * k, offsetY: drag.current.oy + (e.clientY - drag.current.y) * k });
            }}
            onPointerUp={() => (drag.current = null)}
            onWheel={(e) => set({ scale: Math.max(0.2, Math.min(5, o.scale * Math.exp(-e.deltaY * 0.001))) })}
          />
          {!src && <p className="hint">Choose a character portrait to start.</p>}
          {src && <p className="hint">Drag to position, scroll to zoom.</p>}
          <button className="btn" onClick={choose}>
            {src ? 'Choose another image' : 'Choose image…'}
          </button>
        </div>
        <div>
          <Select<TokenShape>
            label="Shape"
            value={o.shape}
            options={[
              { value: 'circle', label: 'Circle' },
              { value: 'square', label: 'Rounded square' },
              { value: 'hex', label: 'Hexagon' },
            ]}
            onChange={(shape) => set({ shape })}
          />
          <Select
            label="Size"
            value={String(o.size)}
            options={[
              ['256', '256 px'],
              ['400', '400 px'],
              ['512', '512 px'],
              ['1024', '1024 px'],
            ]}
            onChange={(v) => set({ size: Number(v) })}
          />
          <Slider label="Zoom" value={o.scale} min={0.2} max={5} step={0.01} scale={100} unit="%" onChange={(scale) => set({ scale })} />
          <Slider label="Ring width" value={o.ringWidth} min={0} max={80} unit="px" onChange={(ringWidth) => set({ ringWidth })} />
          <div className="row">
            <ColorInput label="Ring" value={o.ringColor} onChange={(ringColor) => set({ ringColor })} />
            {['#c9a24a', '#b8bcc6', '#8b2e2e', '#2e5e8b', '#3d7a3d', '#5b3a8b', '#1b1b1f'].map((c) => (
              <button key={c} className="swatch" style={{ background: c }} onClick={() => set({ ringColor: c })} aria-label={c} />
            ))}
          </div>
          <Check label="Background behind art" value={o.background !== null} onChange={(v) => set({ background: v ? '#2a2a30' : null })} />
          {o.background !== null && <ColorInput label="Background" value={o.background} onChange={(background) => set({ background })} />}
          <Check label="Inner shadow" value={o.innerShadow} onChange={(innerShadow) => set({ innerShadow })} />
        </div>
      </div>
    </Modal>
  );
}

// ---------------------------------------------------------------- selection modify

function SelectModifyDialog({ mode }: { mode: 'feather' | 'grow' | 'shrink' }) {
  const close = useApp((s) => s.closeDialog);
  const [px, setPx] = useState(mode === 'feather' ? 8 : 4);
  return (
    <Modal
      title={mode === 'feather' ? 'Feather selection' : mode === 'grow' ? 'Grow selection' : 'Shrink selection'}
      onClose={close}
      footer={
        <>
          <span className="spacer" />
          <button className="btn ghost" onClick={close}>
            Cancel
          </button>
          <button
            className="btn primary"
            onClick={() => {
              if (mode === 'feather') featherSelection(px);
              else growSelection(mode === 'grow' ? px : -px);
              close();
            }}
          >
            OK
          </button>
        </>
      }
    >
      <Slider label="Radius" value={px} min={1} max={200} unit="px" onChange={setPx} />
    </Modal>
  );
}

// ---------------------------------------------------------------- shortcuts

function ShortcutsDialog() {
  const close = useApp((s) => s.closeDialog);
  const rows: [string, string][] = [];
  const walk = (items: MenuItem[], prefix: string) => {
    for (const it of items) {
      if (it.sub) walk(it.sub, `${prefix}${it.label} › `);
      else if (it.key) rows.push([`${prefix}${it.label}`, it.key]);
    }
  };
  for (const m of buildMenus()) walk(m.items, `${m.label} › `);
  const extra: [string, string][] = [
    ['Pan', 'Space + drag, middle mouse, or scroll'],
    ['Zoom', 'Ctrl + scroll, or pinch'],
    ['Brush size', '[ and ]'],
    ['Brush opacity', '1 … 0'],
    ['Pick colour while painting', 'Alt + click'],
    ['Straight line', 'Shift + click'],
    ['Swap / reset colours', 'X / D'],
    ['Cycle tools in a group', 'Press the tool key again'],
  ];
  return (
    <Modal title="Keyboard shortcuts" onClose={close} wide>
      <div className="shortcuts">
        {[...extra, ...rows].map(([a, b]) => (
          <div key={a + b} className="shortcut">
            <span>{a}</span>
            <kbd>{b}</kbd>
          </div>
        ))}
      </div>
    </Modal>
  );
}

// ---------------------------------------------------------------- host

export function DialogHost() {
  const dialog = useApp((s) => s.dialog);
  useApp((s) => s.activeDocId);
  if (!dialog) return null;
  const needsDoc = ['resize', 'canvas-size', 'export', 'grid', 'filter', 'select-modify'];
  if (needsDoc.includes(dialog.kind) && !editor.doc) {
    queueMicrotask(() => useApp.getState().closeDialog());
    return null;
  }
  switch (dialog.kind) {
    case 'new':
      return <NewDocDialog />;
    case 'resize':
      return <ResizeDialog />;
    case 'canvas-size':
      return <CanvasSizeDialog />;
    case 'export':
      return <ExportDialog />;
    case 'export-anim':
      return <ExportAnimDialog />;
    case 'grid':
      return <GridDialog />;
    case 'battlemap':
      return <BattleMapDialog />;
    case 'token':
      return <TokenDialog fromCanvas={dialog.payload === 'canvas'} />;
    case 'filter':
      return <FilterDialog id={String(dialog.payload)} />;
    case 'select-modify':
      return <SelectModifyDialog mode={dialog.payload as 'feather' | 'grow' | 'shrink'} />;
    case 'shortcuts':
      return <ShortcutsDialog />;
    default:
      return null;
  }
}

