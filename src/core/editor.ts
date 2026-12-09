import { blobToImage, clampRect, cloneCanvas, createCanvas, ctx2d, getPixels } from './canvas';
import { composite, flatten, maskedLayerCanvas, type LiveState } from './compositor';
import { ArtDocument, cloneRig, type LayerProps } from './document';
import { createMask, editingMask, maskAlpha, maskTarget, type NewMaskKind } from './mask';
import { Selection } from './selection';
import { useApp } from './store';
import { renderText } from './text';
import type { Layer, Rect } from './types';
import { refreshRig } from '../pixel/rig';

type Listener = () => void;

/**
 * The editor core. Holds open documents and runs every command. React reads from it and is told
 * to re-render through the `version` counter in the app store.
 */
class Editor {
  docs = new Map<string, ArtDocument>();
  live: LiveState = {};
  private compositeCache = new Map<string, HTMLCanvasElement>();
  private compositeDirty = true;
  private renderListeners = new Set<Listener>();
  private frame = 0;
  private versionFrame = 0;
  /** Offset at which to draw the selection outline while it is being dragged. */
  selectionOffset: { x: number; y: number } | null = null;
  /** Hide marching ants (e.g. during free transform). */
  hideSelection = false;
  /** Internal clipboard (pixels plus where they came from). */
  clipboard: { canvas: HTMLCanvasElement; x: number; y: number } | null = null;

  get doc(): ArtDocument | null {
    const id = useApp.getState().activeDocId;
    return id ? this.docs.get(id) ?? null : null;
  }

  onRender(fn: Listener) {
    this.renderListeners.add(fn);
    return () => this.renderListeners.delete(fn);
  }

  /** Redraw the viewport. Pass false when only overlays (cursor, guides) changed. */
  invalidate(pixels = true) {
    if (pixels) this.compositeDirty = true;
    if (this.frame) return;
    this.frame = requestAnimationFrame(() => {
      this.frame = 0;
      this.renderListeners.forEach((f) => f());
    });
  }

  /** The model changed: redraw and refresh panels. */
  changed() {
    this.invalidate(true);
    if (this.versionFrame) return;
    this.versionFrame = requestAnimationFrame(() => {
      this.versionFrame = 0;
      useApp.setState((s) => ({ version: s.version + 1 }));
    });
  }

  getComposite(doc: ArtDocument): HTMLCanvasElement {
    let c = this.compositeCache.get(doc.id);
    if (!c || c.width !== doc.width || c.height !== doc.height) {
      c = createCanvas(doc.width, doc.height);
      this.compositeCache.set(doc.id, c);
      this.compositeDirty = true;
    }
    if (this.compositeDirty) {
      composite(doc, c, this.live, undefined, true);
      this.compositeDirty = false;
    }
    return c;
  }

  // ---------------------------------------------------------------- documents

  addDoc(doc: ArtDocument) {
    this.docs.set(doc.id, doc);
    useApp.setState((s) => ({ docOrder: [...s.docOrder, doc.id], activeDocId: doc.id }));
    this.fitToScreen();
    this.changed();
  }

  createDoc(name: string, w: number, h: number, background: string | null = '#ffffff', pixelArt = w <= 256 && h <= 256): ArtDocument {
    const doc = new ArtDocument(name, w, h);
    doc.pixelArt = pixelArt;
    if (pixelArt) useApp.setState({ showTimeline: true });
    const bg = doc.newLayer(background ? 'Background' : 'Layer 1');
    if (background) {
      const ctx = ctx2d(bg.canvas);
      ctx.fillStyle = background;
      ctx.fillRect(0, 0, w, h);
    }
    doc.layers.push(bg);
    doc.activeId = bg.id;
    if (background) {
      const l = doc.newLayer('Layer 1');
      doc.layers.push(l);
      doc.activeId = l.id;
    }
    this.addDoc(doc);
    return doc;
  }

  async openImageFile(file: File | Blob, name = 'Image') {
    const img = await blobToImage(file);
    const doc = new ArtDocument(name.replace(/\.[^.]+$/, ''), img.naturalWidth, img.naturalHeight);
    const layer = doc.newLayer('Background');
    ctx2d(layer.canvas).drawImage(img, 0, 0);
    doc.layers.push(layer);
    doc.activeId = layer.id;
    this.addDoc(doc);
  }

  setActiveDoc(id: string) {
    this.cancelLive();
    useApp.setState({ activeDocId: id });
    this.compositeDirty = true;
    this.changed();
  }

  closeDoc(id: string) {
    const doc = this.docs.get(id);
    if (!doc) return;
    if (doc.dirty && doc.history.index !== doc.savedIndex && !confirm(`Close "${doc.name}" without saving?`)) return;
    this.docs.delete(id);
    this.compositeCache.delete(id);
    const s = useApp.getState();
    const order = s.docOrder.filter((d) => d !== id);
    useApp.setState({ docOrder: order, activeDocId: s.activeDocId === id ? order[order.length - 1] ?? null : s.activeDocId });
    this.changed();
  }

  /** Viewport size is reported by the Viewport component. */
  viewportSize = { w: 800, h: 600 };

  fitToScreen() {
    const doc = this.doc;
    if (!doc) return;
    const { w, h } = this.viewportSize;
    const fit = Math.min((w - 60) / doc.width, (h - 60) / doc.height);
    // Pixel art zooms in to the largest whole-number size that fits, so pixels stay square.
    const zoom = doc.pixelArt ? Math.max(1, Math.min(64, Math.floor(fit))) : Math.min(1, fit);
    this.setZoom(zoom > 0 ? zoom : 0.1, undefined, true);
  }

  setZoom(zoom: number, anchor?: { x: number; y: number }, center = false) {
    const doc = this.doc;
    if (!doc) return;
    const z = Math.min(64, Math.max(0.02, zoom));
    const v = doc.view;
    if (center) {
      v.zoom = z;
      v.panX = (this.viewportSize.w - doc.width * z) / 2;
      v.panY = (this.viewportSize.h - doc.height * z) / 2;
    } else {
      const a = anchor ?? { x: this.viewportSize.w / 2, y: this.viewportSize.h / 2 };
      const dx = (a.x - v.panX) / v.zoom;
      const dy = (a.y - v.panY) / v.zoom;
      v.zoom = z;
      v.panX = a.x - dx * z;
      v.panY = a.y - dy * z;
    }
    this.changed();
  }

  // ---------------------------------------------------------------- history

  undo() {
    const doc = this.doc;
    if (!doc) return;
    this.cancelLive();
    doc.history.undo();
    this.afterHistory(doc);
  }

  redo() {
    const doc = this.doc;
    if (!doc) return;
    this.cancelLive();
    doc.history.redo();
    this.afterHistory(doc);
  }

  jumpHistory(index: number) {
    const doc = this.doc;
    if (!doc) return;
    this.cancelLive();
    doc.history.jumpTo(index);
    this.afterHistory(doc);
  }

  private afterHistory(doc: ArtDocument) {
    doc.layers.forEach((l) => l.text && renderText(l));
    if (doc.maskViewId && !doc.layers.some((l) => l.id === doc.maskViewId && l.mask)) doc.maskViewId = null;
    doc.dirty = doc.history.index !== doc.savedIndex;
    this.changed();
  }

  /** Tools register a cancel hook so undo or switching documents ends any in-progress action. */
  cancelHook: (() => void) | null = null;
  cancelLive() {
    if (this.cancelHook) {
      const h = this.cancelHook;
      this.cancelHook = null;
      h();
    }
    this.live = {};
  }

  // ---------------------------------------------------------------- layers

  /** The active layer if it can be painted on. Text layers are turned into pixels first. */
  editableLayer(opts: { allowText?: boolean } = {}): Layer | null {
    const doc = this.doc;
    const layer = doc?.active;
    if (!doc || !layer) return null;
    const toast = useApp.getState().showToast;
    if (layer.locked) {
      toast('This layer is locked. Unlock it in the Layers panel to edit.');
      return null;
    }
    if (!layer.visible) {
      toast('This layer is hidden. Show it to edit.');
      return null;
    }
    // Editing the mask: hand tools a stand-in layer whose pixels are the mask.
    if (editingMask(layer)) return maskTarget(layer);
    if (layer.rig) {
      if (layer.rig.mode !== 'setup') {
        toast('This layer is posed by bones. Switch the rig to Setup to paint its art, or bake it into frames.');
        return null;
      }
      // Setup mode: painting edits the rest-pose art.
      return { ...layer, canvas: layer.rig.source };
    }
    if (layer.text && !opts.allowText) {
      doc.structural('Rasterize text', () => {
        layer.text = undefined;
      });
      toast('Text layer turned into pixels so you can paint on it.');
    }
    return layer;
  }

  /** The active layer, or its mask stand-in while the mask is being edited. No lock checks. */
  targetLayer(): Layer | null {
    const layer = this.doc?.active;
    if (!layer) return null;
    if (editingMask(layer)) return maskTarget(layer);
    if (layer.rig?.mode === 'setup') return { ...layer, canvas: layer.rig.source };
    return layer;
  }

  /** Refresh rigged layers so their canvas shows the current frame (before reading pixels). */
  refreshRigs() {
    const doc = this.doc;
    if (doc) doc.layers.forEach((l) => l.rig && refreshRig(doc, l));
  }

  // ---------------------------------------------------------------- layer masks

  private activeWithMask(): Layer | null {
    const layer = this.doc?.active;
    if (!layer?.mask) {
      useApp.getState().showToast('This layer has no mask. Add one from the Layer menu or the Layers panel.');
      return null;
    }
    return layer;
  }

  /** Add a mask to the active layer: show all, hide all, or show only the selection. */
  addMask(kind: NewMaskKind = 'reveal') {
    const doc = this.doc;
    const layer = doc?.active;
    if (!doc || !layer) return;
    if (layer.mask) {
      useApp.getState().showToast('This layer already has a mask.');
      return;
    }
    const sel = doc.selection;
    const k: NewMaskKind = kind === 'selection' && !sel ? 'reveal' : kind;
    const mask = createMask(doc.width, doc.height, k, sel);
    doc.structural(k === 'selection' ? 'Mask from selection' : k === 'hide' ? 'Add mask (hide all)' : 'Add mask', () => {
      layer.mask = mask;
      layer.maskEnabled = true;
      layer.editMask = true;
      if (k === 'selection') doc.selection = null;
    }, doc.width * doc.height * 4);
    // Masks are painted in black and white, so start with those colours.
    const st = useApp.getState();
    st.setPrimary(k === 'hide' ? '#ffffff' : '#000000');
    st.setSecondary(k === 'hide' ? '#000000' : '#ffffff');
    st.showToast(k === 'hide' ? 'Mask added. Paint white to show parts of the layer.' : 'Mask added. Paint black to hide, white to bring back.');
    this.changed();
  }

  deleteMask() {
    const doc = this.doc;
    const layer = this.activeWithMask();
    if (!doc || !layer) return;
    doc.structural('Delete mask', () => {
      layer.mask = undefined;
      layer.maskEnabled = undefined;
      layer.editMask = false;
      if (doc.maskViewId === layer.id) doc.maskViewId = null;
    });
    this.changed();
  }

  /** Bake the mask into the layer's pixels and remove it. */
  applyMask() {
    const doc = this.doc;
    const layer = this.activeWithMask();
    if (!doc || !layer) return;
    if (layer.locked) return useApp.getState().showToast('This layer is locked. Unlock it in the Layers panel to edit.');
    const baked = cloneCanvas(layer.canvas);
    if (layer.maskEnabled !== false) {
      const c = ctx2d(baked);
      c.globalCompositeOperation = 'destination-in';
      c.drawImage(maskAlpha(layer.mask!), 0, 0);
    }
    doc.structural('Apply mask', () => {
      layer.canvas = baked;
      layer.mask = undefined;
      layer.maskEnabled = undefined;
      layer.editMask = false;
      layer.text = undefined;
      if (doc.maskViewId === layer.id) doc.maskViewId = null;
    }, doc.width * doc.height * 4);
    this.changed();
  }

  toggleMaskEnabled(id?: string) {
    const doc = this.doc;
    const layer = id ? doc?.layers.find((l) => l.id === id) : this.activeWithMask();
    if (!doc || !layer?.mask) return;
    const on = layer.maskEnabled !== false;
    this.setLayerProps(layer.id, { maskEnabled: !on }, on ? 'Disable mask' : 'Enable mask');
  }

  /** Choose whether painting goes to the layer's pixels or its mask. Not an undo step. */
  setEditMask(id: string, mask: boolean) {
    const doc = this.doc;
    const layer = doc?.layers.find((l) => l.id === id);
    if (!doc || !layer) return;
    this.cancelLive();
    doc.activeId = id;
    layer.editMask = mask && !!layer.mask;
    this.changed();
  }

  /** Show the mask in greyscale in the viewport (Alt-click a mask thumbnail). */
  toggleMaskView(id?: string) {
    const doc = this.doc;
    const layer = id ? doc?.layers.find((l) => l.id === id) : this.activeWithMask();
    if (!doc || !layer?.mask) return;
    doc.maskViewId = doc.maskViewId === layer.id ? null : layer.id;
    if (doc.maskViewId) {
      doc.activeId = layer.id;
      layer.editMask = true;
    }
    this.changed();
  }

  invertMask() {
    const doc = this.doc;
    const layer = this.activeWithMask();
    if (!doc || !layer || layer.locked) return;
    doc.editLayer('Invert mask', maskTarget(layer), (ctx) => {
      ctx.globalCompositeOperation = 'difference';
      ctx.fillStyle = '#fff';
      ctx.fillRect(0, 0, doc.width, doc.height);
    });
    this.changed();
  }

  /** Select what the mask shows (Ctrl-click a mask thumbnail). */
  maskToSelection(id?: string) {
    const doc = this.doc;
    const layer = id ? doc?.layers.find((l) => l.id === id) : this.activeWithMask();
    if (!doc || !layer?.mask) return;
    this.setSelection('Select mask', Selection.fromMask(maskAlpha(layer.mask, null)));
  }

  addLayer(name?: string, aboveId?: string) {
    const doc = this.doc;
    if (!doc) return null;
    const layer = doc.newLayer(name);
    doc.structural('New layer', () => {
      const idx = aboveId ? doc.layerIndex(aboveId) : doc.layerIndex(doc.activeId);
      doc.layers.splice(idx + 1, 0, layer);
      doc.activeId = layer.id;
    });
    this.changed();
    return layer;
  }

  addLayerFromCanvas(name: string, src: CanvasImageSource, x = 0, y = 0) {
    const doc = this.doc;
    if (!doc) return;
    const layer = doc.newLayer(name);
    ctx2d(layer.canvas).drawImage(src, x, y);
    doc.structural('Add layer', () => {
      doc.layers.splice(doc.layerIndex(doc.activeId) + 1, 0, layer);
      doc.activeId = layer.id;
    }, doc.width * doc.height * 4);
    this.changed();
  }

  duplicateLayer() {
    const doc = this.doc;
    const src = doc?.active;
    if (!doc || !src) return;
    doc.syncCels();
    const copy: Layer = {
      ...src,
      id: doc.newLayer().id,
      name: `${src.name} copy`,
      canvas: cloneCanvas(src.canvas),
      mask: src.mask ? cloneCanvas(src.mask) : undefined,
      text: src.text ? { ...src.text } : undefined,
      rig: src.rig ? { ...cloneRig(src.rig), source: cloneCanvas(src.rig.source), version: 0 } : undefined,
    };
    if (src.cels) copy.cels = src.cels.map((c, i) => (i === doc.frameIndex ? copy.canvas : c ? cloneCanvas(c) : null));
    doc.structural('Duplicate layer', () => {
      doc.layers.splice(doc.layerIndex(src.id) + 1, 0, copy);
      doc.activeId = copy.id;
    }, doc.width * doc.height * 4);
    this.changed();
  }

  deleteLayer(id?: string) {
    const doc = this.doc;
    if (!doc) return;
    const target = id ?? doc.activeId;
    if (doc.layers.length <= 1) {
      useApp.getState().showToast('A document needs at least one layer.');
      return;
    }
    doc.structural('Delete layer', () => {
      const i = doc.layerIndex(target);
      doc.layers.splice(i, 1);
      if (doc.activeId === target) doc.activeId = doc.layers[Math.max(0, i - 1)].id;
    });
    this.changed();
  }

  selectLayer(id: string) {
    const doc = this.doc;
    if (!doc) return;
    doc.activeId = id;
    this.changed();
  }

  moveLayer(id: string, toIndex: number) {
    const doc = this.doc;
    if (!doc) return;
    const from = doc.layerIndex(id);
    const to = Math.max(0, Math.min(doc.layers.length - 1, toIndex));
    if (from < 0 || from === to) return;
    doc.structural('Reorder layers', () => {
      const [l] = doc.layers.splice(from, 1);
      doc.layers.splice(to, 0, l);
    });
    this.changed();
  }

  /** Change layer properties as one undo step. */
  setLayerProps(id: string, props: Partial<LayerProps>, label = 'Layer properties') {
    const doc = this.doc;
    const layer = doc?.layers.find((l) => l.id === id);
    if (!doc || !layer) return;
    doc.structural(label, () => {
      Object.assign(layer, props);
      if (props.text && layer.text) renderText(layer);
    });
    this.changed();
  }

  /** Live property edits (slider drags). Call commitProps with the snapshot when done. */
  beginPropEdit() {
    return this.doc?.snapshot() ?? null;
  }
  commitPropEdit(before: ReturnType<ArtDocument['snapshot']> | null, label: string) {
    const doc = this.doc;
    if (!doc || !before) return;
    const after = doc.snapshot();
    doc.history.push({ label, bytes: 2000, undo: () => doc.restore(before), redo: () => doc.restore(after) });
    doc.dirty = true;
    this.changed();
  }

  mergeDown() {
    const doc = this.doc;
    if (!doc) return;
    const i = doc.layerIndex(doc.activeId);
    if (i <= 0) return;
    const top = doc.layers[i];
    const below = doc.layers[i - 1];
    doc.syncCels();
    const mergeFrame = () => {
      if (top.rig) refreshRig(doc, top);
      if (below.rig) refreshRig(doc, below);
      const merged = createCanvas(doc.width, doc.height);
      const ctx = ctx2d(merged);
      const belowPx = maskedLayerCanvas(below);
      if (below.visible) {
        ctx.globalAlpha = below.opacity;
        ctx.drawImage(belowPx, 0, 0);
      }
      if (top.visible) {
        let src = maskedLayerCanvas(top);
        if (top.clip) {
          src = cloneCanvas(src);
          const c = ctx2d(src);
          c.globalCompositeOperation = 'destination-in';
          c.drawImage(belowPx, 0, 0);
        }
        ctx.globalAlpha = top.opacity;
        ctx.globalCompositeOperation = top.blend;
        ctx.drawImage(src, 0, 0);
      }
      return merged;
    };
    const frames = doc.frames.map((_, f) => doc.withFrame(f, mergeFrame));
    doc.structural('Merge down', () => {
      below.canvas = frames[doc.frameIndex];
      below.cels = frames.length > 1 ? frames : undefined;
      below.rig = undefined;
      below.opacity = 1;
      below.text = undefined;
      below.mask = undefined;
      below.maskEnabled = undefined;
      below.editMask = false;
      doc.layers.splice(i, 1);
      doc.activeId = below.id;
    }, doc.width * doc.height * 4 * frames.length);
    this.changed();
  }

  /** The flattened image on every frame. */
  private flattenFrames(doc: ArtDocument, only?: (l: Layer) => boolean): HTMLCanvasElement[] {
    doc.syncCels();
    return doc.frames.map((_, f) =>
      doc.withFrame(f, () => {
        if (!only) return flatten(doc);
        const hidden = doc.layers.filter((l) => l.visible && !only(l));
        hidden.forEach((l) => (l.visible = false));
        try {
          return flatten(doc);
        } finally {
          hidden.forEach((l) => (l.visible = true));
        }
      }),
    );
  }

  mergeVisible() {
    const doc = this.doc;
    if (!doc) return;
    const frames = this.flattenFrames(doc);
    const layer = doc.newLayer('Merged');
    layer.canvas = frames[doc.frameIndex];
    if (frames.length > 1) layer.cels = frames;
    doc.structural('Merge visible', () => {
      doc.layers = [...doc.layers.filter((l) => !l.visible), layer];
      doc.activeId = layer.id;
    }, doc.width * doc.height * 4 * frames.length);
    this.changed();
  }

  flattenImage() {
    const doc = this.doc;
    if (!doc) return;
    const frames = this.flattenFrames(doc);
    const layer = doc.newLayer('Background');
    layer.canvas = frames[doc.frameIndex];
    if (frames.length > 1) layer.cels = frames;
    doc.structural('Flatten image', () => {
      doc.layers = [layer];
      doc.activeId = layer.id;
    }, doc.width * doc.height * 4 * frames.length);
    this.changed();
  }

  // ---------------------------------------------------------------- selection

  setSelection(label: string, sel: Selection | null) {
    const doc = this.doc;
    if (!doc) return;
    doc.setSelection(label, sel);
    this.changed();
  }

  selectAll() {
    const doc = this.doc;
    if (!doc) return;
    this.setSelection('Select all', Selection.fromMask(Selection.rectMask(doc.width, doc.height, { x: 0, y: 0, w: doc.width, h: doc.height })));
  }

  deselect() {
    if (this.doc?.selection) this.setSelection('Deselect', null);
  }

  invertSelection() {
    const doc = this.doc;
    if (!doc) return;
    if (!doc.selection) return this.selectAll();
    this.setSelection('Invert selection', doc.selection.invert(doc.width, doc.height));
  }

  /** Select the opaque pixels of a layer (like Ctrl+click on a layer thumbnail). */
  selectLayerPixels(id: string) {
    const doc = this.doc;
    const layer = doc?.layers.find((l) => l.id === id);
    if (!doc || !layer) return;
    this.setSelection('Select layer pixels', Selection.fromMask(cloneCanvas(layer.canvas)));
  }

  // ---------------------------------------------------------------- pixel commands

  /** Fill the selection (or whole layer) with a colour. */
  fillSelection(color: string) {
    const doc = this.doc;
    const layer = this.editableLayer();
    if (!doc || !layer) return;
    const sel = doc.selection;
    const rect = sel ? sel.bounds : { x: 0, y: 0, w: doc.width, h: doc.height };
    doc.editLayer('Fill', layer, (ctx) => {
      const tmp = createCanvas(doc.width, doc.height);
      const t = ctx2d(tmp);
      t.fillStyle = color;
      t.fillRect(0, 0, doc.width, doc.height);
      if (sel) {
        t.globalCompositeOperation = 'destination-in';
        t.drawImage(sel.mask, 0, 0);
      }
      if (layer.alphaLock) ctx.globalCompositeOperation = 'source-atop';
      ctx.drawImage(tmp, 0, 0);
    }, rect);
    this.changed();
  }

  clearSelection() {
    const doc = this.doc;
    const layer = this.editableLayer();
    if (!doc || !layer) return;
    const sel = doc.selection;
    if (!sel) {
      doc.editLayer('Clear layer', layer, (ctx) => ctx.clearRect(0, 0, doc.width, doc.height));
    } else {
      doc.editLayer('Delete', layer, (ctx) => {
        ctx.globalCompositeOperation = 'destination-out';
        ctx.drawImage(sel.mask, 0, 0);
      }, sel.bounds);
    }
    this.changed();
  }

  /** Pixels of the active layer (or merged image) inside the selection, cropped to its bounds. */
  private selectedPixels(merged: boolean): { canvas: HTMLCanvasElement; x: number; y: number } | null {
    const doc = this.doc;
    if (!doc) return null;
    const src = merged ? flatten(doc) : this.targetLayer()?.canvas;
    if (!src) return null;
    const sel = doc.selection;
    const b: Rect = sel ? sel.bounds : { x: 0, y: 0, w: doc.width, h: doc.height };
    const out = createCanvas(b.w, b.h);
    const ctx = ctx2d(out);
    ctx.drawImage(src, -b.x, -b.y);
    if (sel) {
      ctx.globalCompositeOperation = 'destination-in';
      ctx.drawImage(sel.mask, -b.x, -b.y);
    }
    return { canvas: out, x: b.x, y: b.y };
  }

  async copy(merged = false) {
    const px = this.selectedPixels(merged);
    if (!px) return;
    this.clipboard = px;
    try {
      const blob = await new Promise<Blob | null>((r) => px.canvas.toBlob(r, 'image/png'));
      if (blob && navigator.clipboard && 'write' in navigator.clipboard && typeof ClipboardItem !== 'undefined') {
        await navigator.clipboard.write([new ClipboardItem({ 'image/png': blob })]);
      }
    } catch {
      /* System clipboard may be unavailable; the internal clipboard still works. */
    }
    useApp.getState().showToast('Copied');
  }

  async cut() {
    await this.copy(false);
    this.clearSelection();
  }

  /** Paste the internal clipboard as a new layer at its original position. */
  pasteInternal() {
    const doc = this.doc;
    if (!doc || !this.clipboard) return false;
    const { canvas, x, y } = this.clipboard;
    const fits = x + canvas.width <= doc.width && y + canvas.height <= doc.height;
    const px = fits ? x : Math.round((doc.width - canvas.width) / 2);
    const py = fits ? y : Math.round((doc.height - canvas.height) / 2);
    this.addLayerFromCanvas('Pasted', canvas, px, py);
    return true;
  }

  async pasteImageBlob(blob: Blob) {
    const doc = this.doc;
    const img = await blobToImage(blob);
    if (!doc) {
      const d = this.createDoc('Pasted image', img.naturalWidth, img.naturalHeight, null);
      ctx2d(d.layers[0].canvas).drawImage(img, 0, 0);
      this.changed();
      return;
    }
    const scale = Math.min(1, doc.width / img.naturalWidth, doc.height / img.naturalHeight);
    const w = img.naturalWidth * scale;
    const h = img.naturalHeight * scale;
    const tmp = createCanvas(w, h);
    ctx2d(tmp).drawImage(img, 0, 0, w, h);
    this.addLayerFromCanvas('Pasted image', tmp, Math.round((doc.width - w) / 2), Math.round((doc.height - h) / 2));
  }

  // ---------------------------------------------------------------- image commands

  private replaceAllCanvases(
    label: string,
    w: number,
    h: number,
    draw: (src: HTMLCanvasElement, ctx: CanvasRenderingContext2D, layer: Layer) => void,
    textShift?: (l: Layer) => void,
    pointMap?: (x: number, y: number) => { x: number; y: number },
  ) {
    const doc = this.doc;
    if (!doc) return;
    doc.syncCels();
    const redraw = (src: HTMLCanvasElement, l: Layer, fill?: string) => {
      const c = createCanvas(w, h);
      const ctx = ctx2d(c);
      if (fill) {
        ctx.fillStyle = fill;
        ctx.fillRect(0, 0, w, h);
      }
      ctx.imageSmoothingEnabled = !doc.pixelArt;
      ctx.imageSmoothingQuality = 'high';
      draw(src, ctx, l);
      return c;
    };
    const next = doc.layers.map((l) => {
      const canvas = redraw(l.canvas, l);
      const cels = l.cels?.map((c, i) => (i === doc.frameIndex ? canvas : c ? redraw(c, l) : null));
      let rig = l.rig ? cloneRig(l.rig) : undefined;
      if (rig) {
        rig.source = redraw(rig.source, l);
        rig.groups = rig.groups.map((g) => ({ ...g, mask: redraw(g.mask, l) }));
        if (pointMap)
          rig.bones = rig.bones.map((b) => {
            const head = pointMap(b.x, b.y);
            const tail = pointMap(b.x + Math.cos(b.angle) * b.length, b.y + Math.sin(b.angle) * b.length);
            return { ...b, x: head.x, y: head.y, angle: Math.atan2(tail.y - head.y, tail.x - head.x), length: Math.hypot(tail.x - head.x, tail.y - head.y) };
          });
      }
      // Masks get the same change. New areas (a bigger canvas) start white, so they show.
      const mask = l.mask ? redraw(l.mask, l, '#fff') : undefined;
      return { canvas, cels, rig, mask };
    });
    const count = next.reduce((n, x) => n + 1 + (x.cels?.length ?? 0) + (x.mask ? 1 : 0), 0);
    doc.structural(label, () => {
      doc.width = w;
      doc.height = h;
      doc.layers.forEach((l, i) => {
        l.canvas = next[i].canvas;
        l.cels = next[i].cels;
        l.mask = next[i].mask;
        if (next[i].rig) l.rig = { ...next[i].rig!, version: l.rig!.version + 1 };
        if (l.text) {
          if (textShift) {
            textShift(l);
            renderText(l);
          } else l.text = undefined;
        }
      });
      doc.selection = null;
    }, w * h * 4 * count);
    this.fitToScreen();
    this.changed();
  }

  resizeImage(w: number, h: number) {
    const doc = this.doc;
    if (!doc) return;
    const sx = w / doc.width;
    const sy = h / doc.height;
    this.replaceAllCanvases('Resize image', w, h, (src, ctx) => ctx.drawImage(src, 0, 0, w, h), (l) => {
      const t = l.text!;
      t.x *= sx;
      t.y *= sy;
      t.fontSize *= Math.min(sx, sy);
      t.strokeWidth *= Math.min(sx, sy);
    }, (x, y) => ({ x: x * sx, y: y * sy }));
  }

  resizeCanvas(w: number, h: number, anchorX: number, anchorY: number) {
    const doc = this.doc;
    if (!doc) return;
    const ox = Math.round((w - doc.width) * anchorX);
    const oy = Math.round((h - doc.height) * anchorY);
    this.replaceAllCanvases('Canvas size', w, h, (src, ctx) => ctx.drawImage(src, ox, oy), (l) => {
      l.text!.x += ox;
      l.text!.y += oy;
    }, (x, y) => ({ x: x + ox, y: y + oy }));
  }

  crop(r: Rect) {
    const doc = this.doc;
    if (!doc) return;
    const c = clampRect(r, doc.width, doc.height);
    if (!c) return;
    this.replaceAllCanvases('Crop', c.w, c.h, (src, ctx) => ctx.drawImage(src, -c.x, -c.y), (l) => {
      l.text!.x -= c.x;
      l.text!.y -= c.y;
    }, (x, y) => ({ x: x - c.x, y: y - c.y }));
  }

  cropToSelection() {
    const sel = this.doc?.selection;
    if (sel) this.crop(sel.bounds);
  }

  /** Trim transparent edges of the merged image. */
  trim() {
    const doc = this.doc;
    if (!doc) return;
    const img = getPixels(flatten(doc));
    let x0 = doc.width, y0 = doc.height, x1 = -1, y1 = -1;
    for (let y = 0; y < doc.height; y++)
      for (let x = 0; x < doc.width; x++)
        if (img.data[(y * doc.width + x) * 4 + 3] > 0) {
          if (x < x0) x0 = x;
          if (x > x1) x1 = x;
          if (y < y0) y0 = y;
          if (y > y1) y1 = y;
        }
    if (x1 < 0) return;
    this.crop({ x: x0, y: y0, w: x1 - x0 + 1, h: y1 - y0 + 1 });
  }

  rotateImage(deg: 90 | -90 | 180) {
    const doc = this.doc;
    if (!doc) return;
    const swap = deg !== 180;
    const w = swap ? doc.height : doc.width;
    const h = swap ? doc.width : doc.height;
    const ow = doc.width;
    const oh = doc.height;
    this.replaceAllCanvases(`Rotate ${deg}°`, w, h, (src, ctx) => {
      ctx.translate(w / 2, h / 2);
      ctx.rotate((deg * Math.PI) / 180);
      ctx.drawImage(src, -src.width / 2, -src.height / 2);
    }, undefined, (x, y) => {
      const a = (deg * Math.PI) / 180;
      const dx = x - ow / 2;
      const dy = y - oh / 2;
      return { x: w / 2 + dx * Math.cos(a) - dy * Math.sin(a), y: h / 2 + dx * Math.sin(a) + dy * Math.cos(a) };
    });
  }

  flipImage(horizontal: boolean) {
    const doc = this.doc;
    if (!doc) return;
    this.replaceAllCanvases(horizontal ? 'Flip horizontal' : 'Flip vertical', doc.width, doc.height, (src, ctx) => {
      ctx.translate(horizontal ? doc.width : 0, horizontal ? 0 : doc.height);
      ctx.scale(horizontal ? -1 : 1, horizontal ? 1 : -1);
      ctx.drawImage(src, 0, 0);
    }, undefined, (x, y) => (horizontal ? { x: doc.width - x, y } : { x, y: doc.height - y }));
  }

  flipLayer(horizontal: boolean) {
    const doc = this.doc;
    const layer = this.editableLayer();
    if (!doc || !layer) return;
    const copy = cloneCanvas(layer.canvas);
    doc.editLayer(horizontal ? 'Flip layer horizontal' : 'Flip layer vertical', layer, (ctx) => {
      ctx.clearRect(0, 0, doc.width, doc.height);
      ctx.translate(horizontal ? doc.width : 0, horizontal ? 0 : doc.height);
      ctx.scale(horizontal ? -1 : 1, horizontal ? 1 : -1);
      ctx.drawImage(copy, 0, 0);
    });
    this.changed();
  }

  /** Replace the active layer's pixels with `next`, limited to the selection. */
  applyLayerPixels(label: string, layer: Layer, next: HTMLCanvasElement) {
    const doc = this.doc;
    if (!doc) return;
    const sel = doc.selection;
    doc.editLayer(label, layer, (ctx) => {
      if (!sel) {
        ctx.globalCompositeOperation = 'copy';
        ctx.drawImage(next, 0, 0);
        return;
      }
      const inside = cloneCanvas(next);
      const ic = ctx2d(inside);
      ic.globalCompositeOperation = 'destination-in';
      ic.drawImage(sel.mask, 0, 0);
      ctx.globalCompositeOperation = 'destination-out';
      ctx.drawImage(sel.mask, 0, 0);
      ctx.globalCompositeOperation = 'source-over';
      ctx.drawImage(inside, 0, 0);
    }, sel?.bounds);
    this.changed();
  }
}

export const editor = new Editor();
(window as unknown as { editor: Editor }).editor = editor;
