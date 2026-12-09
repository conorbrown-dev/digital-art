import { create } from 'zustand';
import { DEFAULT_BRUSH, type BrushSettings, type SymmetryMode } from './brushes';
import type { SelectMode } from './selection';
import type { DitherPattern } from '../pixel/pixel';

export type ToolId =
  | 'brush'
  | 'pencil'
  | 'eraser'
  | 'smudge'
  | 'clone'
  | 'fill'
  | 'gradient'
  | 'eyedropper'
  | 'move'
  | 'marquee'
  | 'ellipse-select'
  | 'lasso'
  | 'poly-lasso'
  | 'wand'
  | 'crop'
  | 'text'
  | 'shape'
  | 'transform'
  | 'hand'
  | 'zoom'
  | 'bone';

export type ShapeKind = 'rect' | 'rounded' | 'ellipse' | 'line' | 'arrow' | 'polygon' | 'star' | 'compass' | 'mountain';

export interface ToolOptions {
  brush: BrushSettings;
  eraser: BrushSettings;
  pencil: {
    size: number;
    opacity: number;
    /** Drop L-shaped corner pixels so freehand lines stay one pixel thin. */
    pixelPerfect: boolean;
    round: boolean;
    pattern: DitherPattern;
    /** 'shade' moves each pixel one step lighter or darker along the palette instead of painting. */
    ink: 'normal' | 'shade-light' | 'shade-dark';
  };
  smudge: { size: number; strength: number; hardness: number; pressure: boolean };
  clone: { size: number; hardness: number; opacity: number; flow: number; aligned: boolean; sampleMerged: boolean };
  fill: { tolerance: number; contiguous: boolean; sampleMerged: boolean; grow: number; opacity: number };
  gradient: { type: 'linear' | 'radial' | 'reflected'; transparent: boolean; reverse: boolean; opacity: number };
  select: { mode: SelectMode; feather: number };
  wand: { tolerance: number; contiguous: boolean; sampleMerged: boolean };
  shape: {
    kind: ShapeKind;
    fill: boolean;
    stroke: boolean;
    strokeWidth: number;
    sides: number;
    radius: number;
    newLayer: boolean;
  };
  eyedropper: { sampleMerged: boolean };
  symmetry: { mode: SymmetryMode; count: number };
  onion: { on: boolean; before: number; after: number; opacity: number; tint: boolean; layerOnly: boolean };
}

export interface DialogState {
  kind: string;
  payload?: unknown;
}

interface AppState {
  /** Bumped whenever the document model changes so panels re-render. */
  version: number;
  activeDocId: string | null;
  docOrder: string[];
  tool: ToolId;
  primary: string;
  secondary: string;
  opts: ToolOptions;
  dialog: DialogState | null;
  swatches: string[];
  recent: string[];
  toast: string | null;
  showRulers: boolean;
  showTimeline: boolean;
  showPixelGrid: boolean;
  playing: boolean;
  /** Play only this tag's frames (null plays everything). */
  playTag: string | null;
  loop: 'loop' | 'pingpong' | 'once';
  setTool: (t: ToolId) => void;
  setPrimary: (c: string) => void;
  setSecondary: (c: string) => void;
  swapColors: () => void;
  setOpt: <K extends keyof ToolOptions>(k: K, v: Partial<ToolOptions[K]>) => void;
  openDialog: (kind: string, payload?: unknown) => void;
  closeDialog: () => void;
  addSwatch: (c: string) => void;
  removeSwatch: (i: number) => void;
  pushRecent: (c: string) => void;
  showToast: (msg: string) => void;
}

export const DEFAULT_SWATCHES = [
  '#000000', '#ffffff', '#7f7f7f', '#c3c3c3', '#880015', '#ed1c24', '#ff7f27', '#fff200',
  '#22b14c', '#00a2e8', '#3f48cc', '#a349a4', '#b97a57', '#ffaec9', '#ffc90e', '#efe4b0',
  '#b5e61d', '#99d9ea', '#7092be', '#c8bfe7',
  // Fantasy map palette: parchment, ink, forest, water, mountain, road, blood.
  '#e8d8b0', '#d6c08f', '#3b2f22', '#2f4f2f', '#5b7b3a', '#3f6e8c', '#7a8a99', '#8b6b43', '#6b1e1e',
];

const defaultOpts: ToolOptions = {
  brush: { ...DEFAULT_BRUSH },
  eraser: { ...DEFAULT_BRUSH, hardness: 0.6, smoothing: 0.2 },
  pencil: { size: 1, opacity: 1, pixelPerfect: true, round: true, pattern: 'solid', ink: 'normal' },
  smudge: { size: 40, strength: 0.6, hardness: 0.3, pressure: true },
  clone: { size: 40, hardness: 0.5, opacity: 1, flow: 1, aligned: true, sampleMerged: false },
  fill: { tolerance: 32, contiguous: true, sampleMerged: false, grow: 1, opacity: 1 },
  gradient: { type: 'linear', transparent: false, reverse: false, opacity: 1 },
  select: { mode: 'replace', feather: 0 },
  wand: { tolerance: 32, contiguous: true, sampleMerged: false },
  shape: { kind: 'rect', fill: true, stroke: false, strokeWidth: 4, sides: 6, radius: 24, newLayer: false },
  eyedropper: { sampleMerged: true },
  symmetry: { mode: 'none', count: 6 },
  onion: { on: false, before: 1, after: 1, opacity: 0.35, tint: true, layerOnly: false },
};

const STORAGE_KEY = 'digital-art:prefs:v1';

interface Persisted {
  primary: string;
  secondary: string;
  opts: ToolOptions;
  swatches: string[];
  recent: string[];
  tool: ToolId;
  showPixelGrid?: boolean;
}

function loadPrefs(): Partial<Persisted> {
  try {
    const raw = localStorage.getItem(STORAGE_KEY);
    if (!raw) return {};
    const p = JSON.parse(raw) as Partial<Persisted>;
    // Merge stored options over defaults so new settings get default values.
    const opts = { ...defaultOpts } as ToolOptions;
    if (p.opts) {
      for (const k of Object.keys(defaultOpts) as (keyof ToolOptions)[]) {
        (opts as unknown as Record<string, unknown>)[k] = { ...defaultOpts[k], ...(p.opts[k] ?? {}) };
      }
    }
    return { ...p, opts };
  } catch {
    return {};
  }
}

const saved = typeof localStorage !== 'undefined' ? loadPrefs() : {};

export const useApp = create<AppState>((set, get) => ({
  version: 0,
  activeDocId: null,
  docOrder: [],
  tool: saved.tool ?? 'brush',
  primary: saved.primary ?? '#1b1b1f',
  secondary: saved.secondary ?? '#ffffff',
  opts: saved.opts ?? defaultOpts,
  dialog: null,
  swatches: saved.swatches ?? DEFAULT_SWATCHES,
  recent: saved.recent ?? [],
  toast: null,
  showRulers: false,
  showTimeline: false,
  showPixelGrid: saved.showPixelGrid ?? true,
  playing: false,
  playTag: null,
  loop: 'loop',
  setTool: (tool) => set({ tool }),
  setPrimary: (primary) => set({ primary }),
  setSecondary: (secondary) => set({ secondary }),
  swapColors: () => set({ primary: get().secondary, secondary: get().primary }),
  setOpt: (k, v) => set({ opts: { ...get().opts, [k]: { ...get().opts[k], ...v } } }),
  openDialog: (kind, payload) => set({ dialog: { kind, payload } }),
  closeDialog: () => set({ dialog: null }),
  addSwatch: (c) => set({ swatches: [...get().swatches, c] }),
  removeSwatch: (i) => set({ swatches: get().swatches.filter((_, j) => j !== i) }),
  pushRecent: (c) => set({ recent: [c, ...get().recent.filter((x) => x !== c)].slice(0, 12) }),
  showToast: (msg) => {
    set({ toast: msg });
    setTimeout(() => {
      if (get().toast === msg) set({ toast: null });
    }, 2600);
  },
}));

let saveTimer: number | undefined;
useApp.subscribe((s) => {
  if (typeof localStorage === 'undefined') return;
  clearTimeout(saveTimer);
  saveTimer = window.setTimeout(() => {
    const p: Persisted = { primary: s.primary, secondary: s.secondary, opts: s.opts, swatches: s.swatches, recent: s.recent, tool: s.tool, showPixelGrid: s.showPixelGrid };
    try {
      localStorage.setItem(STORAGE_KEY, JSON.stringify(p));
    } catch {
      /* storage full or blocked: preferences just won't persist */
    }
  }, 400);
});
