import { CanvasPool, copyInto, createCanvas, ctx2d, getPixels, uid } from '../core/canvas';
import type { ArtDocument } from '../core/document';
import type { Bone, BoneKey, Layer, PixelGroup, Point, Rig } from '../core/types';
import { scale2x } from './pixel';

/** 2D affine matrix in canvas order: x' = a*x + c*y + e, y' = b*x + d*y + f. */
export type Mat = [number, number, number, number, number, number];

export const IDENTITY: Mat = [1, 0, 0, 1, 0, 0];

export function mul(m: Mat, n: Mat): Mat {
  return [
    m[0] * n[0] + m[2] * n[1],
    m[1] * n[0] + m[3] * n[1],
    m[0] * n[2] + m[2] * n[3],
    m[1] * n[2] + m[3] * n[3],
    m[0] * n[4] + m[2] * n[5] + m[4],
    m[1] * n[4] + m[3] * n[5] + m[5],
  ];
}

export function apply(m: Mat, x: number, y: number): Point {
  return { x: m[0] * x + m[2] * y + m[4], y: m[1] * x + m[3] * y + m[5] };
}

/** Rotate by `a` radians around (x, y). */
export function rotateAbout(x: number, y: number, a: number): Mat {
  const c = Math.cos(a);
  const s = Math.sin(a);
  return [c, s, -s, c, x - c * x + s * y, y - s * x - c * y];
}

export function translate(x: number, y: number): Mat {
  return [1, 0, 0, 1, x, y];
}

/** Undo the rotation part of a rigid matrix (used to turn a screen drag into parent space). */
export function unrotate(m: Mat, dx: number, dy: number): Point {
  const det = m[0] * m[3] - m[1] * m[2] || 1;
  return { x: (m[3] * dx - m[2] * dy) / det, y: (-m[1] * dx + m[0] * dy) / det };
}

export function newRig(source: HTMLCanvasElement): Rig {
  return { source, bones: [], groups: [], keys: {}, mode: 'setup', tween: true, ease: true, smooth: true, version: 0 };
}

export function newBone(name: string, x: number, y: number, angle: number, length: number, parent: string | null): Bone {
  return { id: uid('bone'), name, x, y, angle, length, parent };
}

export function boneTail(b: Bone): Point {
  return { x: b.x + Math.cos(b.angle) * b.length, y: b.y + Math.sin(b.angle) * b.length };
}

/** The bone plus everything attached below it. */
export function descendants(rig: Rig, id: string): Set<string> {
  const out = new Set([id]);
  let grew = true;
  while (grew) {
    grew = false;
    for (const b of rig.bones)
      if (b.parent && out.has(b.parent) && !out.has(b.id)) {
        out.add(b.id);
        grew = true;
      }
  }
  return out;
}

/** Bones ordered so every parent comes before its children. */
export function boneOrder(rig: Rig): Bone[] {
  const out: Bone[] = [];
  const done = new Set<string>();
  const visit = (b: Bone, depth: number) => {
    if (done.has(b.id) || depth > 64) return;
    const p = b.parent ? rig.bones.find((x) => x.id === b.parent) : undefined;
    if (p) visit(p, depth + 1);
    if (done.has(b.id)) return;
    done.add(b.id);
    out.push(b);
  };
  rig.bones.forEach((b) => visit(b, 0));
  return out;
}

const ZERO: BoneKey = { rot: 0, dx: 0, dy: 0 };

function wrapAngle(a: number) {
  while (a > Math.PI) a -= Math.PI * 2;
  while (a < -Math.PI) a += Math.PI * 2;
  return a;
}

function smoothstep(t: number) {
  return t * t * (3 - 2 * t);
}

/**
 * A bone's pose on frame `i`: its own key there, or blended between the nearest keyed frames
 * before and after (held at the ends).
 */
export function keyAt(rig: Rig, frameIds: string[], i: number, boneId: string): BoneKey {
  const own = rig.keys[frameIds[i]]?.[boneId];
  if (own) return own;
  let prev = -1;
  let next = -1;
  for (let j = i - 1; j >= 0; j--)
    if (rig.keys[frameIds[j]]?.[boneId]) {
      prev = j;
      break;
    }
  for (let j = i + 1; j < frameIds.length; j++)
    if (rig.keys[frameIds[j]]?.[boneId]) {
      next = j;
      break;
    }
  if (prev < 0 && next < 0) return ZERO;
  if (prev < 0) return rig.keys[frameIds[next]][boneId];
  const a = rig.keys[frameIds[prev]][boneId];
  if (next < 0 || !rig.tween) return a;
  const b = rig.keys[frameIds[next]][boneId];
  let t = (i - prev) / (next - prev);
  if (rig.ease) t = smoothstep(t);
  return { rot: a.rot + wrapAngle(b.rot - a.rot) * t, dx: a.dx + (b.dx - a.dx) * t, dy: a.dy + (b.dy - a.dy) * t };
}

/**
 * Deformation matrix for every bone: maps rest-pose pixels to where they sit on frame `i`.
 * Each bone turns around its own start after its parent has moved it.
 */
export function poseMatrices(rig: Rig, frameIds: string[], i: number): Map<string, Mat> {
  const out = new Map<string, Mat>();
  for (const b of boneOrder(rig)) {
    const parent = (b.parent && out.get(b.parent)) || IDENTITY;
    const k = keyAt(rig, frameIds, i, b.id);
    out.set(b.id, mul(parent, mul(translate(k.dx, k.dy), rotateAbout(b.x, b.y, k.rot))));
  }
  return out;
}

// ---------------------------------------------------------------- rendering

interface GroupCache {
  key: string;
  img: HTMLCanvasElement;
  big: HTMLCanvasElement | null;
  bx: number;
  by: number;
}

const groupCache = new WeakMap<PixelGroup, GroupCache>();
const staticCache = new WeakMap<Rig, { key: string; canvas: HTMLCanvasElement }>();
const pool = new CanvasPool();

function bounds(c: HTMLCanvasElement) {
  const { data, width: w, height: h } = getPixels(c);
  let x0 = w, y0 = h, x1 = -1, y1 = -1;
  for (let y = 0; y < h; y++)
    for (let x = 0; x < w; x++)
      if (data[(y * w + x) * 4 + 3]) {
        if (x < x0) x0 = x;
        if (x > x1) x1 = x;
        if (y < y0) y0 = y;
        if (y > y1) y1 = y;
      }
  return x1 < 0 ? null : { x: x0, y: y0, w: x1 - x0 + 1, h: y1 - y0 + 1 };
}

/** The group's pixels cut from the rest-pose art (cropped to their bounds), plus a 4x Scale2x copy. */
function groupImage(rig: Rig, g: PixelGroup, srcKey: string, smooth: boolean): GroupCache | null {
  const key = `${srcKey}|${smooth}`;
  const hit = groupCache.get(g);
  if (hit && hit.key === key) return hit;
  const b = bounds(g.mask);
  if (!b) return null;
  const img = createCanvas(b.w, b.h);
  const ctx = ctx2d(img);
  ctx.drawImage(rig.source, -b.x, -b.y);
  ctx.globalCompositeOperation = 'destination-in';
  ctx.drawImage(g.mask, -b.x, -b.y);
  let big: HTMLCanvasElement | null = null;
  if (smooth && b.w * b.h <= 256 * 256) {
    const x4 = scale2x(scale2x(getPixels(img)));
    big = createCanvas(x4.width, x4.height);
    ctx2d(big).putImageData(new ImageData(x4.data, x4.width, x4.height), 0, 0);
  }
  const entry = { key, img, big, bx: b.x, by: b.y };
  groupCache.set(g, entry);
  return entry;
}

/** Rest-pose pixels that belong to no group. */
function staticPart(rig: Rig, srcKey: string): HTMLCanvasElement {
  const key = `${srcKey}|${rig.groups.map((g) => g.id).join(',')}`;
  const hit = staticCache.get(rig);
  if (hit && hit.key === key && hit.canvas.width === rig.source.width && hit.canvas.height === rig.source.height) return hit.canvas;
  const c = createCanvas(rig.source.width, rig.source.height);
  const ctx = ctx2d(c);
  ctx.drawImage(rig.source, 0, 0);
  ctx.globalCompositeOperation = 'destination-out';
  for (const g of rig.groups) ctx.drawImage(g.mask, 0, 0);
  staticCache.set(rig, { key, canvas: c });
  return c;
}

/** Snap partly transparent pixels to fully on or off (keeping their colour). */
export function hardenAlpha(c: CanvasRenderingContext2D, w: number, h: number) {
  const img = c.getImageData(0, 0, w, h);
  const d = img.data;
  let changed = false;
  for (let i = 3; i < d.length; i += 4) {
    const a = d[i];
    if (a === 0 || a === 255) continue;
    d[i] = a >= 128 ? 255 : 0;
    changed = true;
  }
  if (changed) c.putImageData(img, 0, 0);
}

const isAxisAligned = (m: Mat) => Math.abs(m[1]) < 1e-6 && Math.abs(m[2]) < 1e-6 && Math.abs(m[0] - 1) < 1e-6 && Math.abs(m[3] - 1) < 1e-6;

/** Draw the rig posed for frame `i` into `out` (document sized). `srcKey` changes when the source art does. */
export function renderPose(rig: Rig, frameIds: string[], i: number, out: HTMLCanvasElement, srcKey: string) {
  const ctx = ctx2d(out);
  ctx.save();
  ctx.setTransform(1, 0, 0, 1, 0, 0);
  ctx.globalAlpha = 1;
  ctx.globalCompositeOperation = 'source-over';
  ctx.clearRect(0, 0, out.width, out.height);
  ctx.imageSmoothingEnabled = false;
  if (!rig.groups.length) {
    ctx.drawImage(rig.source, 0, 0);
    ctx.restore();
    return;
  }
  ctx.drawImage(staticPart(rig, srcKey), 0, 0);
  const mats = poseMatrices(rig, frameIds, i);
  const W = out.width;
  const H = out.height;
  for (const g of rig.groups) {
    const m = mats.get(g.boneId) ?? IDENTITY;
    const gi = groupImage(rig, g, srcKey, rig.smooth);
    if (!gi) continue;
    if (isAxisAligned(m)) {
      ctx.setTransform(1, 0, 0, 1, 0, 0);
      ctx.drawImage(gi.img, Math.round(gi.bx + m[4]), Math.round(gi.by + m[5]));
      continue;
    }
    // Only the area the posed group covers is drawn.
    const w = gi.img.width;
    const h = gi.img.height;
    const corners = [apply(m, gi.bx, gi.by), apply(m, gi.bx + w, gi.by), apply(m, gi.bx, gi.by + h), apply(m, gi.bx + w, gi.by + h)];
    const ox = Math.max(0, Math.floor(Math.min(...corners.map((c) => c.x))) - 1);
    const oy = Math.max(0, Math.floor(Math.min(...corners.map((c) => c.y))) - 1);
    const ex = Math.min(W, Math.ceil(Math.max(...corners.map((c) => c.x))) + 1);
    const ey = Math.min(H, Math.ceil(Math.max(...corners.map((c) => c.y))) + 1);
    if (ex <= ox || ey <= oy) continue;
    const bw = ex - ox;
    const bh = ey - oy;
    const small = pool.get('rig-1x', bw, bh);
    const s = ctx2d(small);
    s.imageSmoothingEnabled = false;
    if (gi.big) {
      // Rotate the 4x Scale2x copy at 4x size, then shrink with nearest neighbour (RotSprite-style).
      const tmp = pool.get('rig-4x', bw * 4, bh * 4);
      const t = ctx2d(tmp);
      t.imageSmoothingEnabled = false;
      t.setTransform(m[0], m[1], m[2], m[3], (m[4] - ox) * 4, (m[5] - oy) * 4);
      t.drawImage(gi.big, gi.bx * 4, gi.by * 4);
      t.setTransform(1, 0, 0, 1, 0, 0);
      s.drawImage(tmp, 0, 0, bw * 4, bh * 4, 0, 0, bw, bh);
    } else {
      s.setTransform(m[0], m[1], m[2], m[3], m[4] - ox, m[5] - oy);
      s.drawImage(gi.img, gi.bx, gi.by);
      s.setTransform(1, 0, 0, 1, 0, 0);
    }
    // Browsers soften the edges of a turned image even with smoothing off; with clean pixel
    // rotation on, every pixel is either there or not.
    if (rig.smooth) hardenAlpha(s, bw, bh);
    ctx.setTransform(1, 0, 0, 1, 0, 0);
    ctx.drawImage(small, ox, oy);
  }
  ctx.restore();
}

/**
 * Bring a rigged layer's canvas up to date for the document's current frame. In setup mode the
 * layer shows its rest-pose art.
 */
export function refreshRig(doc: ArtDocument, layer: Layer) {
  const rig = layer.rig;
  if (!rig) return;
  if (layer.canvas.width !== doc.width || layer.canvas.height !== doc.height) layer.canvas = createCanvas(doc.width, doc.height);
  // Cut-out pixel groups only change with a history step; poses change with rig.version.
  const srcKey = String(doc.history.serial);
  const key = `${rig.mode}|${doc.frameIndex}|${doc.frames.map((f) => f.id).join(',')}|${srcKey}:${rig.version}`;
  const r = rendered.get(layer);
  if (r === key) return;
  if (rig.mode === 'setup') copyInto(layer.canvas, rig.source);
  else renderPose(rig, doc.frames.map((f) => f.id), doc.frameIndex, layer.canvas, srcKey);
  rendered.set(layer, key);
}

const rendered = new WeakMap<Layer, string>();

/** Forget cached renders (after the art changed without a history step, e.g. a live stroke ends). */
export function touchRig(rig: Rig) {
  rig.version++;
}
