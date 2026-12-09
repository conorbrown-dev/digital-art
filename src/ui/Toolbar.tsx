import {
  Crop,
  Eraser,
  Fingerprint,
  Hand,
  Lasso,
  Move,
  PaintBucket,
  Paintbrush,
  Pencil,
  Pipette,
  Shapes,
  Spline,
  SquareDashed,
  CircleDashed,
  Stamp,
  Type,
  Wand,
  ZoomIn,
  Blend,
  ArrowLeftRight,
  Bone,
  type LucideIcon,
} from 'lucide-react';
import { useState } from 'react';
import { useApp, type ToolId } from '../core/store';
import { TOOL_GROUPS, TOOL_META } from '../tools';
import { setTool } from './commands';

export const TOOL_ICONS: Record<ToolId, LucideIcon> = {
  move: Move,
  marquee: SquareDashed,
  'ellipse-select': CircleDashed,
  lasso: Lasso,
  'poly-lasso': Spline,
  wand: Wand,
  crop: Crop,
  eyedropper: Pipette,
  brush: Paintbrush,
  pencil: Pencil,
  clone: Stamp,
  eraser: Eraser,
  fill: PaintBucket,
  gradient: Blend,
  smudge: Fingerprint,
  text: Type,
  shape: Shapes,
  hand: Hand,
  zoom: ZoomIn,
  transform: Move,
  bone: Bone,
};

export function Toolbar() {
  const tool = useApp((s) => s.tool);
  const primary = useApp((s) => s.primary);
  const secondary = useApp((s) => s.secondary);
  const swap = useApp((s) => s.swapColors);
  const [menu, setMenu] = useState<number | null>(null);
  const [shown, setShown] = useState<Record<number, ToolId>>({});

  return (
    <nav className="toolbar" aria-label="Tools">
      {TOOL_GROUPS.map((group, gi) => {
        const activeInGroup = group.find((m) => m.id === tool);
        const meta = activeInGroup ?? group.find((m) => m.id === shown[gi]) ?? group[0];
        const Icon = TOOL_ICONS[meta.id];
        return (
          <div key={gi} className="tool-slot">
            <button
              className={'tool-btn' + (activeInGroup ? ' active' : '')}
              title={`${meta.label} (${meta.key})\n${meta.hint}`}
              aria-label={meta.label}
              data-tool={meta.id}
              onClick={() => setTool(meta.id)}
              onContextMenu={(e) => {
                e.preventDefault();
                if (group.length > 1) setMenu(gi);
              }}
            >
              <Icon size={18} strokeWidth={1.8} />
              {group.length > 1 && (
                <span
                  className="tool-more"
                  onClick={(e) => {
                    e.stopPropagation();
                    setMenu(menu === gi ? null : gi);
                  }}
                />
              )}
            </button>
            {menu === gi && (
              <div className="tool-flyout" onMouseLeave={() => setMenu(null)}>
                {group.map((m) => {
                  const I = TOOL_ICONS[m.id];
                  return (
                    <button
                      key={m.id}
                      onClick={() => {
                        setShown({ ...shown, [gi]: m.id });
                        setTool(m.id);
                        setMenu(null);
                      }}
                    >
                      <I size={16} /> {m.label} <kbd>{m.key}</kbd>
                    </button>
                  );
                })}
              </div>
            )}
          </div>
        );
      })}
      <div className="toolbar-colors" title="Primary and secondary colours (X swaps, D resets)">
        <label className="chip primary" style={{ background: primary }}>
          <input type="color" value={primary} onChange={(e) => useApp.getState().setPrimary(e.target.value)} aria-label="Primary colour" />
        </label>
        <label className="chip secondary" style={{ background: secondary }}>
          <input type="color" value={secondary} onChange={(e) => useApp.getState().setSecondary(e.target.value)} aria-label="Secondary colour" />
        </label>
        <button className="swap" onClick={swap} aria-label="Swap colours">
          <ArrowLeftRight size={11} />
        </button>
      </div>
    </nav>
  );
}

export function toolLabel(id: ToolId) {
  return TOOL_META[id]?.label ?? id;
}
