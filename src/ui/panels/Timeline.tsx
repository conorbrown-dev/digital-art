import {
  ChevronFirst,
  ChevronLast,
  ChevronLeft,
  ChevronRight,
  Copy,
  Diamond,
  Layers as LayersIcon,
  Pause,
  Play,
  Plus,
  Tag,
  Trash2,
  X,
} from 'lucide-react';
import { useState } from 'react';
import { editor } from '../../core/editor';
import { useApp } from '../../core/store';
import { addFrame, addTag, celIsEmpty, deleteFrame, deleteTag, gotoFrame, moveFrame, setFrameDuration, updateTag } from '../../pixel/anim';
import { togglePlay } from '../../pixel/playback';
import type { AnimTag } from '../../core/types';

const CELL = 22;

/** Frames and layers, like Aseprite's timeline: click a cel to go there, play, tag ranges, onion skin. */
export function Timeline() {
  useApp((s) => s.version);
  const playing = useApp((s) => s.playing);
  const loop = useApp((s) => s.loop);
  const playTag = useApp((s) => s.playTag);
  const onion = useApp((s) => s.opts.onion);
  const setOpt = useApp((s) => s.setOpt);
  const [rangeFrom, setRangeFrom] = useState<number | null>(null);
  const [editTag, setEditTag] = useState<string | null>(null);
  const doc = editor.doc;
  if (!doc) return null;
  const n = doc.frames.length;
  const cur = doc.frameIndex;
  const frame = doc.frame;
  const layers = [...doc.layers].reverse();
  const range = rangeFrom === null ? null : { from: Math.min(rangeFrom, cur), to: Math.max(rangeFrom, cur) };
  const totalMs = doc.frames.reduce((t, f) => t + f.duration, 0);
  const tag = doc.tags.find((t) => t.id === editTag);
  const setOnion = (v: Partial<typeof onion>) => setOpt('onion', v);

  const clickFrame = (i: number, e: React.MouseEvent) => {
    if (e.shiftKey) setRangeFrom(rangeFrom ?? cur);
    else setRangeFrom(null);
    gotoFrame(i);
  };

  return (
    <div className="timeline">
      <div className="tl-bar">
        <div className="tl-group">
          <button className="icon-btn" title="First frame (Home)" onClick={() => gotoFrame(0)}>
            <ChevronFirst size={15} />
          </button>
          <button className="icon-btn" title="Previous frame (,)" onClick={() => gotoFrame(cur - 1)}>
            <ChevronLeft size={15} />
          </button>
          <button className={`icon-btn ${playing ? 'on' : ''}`} title="Play / stop (Enter)" onClick={togglePlay}>
            {playing ? <Pause size={15} /> : <Play size={15} />}
          </button>
          <button className="icon-btn" title="Next frame (.)" onClick={() => gotoFrame(cur + 1)}>
            <ChevronRight size={15} />
          </button>
          <button className="icon-btn" title="Last frame (End)" onClick={() => gotoFrame(n - 1)}>
            <ChevronLast size={15} />
          </button>
        </div>
        <span className="tl-count">
          Frame {cur + 1} / {n}
        </span>
        <label className="tl-field" title="How long this frame shows, in milliseconds">
          <input
            type="number"
            min={10}
            max={60000}
            step={10}
            value={frame.duration}
            onChange={(e) => {
              const v = Number(e.target.value);
              if (Number.isFinite(v) && v >= 10) setFrameDuration(v);
            }}
          />
          ms
        </label>
        <button className="btn small" title="Use this duration for every frame" onClick={() => setFrameDuration(frame.duration, true)}>
          All
        </button>
        <span className="tl-dim">{(1000 / frame.duration).toFixed(1)} fps · {(totalMs / 1000).toFixed(2)} s</span>
        <select className="tl-select" value={loop} title="Playback" onChange={(e) => useApp.setState({ loop: e.target.value as typeof loop })}>
          <option value="loop">Loop</option>
          <option value="pingpong">Ping-pong</option>
          <option value="once">Play once</option>
        </select>
        <select className="tl-select" value={playTag ?? ''} title="Which frames to play" onChange={(e) => useApp.setState({ playTag: e.target.value || null })}>
          <option value="">All frames</option>
          {doc.tags.map((t) => (
            <option key={t.id} value={t.id}>
              {t.name}
            </option>
          ))}
        </select>
        <span className="tl-sep" />
        <button className={`btn small ${onion.on ? 'on' : ''}`} title="Onion skin: see the frames before and after" onClick={() => setOnion({ on: !onion.on })}>
          <LayersIcon size={13} /> Onion
        </button>
        {onion.on && (
          <>
            <label className="tl-field" title="Frames before">
              −
              <input type="number" min={0} max={5} value={onion.before} onChange={(e) => setOnion({ before: Math.max(0, Math.min(5, Number(e.target.value) || 0)) })} />
            </label>
            <label className="tl-field" title="Frames after">
              +
              <input type="number" min={0} max={5} value={onion.after} onChange={(e) => setOnion({ after: Math.max(0, Math.min(5, Number(e.target.value) || 0)) })} />
            </label>
            <label className="tl-field" title="Onion opacity">
              <input type="range" min={0.05} max={0.9} step={0.05} value={onion.opacity} onChange={(e) => setOnion({ opacity: Number(e.target.value) })} />
            </label>
            <label className="tl-check">
              <input type="checkbox" checked={onion.tint} onChange={(e) => setOnion({ tint: e.target.checked })} /> Tint
            </label>
            <label className="tl-check" title="Show only the active layer's other frames">
              <input type="checkbox" checked={onion.layerOnly} onChange={(e) => setOnion({ layerOnly: e.target.checked })} /> This layer
            </label>
          </>
        )}
        <span className="tl-grow" />
        <div className="tl-group">
          <button className="icon-btn" title="New empty frame (Alt+B)" onClick={() => addFrame(false)}>
            <Plus size={15} />
          </button>
          <button className="icon-btn" title="New frame, copy of this one (Alt+N)" onClick={() => addFrame(true)}>
            <Copy size={14} />
          </button>
          <button className="icon-btn" title="Move frame left" disabled={cur === 0} onClick={() => moveFrame(-1)}>
            <ChevronLeft size={14} />
          </button>
          <button className="icon-btn" title="Move frame right" disabled={cur === n - 1} onClick={() => moveFrame(1)}>
            <ChevronRight size={14} />
          </button>
          <button className="icon-btn" title="Delete frame" disabled={n <= 1} onClick={deleteFrame}>
            <Trash2 size={14} />
          </button>
          <button
            className="icon-btn"
            title={range ? `Tag frames ${range.from + 1} to ${range.to + 1}` : 'Tag this frame (Shift-click another frame to tag a range)'}
            onClick={() => {
              const r = range ?? { from: cur, to: cur };
              const name = prompt('Tag name (for example: walk, idle, attack)', `Tag ${doc.tags.length + 1}`);
              if (name === null) return;
              addTag(name, r.from, r.to);
              setRangeFrom(null);
            }}
          >
            <Tag size={14} />
          </button>
        </div>
      </div>
      {tag && <TagEditor tag={tag} onClose={() => setEditTag(null)} />}
      <div className="tl-grid">
        <table>
          <thead>
            {doc.tags.length > 0 && (
              <tr className="tl-tags">
                <th />
                {doc.frames.map((f, i) => {
                  const t = doc.tags.find((x) => x.from === i);
                  const inside = doc.tags.some((x) => i > x.from && i <= x.to);
                  if (t) {
                    const span = Math.min(t.to, n - 1) - t.from + 1;
                    return (
                      <th key={f.id} colSpan={span}>
                        <button className="tl-tag" style={{ background: t.color }} title={`${t.name}: frames ${t.from + 1} to ${t.to + 1}. Click to edit.`} onClick={() => setEditTag(t.id)}>
                          {t.name}
                        </button>
                      </th>
                    );
                  }
                  return inside ? null : <th key={f.id} />;
                })}
              </tr>
            )}
            <tr>
              <th className="tl-layer-head">Layers</th>
              {doc.frames.map((f, i) => (
                <th
                  key={f.id}
                  className={`tl-frame-head ${i === cur ? 'current' : ''} ${range && i >= range.from && i <= range.to ? 'ranged' : ''}`}
                  style={{ minWidth: CELL }}
                  title={`Frame ${i + 1}, ${f.duration} ms`}
                  onClick={(e) => clickFrame(i, e)}
                >
                  {i + 1}
                </th>
              ))}
            </tr>
          </thead>
          <tbody>
            {layers.map((l) => (
              <tr key={l.id} className={l.id === doc.activeId ? 'active' : ''}>
                <th className="tl-layer" onClick={() => editor.selectLayer(l.id)} title={l.name}>
                  {l.name}
                </th>
                {doc.frames.map((f, i) => {
                  let mark: React.ReactNode;
                  if (l.rig) {
                    const keyed = !!l.rig.keys[f.id] && Object.keys(l.rig.keys[f.id]).length > 0;
                    mark = keyed ? <Diamond size={9} className="tl-key" /> : <span className="tl-dot rig" />;
                  } else {
                    const c = l.cels ? l.cels[i] : i === 0 ? l.canvas : null;
                    mark = <span className={`tl-dot ${celIsEmpty(doc, c) ? 'empty' : ''}`} />;
                  }
                  return (
                    <td
                      key={f.id}
                      className={`${i === cur ? 'current' : ''} ${range && i >= range.from && i <= range.to ? 'ranged' : ''}`}
                      onClick={(e) => {
                        if (l.id !== doc.activeId) editor.selectLayer(l.id);
                        clickFrame(i, e);
                      }}
                    >
                      {mark}
                    </td>
                  );
                })}
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </div>
  );
}

function TagEditor({ tag, onClose }: { tag: AnimTag; onClose: () => void }) {
  const doc = editor.doc!;
  return (
    <div className="tl-tag-edit">
      <input defaultValue={tag.name} onBlur={(e) => e.target.value !== tag.name && updateTag(tag.id, { name: e.target.value || tag.name })} />
      <label>
        From
        <input type="number" min={1} max={doc.frames.length} value={tag.from + 1} onChange={(e) => updateTag(tag.id, { from: Math.max(0, Math.min(tag.to, Number(e.target.value) - 1)) })} />
      </label>
      <label>
        to
        <input type="number" min={1} max={doc.frames.length} value={tag.to + 1} onChange={(e) => updateTag(tag.id, { to: Math.min(doc.frames.length - 1, Math.max(tag.from, Number(e.target.value) - 1)) })} />
      </label>
      <select value={tag.direction} onChange={(e) => updateTag(tag.id, { direction: e.target.value as AnimTag['direction'] })}>
        <option value="forward">Forward</option>
        <option value="reverse">Reverse</option>
        <option value="pingpong">Ping-pong</option>
      </select>
      <input type="color" value={tag.color} onChange={(e) => updateTag(tag.id, { color: e.target.value })} />
      <button className="btn small" onClick={() => useApp.setState({ playTag: tag.id })}>
        Play this tag
      </button>
      <button
        className="btn small"
        onClick={() => {
          deleteTag(tag.id);
          onClose();
        }}
      >
        <Trash2 size={12} /> Delete
      </button>
      <button className="icon-btn" title="Close" onClick={onClose}>
        <X size={14} />
      </button>
    </div>
  );
}
