import type { PixelBuffer } from '../core/types';
import * as A from './adjust';
import { gaussianBlur } from './blur';
import * as E from './effects';

export type ParamDef =
  | { type: 'slider'; key: string; label: string; min: number; max: number; step?: number; default: number; unit?: string }
  | { type: 'check'; key: string; label: string; default: boolean }
  | { type: 'color'; key: string; label: string; default: string }
  | { type: 'select'; key: string; label: string; options: [string, string][]; default: string }
  | { type: 'curves'; key: string; default: A.CurvesValue }
  | { type: 'colors'; key: string; label: string; default: string[]; presets?: [string, string[]][] }
  | { type: 'seed'; key: string; label: string; default: number };

export type Params = Record<string, unknown>;

export interface FilterContext {
  primary: string;
  secondary: string;
}

export interface FilterDef {
  id: string;
  label: string;
  menu: 'adjust' | 'filter' | 'render';
  group?: string;
  params: ParamDef[];
  /** Instant filters run without a dialog. */
  instant?: boolean;
  apply(img: PixelBuffer, p: Params, ctx: FilterContext): void;
}

const n = (p: Params, k: string) => Number(p[k]);
const b = (p: Params, k: string) => Boolean(p[k]);
const s = (p: Params, k: string) => String(p[k]);

const triple = (p: Params, prefix: string) => [n(p, prefix + 'Cr'), n(p, prefix + 'Mg'), n(p, prefix + 'Yb')];

const balanceSliders = (prefix: string, title: string): ParamDef[] => [
  { type: 'slider', key: prefix + 'Cr', label: `${title}: cyan to red`, min: -100, max: 100, default: 0 },
  { type: 'slider', key: prefix + 'Mg', label: `${title}: magenta to green`, min: -100, max: 100, default: 0 },
  { type: 'slider', key: prefix + 'Yb', label: `${title}: yellow to blue`, min: -100, max: 100, default: 0 },
];

export const GRADIENT_MAP_PRESETS: [string, string[]][] = [
  ['Black to white', ['#000000', '#ffffff']],
  ['Sepia', ['#1e130b', '#8a5a2b', '#f4e3c1']],
  ['Old map', ['#3b2412', '#9c7a4a', '#efe0bb']],
  ['Moonlight', ['#05070f', '#1f3b6b', '#9fc3e6', '#f2f7ff']],
  ['Infernal', ['#0a0000', '#6e0b0b', '#e2541a', '#ffd36b']],
  ['Feywild', ['#130626', '#6a2c91', '#2fb39b', '#f3f9c6']],
  ['Synthwave', ['#14002b', '#7a1fa2', '#ff4f8b', '#ffd166']],
  ['Cyan and orange', ['#0b1e2d', '#2a7f9e', '#f2a65a', '#fff1d6']],
  ['Toxic', ['#04120a', '#1f6b2b', '#9be15d', '#f6ffb3']],
];

export const FILTERS: FilterDef[] = [
  // ---- Adjustments ----
  {
    id: 'brightness-contrast',
    label: 'Brightness / Contrast',
    menu: 'adjust',
    params: [
      { type: 'slider', key: 'brightness', label: 'Brightness', min: -100, max: 100, default: 0 },
      { type: 'slider', key: 'contrast', label: 'Contrast', min: -100, max: 100, default: 0 },
    ],
    apply: (img, p) => A.brightnessContrast(img, n(p, 'brightness'), n(p, 'contrast')),
  },
  {
    id: 'levels',
    label: 'Levels',
    menu: 'adjust',
    params: [
      { type: 'slider', key: 'inBlack', label: 'Input black', min: 0, max: 254, default: 0 },
      { type: 'slider', key: 'gamma', label: 'Midtones (gamma)', min: 0.1, max: 3, step: 0.01, default: 1 },
      { type: 'slider', key: 'inWhite', label: 'Input white', min: 1, max: 255, default: 255 },
      { type: 'slider', key: 'outBlack', label: 'Output black', min: 0, max: 255, default: 0 },
      { type: 'slider', key: 'outWhite', label: 'Output white', min: 0, max: 255, default: 255 },
    ],
    apply: (img, p) => A.levels(img, n(p, 'inBlack'), n(p, 'inWhite'), n(p, 'gamma'), n(p, 'outBlack'), n(p, 'outWhite')),
  },
  {
    id: 'curves',
    label: 'Curves',
    menu: 'adjust',
    params: [
      {
        type: 'curves',
        key: 'curves',
        default: { rgb: A.IDENTITY_CURVE, r: A.IDENTITY_CURVE, g: A.IDENTITY_CURVE, b: A.IDENTITY_CURVE },
      },
    ],
    apply: (img, p) => A.curves(img, p.curves as A.CurvesValue),
  },
  {
    id: 'hue-saturation',
    label: 'Hue / Saturation',
    menu: 'adjust',
    params: [
      { type: 'slider', key: 'hue', label: 'Hue', min: -180, max: 180, default: 0, unit: '°' },
      { type: 'slider', key: 'saturation', label: 'Saturation', min: -100, max: 100, default: 0 },
      { type: 'slider', key: 'lightness', label: 'Lightness', min: -100, max: 100, default: 0 },
      { type: 'check', key: 'colorize', label: 'Colorize', default: false },
    ],
    apply: (img, p) => A.hueSaturation(img, n(p, 'hue'), n(p, 'saturation'), n(p, 'lightness'), b(p, 'colorize')),
  },
  {
    id: 'color-balance',
    label: 'Color Balance',
    menu: 'adjust',
    params: [
      ...balanceSliders('s', 'Shadows'),
      ...balanceSliders('m', 'Midtones'),
      ...balanceSliders('h', 'Highlights'),
      { type: 'check', key: 'preserve', label: 'Preserve luminosity', default: true },
    ],
    apply: (img, p) => A.colorBalance(img, triple(p, 's'), triple(p, 'm'), triple(p, 'h'), b(p, 'preserve')),
  },
  {
    id: 'temperature',
    label: 'Temperature / Tint',
    menu: 'adjust',
    params: [
      { type: 'slider', key: 'temp', label: 'Cool to warm', min: -100, max: 100, default: 0 },
      { type: 'slider', key: 'tint', label: 'Green to magenta', min: -100, max: 100, default: 0 },
    ],
    apply: (img, p) => A.temperature(img, n(p, 'temp'), n(p, 'tint')),
  },
  {
    id: 'vibrance',
    label: 'Vibrance',
    menu: 'adjust',
    params: [{ type: 'slider', key: 'amount', label: 'Vibrance', min: -100, max: 100, default: 30 }],
    apply: (img, p) => A.vibrance(img, n(p, 'amount')),
  },
  {
    id: 'gradient-map',
    label: 'Gradient Map / Duotone',
    menu: 'adjust',
    params: [
      { type: 'colors', key: 'colors', label: 'Dark to light', default: GRADIENT_MAP_PRESETS[1][1], presets: GRADIENT_MAP_PRESETS },
    ],
    apply: (img, p) => A.gradientMap(img, p.colors as string[]),
  },
  {
    id: 'posterize',
    label: 'Posterize',
    menu: 'adjust',
    params: [{ type: 'slider', key: 'levels', label: 'Levels', min: 2, max: 32, default: 6 }],
    apply: (img, p) => A.posterize(img, n(p, 'levels')),
  },
  {
    id: 'threshold',
    label: 'Threshold',
    menu: 'adjust',
    params: [{ type: 'slider', key: 'level', label: 'Level', min: 0, max: 255, default: 128 }],
    apply: (img, p) => A.threshold(img, n(p, 'level')),
  },
  {
    id: 'sepia',
    label: 'Sepia',
    menu: 'adjust',
    params: [{ type: 'slider', key: 'amount', label: 'Amount', min: 0, max: 100, default: 100 }],
    apply: (img, p) => A.sepia(img, n(p, 'amount')),
  },
  { id: 'auto-contrast', label: 'Auto Contrast', menu: 'adjust', params: [], instant: true, apply: (img) => A.autoContrast(img) },
  { id: 'desaturate', label: 'Desaturate', menu: 'adjust', params: [], instant: true, apply: (img) => A.desaturate(img) },
  { id: 'invert', label: 'Invert Colors', menu: 'adjust', params: [], instant: true, apply: (img) => A.invert(img) },

  // ---- Filters ----
  {
    id: 'gaussian-blur',
    label: 'Gaussian Blur',
    menu: 'filter',
    group: 'Blur',
    params: [{ type: 'slider', key: 'radius', label: 'Radius', min: 0, max: 100, step: 0.5, default: 4, unit: 'px' }],
    apply: (img, p) => gaussianBlur(img, n(p, 'radius')),
  },
  {
    id: 'motion-blur',
    label: 'Motion Blur',
    menu: 'filter',
    group: 'Blur',
    params: [
      { type: 'slider', key: 'angle', label: 'Angle', min: 0, max: 180, default: 0, unit: '°' },
      { type: 'slider', key: 'distance', label: 'Distance', min: 1, max: 100, default: 12, unit: 'px' },
    ],
    apply: (img, p) => E.motionBlur(img, n(p, 'angle'), n(p, 'distance')),
  },
  {
    id: 'unsharp-mask',
    label: 'Unsharp Mask',
    menu: 'filter',
    group: 'Sharpen',
    params: [
      { type: 'slider', key: 'radius', label: 'Radius', min: 0.5, max: 20, step: 0.5, default: 2, unit: 'px' },
      { type: 'slider', key: 'amount', label: 'Amount', min: 0, max: 300, default: 80, unit: '%' },
      { type: 'slider', key: 'threshold', label: 'Threshold', min: 0, max: 64, default: 2 },
    ],
    apply: (img, p) => E.unsharpMask(img, n(p, 'radius'), n(p, 'amount'), n(p, 'threshold')),
  },
  {
    id: 'noise',
    label: 'Add Noise',
    menu: 'filter',
    group: 'Noise',
    params: [
      { type: 'slider', key: 'amount', label: 'Amount', min: 0, max: 100, default: 12, unit: '%' },
      { type: 'check', key: 'mono', label: 'Monochrome', default: true },
      { type: 'seed', key: 'seed', label: 'Seed', default: 7 },
    ],
    apply: (img, p) => E.addNoise(img, n(p, 'amount'), b(p, 'mono'), n(p, 'seed')),
  },
  {
    id: 'pixelate',
    label: 'Pixelate',
    menu: 'filter',
    group: 'Stylize',
    params: [{ type: 'slider', key: 'size', label: 'Cell size', min: 2, max: 128, default: 12, unit: 'px' }],
    apply: (img, p) => E.pixelate(img, n(p, 'size')),
  },
  {
    id: 'oil-paint',
    label: 'Oil Paint',
    menu: 'filter',
    group: 'Artistic',
    params: [{ type: 'slider', key: 'radius', label: 'Brush size', min: 1, max: 16, default: 4, unit: 'px' }],
    apply: (img, p) => E.oilPaint(img, n(p, 'radius')),
  },
  {
    id: 'halftone',
    label: 'Halftone',
    menu: 'filter',
    group: 'Artistic',
    params: [
      { type: 'slider', key: 'cell', label: 'Dot spacing', min: 3, max: 64, default: 10, unit: 'px' },
      { type: 'slider', key: 'angle', label: 'Angle', min: 0, max: 90, default: 45, unit: '°' },
      { type: 'color', key: 'ink', label: 'Ink', default: '#111111' },
      { type: 'color', key: 'paper', label: 'Paper', default: '#f4ecd8' },
    ],
    apply: (img, p) => E.halftone(img, n(p, 'cell'), n(p, 'angle'), s(p, 'ink'), s(p, 'paper')),
  },
  {
    id: 'glow',
    label: 'Glow',
    menu: 'filter',
    group: 'Light',
    params: [
      { type: 'slider', key: 'radius', label: 'Radius', min: 1, max: 80, default: 16, unit: 'px' },
      { type: 'slider', key: 'strength', label: 'Strength', min: 0, max: 200, default: 80, unit: '%' },
      { type: 'slider', key: 'threshold', label: 'Brightness threshold', min: 0, max: 255, default: 150 },
    ],
    apply: (img, p) => E.glow(img, n(p, 'radius'), n(p, 'strength'), n(p, 'threshold')),
  },
  {
    id: 'vignette',
    label: 'Vignette',
    menu: 'filter',
    group: 'Light',
    params: [
      { type: 'slider', key: 'amount', label: 'Amount', min: 0, max: 100, default: 60, unit: '%' },
      { type: 'slider', key: 'size', label: 'Clear centre', min: 0, max: 100, default: 45, unit: '%' },
      { type: 'slider', key: 'softness', label: 'Softness', min: 1, max: 100, default: 60, unit: '%' },
      { type: 'color', key: 'color', label: 'Colour', default: '#000000' },
    ],
    apply: (img, p) => E.vignette(img, n(p, 'amount'), n(p, 'size'), n(p, 'softness'), s(p, 'color')),
  },
  {
    id: 'chromatic-aberration',
    label: 'Chromatic Aberration',
    menu: 'filter',
    group: 'Light',
    params: [{ type: 'slider', key: 'amount', label: 'Shift', min: 0, max: 60, default: 8, unit: 'px' }],
    apply: (img, p) => E.chromaticAberration(img, n(p, 'amount')),
  },
  {
    id: 'emboss',
    label: 'Emboss',
    menu: 'filter',
    group: 'Stylize',
    params: [
      { type: 'slider', key: 'angle', label: 'Light angle', min: 0, max: 360, step: 45, default: 135, unit: '°' },
      { type: 'slider', key: 'strength', label: 'Strength', min: 0.5, max: 5, step: 0.1, default: 1.5 },
    ],
    apply: (img, p) => E.emboss(img, n(p, 'angle'), n(p, 'strength')),
  },
  {
    id: 'find-edges',
    label: 'Find Edges / Line Art',
    menu: 'filter',
    group: 'Stylize',
    params: [{ type: 'check', key: 'invert', label: 'Dark lines on white', default: true }],
    apply: (img, p) => E.findEdges(img, b(p, 'invert')),
  },

  // ---- Render ----
  {
    id: 'clouds',
    label: 'Clouds / Fog',
    menu: 'render',
    params: [
      { type: 'color', key: 'a', label: 'Colour A', default: 'primary' },
      { type: 'color', key: 'b', label: 'Colour B', default: 'secondary' },
      { type: 'slider', key: 'scale', label: 'Scale', min: 8, max: 800, default: 180, unit: 'px' },
      { type: 'slider', key: 'detail', label: 'Detail', min: 1, max: 8, default: 5 },
      { type: 'seed', key: 'seed', label: 'Seed', default: 1 },
    ],
    apply: (img, p, c) =>
      E.renderClouds(img, resolveColor(s(p, 'a'), c), resolveColor(s(p, 'b'), c), n(p, 'scale'), n(p, 'detail'), n(p, 'seed')),
  },
  {
    id: 'parchment',
    label: 'Parchment',
    menu: 'render',
    params: [
      { type: 'color', key: 'base', label: 'Paper', default: '#e9d6a8' },
      { type: 'color', key: 'stain', label: 'Stains and edges', default: '#7a4f24' },
      { type: 'slider', key: 'edge', label: 'Burnt edges', min: 0, max: 100, default: 55, unit: '%' },
      { type: 'seed', key: 'seed', label: 'Seed', default: 3 },
    ],
    apply: (img, p) => E.renderParchment(img, s(p, 'base'), s(p, 'stain'), n(p, 'edge'), n(p, 'seed')),
  },
];

export function resolveColor(v: string, ctx: FilterContext) {
  if (v === 'primary') return ctx.primary;
  if (v === 'secondary') return ctx.secondary;
  return v;
}

export function defaultParams(def: FilterDef, ctx: FilterContext): Params {
  const out: Params = {};
  for (const p of def.params) {
    out[p.key] = p.type === 'color' ? resolveColor(p.default, ctx) : structuredClone(p.default);
  }
  return out;
}

export const filterById = (id: string) => FILTERS.find((f) => f.id === id);
