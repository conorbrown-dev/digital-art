import type { ToolId } from '../core/store';
import { CropTool } from './crop';
import { EyedropperTool, FillTool, GradientTool, HandTool, ZoomTool } from './fill';
import { MoveTool, TransformTool } from './move';
import { BrushTool, CloneTool, SmudgeTool } from './paint';
import { PixelPencilTool } from './pixel';
import { BoneTool } from './bone';
import { LassoTool, MarqueeTool, WandTool } from './select';
import { ShapeTool } from './shapes';
import { TextTool } from './text';
import type { Tool } from './types';

export const transformTool = new TransformTool();
export const cropTool = new CropTool();

export const TOOLS: Record<ToolId, Tool> = {
  brush: new BrushTool('brush'),
  pencil: new PixelPencilTool(),
  bone: new BoneTool(),
  eraser: new BrushTool('eraser'),
  smudge: new SmudgeTool(),
  clone: new CloneTool(),
  fill: new FillTool(),
  gradient: new GradientTool(),
  eyedropper: new EyedropperTool(),
  move: new MoveTool(),
  transform: transformTool,
  marquee: new MarqueeTool('rect'),
  'ellipse-select': new MarqueeTool('ellipse'),
  lasso: new LassoTool(false),
  'poly-lasso': new LassoTool(true),
  wand: new WandTool(),
  crop: cropTool,
  text: new TextTool(),
  shape: new ShapeTool(),
  hand: new HandTool(),
  zoom: new ZoomTool(),
};

export interface ToolMeta {
  id: ToolId;
  label: string;
  key: string;
  hint: string;
}

/** Toolbar groups; the first entry of each group is shown, others cycle with the same shortcut. */
export const TOOL_GROUPS: ToolMeta[][] = [
  [{ id: 'move', label: 'Move', key: 'V', hint: 'Drag to move the layer or selection. Alt-drag to copy. Arrow keys nudge.' }],
  [
    { id: 'marquee', label: 'Rectangle select', key: 'M', hint: 'Shift adds, Alt subtracts. Drag inside a selection to move it.' },
    { id: 'ellipse-select', label: 'Ellipse select', key: 'M', hint: 'Shift adds, Alt subtracts.' },
  ],
  [
    { id: 'lasso', label: 'Lasso', key: 'L', hint: 'Draw around an area to select it.' },
    { id: 'poly-lasso', label: 'Polygon lasso', key: 'L', hint: 'Click points; double-click or Enter to close. Backspace removes a point.' },
  ],
  [{ id: 'wand', label: 'Magic wand', key: 'W', hint: 'Select similar colours. Shift adds, Alt subtracts.' }],
  [{ id: 'crop', label: 'Crop', key: 'C', hint: 'Drag a box, adjust the handles, then press Enter.' }],
  [{ id: 'eyedropper', label: 'Eyedropper', key: 'I', hint: 'Pick a colour. Right-click or Alt sets the secondary colour.' }],
  [
    { id: 'brush', label: 'Brush', key: 'B', hint: 'Paint. Alt-click picks colour, Shift-click draws a straight line, [ and ] resize.' },
    { id: 'pencil', label: 'Pencil', key: 'B', hint: 'Pixel pencil. Pixel-perfect lines, dither patterns and shading ink. Shift-click draws a line, Alt-click picks, right-click uses the secondary colour.' },
  ],
  [{ id: 'clone', label: 'Clone stamp', key: 'S', hint: 'Alt-click to set the source, then paint.' }],
  [{ id: 'eraser', label: 'Eraser', key: 'E', hint: 'Erase with any brush tip.' }],
  [
    { id: 'fill', label: 'Paint bucket', key: 'G', hint: 'Fill an area. Right-click fills with the secondary colour.' },
    { id: 'gradient', label: 'Gradient', key: 'G', hint: 'Drag to draw a gradient. Shift snaps the angle.' },
  ],
  [{ id: 'smudge', label: 'Smudge', key: 'R', hint: 'Push and blend paint.' }],
  [{ id: 'text', label: 'Text', key: 'T', hint: 'Click to add text, or click existing text to edit and drag it.' }],
  [{ id: 'shape', label: 'Shapes', key: 'U', hint: 'Drag to draw. Shift keeps proportions.' }],
  [{ id: 'bone', label: 'Bones', key: 'K', hint: 'Setup: drag to draw bones, drag ends to move or aim them, Enter binds the selection. Animate: drag a bone to turn it, drag its start or hold Shift to move it.' }],
  [{ id: 'hand', label: 'Hand', key: 'H', hint: 'Drag to pan. Hold Space with any tool.' }],
  [{ id: 'zoom', label: 'Zoom', key: 'Z', hint: 'Click to zoom in, Alt-click to zoom out.' }],
];

export const TOOL_META: Record<string, ToolMeta> = Object.fromEntries(TOOL_GROUPS.flat().map((m) => [m.id, m]));
TOOL_META.transform = { id: 'transform', label: 'Free transform', key: 'Ctrl+T', hint: 'Drag handles to scale, outside the box to rotate. Shift: free scale / snap angle. Alt: from centre. Enter applies, Esc cancels.' };
