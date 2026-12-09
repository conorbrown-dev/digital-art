export interface SizePreset {
  name: string;
  w: number;
  h: number;
  group: string;
  note?: string;
  /** Start with a transparent background (sprites). */
  transparent?: boolean;
}

export const SIZE_PRESETS: SizePreset[] = [
  { group: 'Album & music', name: 'Album cover (streaming)', w: 3000, h: 3000, note: 'Spotify, Apple Music, Bandcamp' },
  { group: 'Album & music', name: 'Podcast cover', w: 3000, h: 3000 },
  { group: 'Album & music', name: 'Single / EP small', w: 1400, h: 1400 },
  { group: 'Album & music', name: 'Vinyl sleeve (12in, 300dpi)', w: 3750, h: 3750 },
  { group: 'Album & music', name: 'YouTube visualizer', w: 1920, h: 1080 },
  { group: 'Album & music', name: 'Spotify Canvas (9:16)', w: 1080, h: 1920 },
  { group: 'D&D & tabletop', name: 'Character portrait', w: 1200, h: 1600 },
  { group: 'D&D & tabletop', name: 'Token', w: 512, h: 512, note: 'Roll20, Foundry, Owlbear' },
  { group: 'D&D & tabletop', name: 'Item / spell card', w: 750, h: 1050, note: '2.5 x 3.5 in at 300dpi' },
  { group: 'D&D & tabletop', name: 'Handout (Letter, 150dpi)', w: 1275, h: 1650 },
  { group: 'D&D & tabletop', name: 'World map (wide)', w: 4096, h: 2560 },
  { group: 'D&D & tabletop', name: 'Scene art (16:9)', w: 2560, h: 1440 },
  { group: 'Social & screen', name: 'Instagram square', w: 1080, h: 1080 },
  { group: 'Social & screen', name: 'Instagram portrait', w: 1080, h: 1350 },
  { group: 'Social & screen', name: 'Story / Reel', w: 1080, h: 1920 },
  { group: 'Social & screen', name: 'YouTube thumbnail', w: 1280, h: 720 },
  { group: 'Social & screen', name: 'Desktop wallpaper', w: 2560, h: 1440 },
  { group: 'Social & screen', name: 'Banner (3:1)', w: 1500, h: 500 },
  { group: 'Print', name: 'A4 at 300dpi', w: 2480, h: 3508 },
  { group: 'Print', name: 'Letter at 300dpi', w: 2550, h: 3300 },
  { group: 'Print', name: 'Poster 18x24 at 150dpi', w: 2700, h: 3600 },
  { group: 'Pixel art & sprites', name: 'Sprite 16', w: 16, h: 16, note: 'Tiny icons and items', transparent: true },
  { group: 'Pixel art & sprites', name: 'Sprite 32', w: 32, h: 32, note: 'Characters and tiles', transparent: true },
  { group: 'Pixel art & sprites', name: 'Sprite 48', w: 48, h: 48, transparent: true },
  { group: 'Pixel art & sprites', name: 'Sprite 64', w: 64, h: 64, note: 'Detailed characters', transparent: true },
  { group: 'Pixel art & sprites', name: 'Portrait 128', w: 128, h: 128, transparent: true },
  { group: 'Pixel art & sprites', name: 'Game Boy screen', w: 160, h: 144 },
  { group: 'Pixel art & sprites', name: 'Pixel scene 320×180', w: 320, h: 180, note: 'Scales cleanly to 1080p' },
  { group: 'Basic', name: 'HD', w: 1920, h: 1080 },
  { group: 'Basic', name: 'Square 2048', w: 2048, h: 2048 },
  { group: 'Basic', name: 'Small sketch', w: 1024, h: 768 },
];

/** Grid sizes used by common virtual tabletops (pixels per 5 ft square). */
export const VTT_CELL_SIZES: [number, string][] = [
  [70, '70 px (Roll20)'],
  [100, '100 px (Foundry default)'],
  [140, '140 px (high detail)'],
  [200, '200 px (print / very high detail)'],
];
