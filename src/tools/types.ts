export interface PointerInfo {
  /** Document coordinates (float). */
  x: number;
  y: number;
  /** Viewport (CSS pixel) coordinates. */
  sx: number;
  sy: number;
  pressure: number;
  button: number;
  shift: boolean;
  alt: boolean;
  ctrl: boolean;
  pointerType: string;
  /** Pointer samples since the last event, for smooth strokes. */
  coalesced?: { x: number; y: number; pressure: number }[];
  doubleClick?: boolean;
}

export interface ViewInfo {
  zoom: number;
  panX: number;
  panY: number;
}

export interface Tool {
  cursor(): string;
  /** Diameter in document pixels for the round brush outline, or null for none. */
  brushSize?(): number | null;
  down?(p: PointerInfo): void;
  move?(p: PointerInfo): void;
  up?(p: PointerInfo): void;
  hover?(p: PointerInfo): void;
  /** Draw guides. The context is in viewport CSS pixels. */
  overlay?(ctx: CanvasRenderingContext2D, v: ViewInfo): void;
  /** Return true if the key was handled. */
  key?(e: KeyboardEvent): boolean;
  activate?(): void;
  deactivate?(): void;
}

export function toScreen(v: ViewInfo, x: number, y: number) {
  return { x: x * v.zoom + v.panX, y: y * v.zoom + v.panY };
}

/** Pressure from a pointer event; mice report 0.5 while pressed, which we treat as full. */
export function normPressure(pointerType: string, pressure: number) {
  if (pointerType === 'mouse') return 1;
  if (pressure <= 0) return 0.5;
  return Math.max(0.05, Math.min(1, pressure));
}
