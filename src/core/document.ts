import { createCanvas, ctx2d, getPixels, putPixels, uid, clampRect } from './canvas';
import { History } from './history';
import type { Selection } from './selection';
import type { AnimTag, BlendMode, Frame, GridSettings, Layer, Rect, Rig, TextData, ViewState } from './types';

export interface LayerProps {
  name: string;
  visible: boolean;
  opacity: number;
  blend: BlendMode;
  locked: boolean;
  alphaLock: boolean;
  clip: boolean;
  text?: TextData;
  maskEnabled?: boolean;
  editMask?: boolean;
}

interface LayerSnapshot {
  layer: Layer;
  canvas: HTMLCanvasElement;
  mask?: HTMLCanvasElement;
  cels?: (HTMLCanvasElement | null)[];
  rig?: Rig;
  props: LayerProps;
}

export interface DocSnapshot {
  width: number;
  height: number;
  layers: LayerSnapshot[];
  activeId: string;
  selection: Selection | null;
  frames: Frame[];
  frameIndex: number;
  tags: AnimTag[];
}

/** Copy a rig's editable state. Canvases are shared: they are never changed in place except the
 * source, whose pixel edits have their own history entries. */
export function cloneRig(r: Rig): Rig {
  const keys: Rig['keys'] = {};
  for (const [f, k] of Object.entries(r.keys)) {
    keys[f] = {};
    for (const [b, v] of Object.entries(k)) keys[f][b] = { ...v };
  }
  return { ...r, bones: r.bones.map((b) => ({ ...b })), groups: r.groups.map((g) => ({ ...g })), keys };
}

export const DEFAULT_GRID: GridSettings = {
  type: 'none',
  size: 70,
  offsetX: 0,
  offsetY: 0,
  color: '#000000',
  opacity: 0.35,
  lineWidth: 1,
  snap: false,
};

export class ArtDocument {
  id = uid('doc');
  name: string;
  width: number;
  height: number;
  layers: Layer[] = [];
  activeId = '';
  selection: Selection | null = null;
  history = new History();
  view: ViewState = { zoom: 1, panX: 0, panY: 0 };
  grid: GridSettings = { ...DEFAULT_GRID };
  /** Set when the document has changes not yet saved to a project file. */
  dirty = false;
  /** History index at last save. */
  savedIndex = 0;
  /** When set, the viewport shows this layer's mask in greyscale instead of the image. */
  maskViewId: string | null = null;
  /** Animation frames. A still image has one. */
  frames: Frame[] = [{ id: uid('frame'), duration: 100 }];
  frameIndex = 0;
  tags: AnimTag[] = [];
  /** Small pixel-art canvas: nearest-neighbour scaling, pixel grid, timeline shown. */
  pixelArt = false;

  constructor(name: string, width: number, height: number) {
    this.name = name;
    this.width = width;
    this.height = height;
  }

  get active(): Layer | undefined {
    return this.layers.find((l) => l.id === this.activeId) ?? this.layers[this.layers.length - 1];
  }

  newLayer(name?: string, props: Partial<LayerProps> = {}): Layer {
    return {
      id: uid('layer'),
      name: name ?? `Layer ${this.layers.length + 1}`,
      canvas: createCanvas(this.width, this.height),
      visible: true,
      opacity: 1,
      blend: 'source-over',
      locked: false,
      alphaLock: false,
      clip: false,
      ...props,
    };
  }

  layerIndex(id: string) {
    return this.layers.findIndex((l) => l.id === id);
  }

  snapshot(): DocSnapshot {
    this.syncCels();
    return {
      width: this.width,
      height: this.height,
      activeId: this.activeId,
      selection: this.selection,
      frames: this.frames.map((f) => ({ ...f })),
      frameIndex: this.frameIndex,
      tags: this.tags.map((t) => ({ ...t })),
      layers: this.layers.map((l) => ({
        layer: l,
        canvas: l.canvas,
        mask: l.mask,
        cels: l.cels ? [...l.cels] : undefined,
        rig: l.rig ? cloneRig(l.rig) : undefined,
        props: {
          name: l.name,
          visible: l.visible,
          opacity: l.opacity,
          blend: l.blend,
          locked: l.locked,
          alphaLock: l.alphaLock,
          clip: l.clip,
          text: l.text ? { ...l.text } : undefined,
          maskEnabled: l.maskEnabled,
          editMask: l.editMask,
        },
      })),
    };
  }

  restore(s: DocSnapshot) {
    this.width = s.width;
    this.height = s.height;
    this.activeId = s.activeId;
    this.selection = s.selection;
    this.frames = s.frames.map((f) => ({ ...f }));
    this.frameIndex = s.frameIndex;
    this.tags = s.tags.map((t) => ({ ...t }));
    this.layers = s.layers.map(({ layer, canvas, mask, cels, rig, props }) => {
      layer.canvas = canvas;
      layer.mask = mask;
      layer.cels = cels ? [...cels] : undefined;
      if (rig) {
        const mode = layer.rig?.mode ?? rig.mode;
        layer.rig = { ...cloneRig(rig), mode, version: (layer.rig?.version ?? rig.version) + 1 };
      } else layer.rig = undefined;
      Object.assign(layer, props, { text: props.text ? { ...props.text } : undefined });
      return layer;
    });
  }

  // ---------------------------------------------------------------- frames

  get frame(): Frame {
    return this.frames[this.frameIndex];
  }

  /** Make every layer's cel list match the frames, with the current canvas in place. */
  syncCels() {
    const n = this.frames.length;
    for (const l of this.layers) {
      if (l.rig) {
        l.cels = undefined;
        continue;
      }
      if (n <= 1 && !l.cels) continue;
      const cels = l.cels ?? [];
      cels.length = n;
      for (let i = 0; i < n; i++) if (cels[i] === undefined) cels[i] = null;
      cels[this.frameIndex] = l.canvas;
      l.cels = cels;
    }
  }

  /** A layer's pixels on frame `i` without switching frames (null when the cel is empty). */
  celAt(layer: Layer, i: number): HTMLCanvasElement | null {
    if (i === this.frameIndex) return layer.canvas;
    return layer.cels?.[i] ?? null;
  }

  /** Switch the frame being shown and edited. Not an undoable step. */
  showFrame(i: number) {
    const idx = Math.max(0, Math.min(this.frames.length - 1, i));
    if (idx === this.frameIndex) return;
    this.syncCels();
    this.frameIndex = idx;
    for (const l of this.layers) {
      if (l.rig || !l.cels) continue;
      let c = l.cels[idx];
      if (!c) {
        c = createCanvas(this.width, this.height);
        l.cels[idx] = c;
      }
      l.canvas = c;
    }
  }

  /** Run fn with frame `i` showing, then go back. */
  withFrame<T>(i: number, fn: () => T): T {
    const prev = this.frameIndex;
    this.showFrame(i);
    try {
      return fn();
    } finally {
      this.showFrame(prev);
    }
  }

  /**
   * Run a structural change (add/remove/reorder layers, change properties, resize...) and record
   * it as one undoable step.
   */
  structural(label: string, fn: () => void, extraBytes = 0) {
    const before = this.snapshot();
    fn();
    const after = this.snapshot();
    this.history.push({
      label,
      bytes: 2000 + extraBytes,
      undo: () => this.restore(before),
      redo: () => this.restore(after),
    });
    this.dirty = true;
  }

  /**
   * Record a pixel change on one layer. `before` is a canvas holding the layer as it was before the
   * change; only `rect` is kept in history.
   */
  pixelChange(label: string, layer: Layer, before: HTMLCanvasElement, rect: Rect | null) {
    const r = rect ? clampRect(rect, layer.canvas.width, layer.canvas.height) : null;
    if (!r) return;
    const beforeImg = getPixels(before, r);
    const afterImg = getPixels(layer.canvas, r);
    const target = layer.canvas;
    const f = this.frameIndex;
    this.history.push({
      label,
      bytes: r.w * r.h * 8,
      undo: () => (this.showFrame(f), putPixels(target, beforeImg, r.x, r.y)),
      redo: () => (this.showFrame(f), putPixels(target, afterImg, r.x, r.y)),
    });
    this.dirty = true;
  }

  /** Convenience: run fn on a layer and record the full-layer pixel change. */
  editLayer(label: string, layer: Layer, fn: (ctx: CanvasRenderingContext2D) => void, rect?: Rect) {
    const r = rect ?? { x: 0, y: 0, w: this.width, h: this.height };
    const cr = clampRect(r, this.width, this.height);
    if (!cr) return;
    const beforeImg = getPixels(layer.canvas, cr);
    const ctx = ctx2d(layer.canvas);
    ctx.save();
    fn(ctx);
    ctx.restore();
    const afterImg = getPixels(layer.canvas, cr);
    const target = layer.canvas;
    const f = this.frameIndex;
    this.history.push({
      label,
      bytes: cr.w * cr.h * 8,
      undo: () => (this.showFrame(f), putPixels(target, beforeImg, cr.x, cr.y)),
      redo: () => (this.showFrame(f), putPixels(target, afterImg, cr.x, cr.y)),
    });
    this.dirty = true;
  }

  setSelection(label: string, sel: Selection | null) {
    const before = this.selection;
    if (before === sel) return;
    this.selection = sel;
    this.history.push({
      label,
      bytes: sel ? sel.mask.width * sel.mask.height * 4 : 100,
      undo: () => (this.selection = before),
      redo: () => (this.selection = sel),
    });
  }
}
