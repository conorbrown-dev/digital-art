import { create } from 'zustand';
import { createCanvas, ctx2d } from '../core/canvas';
import type { DocSnapshot } from '../core/document';
import { editor } from '../core/editor';
import { useApp } from '../core/store';
import type { Bone, BoneKey, PixelGroup, Point } from '../core/types';
import { activeRig, addBone, aimBoneRest, bindSelection, clearKey, createRig, deleteBone, moveBoneRest, setKey } from '../pixel/anim';
import { apply, boneTail, IDENTITY, keyAt, poseMatrices, unrotate, type Mat } from '../pixel/rig';
import { toScreen, type PointerInfo, type Tool, type ViewInfo } from './types';

/** Which bone is selected (shared with the Bones panel). */
export const useBones = create<{ selected: string | null; select: (id: string | null) => void }>((set) => ({
  selected: null,
  select: (selected) => set({ selected }),
}));

type Drag =
  | { kind: 'new'; x0: number; y0: number; x1: number; y1: number; parent: string | null }
  | { kind: 'move'; id: string; lx: number; ly: number }
  | { kind: 'aim'; id: string }
  | { kind: 'rotate'; id: string; pivot: Point; a0: number; k0: BoneKey }
  | { kind: 'shift'; id: string; sx: number; sy: number; k0: BoneKey; parent: Mat };

const HIT = 8;

function distToSegment(p: Point, a: Point, b: Point) {
  const dx = b.x - a.x;
  const dy = b.y - a.y;
  const len2 = dx * dx + dy * dy || 1;
  const t = Math.max(0, Math.min(1, ((p.x - a.x) * dx + (p.y - a.y) * dy) / len2));
  return Math.hypot(p.x - (a.x + t * dx), p.y - (a.y + t * dy));
}

/** Where each bone's start and end are drawn right now (posed in Animate mode). */
function boneEnds(): Map<string, { head: Point; tail: Point; bone: Bone; mat: Mat }> {
  const out = new Map<string, { head: Point; tail: Point; bone: Bone; mat: Mat }>();
  const a = activeRig();
  if (!a) return out;
  const { rig, doc } = a;
  const mats = rig.mode === 'animate' ? poseMatrices(rig, doc.frames.map((f) => f.id), doc.frameIndex) : null;
  for (const b of rig.bones) {
    const m = mats?.get(b.id) ?? IDENTITY;
    const t = boneTail(b);
    out.set(b.id, { head: apply(m, b.x, b.y), tail: apply(m, t.x, t.y), bone: b, mat: m });
  }
  return out;
}

const tintCache = new WeakMap<PixelGroup, HTMLCanvasElement>();
function tinted(g: PixelGroup) {
  let c = tintCache.get(g);
  if (!c) {
    c = createCanvas(g.mask.width, g.mask.height);
    const ctx = ctx2d(c);
    ctx.drawImage(g.mask, 0, 0);
    ctx.globalCompositeOperation = 'source-in';
    ctx.fillStyle = '#ff9138';
    ctx.fillRect(0, 0, c.width, c.height);
    tintCache.set(g, c);
  }
  return c;
}

/**
 * Bones: in Setup, drag to draw bones (starting from a bone's end chains them), drag a bone's
 * start to move it and its end to aim it. In Animate, drag a bone to turn it on this frame, or
 * drag its start (or hold Shift) to move it. Enter binds the selection to the selected bone.
 */
export class BoneTool implements Tool {
  private drag: Drag | null = null;
  private before: DocSnapshot | null = null;
  private moved = false;

  cursor() {
    return 'crosshair';
  }
  brushSize() {
    return null;
  }

  private hit(p: PointerInfo) {
    const v = editor.doc!.view;
    const tol = HIT / v.zoom;
    let best: { id: string; part: 'head' | 'tail' | 'body'; d: number } | null = null;
    for (const [id, e] of boneEnds()) {
      const dh = Math.hypot(p.x - e.head.x, p.y - e.head.y);
      const dt = Math.hypot(p.x - e.tail.x, p.y - e.tail.y);
      const db = distToSegment(p, e.head, e.tail);
      const cand: { part: 'head' | 'tail' | 'body'; d: number }[] = [
        { part: 'head', d: dh },
        { part: 'tail', d: dt },
        { part: 'body', d: db + tol * 0.5 },
      ];
      for (const c of cand) if (c.d <= tol && (!best || c.d < best.d)) best = { id, ...c };
    }
    return best;
  }

  down(p: PointerInfo) {
    const doc = editor.doc;
    if (!doc || p.button !== 0) return;
    const layer = doc.active;
    if (!layer) return;
    if (layer.locked) {
      useApp.getState().showToast('This layer is locked.');
      return;
    }
    const sel = useBones.getState();
    const rig = layer.rig;
    this.before = editor.beginPropEdit();
    this.moved = false;
    const h = rig ? this.hit(p) : null;
    if (!rig || rig.mode === 'setup') {
      if (h) {
        sel.select(h.id);
        this.drag = h.part === 'tail' ? { kind: 'aim', id: h.id } : { kind: 'move', id: h.id, lx: p.x, ly: p.y };
        return;
      }
      // New bone. Starting near the selected bone's end chains it.
      let x0 = Math.round(p.x);
      let y0 = Math.round(p.y);
      const parent = rig?.bones.find((b) => b.id === sel.selected) ?? null;
      if (parent) {
        const t = boneTail(parent);
        if (Math.hypot(p.x - t.x, p.y - t.y) <= (HIT * 2) / doc.view.zoom) {
          x0 = t.x;
          y0 = t.y;
        }
      }
      this.drag = { kind: 'new', x0, y0, x1: x0, y1: y0, parent: parent?.id ?? null };
      return;
    }
    // Animate mode.
    if (!h) {
      sel.select(null);
      this.drag = null;
      editor.invalidate(false);
      return;
    }
    sel.select(h.id);
    const ends = boneEnds().get(h.id)!;
    const ids = doc.frames.map((f) => f.id);
    const k0 = { ...keyAt(rig, ids, doc.frameIndex, h.id) };
    if (h.part === 'head' || p.shift) {
      const bone = ends.bone;
      const parent = (bone.parent && poseMatrices(rig, ids, doc.frameIndex).get(bone.parent)) || IDENTITY;
      this.drag = { kind: 'shift', id: h.id, sx: p.x, sy: p.y, k0, parent };
    } else {
      this.drag = { kind: 'rotate', id: h.id, pivot: ends.head, a0: Math.atan2(p.y - ends.head.y, p.x - ends.head.x), k0 };
    }
    editor.invalidate(false);
  }

  move(p: PointerInfo) {
    const d = this.drag;
    const a = activeRig();
    if (!d) return;
    this.moved = true;
    if (d.kind === 'new') {
      d.x1 = p.shift ? snapAngle(d.x0, d.y0, p.x, p.y).x : p.x;
      d.y1 = p.shift ? snapAngle(d.x0, d.y0, p.x, p.y).y : p.y;
      editor.invalidate(false);
      return;
    }
    if (!a) return;
    const { rig, doc } = a;
    if (d.kind === 'move') {
      moveBoneRest(rig, d.id, p.x - d.lx, p.y - d.ly);
      d.lx = p.x;
      d.ly = p.y;
    } else if (d.kind === 'aim') {
      const b = rig.bones.find((x) => x.id === d.id)!;
      const pt = p.shift ? snapAngle(b.x, b.y, p.x, p.y) : p;
      aimBoneRest(rig, d.id, pt.x, pt.y);
    } else if (d.kind === 'rotate') {
      let da = Math.atan2(p.y - d.pivot.y, p.x - d.pivot.x) - d.a0;
      if (p.shift) da = Math.round(da / (Math.PI / 12)) * (Math.PI / 12);
      setKey(rig, doc, d.id, { ...d.k0, rot: d.k0.rot + da });
    } else if (d.kind === 'shift') {
      const local = unrotate(d.parent, Math.round(p.x - d.sx), Math.round(p.y - d.sy));
      setKey(rig, doc, d.id, { ...d.k0, dx: Math.round(d.k0.dx + local.x), dy: Math.round(d.k0.dy + local.y) });
    }
    rig.version++;
    editor.invalidate();
  }

  up() {
    const d = this.drag;
    this.drag = null;
    if (!d) return;
    if (d.kind === 'new') {
      const len = Math.hypot(d.x1 - d.x0, d.y1 - d.y0);
      if (len < 2) {
        useBones.getState().select(null);
        editor.invalidate(false);
        return;
      }
      if (!editor.doc?.active?.rig && !createRig()) return;
      const b = addBone(d.x0, d.y0, Math.round(d.x1), Math.round(d.y1), d.parent);
      if (b) useBones.getState().select(b.id);
      return;
    }
    if (this.moved) {
      const label = d.kind === 'move' ? 'Move bone' : d.kind === 'aim' ? 'Aim bone' : 'Pose bone';
      editor.commitPropEdit(this.before, label);
    }
    this.before = null;
  }

  key(e: KeyboardEvent) {
    const a = activeRig();
    const id = useBones.getState().selected;
    if (!a || !id) return false;
    if (e.key === 'Enter') {
      bindSelection(id);
      return true;
    }
    if (e.key === 'Delete' || e.key === 'Backspace') {
      if (a.rig.mode === 'animate') clearKey(id);
      else {
        deleteBone(id);
        useBones.getState().select(null);
      }
      return true;
    }
    return false;
  }

  overlay(ctx: CanvasRenderingContext2D, v: ViewInfo) {
    const a = activeRig();
    const selected = useBones.getState().selected;
    if (a && selected) {
      // Tint the selected bone's pixels.
      const g = a.rig.groups.find((x) => x.boneId === selected);
      if (g) {
        const m = a.rig.mode === 'animate' ? poseMatrices(a.rig, a.doc.frames.map((f) => f.id), a.doc.frameIndex).get(g.boneId) ?? IDENTITY : IDENTITY;
        ctx.save();
        ctx.globalAlpha = 0.35;
        ctx.imageSmoothingEnabled = false;
        ctx.translate(v.panX, v.panY);
        ctx.scale(v.zoom, v.zoom);
        ctx.transform(m[0], m[1], m[2], m[3], m[4], m[5]);
        ctx.drawImage(tinted(g), 0, 0);
        ctx.restore();
      }
    }
    for (const [id, e] of boneEnds()) drawBone(ctx, v, e.head, e.tail, id === selected, a?.rig.mode === 'animate' && !!a.rig.keys[a.doc.frame.id]?.[id]);
    const d = this.drag;
    if (d?.kind === 'new') drawBone(ctx, v, { x: d.x0, y: d.y0 }, { x: d.x1, y: d.y1 }, true, false);
  }
}

function snapAngle(x0: number, y0: number, x: number, y: number) {
  const len = Math.hypot(x - x0, y - y0);
  const step = Math.PI / 12;
  const a = Math.round(Math.atan2(y - y0, x - x0) / step) * step;
  return { x: x0 + Math.cos(a) * len, y: y0 + Math.sin(a) * len };
}

function drawBone(ctx: CanvasRenderingContext2D, v: ViewInfo, head: Point, tail: Point, selected: boolean, keyed: boolean) {
  const h = toScreen(v, head.x, head.y);
  const t = toScreen(v, tail.x, tail.y);
  const len = Math.hypot(t.x - h.x, t.y - h.y) || 1;
  const nx = -(t.y - h.y) / len;
  const ny = (t.x - h.x) / len;
  const w = Math.min(10, Math.max(4, len * 0.12));
  const mx = h.x + (t.x - h.x) * 0.2;
  const my = h.y + (t.y - h.y) * 0.2;
  ctx.save();
  ctx.beginPath();
  ctx.moveTo(h.x, h.y);
  ctx.lineTo(mx + nx * w, my + ny * w);
  ctx.lineTo(t.x, t.y);
  ctx.lineTo(mx - nx * w, my - ny * w);
  ctx.closePath();
  ctx.fillStyle = selected ? 'rgba(255,145,56,0.55)' : 'rgba(255,255,255,0.35)';
  ctx.strokeStyle = selected ? '#ff9138' : 'rgba(20,20,26,0.9)';
  ctx.lineWidth = 1.5;
  ctx.fill();
  ctx.stroke();
  ctx.beginPath();
  ctx.arc(h.x, h.y, 4, 0, Math.PI * 2);
  ctx.fillStyle = keyed ? '#ffd23f' : selected ? '#ff9138' : '#fff';
  ctx.fill();
  ctx.stroke();
  ctx.restore();
}
