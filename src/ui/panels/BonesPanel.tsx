import { ArrowDown, ArrowUp, Bone, Trash2 } from 'lucide-react';
import { editor } from '../../core/editor';
import { useApp } from '../../core/store';
import {
  activeRig,
  bakeRig,
  bindSelection,
  clearKey,
  copyPose,
  createRig,
  deleteBone,
  renameBone,
  reorderGroup,
  resetPose,
  setRigMode,
  setRigOptions,
  pastePose,
  unbindBone,
} from '../../pixel/anim';
import { useBones } from '../../tools/bone';
import { Check, Section } from '../controls';
import { setTool } from '../commands';

/** Bones for the active layer: draw them, bind pixel groups, pose them per frame, bake to frames. */
export function BonesPanel() {
  useApp((s) => s.version);
  const tool = useApp((s) => s.tool);
  const selected = useBones((s) => s.selected);
  const select = useBones((s) => s.select);
  const doc = editor.doc;
  const a = activeRig();
  if (!doc || (!a && tool !== 'bone')) return null;
  if (!a) {
    return (
      <Section title="Bones">
        <p className="hint">Bones move groups of pixels on this layer. Draw a bone, select the pixels it should carry, and bind them. Then pose the bones frame by frame.</p>
        <button
          className="btn"
          onClick={() => {
            if (createRig()) setTool('bone');
          }}
        >
          <Bone size={14} /> Add bones to this layer
        </button>
      </Section>
    );
  }
  const { rig } = a;
  const fid = doc.frame.id;
  const bound = new Set(rig.groups.map((g) => g.boneId));
  const order = new Map(rig.groups.map((g, i) => [g.boneId, i]));
  const sel = rig.bones.find((b) => b.id === selected);
  const depth = (id: string | null): number => {
    let d = 0;
    let b = rig.bones.find((x) => x.id === id);
    while (b?.parent) {
      d++;
      b = rig.bones.find((x) => x.id === b!.parent);
    }
    return d;
  };
  return (
    <Section title="Bones">
      <div className="seg">
        <button className={rig.mode === 'setup' ? 'on' : ''} onClick={() => setRigMode('setup')} title="Draw bones, edit the rest pose and bind pixels">
          Setup
        </button>
        <button className={rig.mode === 'animate' ? 'on' : ''} onClick={() => setRigMode('animate')} title="Pose bones on each frame">
          Animate
        </button>
      </div>
      {rig.bones.length === 0 ? (
        <p className="hint">Pick the Bones tool (K) and drag on the canvas to draw the first bone.</p>
      ) : (
        <ul className="bone-list">
          {rig.bones.map((b) => (
            <li key={b.id} className={b.id === selected ? 'selected' : ''} style={{ paddingLeft: 4 + depth(b.id) * 12 }} onClick={() => select(b.id)}>
              <Bone size={12} />
              <span
                className="bone-name"
                onDoubleClick={() => {
                  const name = prompt('Bone name', b.name);
                  if (name) renameBone(b.id, name);
                }}
                title="Double-click to rename"
              >
                {b.name}
              </span>
              {rig.keys[fid]?.[b.id] && <span className="bone-tag" title="Posed on this frame">◆</span>}
              <span className="bone-tag">{bound.has(b.id) ? `group ${(order.get(b.id) ?? 0) + 1}` : 'no pixels'}</span>
            </li>
          ))}
        </ul>
      )}
      {sel && rig.mode === 'setup' && (
        <div className="bone-row">
          <button className="btn small" disabled={!doc.selection} onClick={() => bindSelection(sel.id)} title="Bind the selected pixels to this bone (Enter)">
            Bind selection
          </button>
          {bound.has(sel.id) && (
            <>
              <button className="btn small" onClick={() => unbindBone(sel.id)}>
                Unbind
              </button>
              <button className="icon-btn" title="Draw this group above" onClick={() => reorderGroup(sel.id, 1)}>
                <ArrowUp size={13} />
              </button>
              <button className="icon-btn" title="Draw this group below" onClick={() => reorderGroup(sel.id, -1)}>
                <ArrowDown size={13} />
              </button>
            </>
          )}
          <button
            className="icon-btn"
            title="Delete bone"
            onClick={() => {
              deleteBone(sel.id);
              select(null);
            }}
          >
            <Trash2 size={13} />
          </button>
        </div>
      )}
      {rig.mode === 'animate' && (
        <div className="bone-row">
          <button className="btn small" onClick={copyPose} title="Copy this frame's pose">
            Copy pose
          </button>
          <button className="btn small" onClick={pastePose} title="Paste the copied pose onto this frame">
            Paste pose
          </button>
          <button className="btn small" onClick={resetPose} title="Key every bone at rest on this frame">
            Reset
          </button>
          <button className="btn small" onClick={() => clearKey(sel ? sel.id : null)} title="Remove keys on this frame so it follows the frames around it">
            {sel ? 'Clear bone key' : 'Clear frame keys'}
          </button>
        </div>
      )}
      <Check label="Tween between keyed frames" value={rig.tween} onChange={(tween) => setRigOptions({ tween })} title="Frames without a key blend between the keyed frames around them" />
      {rig.tween && <Check label="Ease in and out" value={rig.ease} onChange={(ease) => setRigOptions({ ease })} />}
      <Check label="Clean pixel rotation" value={rig.smooth} onChange={(smooth) => setRigOptions({ smooth })} title="Rotates through an upscaled copy so turned pixel art keeps its lines (like RotSprite)" />
      <div className="bone-row">
        <button
          className="btn small"
          onClick={() => {
            if (confirm('Bake the posed frames into ordinary drawn frames? The bones are removed, and you can undo this.')) bakeRig();
          }}
          title="Turn every posed frame into drawn frames you can touch up"
        >
          Bake to frames
        </button>
      </div>
      <p className="hint">
        {rig.mode === 'setup'
          ? 'Drag to draw a bone; start at a bone’s end to chain it. Select pixels, then Enter binds them to the selected bone.'
          : 'Drag a bone to turn it; drag its start or hold Shift to move it. A diamond marks a key on this frame.'}
      </p>
    </Section>
  );
}
