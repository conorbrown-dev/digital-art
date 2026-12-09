export type BlendMode =
  | 'source-over'
  | 'multiply'
  | 'screen'
  | 'overlay'
  | 'darken'
  | 'lighten'
  | 'color-dodge'
  | 'color-burn'
  | 'hard-light'
  | 'soft-light'
  | 'difference'
  | 'exclusion'
  | 'hue'
  | 'saturation'
  | 'color'
  | 'luminosity';

export const BLEND_MODES: { value: BlendMode; label: string }[] = [
  { value: 'source-over', label: 'Normal' },
  { value: 'multiply', label: 'Multiply' },
  { value: 'screen', label: 'Screen' },
  { value: 'overlay', label: 'Overlay' },
  { value: 'darken', label: 'Darken' },
  { value: 'lighten', label: 'Lighten' },
  { value: 'color-dodge', label: 'Color Dodge' },
  { value: 'color-burn', label: 'Color Burn' },
  { value: 'hard-light', label: 'Hard Light' },
  { value: 'soft-light', label: 'Soft Light' },
  { value: 'difference', label: 'Difference' },
  { value: 'exclusion', label: 'Exclusion' },
  { value: 'hue', label: 'Hue' },
  { value: 'saturation', label: 'Saturation' },
  { value: 'color', label: 'Color' },
  { value: 'luminosity', label: 'Luminosity' },
];

export interface Rect {
  x: number;
  y: number;
  w: number;
  h: number;
}

export interface Point {
  x: number;
  y: number;
}

export interface TextData {
  text: string;
  fontFamily: string;
  fontSize: number;
  color: string;
  bold: boolean;
  italic: boolean;
  align: 'left' | 'center' | 'right';
  lineHeight: number;
  letterSpacing: number;
  strokeColor: string;
  strokeWidth: number;
  shadowColor: string;
  shadowBlur: number;
  shadowX: number;
  shadowY: number;
  /** Bend the text along a circle. 0 = straight, positive arcs upward, negative downward (degrees of sweep). */
  arc: number;
  x: number;
  y: number;
}

export interface Layer {
  id: string;
  name: string;
  canvas: HTMLCanvasElement;
  visible: boolean;
  opacity: number;
  blend: BlendMode;
  locked: boolean;
  /** Painting only changes pixels that already have colour (like "lock transparency"). */
  alphaLock: boolean;
  /** Clip this layer to the opaque pixels of the layer below. */
  clip: boolean;
  /** Present while the layer is still editable text. */
  text?: TextData;
  /**
   * Layer mask: an opaque greyscale canvas the size of the document. White shows the layer, black
   * hides it, greys partly hide it. Transparent mask pixels count as black.
   */
  mask?: HTMLCanvasElement;
  /** False while the mask is switched off (kept but ignored). Undefined means on. */
  maskEnabled?: boolean;
  /** True while painting and filters go to the mask instead of the layer's pixels. */
  editMask?: boolean;
}

export type GridType = 'none' | 'square' | 'hex-flat' | 'hex-pointy';

export interface GridSettings {
  type: GridType;
  size: number;
  offsetX: number;
  offsetY: number;
  color: string;
  opacity: number;
  lineWidth: number;
  snap: boolean;
}

export interface ViewState {
  zoom: number;
  panX: number;
  panY: number;
}

/** Minimal ImageData-compatible shape so the pixel maths can be unit tested without a DOM. */
export interface PixelBuffer {
  data: Uint8ClampedArray;
  width: number;
  height: number;
}
