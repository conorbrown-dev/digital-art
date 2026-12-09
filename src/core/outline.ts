/**
 * Build the boundary of a binary mask as merged horizontal and vertical edge runs, in pixel
 * coordinates. Used to draw "marching ants" crisply at any zoom.
 * Returns a flat array [x1, y1, x2, y2, ...].
 */
export function maskOutline(alpha: Uint8Array | Uint8ClampedArray, width: number, height: number, stride = 1, offset = 0, threshold = 128): number[] {
  const inside = (x: number, y: number) =>
    x >= 0 && y >= 0 && x < width && y < height && alpha[(y * width + x) * stride + offset] >= threshold;
  const segs: number[] = [];
  // Horizontal edges live on grid lines y = 0..height.
  for (let y = 0; y <= height; y++) {
    let runStart = -1;
    for (let x = 0; x <= width; x++) {
      const edge = x < width && inside(x, y) !== inside(x, y - 1);
      if (edge && runStart < 0) runStart = x;
      else if (!edge && runStart >= 0) {
        segs.push(runStart, y, x, y);
        runStart = -1;
      }
    }
  }
  // Vertical edges live on grid lines x = 0..width.
  for (let x = 0; x <= width; x++) {
    let runStart = -1;
    for (let y = 0; y <= height; y++) {
      const edge = y < height && inside(x, y) !== inside(x - 1, y);
      if (edge && runStart < 0) runStart = y;
      else if (!edge && runStart >= 0) {
        segs.push(x, runStart, x, y);
        runStart = -1;
      }
    }
  }
  return segs;
}

/** Bounding box of pixels whose value is >= threshold, or null when empty. */
export function maskBounds(alpha: Uint8Array | Uint8ClampedArray, width: number, height: number, stride = 1, offset = 0, threshold = 1) {
  let x0 = width;
  let y0 = height;
  let x1 = -1;
  let y1 = -1;
  for (let y = 0; y < height; y++) {
    const row = y * width;
    for (let x = 0; x < width; x++) {
      if (alpha[(row + x) * stride + offset] >= threshold) {
        if (x < x0) x0 = x;
        if (x > x1) x1 = x;
        if (y < y0) y0 = y;
        y1 = y;
      }
    }
  }
  if (x1 < 0) return null;
  return { x: x0, y: y0, w: x1 - x0 + 1, h: y1 - y0 + 1 };
}
