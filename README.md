# Digital Art

A browser-based painting and image editor for illustrations, digital paintings, album art and tabletop (D&D) art. It runs entirely in the browser: nothing is uploaded anywhere.

## Run it

```bash
npm install
npm run dev        # http://localhost:5173
npm run build      # production build in dist/
npm test           # unit tests for the pixel maths
```

Needs Node 18 or newer. The build is a static site, so `dist/` can be hosted on any static host.

## What's in it

**Painting**
- Brush engine with pressure (pen tablets), smoothing, spacing, flow, hardness, scatter, size/angle/hue jitter and blend modes.
- 11 tip shapes and 14 presets: hard and soft round, ink pen, airbrush, painterly bristle, watercolor wash, chalk, charcoal, splatter, plus map brushes for foliage, leaves, grass tufts, rocks and stars.
- Symmetry painting: mirror, four-way and radial (mandala).
- Pencil, eraser, smudge, clone stamp, paint bucket (tolerance, grow, sample all layers for line art), gradients (linear, radial, reflected) and eyedropper.

**Layers**
- Unlimited layers with 16 blend modes, opacity, lock, lock transparency, clipping to the layer below, drag to reorder, merge and flatten.
- Layer masks: add one that shows all, hides all or follows the selection, then paint black to hide and white to bring back. Every brush, fill, gradient, move and filter works on the mask. Click the mask thumbnail to paint on it (Ctrl+\\ toggles), Alt-click or \\ to view it, Shift-click to switch it off, Ctrl-click to select from it, plus Invert, Apply and Delete.
- Editable text layers with 25 fonts (fantasy, display and handwritten), outline, shadow or glow, letter spacing and arc text.
- Undo history panel (click any step to jump back).

**Selections and transforms**
- Rectangle, ellipse, lasso, polygon lasso and magic wand, with add, subtract and intersect modes.
- Feather, grow, shrink, invert. Selections limit painting, fills and filters.
- Move (Alt-drag duplicates), free transform (scale, rotate, flip), crop with aspect presets, image and canvas resize, rotate and flip.

**Pixel art and animation** (inspired by Aseprite)
- Pixel pencil (B): hard pixels with pixel-perfect lines, square or round tips, dither patterns (checker, 25%, 75%, lines), shading ink that steps each pixel lighter or darker along your swatches, symmetry, Shift-click lines and Alt-click colour picking. Small images (256 px or less) draw with crisp, unsmoothed pixels, and a pixel grid appears when you zoom in to 8× or more.
- Palettes: load PICO-8, DawnBringer 16, Game Boy, Dungeon or Greyscale into the swatches, or take every colour used in the image. Layer › Add pixel outline traces sprites in the primary colour.
- Frames and timeline: new (Alt+N copies the frame, Alt+B is empty), duplicate, delete, reorder, per-frame durations, a layers × frames grid of cels, tags for ranges like walk or idle (forward, reverse or ping-pong), playback (Enter, with loop, ping-pong or once), and onion skin with frames before and after, tinted red and blue.
- Bones (K): draw bones on a layer (start on a bone's end to chain them), select pixels and press Enter to bind them to a bone, then switch to Animate and drag bones to pose each frame. Frames without a key tween between keyed frames (with easing), children follow their parents, and a clean rotation mode keeps turned pixel art sharp (RotSprite style). Copy, paste and reset poses, and bake the bones into ordinary frames to touch up by hand.
- Export animation: animated GIF (own encoder, keeps transparency) or a sprite sheet PNG in a row, column or grid with padding and Aseprite-format JSON for game engines, at any whole-number scale and for all frames or one tag.
- Size presets for sprites (16, 32, 48, 64, 128), the Game Boy screen and 320×180 scenes.

**Adjustments** (Image › Adjustments): brightness/contrast, levels, curves, hue/saturation (with colorize), color balance, temperature/tint, vibrance, gradient map and duotone presets, posterize, threshold, sepia, auto contrast, desaturate, invert.

**Filters** (all with live preview): gaussian and motion blur, unsharp mask, noise, pixelate, oil paint, halftone, glow, vignette, chromatic aberration, emboss, line art (find edges), and render clouds/fog and parchment.

**For D&D and tabletop**
- New battle map: pick columns × rows and pixels per square (70, 100, 140, 200), terrain (grass, dirt, flagstone, dungeon tiles, planks, cave, sand, snow, water, parchment) and a square or hex grid. You get Terrain, Details, Walls & objects and Lighting layers.
- Map grid overlay (square, hex pointy, hex flat) with offset, colour and snapping; bake it into a layer for export.
- Token maker: circle, rounded square or hex token with a metallic ring, from any image or the current canvas.
- Compass rose and mountain shapes, map brushes, a fantasy palette and gradient-map presets such as Old map, Moonlight and Infernal.

**For album art and everything else**
- Size presets for album covers (3000²), podcasts, vinyl, Spotify Canvas, YouTube, Instagram, print at 300 dpi, character portraits, cards and tokens.
- Export PNG, JPEG or WebP at any scale.

**Files**
- Open images, drag and drop or paste from the clipboard (onto an open image to add it as a layer).
- Save and reopen projects (`.dart.json` keeps layers, masks, text, grid, frames, tags and bones).
- Autosave of open images to the browser, with restore on the start screen.

Press **?** in the app for every keyboard shortcut. Photoshop-style keys work: B brush, E eraser, V move, M marquee, Ctrl+T transform, [ and ] for brush size, X to swap colours, Space to pan.

## Code map

- `src/core`: document model, layers, history, compositor, brush engine, selections, text, project files.
- `src/tools`: one class per canvas tool.
- `src/filters`: pixel maths for adjustments and filters, plus the registry that drives the filter dialog.
- `src/dnd`: battle map terrain and token rendering.
- `src/pixel`: pixel art helpers, frames and timeline actions, the bone rig, playback, GIF encoder and sprite sheet export.
- `src/ui`: React interface (menus, panels, dialogs, viewport).

## Hosting

The app is live at https://digital-art.orangecastle.net, served as static files by a Cloudflare Worker named `digital-art` (see `wrangler.jsonc`).

Every push to `main` deploys automatically through Cloudflare Workers Builds: it runs `npm run build`, then `npx wrangler deploy`. Pushes that only change Markdown files are skipped. Build history is in the Cloudflare dashboard under Workers & Pages > digital-art > Deployments.
