import { canvasToBlob, createCanvas, ctx2d, loadImage } from './canvas';
import { ArtDocument } from './document';
import { renderText } from './text';
import type { BlendMode, GridSettings, TextData } from './types';

/** Saved project format: plain JSON with each layer as a PNG data URL. */
export interface ProjectFile {
  app: 'digital-art';
  version: 1;
  name: string;
  width: number;
  height: number;
  activeIndex: number;
  grid: GridSettings;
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

export async function serializeDoc(doc: ArtDocument): Promise<ProjectFile> {
  const layers = [];
  for (const l of doc.layers) {
    const png = await blobToDataUrl(await canvasToBlob(l.canvas, 'image/png'));
    const mask = l.mask ? await blobToDataUrl(await canvasToBlob(l.mask, 'image/png')) : undefined;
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
    });
  }
  return {
    app: 'digital-art',
    version: 1,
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
    doc.layers.push(layer);
  }
  doc.activeId = doc.layers[Math.min(p.activeIndex, doc.layers.length - 1)]?.id ?? '';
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
