import { canvasToBlob, createCanvas, ctx2d, getPixels, putPixels } from '../core/canvas';
import { flatten } from '../core/compositor';
import { editor } from '../core/editor';
import { drawGridLayer } from '../core/grid';
import { deserializeDoc, serializeDoc, type ProjectFile } from '../core/project';
import { useApp, type ToolId } from '../core/store';
import { FILTERS, filterById } from '../filters/registry';
import { cropTool, TOOL_GROUPS, TOOLS, transformTool } from '../tools';
import { activeRig, addFrame, addOutline, addTag, bakeRig, createRig, deleteFrame, gotoFrame, moveFrame, nextFrame, prevFrame, setRigMode } from '../pixel/anim';
import { togglePlay } from '../pixel/playback';

export function download(blob: Blob, filename: string) {
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = filename;
  document.body.appendChild(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 2000);
}

const safeName = (s: string) => s.replace(/[^\w\- ]+/g, '').trim() || 'artwork';

export async function exportImage(type: 'image/png' | 'image/jpeg' | 'image/webp', scale = 1, quality = 0.92, background?: string) {
  const doc = editor.doc;
  if (!doc) return;
  let img = flatten(doc, type === 'image/jpeg' ? background ?? '#ffffff' : background);
  if (scale !== 1) {
    const out = createCanvas(Math.max(1, Math.round(doc.width * scale)), Math.max(1, Math.round(doc.height * scale)));
    const c = ctx2d(out);
    c.imageSmoothingQuality = 'high';
    c.drawImage(img, 0, 0, out.width, out.height);
    img = out;
  }
  const ext = type === 'image/png' ? 'png' : type === 'image/jpeg' ? 'jpg' : 'webp';
  download(await canvasToBlob(img, type, quality), `${safeName(doc.name)}.${ext}`);
}

export async function saveProject() {
  const doc = editor.doc;
  if (!doc) return;
  const data = await serializeDoc(doc);
  download(new Blob([JSON.stringify(data)], { type: 'application/json' }), `${safeName(doc.name)}.dart.json`);
  doc.savedIndex = doc.history.index;
  doc.dirty = false;
  editor.changed();
  useApp.getState().showToast('Project saved');
}

export async function openFiles(files: FileList | File[]) {
  for (const f of Array.from(files)) {
    try {
      if (f.name.endsWith('.json')) {
        const p = JSON.parse(await f.text()) as ProjectFile;
        editor.addDoc(await deserializeDoc(p));
      } else if (f.type.startsWith('image/')) {
        await editor.openImageFile(f, f.name);
      }
    } catch (err) {
      useApp.getState().showToast(`Couldn't open ${f.name}: ${(err as Error).message}`);
    }
  }
}

export function pickFiles(accept: string, multiple = true): Promise<File[]> {
  return new Promise((resolve) => {
    const input = document.createElement('input');
    input.type = 'file';
    input.accept = accept;
    input.multiple = multiple;
    input.onchange = () => resolve(Array.from(input.files ?? []));
    input.click();
  });
}

export async function placeImage() {
  const [f] = await pickFiles('image/*', false);
  if (f) await editor.pasteImageBlob(f);
}

/** Run a filter immediately (no dialog) on the active layer. */
export function runInstantFilter(id: string) {
  const def = filterById(id);
  const doc = editor.doc;
  const layer = editor.editableLayer();
  if (!def || !doc || !layer) return;
  const st = useApp.getState();
  const next = createCanvas(doc.width, doc.height);
  const img = getPixels(layer.canvas);
  def.apply(img, {}, { primary: st.primary, secondary: st.secondary });
  putPixels(next, img);
  editor.applyLayerPixels(def.label, layer, next);
}

export function openFilter(id: string) {
  const def = filterById(id);
  if (!def) return;
  if (def.instant) runInstantFilter(id);
  else useApp.getState().openDialog('filter', id);
}

export function bakeGrid() {
  const doc = editor.doc;
  if (!doc) return;
  if (doc.grid.type === 'none') {
    useApp.getState().showToast('Turn on a grid first (View > Map grid)');
    return;
  }
  const c = createCanvas(doc.width, doc.height);
  drawGridLayer(ctx2d(c), doc.grid, doc.width, doc.height);
  const active = doc.activeId;
  doc.activeId = doc.layers[doc.layers.length - 1].id;
  editor.addLayerFromCanvas('Grid', c);
  if (!doc.layers.find((l) => l.id === active)) doc.activeId = active;
}

export function setTool(id: ToolId) {
  const st = useApp.getState();
  if (st.tool === id) return;
  TOOLS[st.tool].deactivate?.();
  st.setTool(id);
  TOOLS[id].activate?.();
}

export function startTransform() {
  if (transformTool.begin()) setTool('transform');
}

export function selectAllOrNothing(all: boolean) {
  if (all) editor.selectAll();
  else editor.deselect();
}

export function featherSelection(px: number) {
  const doc = editor.doc;
  if (!doc?.selection) return;
  editor.setSelection('Feather selection', doc.selection.feather(px));
}

export function growSelection(px: number) {
  const doc = editor.doc;
  if (!doc?.selection) return;
  editor.setSelection(px >= 0 ? 'Grow selection' : 'Shrink selection', doc.selection.grow(px));
}

// ---------------------------------------------------------------- menus

export interface MenuItem {
  label: string;
  run?: () => void;
  key?: string;
  disabled?: () => boolean;
  checked?: () => boolean;
  sub?: MenuItem[];
  sep?: boolean;
}

const sep: MenuItem = { label: '', sep: true };
const noDoc = () => !editor.doc;
const noSel = () => !editor.doc?.selection;
const hasMask = () => !!editor.doc?.active?.mask;
const dlg = (kind: string, payload?: unknown) => () => useApp.getState().openDialog(kind, payload);

export function buildMenus(): { label: string; items: MenuItem[] }[] {
  const filtersByGroup = new Map<string, MenuItem[]>();
  for (const f of FILTERS.filter((f) => f.menu === 'filter')) {
    const g = f.group ?? 'Other';
    if (!filtersByGroup.has(g)) filtersByGroup.set(g, []);
    filtersByGroup.get(g)!.push({ label: f.label + (f.instant ? '' : '…'), run: () => openFilter(f.id), disabled: noDoc });
  }
  return [
    {
      label: 'File',
      items: [
        { label: 'New…', key: 'Ctrl+N', run: dlg('new') },
        { label: 'New battle map…', run: dlg('battlemap') },
        { label: 'Open…', key: 'Ctrl+O', run: async () => openFiles(await pickFiles('image/*,.json')) },
        { label: 'Place image as layer…', key: 'Ctrl+Shift+P', run: placeImage, disabled: noDoc },
        sep,
        { label: 'Save project', key: 'Ctrl+S', run: saveProject, disabled: noDoc },
        { label: 'Export image…', key: 'Ctrl+Shift+E', run: dlg('export'), disabled: noDoc },
        { label: 'Quick export PNG', key: 'Ctrl+Alt+E', run: () => exportImage('image/png'), disabled: noDoc },
        { label: 'Export animation (GIF, sprite sheet)…', key: 'Ctrl+Shift+Alt+S', run: dlg('export-anim'), disabled: noDoc },
        { label: 'Make token from image…', run: dlg('token') },
        sep,
        { label: 'Close', key: 'Ctrl+W', run: () => editor.doc && editor.closeDoc(editor.doc.id), disabled: noDoc },
      ],
    },
    {
      label: 'Edit',
      items: [
        { label: 'Undo', key: 'Ctrl+Z', run: () => editor.undo(), disabled: () => !editor.doc?.history.canUndo },
        { label: 'Redo', key: 'Ctrl+Shift+Z', run: () => editor.redo(), disabled: () => !editor.doc?.history.canRedo },
        sep,
        { label: 'Cut', key: 'Ctrl+X', run: () => editor.cut(), disabled: noDoc },
        { label: 'Copy', key: 'Ctrl+C', run: () => editor.copy(false), disabled: noDoc },
        { label: 'Copy merged', key: 'Ctrl+Shift+C', run: () => editor.copy(true), disabled: noDoc },
        { label: 'Paste', key: 'Ctrl+V', run: () => pasteFromClipboard(), disabled: noDoc },
        sep,
        { label: 'Fill with primary colour', key: 'Alt+Backspace', run: () => editor.fillSelection(useApp.getState().primary), disabled: noDoc },
        { label: 'Fill with secondary colour', key: 'Ctrl+Backspace', run: () => editor.fillSelection(useApp.getState().secondary), disabled: noDoc },
        { label: 'Clear', key: 'Delete', run: () => editor.clearSelection(), disabled: noDoc },
        sep,
        { label: 'Free transform', key: 'Ctrl+T', run: startTransform, disabled: noDoc },
        { label: 'Flip layer horizontal', run: () => editor.flipLayer(true), disabled: noDoc },
        { label: 'Flip layer vertical', run: () => editor.flipLayer(false), disabled: noDoc },
        sep,
        { label: 'Keyboard shortcuts', key: '?', run: dlg('shortcuts') },
      ],
    },
    {
      label: 'Image',
      items: [
        {
          label: 'Adjustments',
          sub: FILTERS.filter((f) => f.menu === 'adjust').map((f) => ({
            label: f.label + (f.instant ? '' : '…'),
            run: () => openFilter(f.id),
            disabled: noDoc,
            key: f.id === 'invert' ? 'Ctrl+I' : f.id === 'levels' ? 'Ctrl+L' : f.id === 'curves' ? 'Ctrl+M' : f.id === 'hue-saturation' ? 'Ctrl+U' : f.id === 'desaturate' ? 'Ctrl+Shift+U' : undefined,
          })),
        },
        sep,
        { label: 'Image size…', key: 'Ctrl+Alt+I', run: dlg('resize'), disabled: noDoc },
        { label: 'Canvas size…', key: 'Ctrl+Alt+C', run: dlg('canvas-size'), disabled: noDoc },
        { label: 'Crop to selection', run: () => editor.cropToSelection(), disabled: noSel },
        { label: 'Trim transparent edges', run: () => editor.trim(), disabled: noDoc },
        sep,
        { label: 'Rotate 90° clockwise', run: () => editor.rotateImage(90), disabled: noDoc },
        { label: 'Rotate 90° counter-clockwise', run: () => editor.rotateImage(-90), disabled: noDoc },
        { label: 'Rotate 180°', run: () => editor.rotateImage(180), disabled: noDoc },
        { label: 'Flip horizontal', run: () => editor.flipImage(true), disabled: noDoc },
        { label: 'Flip vertical', run: () => editor.flipImage(false), disabled: noDoc },
        sep,
        { label: 'Flatten image', run: () => editor.flattenImage(), disabled: noDoc },
      ],
    },
    {
      label: 'Layer',
      items: [
        { label: 'New layer', key: 'Ctrl+Shift+N', run: () => editor.addLayer(), disabled: noDoc },
        { label: 'Duplicate layer', key: 'Ctrl+J', run: () => editor.duplicateLayer(), disabled: noDoc },
        { label: 'Delete layer', run: () => editor.deleteLayer(), disabled: noDoc },
        sep,
        { label: 'Merge down', key: 'Ctrl+E', run: () => editor.mergeDown(), disabled: noDoc },
        { label: 'Merge visible', key: 'Ctrl+Shift+Alt+E', run: () => editor.mergeVisible(), disabled: noDoc },
        sep,
        {
          label: 'Clip to layer below',
          key: 'Ctrl+Alt+G',
          run: () => {
            const l = editor.doc?.active;
            if (l) editor.setLayerProps(l.id, { clip: !l.clip }, l.clip ? 'Release clipping' : 'Clip to layer below');
          },
          disabled: noDoc,
        },
        {
          label: 'Lock transparent pixels',
          key: '/',
          run: () => {
            const l = editor.doc?.active;
            if (l) editor.setLayerProps(l.id, { alphaLock: !l.alphaLock }, 'Lock transparency');
          },
          disabled: noDoc,
        },
        sep,
        { label: 'Add pixel outline (primary colour)', run: () => addOutline(false), disabled: noDoc },
        { label: 'Add pixel outline with corners', run: () => addOutline(true), disabled: noDoc },
        sep,
        { label: 'Layer from selection outline (select pixels)', run: () => editor.doc && editor.selectLayerPixels(editor.doc.activeId), disabled: noDoc },
        sep,
        {
          label: 'Layer mask',
          sub: [
            { label: 'Add mask (show all)', run: () => editor.addMask('reveal'), disabled: () => noDoc() || hasMask() },
            { label: 'Add mask (hide all)', run: () => editor.addMask('hide'), disabled: () => noDoc() || hasMask() },
            { label: 'Add mask from selection', run: () => editor.addMask('selection'), disabled: () => noSel() || hasMask() },
            sep,
            {
              label: 'Paint on mask',
              key: 'Ctrl+\\',
              checked: () => !!editor.doc?.active?.editMask,
              run: () => {
                const l = editor.doc?.active;
                if (l?.mask) editor.setEditMask(l.id, !l.editMask);
              },
              disabled: () => !hasMask(),
            },
            { label: 'Show mask', key: '\\', checked: () => !!editor.doc?.maskViewId, run: () => editor.toggleMaskView(), disabled: () => !hasMask() },
            { label: 'Disable mask', checked: () => editor.doc?.active?.maskEnabled === false, run: () => editor.toggleMaskEnabled(), disabled: () => !hasMask() },
            { label: 'Invert mask', run: () => editor.invertMask(), disabled: () => !hasMask() },
            { label: 'Select from mask', run: () => editor.maskToSelection(), disabled: () => !hasMask() },
            sep,
            { label: 'Apply mask', run: () => editor.applyMask(), disabled: () => !hasMask() },
            { label: 'Delete mask', run: () => editor.deleteMask(), disabled: () => !hasMask() },
          ],
        },
      ],
    },
    {
      label: 'Animation',
      items: [
        { label: 'Play / stop', key: 'Enter', run: togglePlay, disabled: noDoc },
        { label: 'Previous frame', key: ',', run: prevFrame, disabled: noDoc },
        { label: 'Next frame', key: '.', run: nextFrame, disabled: noDoc },
        { label: 'First frame', key: 'Home', run: () => gotoFrame(0), disabled: noDoc },
        { label: 'Last frame', key: 'End', run: () => editor.doc && gotoFrame(editor.doc.frames.length - 1), disabled: noDoc },
        sep,
        { label: 'New frame (copy of this one)', key: 'Alt+N', run: () => addFrame(true), disabled: noDoc },
        { label: 'New empty frame', key: 'Alt+B', run: () => addFrame(false), disabled: noDoc },
        { label: 'Delete frame', run: deleteFrame, disabled: () => (editor.doc?.frames.length ?? 1) <= 1 },
        { label: 'Move frame left', run: () => moveFrame(-1), disabled: noDoc },
        { label: 'Move frame right', run: () => moveFrame(1), disabled: noDoc },
        sep,
        {
          label: 'New tag for this frame…',
          run: () => {
            const d = editor.doc;
            if (!d) return;
            const name = prompt('Tag name (for example: walk, idle, attack)', `Tag ${d.tags.length + 1}`);
            if (name !== null) addTag(name, d.frameIndex, d.frameIndex);
          },
          disabled: noDoc,
        },
        {
          label: 'Onion skin',
          key: 'Shift+O',
          checked: () => useApp.getState().opts.onion.on,
          run: () => {
            const st = useApp.getState();
            st.setOpt('onion', { on: !st.opts.onion.on });
            editor.invalidate(false);
          },
          disabled: noDoc,
        },
        { label: 'Show timeline', checked: () => useApp.getState().showTimeline, run: () => useApp.setState({ showTimeline: !useApp.getState().showTimeline }) },
        sep,
        {
          label: 'Bones',
          sub: [
            { label: 'Add bones to this layer', run: () => createRig() && setTool('bone'), disabled: () => noDoc() || !!activeRig() },
            { label: 'Setup mode', checked: () => activeRig()?.rig.mode === 'setup', run: () => setRigMode('setup'), disabled: () => !activeRig() },
            { label: 'Animate mode', checked: () => activeRig()?.rig.mode === 'animate', run: () => setRigMode('animate'), disabled: () => !activeRig() },
            { label: 'Bake bones into frames', run: bakeRig, disabled: () => !activeRig() },
          ],
        },
        { label: 'Export animation (GIF, sprite sheet)…', run: dlg('export-anim'), disabled: noDoc },
      ],
    },
    {
      label: 'Select',
      items: [
        { label: 'All', key: 'Ctrl+A', run: () => editor.selectAll(), disabled: noDoc },
        { label: 'Deselect', key: 'Ctrl+D', run: () => editor.deselect(), disabled: noSel },
        { label: 'Invert', key: 'Ctrl+Shift+I', run: () => editor.invertSelection(), disabled: noSel },
        { label: 'Select layer pixels', run: () => editor.doc && editor.selectLayerPixels(editor.doc.activeId), disabled: noDoc },
        sep,
        { label: 'Feather…', key: 'Shift+F6', run: dlg('select-modify', 'feather'), disabled: noSel },
        { label: 'Grow…', run: dlg('select-modify', 'grow'), disabled: noSel },
        { label: 'Shrink…', run: dlg('select-modify', 'shrink'), disabled: noSel },
      ],
    },
    {
      label: 'Filter',
      items: [
        ...[...filtersByGroup.entries()].map(([g, items]) => ({ label: g, sub: items })),
        sep,
        {
          label: 'Render',
          sub: FILTERS.filter((f) => f.menu === 'render').map((f) => ({ label: f.label + '…', run: () => openFilter(f.id), disabled: noDoc })),
        },
      ],
    },
    {
      label: 'Map',
      items: [
        { label: 'New battle map…', run: dlg('battlemap') },
        { label: 'Grid settings…', key: 'Ctrl+Shift+G', run: dlg('grid'), disabled: noDoc },
        { label: 'Bake grid into a layer', run: bakeGrid, disabled: noDoc },
        sep,
        { label: 'Make token from image…', run: dlg('token') },
        { label: 'Make token from this canvas', run: dlg('token', 'canvas'), disabled: noDoc },
        sep,
        { label: 'Render parchment…', run: () => openFilter('parchment'), disabled: noDoc },
        { label: 'Render fog…', run: () => openFilter('clouds'), disabled: noDoc },
      ],
    },
    {
      label: 'View',
      items: [
        { label: 'Zoom in', key: 'Ctrl+=', run: () => editor.doc && editor.setZoom(editor.doc.view.zoom * 1.25, undefined, false), disabled: noDoc },
        { label: 'Zoom out', key: 'Ctrl+-', run: () => editor.doc && editor.setZoom(editor.doc.view.zoom / 1.25, undefined, false), disabled: noDoc },
        { label: 'Fit on screen', key: 'Ctrl+0', run: () => editor.fitToScreen(), disabled: noDoc },
        { label: 'Actual pixels', key: 'Ctrl+1', run: () => editor.setZoom(1, undefined, true), disabled: noDoc },
        sep,
        {
          label: 'Show map grid',
          key: "Ctrl+'",
          checked: () => !!editor.doc && editor.doc.grid.type !== 'none',
          run: () => {
            const d = editor.doc;
            if (!d) return;
            d.grid = { ...d.grid, type: d.grid.type === 'none' ? 'square' : 'none' };
            editor.changed();
          },
          disabled: noDoc,
        },
        {
          label: 'Pixel grid (when zoomed in)',
          checked: () => useApp.getState().showPixelGrid,
          run: () => {
            useApp.setState({ showPixelGrid: !useApp.getState().showPixelGrid });
            editor.invalidate(false);
          },
        },
        { label: 'Timeline', checked: () => useApp.getState().showTimeline, run: () => useApp.setState({ showTimeline: !useApp.getState().showTimeline }) },
        {
          label: 'Snap to grid',
          checked: () => !!editor.doc?.grid.snap,
          run: () => {
            const d = editor.doc;
            if (!d) return;
            d.grid = { ...d.grid, snap: !d.grid.snap };
            editor.changed();
          },
          disabled: noDoc,
        },
      ],
    },
  ];
}

export async function pasteFromClipboard() {
  try {
    if (navigator.clipboard && 'read' in navigator.clipboard) {
      const items = await navigator.clipboard.read();
      for (const item of items) {
        const type = item.types.find((t) => t.startsWith('image/'));
        if (type) {
          await editor.pasteImageBlob(await item.getType(type));
          return;
        }
      }
    }
  } catch {
    /* permission denied: fall back to the internal clipboard */
  }
  editor.pasteInternal();
}

// ---------------------------------------------------------------- keyboard

function comboOf(e: KeyboardEvent) {
  const parts: string[] = [];
  if (e.ctrlKey || e.metaKey) parts.push('Ctrl');
  if (e.shiftKey) parts.push('Shift');
  if (e.altKey) parts.push('Alt');
  let k = e.key;
  if (k === ' ') k = 'Space';
  if (k.length === 1) k = k.toUpperCase();
  if (k === '+') k = '=';
  if (e.code === 'Minus') k = '-';
  if (e.code === 'Equal') k = '=';
  if (e.code === 'Quote') k = "'";
  if (e.code === 'Slash' && !e.shiftKey) k = '/';
  if (/^Digit\d$/.test(e.code)) k = e.code.slice(5);
  if (/^Key[A-Z]$/.test(e.code)) k = e.code.slice(3);
  if (!['Control', 'Shift', 'Alt', 'Meta'].includes(e.key)) parts.push(k);
  return parts.join('+');
}

function normaliseKey(k: string) {
  // menu labels write e.g. "Ctrl+Shift+Z": keep the order Ctrl, Shift, Alt.
  const parts = k.split('+');
  const mods = ['Ctrl', 'Shift', 'Alt'].filter((m) => parts.includes(m));
  const rest = parts.filter((p) => !['Ctrl', 'Shift', 'Alt'].includes(p));
  return [...mods, ...rest.map((r) => (r.length === 1 ? r.toUpperCase() : r))].join('+');
}

let shortcutMap: Map<string, () => void> | null = null;
function shortcuts() {
  if (shortcutMap) return shortcutMap;
  const m = new Map<string, () => void>();
  const walk = (items: MenuItem[]) => {
    for (const it of items) {
      if (it.sub) walk(it.sub);
      if (it.key && it.run) m.set(normaliseKey(it.key), () => !it.disabled?.() && it.run!());
    }
  };
  for (const menu of buildMenus()) walk(menu.items);
  m.set('Ctrl+Y', () => editor.redo());
  m.set('Ctrl+Shift+?', () => useApp.getState().openDialog('shortcuts'));
  m.set('Shift+?', () => useApp.getState().openDialog('shortcuts'));
  m.set('Backspace', () => editor.clearSelection());
  shortcutMap = m;
  return m;
}

const lastInGroup = new Map<number, ToolId>();

export function handleGlobalKey(e: KeyboardEvent) {
  const t = e.target as HTMLElement | null;
  if (t && (t.tagName === 'INPUT' || t.tagName === 'TEXTAREA' || t.tagName === 'SELECT' || t.isContentEditable)) return;
  const st = useApp.getState();
  if (st.dialog) return;
  // Enter and Space on a focused button press that button; don't also run a shortcut.
  if (t?.tagName === 'BUTTON' && (e.key === 'Enter' || e.key === ' ')) return;

  // Active tool gets first go (Enter / Escape / arrows / Backspace).
  const tool = TOOLS[st.tool];
  if (tool.key?.(e)) {
    e.preventDefault();
    return;
  }
  if (e.key === 'Escape') {
    if (editor.cancelHook) editor.cancelLive();
    else if (editor.doc?.selection) editor.deselect();
    return;
  }

  const combo = comboOf(e);
  const fn = shortcuts().get(combo);
  if (fn) {
    e.preventDefault();
    fn();
    return;
  }
  if (e.ctrlKey || e.metaKey || e.altKey) return;

  // Brush size
  if (e.key === '[' || e.key === ']') {
    const key = (['brush', 'eraser', 'pencil'] as const).find((k) => k === st.tool) ?? (st.tool === 'smudge' ? 'smudge' : st.tool === 'clone' ? 'clone' : null);
    if (key) {
      const cur = (st.opts[key] as { size: number }).size;
      const next = key === 'pencil' ? Math.max(1, Math.min(64, cur + (e.key === ']' ? 1 : -1))) : e.key === ']' ? Math.min(1000, Math.round(cur * 1.15 + 1)) : Math.max(1, Math.round(cur / 1.15 - 1));
      st.setOpt(key, { size: next } as never);
      editor.invalidate(false);
    }
    return;
  }
  if (e.key === 'x' || e.key === 'X') {
    st.swapColors();
    return;
  }
  if (e.key === 'd' || e.key === 'D') {
    st.setPrimary('#000000');
    st.setSecondary('#ffffff');
    return;
  }
  // Number keys set brush opacity like Photoshop (1 = 10%, 0 = 100%).
  if (/^[0-9]$/.test(e.key) && (st.tool === 'brush' || st.tool === 'eraser')) {
    const v = e.key === '0' ? 1 : Number(e.key) / 10;
    st.setOpt(st.tool, { opacity: v });
    return;
  }

  // Tool shortcuts: pressing the same key again cycles within the group.
  const letter = e.key.toUpperCase();
  const gi = TOOL_GROUPS.findIndex((g) => g[0].key === letter);
  if (gi >= 0) {
    const group = TOOL_GROUPS[gi];
    const inGroup = group.findIndex((m) => m.id === st.tool);
    const next = inGroup >= 0 ? group[(inGroup + 1) % group.length].id : lastInGroup.get(gi) ?? group[0].id;
    lastInGroup.set(gi, next);
    setTool(next);
  }
}

export { cropTool };
