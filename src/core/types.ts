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
  /**
   * Animation cels: this layer's pixels on each frame (index = frame). Only kept once the document
   * has more than one frame. `canvas` is always the cel of the current frame; null means empty.
   */
  cels?: (HTMLCanvasElement | null)[];
  /** Present on a rigged layer: its pixels come from bones posing the rest-pose art. */
  rig?: Rig;
}

// ---------------------------------------------------------------- animation

export interface Frame {
  id: string;
  /** How long the frame shows, in milliseconds. */
  duration: number;
}

export interface AnimTag {
  id: string;
  name: string;
  /** First and last frame index, inclusive. */
  from: number;
  to: number;
  color: string;
  direction: 'forward' | 'reverse' | 'pingpong';
}

/** A bone in its rest (setup) pose, in document pixels. */
export interface Bone {
  id: string;
  name: string;
  parent: string | null;
  /** Where the bone starts (its pivot). */
  x: number;
  y: number;
  /** Direction the bone points, in radians, and its length in pixels. */
  angle: number;
  length: number;
}

/** Pixels that follow one bone. */
export interface PixelGroup {
  id: string;
  boneId: string;
  /** Document-sized canvas; opaque pixels belong to the group. Never changed after creation. */
  mask: HTMLCanvasElement;
}

/** A bone's pose on a keyed frame, relative to its rest pose. */
export interface BoneKey {
  /** Extra rotation in radians around the bone's start. */
  rot: number;
  /** Extra movement in pixels. */
  dx: number;
  dy: number;
}

export interface Rig {
  /** The art in its rest pose. Painting on the layer in setup mode edits this. */
  source: HTMLCanvasElement;
  bones: Bone[];
  /** Draw order: later groups draw on top. Pixels in no group stay still. */
  groups: PixelGroup[];
  /** Keyed poses by frame id, then bone id. */
  keys: Record<string, Record<string, BoneKey>>;
  /** 'setup' edits the art and bones; 'animate' poses bones on the current frame. */
  mode: 'setup' | 'animate';
  /** Blend between keyed frames (otherwise each pose holds until the next key). */
  tween: boolean;
  ease: boolean;
  /** Rotate pixels with a cleaner pixel-art method instead of plain nearest neighbour. */
  smooth: boolean;
  /** Bumped on every rig change so renders can be cached. */
  version: number;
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
