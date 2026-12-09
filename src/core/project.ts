import { canvasToBlob, createCanvas, ctx2d, loadImage } from './canvas';
import { ArtDocument } from './document';
import { renderText } from './text';
import type { AnimTag, BlendMode, Bone, BoneKey, Frame, GridSettings, TextData } from './types';

/** A rigged layer as saved: the rest-pose art, bones, pixel groups and per-frame keys. */
interface SavedRig {
  source: string;
  bones: Bone[];
  groups: { id: string; boneId: string; mask: string }[];
  keys: Record<string, Record<string, BoneKey>>;
  mode: 'setup' | 'animate';
  tween: boolean;
  ease: boolean;
  smooth: boolean;
}

/** Saved project format: plain JSON with each layer as a PNG data URL. */
export interface ProjectFile {
  app: 'digital-art';
  /** 1: single image. 2: adds frames, tags, cels and bones. Both load. */
  version: 1 | 2;
  name: string;
  width: number;
  height: number;
  activeIndex: number;
  grid: GridSettings;
  frames?: Frame[];
  frameIndex?: number;
  tags?: AnimTag[];
  pixelArt?: boolean;
  layers: {
    name: string;
    visible: boolean;
    opacity: number;
    blend: BlendMode;
    locked: boolean;
    alphaLock: boolean;
    clip: boolean;
    text?: TextData;
    png: string;
    /** Layer mask as a greyscale PNG data URL. */
    mask?: string;
    maskEnabled?: boolean;
    /** One PNG per frame (null for an empty cel). Only when there is more than one frame. */
    cels?: (string | null)[];
    rig?: SavedRig;
  }[];
}

function blobToDataUrl(blob: Blob): Promise<string> {
  return new Promise((resolve, reject) => {
    const r = new FileReader();
    r.onload = () => resolve(String(r.result));
    r.onerror = () => reject(r.error);
    r.readAsDataURL(blob);
  });
}

const toUrl = async (c: HTMLCanvasElement) => blobToDataUrl(await canvasToBlob(c, 'image/png'));

export async function serializeDoc(doc: ArtDocument): Promise<ProjectFile> {
  doc.syncCels();
  const layers = [];
  for (const l of doc.layers) {
    const png = await toUrl(l.canvas);
    const mask = l.mask ? await toUrl(l.mask) : undefined;
    let cels: (string | null)[] | undefined;
    if (l.cels && doc.frames.length > 1) {
      cels = [];
      for (const c of l.cels) cels.push(c ? await toUrl(c) : null);
    }
    let rig: SavedRig | undefined;
    if (l.rig) {
      const r = l.rig;
      const groups = [];
      for (const g of r.groups) groups.push({ id: g.id, boneId: g.boneId, mask: await toUrl(g.mask) });
      rig = { source: await toUrl(r.source), bones: r.bones.map((b) => ({ ...b })), groups, keys: JSON.parse(JSON.stringify(r.keys)), mode: r.mode, tween: r.tween, ease: r.ease, smooth: r.smooth };
    }
    layers.push({
      name: l.name,
      visible: l.visible,
      opacity: l.opacity,
      blend: l.blend,
      locked: l.locked,
      alphaLock: l.alphaLock,
      clip: l.clip,
      text: l.text ? { ...l.text } : undefined,
      png,
      mask,
      maskEnabled: l.mask ? l.maskEnabled !== false : undefined,
      cels,
      rig,
    });
  }
  const animated = doc.frames.length > 1 || doc.layers.some((l) => l.rig);
  return {
    app: 'digital-art',
    version: animated ? 2 : 1,
    ...(animated ? { frames: doc.frames.map((f) => ({ ...f })), frameIndex: doc.frameIndex, tags: doc.tags.map((t) => ({ ...t })) } : {}),
    pixelArt: doc.pixelArt,
    name: doc.name,
    width: doc.width,
    height: doc.height,
    activeIndex: Math.max(0, doc.layerIndex(doc.activeId)),
    grid: { ...doc.grid },
    layers,
  };
}

export async function deserializeDoc(p: ProjectFile): Promise<ArtDocument> {
  if (p.app !== 'digital-art' || !Array.isArray(p.layers)) throw new Error('This is not a Digital Art project file.');
  const doc = new ArtDocument(p.name || 'Untitled', p.width, p.height);
  doc.grid = { ...doc.grid, ...(p.grid ?? {}) };
  doc.pixelArt = p.pixelArt ?? (p.width <= 256 && p.height <= 256);
  const frames = Array.isArray(p.frames) && p.frames.length ? p.frames.map((f) => ({ id: String(f.id), duration: Math.max(10, Number(f.duration) || 100) })) : null;
  if (frames) {
    doc.frames = frames;
    doc.tags = Array.isArray(p.tags) ? p.tags.map((t) => ({ ...t })) : [];
  }
  const load = async (url: string) => {
    const c = createCanvas(doc.width, doc.height);
    ctx2d(c).drawImage(await loadImage(url), 0, 0);
    return c;
  };
  for (const s of p.layers) {
    const layer = doc.newLayer(s.name, {
      visible: s.visible,
      opacity: s.opacity,
      blend: s.blend,
      locked: s.locked,
      alphaLock: s.alphaLock,
      clip: s.clip,
      text: s.text,
    });
    if (s.text) renderText(layer);
    else ctx2d(layer.canvas).drawImage(await loadImage(s.png), 0, 0);
    if (s.mask) {
      layer.mask = createCanvas(doc.width, doc.height);
      ctx2d(layer.mask).drawImage(await loadImage(s.mask), 0, 0);
      layer.maskEnabled = s.maskEnabled !== false;
    }
    if (s.rig) {
      const r = s.rig;
      const groups = [];
      for (const g of r.groups ?? []) groups.push({ id: g.id, boneId: g.boneId, mask: await load(g.mask) });
      const source = await load(r.source);
      layer.rig = { source, bones: r.bones ?? [], groups, keys: r.keys ?? {}, mode: r.mode === 'animate' ? 'animate' : 'setup', tween: r.tween !== false, ease: r.ease !== false, smooth: r.smooth !== false, version: 1 };
      ctx2d(layer.canvas).clearRect(0, 0, doc.width, doc.height);
      ctx2d(layer.canvas).drawImage(source, 0, 0);
    } else if (frames && frames.length > 1 && Array.isArray(s.cels)) {
      const cels: (HTMLCanvasElement | null)[] = [];
      for (let i = 0; i < frames.length; i++) {
        const u = s.cels[i];
        cels.push(u ? await load(u) : null);
      }
      if (!cels[0]) cels[0] = createCanvas(doc.width, doc.height);
      layer.canvas = cels[0]!;
      layer.cels = cels;
    }
    doc.layers.push(layer);
  }
  doc.activeId = doc.layers[Math.min(p.activeIndex, doc.layers.length - 1)]?.id ?? '';
  if (frames && p.frameIndex) doc.showFrame(p.frameIndex);
  return doc;
}

// ---------------------------------------------------------------- autosave (IndexedDB)

const DB = 'digital-art';
const STORE = 'autosave';

function openDb(): Promise<IDBDatabase> {
  return new Promise((resolve, reject) => {
    const req = indexedDB.open(DB, 1);
    req.onupgradeneeded = () => req.result.createObjectStore(STORE);
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error);
  });
}

async function tx<T>(mode: IDBTransactionMode, fn: (s: IDBObjectStore) => IDBRequest<T>): Promise<T> {
  const db = await openDb();
  return new Promise((resolve, reject) => {
    const t = db.transaction(STORE, mode);
    const req = fn(t.objectStore(STORE));
    t.oncomplete = () => {
      db.close();
      resolve(req.result);
    };
    t.onerror = () => {
      db.close();
      reject(t.error);
    };
  });
}

export interface AutosaveEntry {
  savedAt: number;
  docs: ProjectFile[];
}

export function writeAutosave(entry: AutosaveEntry) {
  return tx('readwrite', (s) => s.put(entry, 'session'));
}

export function readAutosave(): Promise<AutosaveEntry | undefined> {
  return tx('readonly', (s) => s.get('session') as IDBRequest<AutosaveEntry | undefined>);
}

export function clearAutosave() {
  return tx('readwrite', (s) => s.delete('session'));
}
