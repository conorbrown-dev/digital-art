import { BRUSH_PRESETS, TIP_SHAPES, type BrushSettings } from '../core/brushes';
import { editor } from '../core/editor';
import { useApp, type ToolOptions } from '../core/store';
import { BLEND_MODES } from '../core/types';
import { cropTool, transformTool } from '../tools';
import { SHAPES } from '../tools/shapes';
import { activeRig, setRigMode } from '../pixel/anim';
import { setTool } from './commands';
import { Check, Select, Slider } from './controls';
import { toolLabel } from './Toolbar';

const PATTERNS = [
  { value: 'solid', label: 'Solid' },
  { value: 'checker', label: 'Checker 50%' },
  { value: 'quarter', label: 'Sparse 25%' },
  { value: 'three-quarter', label: 'Dense 75%' },
  { value: 'lines-h', label: 'Horizontal lines' },
  { value: 'lines-v', label: 'Vertical lines' },
];

function PencilOptions() {
  const o = useApp((s) => s.opts.pencil);
  const sym = useApp((s) => s.opts.symmetry);
  const setOpt = useApp((s) => s.setOpt);
  const set = (v: Partial<ToolOptions['pencil']>) => setOpt('pencil', v);
  return (
    <>
      <Slider compact label="Size" value={o.size} min={1} max={64} unit="px" onChange={(size) => set({ size })} />
      <Slider compact label="Opacity" value={o.opacity} min={0.01} max={1} step={0.01} scale={100} unit="%" onChange={(opacity) => set({ opacity })} />
      <Check label="Pixel perfect" value={o.pixelPerfect} onChange={(pixelPerfect) => set({ pixelPerfect })} title="Removes doubled corner pixels so 1px lines stay clean" />
      <Check label="Round tip" value={o.round} onChange={(round) => set({ round })} />
      <Select label="Pattern" value={o.pattern} options={PATTERNS} onChange={(pattern) => set({ pattern: pattern as ToolOptions['pencil']['pattern'] })} />
      <Select
        label="Ink"
        value={o.ink}
        options={[
          { value: 'normal', label: 'Normal' },
          { value: 'shade-light', label: 'Shade lighter' },
          { value: 'shade-dark', label: 'Shade darker' },
        ]}
        onChange={(ink) => set({ ink: ink as ToolOptions['pencil']['ink'] })}
      />
      <Select
        label="Symmetry"
        value={sym.mode}
        options={[
          { value: 'none', label: 'Off' },
          { value: 'vertical', label: 'Mirror left/right' },
          { value: 'horizontal', label: 'Mirror top/bottom' },
          { value: 'quad', label: 'Four-way' },
          { value: 'radial', label: 'Radial' },
        ]}
        onChange={(mode) => setOpt('symmetry', { mode: mode as typeof sym.mode })}
      />
    </>
  );
}

function BoneOptions() {
  useApp((s) => s.version);
  const a = activeRig();
  if (!a) return <span className="hint">Drag on a layer to draw its first bone. Bones open on the right.</span>;
  const { rig } = a;
  return (
    <>
      <div className="seg">
        <button className={rig.mode === 'setup' ? 'on' : ''} onClick={() => setRigMode('setup')}>
          Setup
        </button>
        <button className={rig.mode === 'animate' ? 'on' : ''} onClick={() => setRigMode('animate')}>
          Animate
        </button>
      </div>
      <span className="hint">
        {rig.mode === 'setup'
          ? 'Drag to draw a bone. Select pixels, then Enter binds them to the selected bone.'
          : 'Drag a bone to turn it on this frame. Drag its start or hold Shift to move it.'}
      </span>
    </>
  );
}

function BrushOptions({ k }: { k: 'brush' | 'eraser' }) {
  const o = useApp((s) => s.opts[k]);
  const setOpt = useApp((s) => s.setOpt);
  const sym = useApp((s) => s.opts.symmetry);
  const set = (v: Partial<BrushSettings>) => setOpt(k, v);
  return (
    <>
      <Select
        label="Preset"
        value=""
        options={[{ value: '', label: 'Choose…' }, ...BRUSH_PRESETS.map((p) => ({ value: p.name, label: p.name }))]}
        onChange={(name) => {
          const p = BRUSH_PRESETS.find((x) => x.name === name);
          if (p) set({ ...p.settings });
        }}
      />
      <Select label="Tip" value={o.tip} options={TIP_SHAPES} onChange={(tip) => set({ tip })} />
      <Slider compact label="Size" value={o.size} min={1} max={1000} onChange={(size) => set({ size })} unit="px" />
      <Slider compact label="Opacity" value={o.opacity} min={0.01} max={1} step={0.01} scale={100} unit="%" onChange={(opacity) => set({ opacity })} />
      <Slider compact label="Flow" value={o.flow} min={0.01} max={1} step={0.01} scale={100} unit="%" onChange={(flow) => set({ flow })} />
      <Slider compact label="Hardness" value={o.hardness} min={0} max={1} step={0.01} scale={100} unit="%" onChange={(hardness) => set({ hardness })} />
      {k === 'brush' && <Select label="Mode" value={o.blend} options={BLEND_MODES} onChange={(blend) => set({ blend })} />}
      <Select
        label="Symmetry"
        value={sym.mode}
        options={[
          { value: 'none', label: 'Off' },
          { value: 'vertical', label: 'Mirror left/right' },
          { value: 'horizontal', label: 'Mirror top/bottom' },
          { value: 'quad', label: 'Four-way' },
          { value: 'radial', label: 'Radial (mandala)' },
        ]}
        onChange={(mode) => setOpt('symmetry', { mode })}
      />
      {sym.mode === 'radial' && <Slider compact label="Spokes" value={sym.count} min={2} max={24} onChange={(count) => setOpt('symmetry', { count })} />}
    </>
  );
}

function SelectModeOptions() {
  const o = useApp((s) => s.opts.select);
  const setOpt = useApp((s) => s.setOpt);
  return (
    <>
      <Select
        label="Mode"
        value={o.mode}
        options={[
          { value: 'replace', label: 'New selection' },
          { value: 'add', label: 'Add (Shift)' },
          { value: 'subtract', label: 'Subtract (Alt)' },
          { value: 'intersect', label: 'Intersect (Shift+Alt)' },
        ]}
        onChange={(mode) => setOpt('select', { mode })}
      />
      <Slider compact label="Feather" value={o.feather} min={0} max={200} unit="px" onChange={(feather) => setOpt('select', { feather })} />
    </>
  );
}

export function OptionsBar() {
  const tool = useApp((s) => s.tool);
  const opts = useApp((s) => s.opts);
  const setOpt = useApp((s) => s.setOpt);
  useApp((s) => s.version);
  const set = <K extends keyof ToolOptions>(k: K) => (v: Partial<ToolOptions[K]>) => setOpt(k, v);

  let body: React.ReactNode = null;
  switch (tool) {
    case 'brush':
    case 'eraser':
      body = <BrushOptions k={tool} />;
      break;
    case 'pencil':
      body = <PencilOptions />;
      break;
    case 'bone':
      body = <BoneOptions />;
      break;
    case 'smudge':
      body = (
        <>
          <Slider compact label="Size" value={opts.smudge.size} min={1} max={400} unit="px" onChange={(size) => set('smudge')({ size })} />
          <Slider compact label="Strength" value={opts.smudge.strength} min={0.01} max={1} step={0.01} scale={100} unit="%" onChange={(strength) => set('smudge')({ strength })} />
          <Slider compact label="Hardness" value={opts.smudge.hardness} min={0} max={1} step={0.01} scale={100} unit="%" onChange={(hardness) => set('smudge')({ hardness })} />
          <Check label="Pressure" value={opts.smudge.pressure} onChange={(pressure) => set('smudge')({ pressure })} />
        </>
      );
      break;
    case 'clone':
      body = (
        <>
          <Slider compact label="Size" value={opts.clone.size} min={1} max={500} unit="px" onChange={(size) => set('clone')({ size })} />
          <Slider compact label="Hardness" value={opts.clone.hardness} min={0} max={1} step={0.01} scale={100} unit="%" onChange={(hardness) => set('clone')({ hardness })} />
          <Slider compact label="Opacity" value={opts.clone.opacity} min={0.01} max={1} step={0.01} scale={100} unit="%" onChange={(opacity) => set('clone')({ opacity })} />
          <Check label="Aligned" value={opts.clone.aligned} onChange={(aligned) => set('clone')({ aligned })} />
          <Check label="Sample all layers" value={opts.clone.sampleMerged} onChange={(sampleMerged) => set('clone')({ sampleMerged })} />
          <span className="hint">Alt-click to set the source</span>
        </>
      );
      break;
    case 'fill':
      body = (
        <>
          <Slider compact label="Tolerance" value={opts.fill.tolerance} min={0} max={255} onChange={(tolerance) => set('fill')({ tolerance })} />
          <Slider compact label="Grow" value={opts.fill.grow} min={0} max={8} unit="px" onChange={(grow) => set('fill')({ grow })} />
          <Slider compact label="Opacity" value={opts.fill.opacity} min={0.01} max={1} step={0.01} scale={100} unit="%" onChange={(opacity) => set('fill')({ opacity })} />
          <Check label="Contiguous" value={opts.fill.contiguous} onChange={(contiguous) => set('fill')({ contiguous })} />
          <Check label="Sample all layers" value={opts.fill.sampleMerged} onChange={(sampleMerged) => set('fill')({ sampleMerged })} title="Fill line art on another layer" />
        </>
      );
      break;
    case 'gradient':
      body = (
        <>
          <Select
            label="Type"
            value={opts.gradient.type}
            options={[
              { value: 'linear', label: 'Linear' },
              { value: 'radial', label: 'Radial' },
              { value: 'reflected', label: 'Reflected' },
            ]}
            onChange={(type) => set('gradient')({ type })}
          />
          <Check label="Fade to transparent" value={opts.gradient.transparent} onChange={(transparent) => set('gradient')({ transparent })} />
          <Check label="Reverse" value={opts.gradient.reverse} onChange={(reverse) => set('gradient')({ reverse })} />
          <Slider compact label="Opacity" value={opts.gradient.opacity} min={0.01} max={1} step={0.01} scale={100} unit="%" onChange={(opacity) => set('gradient')({ opacity })} />
        </>
      );
      break;
    case 'marquee':
    case 'ellipse-select':
    case 'lasso':
    case 'poly-lasso':
      body = <SelectModeOptions />;
      break;
    case 'wand':
      body = (
        <>
          <SelectModeOptions />
          <Slider compact label="Tolerance" value={opts.wand.tolerance} min={0} max={255} onChange={(tolerance) => set('wand')({ tolerance })} />
          <Check label="Contiguous" value={opts.wand.contiguous} onChange={(contiguous) => set('wand')({ contiguous })} />
          <Check label="Sample all layers" value={opts.wand.sampleMerged} onChange={(sampleMerged) => set('wand')({ sampleMerged })} />
        </>
      );
      break;
    case 'eyedropper':
      body = <Check label="Sample all layers" value={opts.eyedropper.sampleMerged} onChange={(sampleMerged) => set('eyedropper')({ sampleMerged })} />;
      break;
    case 'shape':
      body = (
        <>
          <Select label="Shape" value={opts.shape.kind} options={SHAPES} onChange={(kind) => set('shape')({ kind })} />
          <Check label="Fill (primary)" value={opts.shape.fill} onChange={(fill) => set('shape')({ fill })} />
          <Check label="Outline (secondary)" value={opts.shape.stroke} onChange={(stroke) => set('shape')({ stroke })} />
          {opts.shape.stroke && <Slider compact label="Width" value={opts.shape.strokeWidth} min={1} max={100} unit="px" onChange={(strokeWidth) => set('shape')({ strokeWidth })} />}
          {(opts.shape.kind === 'polygon' || opts.shape.kind === 'star') && (
            <Slider compact label="Sides" value={opts.shape.sides} min={3} max={24} onChange={(sides) => set('shape')({ sides })} />
          )}
          {opts.shape.kind === 'rounded' && <Slider compact label="Radius" value={opts.shape.radius} min={0} max={300} unit="px" onChange={(radius) => set('shape')({ radius })} />}
          <Check label="New layer each" value={opts.shape.newLayer} onChange={(newLayer) => set('shape')({ newLayer })} />
        </>
      );
      break;
    case 'crop':
      body = (
        <>
          <Select
            label="Ratio"
            value={String(cropTool.aspect)}
            options={[
              { value: '0', label: 'Free' },
              { value: '1', label: '1:1 (album, token)' },
              { value: String(4 / 5), label: '4:5 (portrait post)' },
              { value: String(3 / 4), label: '3:4 (character portrait)' },
              { value: String(5 / 7), label: '5:7 (card)' },
              { value: String(16 / 9), label: '16:9 (scene)' },
              { value: String(9 / 16), label: '9:16 (story)' },
            ]}
            onChange={(v) => {
              cropTool.aspect = Number(v);
              editor.changed();
            }}
          />
          <button className="btn" onClick={() => cropTool.apply()}>
            Crop (Enter)
          </button>
          <button className="btn ghost" onClick={() => cropTool.cancel()}>
            Cancel
          </button>
        </>
      );
      break;
    case 'transform': {
      const b = transformTool.state;
      body = (
        <>
          <span className="readout">
            W {Math.round(b.w)} H {Math.round(b.h)} · {Math.round(((b.angle * 180) / Math.PI) * 10) / 10}°
          </span>
          <button className="btn ghost" onClick={() => transformTool.setBox({ flipX: !b.flipX })}>
            Flip H
          </button>
          <button className="btn ghost" onClick={() => transformTool.setBox({ flipY: !b.flipY })}>
            Flip V
          </button>
          <button className="btn ghost" onClick={() => transformTool.setBox({ angle: b.angle + Math.PI / 2 })}>
            Rotate 90°
          </button>
          <button
            className="btn"
            onClick={() => {
              transformTool.apply();
              setTool('move');
            }}
          >
            Apply (Enter)
          </button>
          <button
            className="btn ghost"
            onClick={() => {
              transformTool.cancel();
              setTool('move');
            }}
          >
            Cancel
          </button>
        </>
      );
      break;
    }
    case 'text':
      body = <span className="hint">Click the canvas to add text. Edit font and effects in the Text panel. Drag text to move it.</span>;
      break;
    case 'move':
      body = <span className="hint">Drag to move. Alt-drag copies. Ctrl+T for free transform. Arrow keys nudge (Shift for 10 px).</span>;
      break;
    case 'hand':
    case 'zoom':
      body = (
        <>
          <button className="btn ghost" onClick={() => editor.fitToScreen()}>
            Fit
          </button>
          <button className="btn ghost" onClick={() => editor.setZoom(1, undefined, true)}>
            100%
          </button>
        </>
      );
      break;
  }

  return (
    <div className="options-bar">
      <strong className="options-tool">{toolLabel(tool)}</strong>
      {body}
    </div>
  );
}
