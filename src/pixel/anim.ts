import { cloneCanvas, createCanvas, ctx2d, getPixels, putPixels, uid } from '../core/canvas';
import { flatten } from '../core/compositor';
import { cloneRig, type ArtDocument } from '../core/document';
import { editor } from '../core/editor';
import { useApp } from '../core/store';
import type { AnimTag, Bone, BoneKey, Layer, Rig } from '../core/types';
import { outlinePixels } from './pixel';
import { boneTail, descendants, keyAt, newBone, newRig, refreshRig, renderPose } from './rig';

const toast = (m: string) => useApp.getState().showToast(m);

function docOrNull(): ArtDocument | null {
  return editor.doc;
}

// ---------------------------------------------------------------- frames

export function gotoFrame(i: number) {
  const doc = docOrNull();
  if (!doc) return;
  editor.cancelLive();
  doc.showFrame(((i % doc.frames.length) + doc.frames.length) % doc.frames.length);
  editor.changed();
}

export const nextFrame = () => editor.doc && gotoFrame(editor.doc.frameIndex + 1);
export const prevFrame = () => editor.doc && gotoFrame(editor.doc.frameIndex - 1);

/** The bottom layer named Background, which stays put on new frames and is left out of onion skins. */
export function isBackground(doc: ArtDocument, i: number) {
  return i === 0 && doc.layers.length > 1 && doc.layers[0].name === 'Background';
}

/** Shift tag ranges when a frame is inserted at `at` (+1) or removed from `at` (-1). */
function shiftTags(tags: AnimTag[], at: number, delta: 1 | -1): AnimTag[] {
  const out: AnimTag[] = [];
  for (const t of tags) {
    let { from, to } = t;
    if (delta > 0) {
      if (from >= at) from++;
      if (to >= at) to++;
    } else {
      if (from === at && to === at) continue;
      if (from > at) from--;
      if (to >= at) to--;
    }
    out.push({ ...t, from, to });
  }
  return out;
}

/** Add a frame after the current one: blank, or a copy of the current frame. */
export function addFrame(copy: boolean) {
  const doc = docOrNull();
  if (!doc) return;
  editor.cancelLive();
  doc.syncCels();
  const at = doc.frameIndex + 1;
  const cur = doc.frame;
  const frame = { id: uid('frame'), duration: cur.duration };
  // A new blank frame still keeps the background, like Aseprite.
  const copies = doc.layers.map((l, i) => (l.rig ? null : copy || isBackground(doc, i) ? cloneCanvas(l.canvas) : createCanvas(doc.width, doc.height)));
  doc.structural(copy ? 'Duplicate frame' : 'New frame', () => {
    doc.syncCels();
    doc.layers.forEach((l) => {
      if (!l.rig && !l.cels) l.cels = [l.canvas];
    });
    doc.frames.splice(at, 0, frame);
    doc.layers.forEach((l, i) => {
      if (l.rig) {
        // A copied frame keeps the pose it showed.
        if (copy) {
          const ids = doc.frames.filter((f) => f.id !== frame.id).map((f) => f.id);
          const keys: Record<string, BoneKey> = {};
          for (const b of l.rig.bones) keys[b.id] = { ...keyAt(l.rig, ids, at - 1, b.id) };
          l.rig.keys[frame.id] = keys;
        }
        return;
      }
      l.cels!.splice(at, 0, copies[i]);
    });
    doc.tags = shiftTags(doc.tags, at, 1);
    doc.frameIndex = at;
    doc.layers.forEach((l) => {
      if (!l.rig) l.canvas = l.cels![at]!;
    });
  }, doc.width * doc.height * 4 * doc.layers.length);
  editor.changed();
}

export function deleteFrame() {
  const doc = docOrNull();
  if (!doc) return;
  if (doc.frames.length <= 1) {
    toast('An animation needs at least one frame.');
    return;
  }
  editor.cancelLive();
  doc.structural('Delete frame', () => {
    doc.syncCels();
    const at = doc.frameIndex;
    const [gone] = doc.frames.splice(at, 1);
    doc.layers.forEach((l) => {
      if (l.rig) delete l.rig.keys[gone.id];
      else l.cels!.splice(at, 1);
    });
    doc.tags = shiftTags(doc.tags, at, -1);
    const next = Math.min(at, doc.frames.length - 1);
    doc.frameIndex = next;
    doc.layers.forEach((l) => {
      if (l.rig || !l.cels) return;
      if (!l.cels[next]) l.cels[next] = createCanvas(doc.width, doc.height);
      l.canvas = l.cels[next]!;
      if (doc.frames.length === 1) l.cels = undefined;
    });
  });
  editor.changed();
}

/** Move the current frame one step left (-1) or right (+1). */
export function moveFrame(dir: -1 | 1) {
  const doc = docOrNull();
  if (!doc) return;
  const a = doc.frameIndex;
  const b = a + dir;
  if (b < 0 || b >= doc.frames.length) return;
  editor.cancelLive();
  doc.structural('Move frame', () => {
    doc.syncCels();
    [doc.frames[a], doc.frames[b]] = [doc.frames[b], doc.frames[a]];
    doc.layers.forEach((l) => {
      if (l.cels) [l.cels[a], l.cels[b]] = [l.cels[b], l.cels[a]];
    });
    doc.frameIndex = b;
  });
  editor.changed();
}

export function setFrameDuration(ms: number, all = false) {
  const doc = docOrNull();
  if (!doc) return;
  const d = Math.max(10, Math.min(60000, Math.round(ms)));
  doc.structural('Frame duration', () => {
    doc.frames = doc.frames.map((f, i) => (all || i === doc.frameIndex ? { ...f, duration: d } : f));
  });
  editor.changed();
}

const TAG_COLORS = ['#ff9138', '#4cc38a', '#5b9cff', '#d66bff', '#ffd23f', '#ff5c7a'];

export function addTag(name: string, from: number, to: number) {
  const doc = docOrNull();
  if (!doc) return;
  const tag: AnimTag = { id: uid('tag'), name: name || `Tag ${doc.tags.length + 1}`, from: Math.min(from, to), to: Math.max(from, to), color: TAG_COLORS[doc.tags.length % TAG_COLORS.length], direction: 'forward' };
  doc.structural('New tag', () => {
    doc.tags = [...doc.tags, tag];
  });
  editor.changed();
}

export function updateTag(id: string, props: Partial<AnimTag>) {
  const doc = docOrNull();
  if (!doc) return;
  doc.structural('Edit tag', () => {
    doc.tags = doc.tags.map((t) => (t.id === id ? { ...t, ...props } : t));
  });
  editor.changed();
}

export function deleteTag(id: string) {
  const doc = docOrNull();
  if (!doc) return;
  doc.structural('Delete tag', () => {
    doc.tags = doc.tags.filter((t) => t.id !== id);
  });
  if (useApp.getState().playTag === id) useApp.setState({ playTag: null });
  editor.changed();
}

/** Whether a cel has any visible pixels (cached per history step). */
const emptyCache = new WeakMap<HTMLCanvasElement, { serial: number; empty: boolean }>();
export function celIsEmpty(doc: ArtDocument, c: HTMLCanvasElement | null): boolean {
  if (!c) return true;
  const hit = emptyCache.get(c);
  if (hit && hit.serial === doc.history.serial) return hit.empty;
  let empty = false;
  if (c.width * c.height <= 512 * 512) {
    const d = getPixels(c).data;
    empty = true;
    for (let i = 3; i < d.length; i += 4)
      if (d[i]) {
        empty = false;
        break;
      }
  }
  emptyCache.set(c, { serial: doc.history.serial, empty });
  return empty;
}

/** The flattened image of frame `i`, cached until something changes. */
const frameCache = new Map<string, { key: string; canvas: HTMLCanvasElement }>();
export function frameImage(doc: ArtDocument, i: number, layerId?: string, skipBackground = false): HTMLCanvasElement {
  const id = `${doc.id}:${i}:${layerId ?? ''}:${skipBackground ? 1 : 0}`;
  const key = `${doc.history.serial}|${doc.frames.map((f) => f.id).join(',')}|${doc.layers.map((l) => `${l.id}${l.visible ? 1 : 0}${l.opacity}${l.rig?.version ?? ''}`).join(',')}|${doc.width}x${doc.height}`;
  const hit = frameCache.get(id);
  if (hit && hit.key === key) return hit.canvas;
  const canvas = doc.withFrame(i, () => {
    if (!layerId && !(skipBackground && isBackground(doc, 0))) return flatten(doc);
    const only = doc.layers.filter((l, j) => (layerId ? l.id !== layerId : skipBackground && isBackground(doc, j)) && l.visible);
    only.forEach((l) => (l.visible = false));
    try {
      return flatten(doc);
    } finally {
      only.forEach((l) => (l.visible = true));
    }
  });
  frameCache.set(id, { key, canvas });
  if (frameCache.size > 64) frameCache.delete(frameCache.keys().next().value!);
  return canvas;
}

/** Frame order for playback of a tag or the whole timeline. */
export function playRange(doc: ArtDocument, tagId: string | null): { from: number; to: number; direction: AnimTag['direction'] } {
  const t = tagId ? doc.tags.find((x) => x.id === tagId) : undefined;
  if (t) return { from: Math.min(t.from, doc.frames.length - 1), to: Math.min(t.to, doc.frames.length - 1), direction: t.direction };
  return { from: 0, to: doc.frames.length - 1, direction: 'forward' };
}

// ---------------------------------------------------------------- pixel art helpers

/** Add a one-pixel outline in the primary colour around the active layer's pixels. */
export function addOutline(diagonal: boolean) {
  const doc = docOrNull();
  const layer = editor.editableLayer();
  if (!doc || !layer) return;
  const hex = useApp.getState().primary.replace('#', '');
  const rgba: [number, number, number, number] = [parseInt(hex.slice(0, 2), 16), parseInt(hex.slice(2, 4), 16), parseInt(hex.slice(4, 6), 16), 255];
  const out = outlinePixels(getPixels(layer.canvas), rgba, diagonal);
  const next = createCanvas(doc.width, doc.height);
  putPixels(next, new ImageData(out.data, out.width, out.height), 0, 0);
  editor.applyLayerPixels('Outline', layer, next);
}

// ---------------------------------------------------------------- bones

/** The rig of the active layer, if any. */
export function activeRig(): { doc: ArtDocument; layer: Layer; rig: Rig } | null {
  const doc = docOrNull();
  const layer = doc?.active;
  if (!doc || !layer?.rig) return null;
  return { doc, layer, rig: layer.rig };
}

/** Turn the active layer into a rigged layer whose current pixels become the rest pose. */
export function createRig(): Rig | null {
  const doc = docOrNull();
  const layer = doc?.active;
  if (!doc || !layer) return null;
  if (layer.rig) return layer.rig;
  if (layer.text || layer.locked) {
    toast('Bones need an unlocked pixel layer.');
    return null;
  }
  doc.syncCels();
  if (layer.cels && layer.cels.some((c, i) => i !== doc.frameIndex && !celIsEmpty(doc, c))) {
    if (!confirm('This layer already has drawings on other frames. Bones will use this frame as the rest pose and replace the other frames. Go on?')) return null;
  }
  const rig = newRig(cloneCanvas(layer.canvas));
  doc.structural('Add bones', () => {
    layer.rig = rig;
    layer.cels = undefined;
    layer.canvas = cloneCanvas(rig.source);
  });
  editor.changed();
  toast('Bones added. Drag to draw a bone, then select pixels and bind them to it.');
  return layer.rig!;
}

/** Record a rig change as one undo step. `fn` edits the live rig object. */
export function editRig(label: string, fn: (rig: Rig, doc: ArtDocument, layer: Layer) => void) {
  const a = activeRig();
  if (!a) return;
  a.doc.structural(label, () => {
    fn(a.layer.rig!, a.doc, a.layer);
    a.layer.rig!.version++;
  });
  editor.changed();
}

export function setRigMode(mode: Rig['mode']) {
  const a = activeRig();
  if (!a) return;
  editor.cancelLive();
  a.rig.mode = mode;
  a.rig.version++;
  editor.changed();
}

export function setRigOptions(props: Partial<Pick<Rig, 'tween' | 'ease' | 'smooth'>>) {
  editRig('Bone options', (rig) => Object.assign(rig, props));
}

export function addBone(x0: number, y0: number, x1: number, y1: number, parent: string | null): Bone | null {
  const a = activeRig() ?? (createRig() ? activeRig() : null);
  if (!a) return null;
  const b = newBone(`Bone ${a.rig.bones.length + 1}`, x0, y0, Math.atan2(y1 - y0, x1 - x0), Math.max(1, Math.hypot(x1 - x0, y1 - y0)), parent);
  editRig('New bone', (rig) => rig.bones.push(b));
  return b;
}

export function renameBone(id: string, name: string) {
  editRig('Rename bone', (rig) => {
    const b = rig.bones.find((x) => x.id === id);
    if (b) b.name = name || b.name;
  });
}

export function deleteBone(id: string) {
  editRig('Delete bone', (rig) => {
    const b = rig.bones.find((x) => x.id === id);
    if (!b) return;
    rig.bones.forEach((c) => {
      if (c.parent === id) c.parent = b.parent;
    });
    rig.bones = rig.bones.filter((x) => x.id !== id);
    rig.groups = rig.groups.filter((g) => g.boneId !== id);
    for (const k of Object.values(rig.keys)) delete k[id];
  });
}

/** Move a bone (and everything attached below it) in the rest pose. */
export function moveBoneRest(rig: Rig, id: string, dx: number, dy: number) {
  const ids = descendants(rig, id);
  rig.bones = rig.bones.map((b) => (ids.has(b.id) ? { ...b, x: b.x + dx, y: b.y + dy } : b));
}

/** Point a bone's end at (x, y) in the rest pose. */
export function aimBoneRest(rig: Rig, id: string, x: number, y: number) {
  rig.bones = rig.bones.map((b) => (b.id === id ? { ...b, angle: Math.atan2(y - b.y, x - b.x), length: Math.max(1, Math.hypot(x - b.x, y - b.y)) } : b));
}

/**
 * Bind the selected pixels to a bone. Pixels already bound elsewhere move to this bone, so each
 * pixel follows one bone.
 */
export function bindSelection(boneId: string) {
  const a = activeRig();
  const sel = a?.doc.selection;
  if (!a || !sel) {
    toast('Select the pixels first (rectangle, lasso or magic wand), then bind them.');
    return;
  }
  const { doc } = a;
  // Hard-edged copy of the selection: pixel art wants each pixel in or out.
  const m = createCanvas(doc.width, doc.height);
  const ctx = ctx2d(m);
  ctx.drawImage(sel.mask, 0, 0);
  const px = getPixels(m);
  for (let i = 3; i < px.data.length; i += 4) {
    const on = px.data[i] >= 128;
    px.data[i - 3] = px.data[i - 2] = px.data[i - 1] = 255;
    px.data[i] = on ? 255 : 0;
  }
  putPixels(m, px, 0, 0);
  editRig('Bind pixels to bone', (rig) => {
    const groups = rig.groups
      .map((g) => {
        const c = cloneCanvas(g.mask);
        const gc = ctx2d(c);
        gc.globalCompositeOperation = g.boneId === boneId ? 'source-over' : 'destination-out';
        gc.drawImage(m, 0, 0);
        return { ...g, mask: c };
      })
      .filter((g) => g.boneId === boneId || !celIsEmpty(doc, g.mask));
    if (!groups.some((g) => g.boneId === boneId)) groups.push({ id: uid('group'), boneId, mask: m });
    rig.groups = groups;
  });
  toast('Pixels bound. Switch to Animate and drag the bone to pose them.');
}

export function unbindBone(boneId: string) {
  editRig('Unbind pixels', (rig) => {
    rig.groups = rig.groups.filter((g) => g.boneId !== boneId);
  });
}

/** Draw a bone's pixels above (+1) or below (-1) the other groups. */
export function reorderGroup(boneId: string, dir: -1 | 1) {
  editRig('Draw order', (rig) => {
    const i = rig.groups.findIndex((g) => g.boneId === boneId);
    const j = i + dir;
    if (i < 0 || j < 0 || j >= rig.groups.length) return;
    const g = [...rig.groups];
    [g[i], g[j]] = [g[j], g[i]];
    rig.groups = g;
  });
}

/** Set (merge) a bone's key on the current frame. */
export function setKey(rig: Rig, doc: ArtDocument, boneId: string, k: BoneKey) {
  const fid = doc.frame.id;
  rig.keys = { ...rig.keys, [fid]: { ...(rig.keys[fid] ?? {}), [boneId]: k } };
}

export function clearKey(boneId: string | null) {
  editRig(boneId ? 'Clear bone key' : 'Clear frame keys', (rig, doc) => {
    const fid = doc.frame.id;
    const k = { ...(rig.keys[fid] ?? {}) };
    if (boneId) delete k[boneId];
    else for (const id of Object.keys(k)) delete k[id];
    rig.keys = { ...rig.keys, [fid]: k };
  });
}

let poseClipboard: Record<string, BoneKey> | null = null;

export function copyPose() {
  const a = activeRig();
  if (!a) return;
  const ids = a.doc.frames.map((f) => f.id);
  poseClipboard = {};
  for (const b of a.rig.bones) poseClipboard[b.id] = { ...keyAt(a.rig, ids, a.doc.frameIndex, b.id) };
  toast('Pose copied');
}

export function pastePose() {
  if (!poseClipboard) return;
  const clip = poseClipboard;
  editRig('Paste pose', (rig, doc) => {
    const known = Object.fromEntries(Object.entries(clip).filter(([id]) => rig.bones.some((b) => b.id === id)));
    rig.keys = { ...rig.keys, [doc.frame.id]: { ...(rig.keys[doc.frame.id] ?? {}), ...known } };
  });
}

/** Key every bone at rest on the current frame. */
export function resetPose() {
  editRig('Reset pose', (rig, doc) => {
    const k: Record<string, BoneKey> = {};
    for (const b of rig.bones) k[b.id] = { rot: 0, dx: 0, dy: 0 };
    rig.keys = { ...rig.keys, [doc.frame.id]: k };
  });
}

/** Turn the posed frames into ordinary drawn frames you can touch up, and remove the bones. */
export function bakeRig() {
  const a = activeRig();
  if (!a) return;
  const { doc, layer, rig } = a;
  editor.cancelLive();
  doc.syncCels();
  const ids = doc.frames.map((f) => f.id);
  const key = `bake-${Date.now()}`;
  const frames = ids.map((_, i) => {
    const c = createCanvas(doc.width, doc.height);
    renderPose(rig, ids, i, c, key);
    return c;
  });
  doc.structural('Bake bones into frames', () => {
    layer.rig = undefined;
    layer.canvas = frames[doc.frameIndex];
    layer.cels = frames.length > 1 ? frames : undefined;
  }, doc.width * doc.height * 4 * frames.length);
  editor.changed();
  toast('Bones baked into frames. You can now touch up each frame by hand.');
}

/** Copy of the active rig (for drags that commit one undo step at the end). */
export function rigSnapshot() {
  const a = activeRig();
  return a ? cloneRig(a.rig) : null;
}

export { boneTail, refreshRig };
