// Build-time live glyph framebuffer compiler for `[data-canvas]` widgets.
// Emits 256-color/16-color/32-color `font/glyph_XX.png` sprite sheets and JsonUI `stack_panel` tile controls.

import fs from 'node:fs';
import path from 'node:path';
import type {
  BakedCanvasSpec,
  BakedCanvasTile,
  CanvasPacking,
  CanvasPaletteId,
} from '../types.js';
import { makeRgbaPng } from './png.js';
import { encodeTag } from './tags.js';

export type RgbTriplet = readonly [number, number, number];

export const DEFAULT_MAX_GLYPHS_PER_LINE = 80;
export const DEFAULT_MAX_LINES_PER_SLOT = 60;

function lerpRamp(stops: readonly RgbTriplet[], count: number): RgbTriplet[] {
  const out: RgbTriplet[] = [];
  for (let i = 0; i < count; i++) {
    const t = count <= 1 ? 0 : i / (count - 1);
    const scaled = t * (stops.length - 1);
    const lo = Math.floor(scaled);
    const hi = Math.min(stops.length - 1, lo + 1);
    const frac = scaled - lo;
    out.push([
      Math.round(stops[lo][0] + (stops[hi][0] - stops[lo][0]) * frac),
      Math.round(stops[lo][1] + (stops[hi][1] - stops[lo][1]) * frac),
      Math.round(stops[lo][2] + (stops[hi][2] - stops[lo][2]) * frac),
    ]);
  }
  return out;
}

/**
 * 256-color DOOM-inspired PLAYPAL palette covering all canonical DOOM color ramps:
 * grayscale, skin/tan, concrete/brown, brick red, hell orange/fire, gold/yellow,
 * nukage green, olive/moss, tech blue, indigo/purple, demon pink, and cyan highlights.
 */
export const DOOM_PALETTE_256: readonly RgbTriplet[] = (() => {
  const entries: RgbTriplet[] = [
    // 0..15: true black + high-contrast grays & whites
    ...lerpRamp([[0, 0, 0], [64, 64, 64], [144, 144, 144], [255, 255, 255]], 16),
    // 16..47: DOOM skin, tan & beige ramps
    ...lerpRamp([[43, 27, 16], [128, 86, 56], [204, 152, 114], [255, 224, 194]], 32),
    // 48..79: industrial browns, wood & rust
    ...lerpRamp([[28, 16, 8], [84, 52, 30], [148, 96, 56], [214, 164, 116]], 32),
    // 80..111: slate, dark steel & gunmetal
    ...lerpRamp([[16, 18, 22], [58, 62, 68], [116, 122, 130], [198, 204, 214]], 32),
    // 112..143: DOOM blood, brick & cacodemon reds
    ...lerpRamp([[32, 4, 4], [116, 14, 12], [204, 28, 22], [255, 112, 96]], 32),
    // 144..175: fire, plasma, explosion oranges & yellows
    ...lerpRamp([[48, 20, 4], [156, 72, 8], [238, 146, 20], [255, 244, 148]], 32),
    // 176..199: nukage / toxic greens & armor greens
    ...lerpRamp([[8, 28, 8], [24, 88, 24], [56, 168, 44], [156, 252, 108]], 24),
    // 200..215: olive / khaki military tones
    ...lerpRamp([[24, 30, 14], [74, 86, 44], [136, 152, 86], [196, 212, 144]], 16),
    // 216..231: techbase / plasma blues
    ...lerpRamp([[8, 16, 48], [24, 62, 164], [58, 136, 244], [168, 224, 255]], 16),
    // 232..247: demon pinks, magentas & violet
    ...lerpRamp([[42, 12, 38], [132, 34, 118], [216, 76, 184], [255, 178, 236]], 16),
    // 248..255: cyan / gold HUD accents
    [0, 168, 168],
    [0, 232, 232],
    [168, 128, 0],
    [224, 180, 16],
    [255, 220, 48],
    [120, 64, 192],
    [180, 112, 255],
    [255, 255, 216],
  ];
  return entries.slice(0, 256);
})();

/** Standard 8-bit 3-3-2 RGB cube palette (256 colors) for general-purpose apps & charts. */
export const RGB332_PALETTE_256: readonly RgbTriplet[] = (() => {
  const out: RgbTriplet[] = [];
  for (let i = 0; i < 256; i++) {
    const r = Math.round(((i >> 5) & 7) * (255 / 7));
    const g = Math.round(((i >> 2) & 7) * (255 / 7));
    const b = Math.round((i & 3) * (255 / 3));
    out.push([r, g, b]);
  }
  return out;
})();

/** Compact 16-color DOOM palette for `2x1` / `1x2` packed single-page glyph sheets. */
export const DOOM16_PALETTE: readonly RgbTriplet[] = [
  [0, 0, 0],
  [52, 52, 56],
  [124, 128, 134],
  [235, 238, 242],
  [68, 44, 24],
  [132, 86, 48],
  [196, 146, 98],
  [120, 18, 16],
  [212, 38, 28],
  [242, 124, 24],
  [252, 218, 72],
  [36, 118, 36],
  [92, 216, 68],
  [32, 76, 188],
  [96, 176, 252],
  [208, 76, 176],
];

/** Compact 16-color RGBI-style palette for `2x1` / `1x2` packed single-page glyph sheets. */
export const RGB16_PALETTE: readonly RgbTriplet[] = [
  [0, 0, 0],
  [64, 64, 64],
  [160, 160, 160],
  [255, 255, 255],
  [160, 24, 24],
  [248, 68, 68],
  [24, 148, 40],
  [76, 232, 92],
  [28, 84, 200],
  [84, 168, 255],
  [212, 164, 24],
  [255, 232, 84],
  [28, 184, 196],
  [184, 52, 196],
  [248, 132, 44],
  [132, 86, 48],
];

/** 32-color DOOM palette for `2x1` / `1x2` packed 4-page (1,024-glyph) sheets. */
export const DOOM32_PALETTE: readonly RgbTriplet[] = [
  ...lerpRamp([[0, 0, 0], [84, 84, 88], [168, 172, 178], [250, 250, 252]], 6),
  ...lerpRamp([[42, 24, 12], [116, 74, 42], [186, 132, 86], [244, 206, 168]], 6),
  ...lerpRamp([[48, 8, 8], [148, 20, 18], [232, 54, 40], [255, 138, 112]], 5),
  ...lerpRamp([[168, 78, 12], [238, 148, 24], [255, 236, 108]], 4),
  ...lerpRamp([[16, 56, 16], [48, 144, 38], [136, 238, 92]], 4),
  ...lerpRamp([[16, 42, 128], [48, 116, 232], [152, 214, 255]], 4),
  ...lerpRamp([[96, 24, 96], [196, 68, 172], [255, 168, 232]], 3),
];

export const DOOM64_PALETTE: readonly RgbTriplet[] = [
  // 0..9: grays & whites
  ...lerpRamp([[0, 0, 0], [72, 72, 76], [160, 160, 164], [255, 255, 255]], 10),
  // 10..17: skin & tan
  ...lerpRamp([[43, 27, 16], [128, 86, 56], [204, 152, 114], [255, 224, 194]], 8),
  // 18..25: brown & wood
  ...lerpRamp([[28, 16, 8], [84, 52, 30], [148, 96, 56], [214, 164, 116]], 8),
  // 26..33: slate & steel
  ...lerpRamp([[16, 18, 22], [58, 62, 68], [116, 122, 130], [198, 204, 214]], 8),
  // 34..41: blood & red
  ...lerpRamp([[32, 4, 4], [116, 14, 12], [204, 28, 22], [255, 112, 96]], 8),
  // 42..49: fire, orange & gold
  ...lerpRamp([[48, 20, 4], [156, 72, 8], [238, 146, 20], [255, 244, 148]], 8),
  // 50..55: nukage & armor green
  ...lerpRamp([[8, 28, 8], [24, 88, 24], [56, 168, 44], [156, 252, 108]], 6),
  // 56..59: olive / khaki military
  ...lerpRamp([[24, 30, 14], [74, 86, 44], [136, 152, 86], [196, 212, 144]], 4),
  // 60..63: techbase blue & plasma highlight
  ...lerpRamp([[8, 16, 48], [24, 62, 164], [58, 136, 244], [168, 224, 255]], 4),
].slice(0, 64);

export function resolveCanvasPalette(id: string | undefined): {
  palette: CanvasPaletteId;
  rgb: readonly RgbTriplet[];
} {
  const norm = (id || 'doom').toLowerCase();
  if (norm === 'doom64') return { palette: 'doom64', rgb: DOOM64_PALETTE };
  if (norm === 'rgb332') return { palette: 'rgb332', rgb: RGB332_PALETTE_256 };
  if (norm === 'doom16') return { palette: 'doom16', rgb: DOOM16_PALETTE };
  if (norm === 'rgb16') return { palette: 'rgb16', rgb: RGB16_PALETTE };
  if (norm === 'doom32') return { palette: 'doom32', rgb: DOOM32_PALETTE };
  return { palette: 'doom', rgb: DOOM_PALETTE_256 };
}

export function resolveCanvasPacking(raw: string | undefined): CanvasPacking {
  if (raw === '2x1' || raw === '1x2') return raw;
  return '1x1';
}

export function requiredGlyphPages(palette: CanvasPaletteId, packing: CanvasPacking): number {
  const { rgb } = resolveCanvasPalette(palette);
  const count = packing === '1x1' ? rgb.length : rgb.length * rgb.length;
  return Math.ceil(count / 256);
}

/**
 * Ensures every glyph pixel is non-zero opaque (`alpha = 255`, `max(1, channel)`) so
 * Bedrock's bitmap font width scanner never trims dark/black pixels into narrower glyphs.
 */
function opaqueGlyphRgb(rgb: RgbTriplet): [number, number, number, number] {
  return [Math.max(1, rgb[0]), Math.max(1, rgb[1]), Math.max(1, rgb[2]), 255];
}

/**
 * Emits `font/glyph_<HEX>.png` texture atlas sheets under `<rpDir>/font/` for the given canvas spec.
 */
export function writeCanvasGlyphSheets(
  rpDir: string,
  spec: Pick<BakedCanvasSpec, 'palette' | 'paletteRgb' | 'packing' | 'glyphPage' | 'cellPx'>,
): string[] {
  const { paletteRgb, packing, glyphPage, cellPx } = spec;
  const pageCount = requiredGlyphPages(spec.palette, packing);
  if (glyphPage < 0xe0 || glyphPage + pageCount - 1 > 0xf8) {
    throw new Error(
      `Canvas glyph page 0x${glyphPage.toString(16).toUpperCase()} (+${pageCount} pages) exceeds Bedrock BMP PUA range 0xE0..0xF8.`,
    );
  }
  const nColors = paletteRgb.length;
  if (packing !== '1x1' && nColors > 64) {
    throw new Error(
      `Packed canvas mode '${packing}' supports up to 64 colors (got ${nColors}; use 'doom16', 'rgb16', 'doom32', or 'doom64').`,
    );
  }

  const fontDir = path.join(rpDir, 'font');
  fs.mkdirSync(fontDir, { recursive: true });
  const sheetPx = cellPx * 16;
  const half = Math.floor(cellPx / 2);
  const relPaths: string[] = [];

  for (let p = 0; p < pageCount; p++) {
    const pageId = glyphPage + p;
    const hex = pageId.toString(16).toUpperCase().padStart(2, '0');
    const rel = `font/glyph_${hex}.png`;
    const baseCode = p * 256;

    const pngBuf = makeRgbaPng(sheetPx, sheetPx, (x, y) => {
      const gx = Math.floor(x / cellPx);
      const gy = Math.floor(y / cellPx);
      const glyphIdx = baseCode + gy * 16 + gx;

      if (packing === '1x1') {
        const c = paletteRgb[glyphIdx % nColors];
        return opaqueGlyphRgb(c);
      }

      const maxPacked = nColors * nColors;
      const safeIdx = glyphIdx < maxPacked ? glyphIdx : 0;
      const cA = paletteRgb[Math.floor(safeIdx / nColors)];
      const cB = paletteRgb[safeIdx % nColors];
      if (packing === '2x1') {
        const lx = x % cellPx;
        return opaqueGlyphRgb(lx < half ? cA : cB);
      }
      const ly = y % cellPx;
      return opaqueGlyphRgb(ly < half ? cA : cB);
    });

    fs.writeFileSync(path.join(rpDir, rel), pngBuf);
    relPaths.push(rel);
  }

  return relPaths;
}

const round2 = (n: number): number => Math.round(n * 100) / 100;

export interface TileLayoutResult {
  glyphCols: number;
  glyphRows: number;
  maxGlyphsPerLine: number;
  maxLinesPerSlot: number;
  tileCols: number;
  tileRows: number;
  tiles: BakedCanvasTile[];
  bankCtrlSlot?: number;
  bankTags?: readonly [string, string];
  bankTiles?: [BakedCanvasTile[][], BakedCanvasTile[][]];
  holdTiles?: BakedCanvasTile[];
}

export function computeCanvasTileLayout(opts: {
  width: number;
  height: number;
  packing: CanvasPacking;
  useLore: boolean;
  loreOnly?: boolean;
  subframes?: 1 | 2 | 3;
  maxGlyphsPerLine?: number;
  maxLinesPerSlot?: number;
  allocateSlot: () => number;
  allocateTagIndex: () => number;
}): TileLayoutResult {
  const pxW = opts.packing === '2x1' ? 2 : 1;
  const pxH = opts.packing === '1x2' ? 2 : 1;
  const glyphCols = Math.ceil(opts.width / pxW);
  const glyphRows = Math.ceil(opts.height / pxH);

  let maxGlyphsPerLine: number;
  let maxLinesPerSlot: number;
  if (opts.useLore) {
    const maxColsCap = opts.loreOnly ? 320 : 80;
    const defaultCols = opts.loreOnly ? 160 : DEFAULT_MAX_GLYPHS_PER_LINE;
    const defaultLines = opts.loreOnly ? 100 : DEFAULT_MAX_LINES_PER_SLOT;
    maxGlyphsPerLine = Math.max(1, Math.min(maxColsCap, Math.round(opts.maxGlyphsPerLine ?? defaultCols)));
    maxLinesPerSlot = Math.max(1, Math.min(100, Math.round(opts.maxLinesPerSlot ?? defaultLines)));
  } else {
    maxGlyphsPerLine = Math.max(1, Math.min(80, Math.round(opts.maxGlyphsPerLine ?? 24)));
    const perRowBytes = 4 + maxGlyphsPerLine * 3;
    const fitRows = Math.max(1, Math.floor((255 - 12 + 4) / perRowBytes));
    maxLinesPerSlot = Math.max(1, Math.min(fitRows, Math.round(opts.maxLinesPerSlot ?? fitRows)));
  }

  const tileCols = Math.ceil(glyphCols / maxGlyphsPerLine);
  const tileRows = Math.ceil(glyphRows / maxLinesPerSlot);
  const subframes: 1 | 2 | 3 = opts.subframes === 2 || opts.subframes === 3 ? opts.subframes : 1;

  const allocGrid = (reserveBankTags: boolean): BakedCanvasTile[] => {
    const grid: BakedCanvasTile[] = [];
    for (let tr = 0; tr < tileRows; tr++) {
      const y = tr * maxLinesPerSlot;
      const rows = Math.min(maxLinesPerSlot, glyphRows - y);
      for (let tc = 0; tc < tileCols; tc++) {
        const x = tc * maxGlyphsPerLine;
        const cols = Math.min(maxGlyphsPerLine, glyphCols - x);
        const slot = opts.allocateSlot();
        const tagIdx = opts.allocateTagIndex();
        if (reserveBankTags && tagIdx >= 97) {
          throw new Error(`Exceeded maximum unique canvas tile tag index (<97 when using Ping-Pong subframes): ${tagIdx}`);
        }
        grid.push({
          slot,
          tileCol: tc,
          tileRow: tr,
          x,
          y,
          cols,
          rows,
          tag: encodeTag('c', tagIdx),
        });
      }
    }
    return grid;
  };

  if (subframes === 1) {
    return {
      glyphCols,
      glyphRows,
      maxGlyphsPerLine,
      maxLinesPerSlot,
      tileCols,
      tileRows,
      tiles: allocGrid(false),
    };
  }

  const holdTiles = allocGrid(true);
  const bankTiles: [BakedCanvasTile[][], BakedCanvasTile[][]] = [[], []];
  for (let b = 0; b < 2; b++) {
    for (let sf = 0; sf < subframes; sf++) {
      bankTiles[b].push(allocGrid(true));
    }
  }
  const bankCtrlSlot = opts.allocateSlot();
  const bankTags: [string, string] = [encodeTag('c', 98), encodeTag('c', 99)];

  return {
    glyphCols,
    glyphRows,
    maxGlyphsPerLine,
    maxLinesPerSlot,
    tileCols,
    tileRows,
    tiles: bankTiles[0][0],
    bankCtrlSlot,
    bankTags,
    bankTiles,
    holdTiles,
  };
}

/**
 * Emits cumulative native JsonUI `offset` shutter animations for 2x or 3x 60fps Ping-Pong subframes
 * inside a newly mounted `collection_panel` factory bank (`sf=0` stays grounded; `sf>=1` wait off-screen
 * while shaping text then layer opaquely on top without off-screen jumps).
 */
export function compileCanvasSubframeAnimations(ns: string, subframes: 2 | 3): Record<string, unknown> {
  if (subframes === 2) {
    return {
      cv_sf0_a: {
        anim_type: 'offset',
        from: [0, 0],
        to: [0, 0],
        duration: 10.0,
      },
      cv_sf1_a: {
        anim_type: 'offset',
        from: ['500%', 0],
        to: ['500%', 0],
        duration: 0.025,
        next: `@${ns}.cv_sf1_b`,
      },
      cv_sf1_b: {
        anim_type: 'offset',
        from: [0, 0],
        to: [0, 0],
        duration: 10.0,
      },
    };
  }
  return {
    cv_sf0_a: {
      anim_type: 'offset',
      from: [0, 0],
      to: [0, 0],
      duration: 10.0,
    },
    cv_sf1_a: {
      anim_type: 'offset',
      from: ['500%', 0],
      to: ['500%', 0],
      duration: 0.0167,
      next: `@${ns}.cv_sf1_b`,
    },
    cv_sf1_b: {
      anim_type: 'offset',
      from: [0, 0],
      to: [0, 0],
      duration: 10.0,
    },
    cv_sf2_a: {
      anim_type: 'offset',
      from: ['500%', 0],
      to: ['500%', 0],
      duration: 0.0333,
      next: `@${ns}.cv_sf2_b`,
    },
    cv_sf2_b: {
      anim_type: 'offset',
      from: [0, 0],
      to: [0, 0],
      duration: 10.0,
    },
  };
}

function makeCanvasTileLabelControls(
  spec: BakedCanvasSpec,
  tileTag: string,
  collectionName: string,
  primaryLayer: number,
  gapLayer: number,
): Array<Record<string, unknown>> {
  const gapOffsetX = Math.max(0.5, round2(spec.fontScale));
  const fontType = spec.fontType ?? 'default';
  const bindings = [
    {
      binding_name: '#hover_text',
      binding_type: 'collection',
      binding_collection_name: collectionName,
      binding_condition: 'always',
    },
    {
      binding_type: 'view',
      source_property_name: `(not ((#hover_text - '${tileTag}') = #hover_text))`,
      target_property_name: '#visible',
    },
  ];

  const makeLabel = (layer: number, extra: Record<string, unknown> = {}) => ({
    type: 'label',
    text: '#hover_text',
    color: [1, 1, 1],
    font_type: fontType,
    font_size: 'normal',
    font_scale_factor: spec.fontScale,
    line_padding: spec.linePadding,
    shadow: false,
    localize: false,
    enable_profanity_filter: false,
    text_alignment: 'left',
    anchor_from: 'top_left',
    anchor_to: 'top_left',
    size: ['200%', '200%'],
    layer,
    bindings,
    ...extra,
  });

  const controls: Array<Record<string, unknown>> = [{ primary: makeLabel(primaryLayer) }];
  if (spec.gapFill) {
    controls.push({ gap_lbl: makeLabel(gapLayer, { offset: [gapOffsetX, 0] }) });
  }
  return controls;
}

function tileVisibleBindings(tileTag: string, collectionName: string): Array<Record<string, unknown>> {
  return [
    {
      binding_name: '#hover_text',
      binding_type: 'collection',
      binding_collection_name: collectionName,
      binding_condition: 'always',
    },
    {
      binding_type: 'view',
      source_property_name: `(not ((#hover_text - '${tileTag}') = #hover_text))`,
      target_property_name: '#visible',
    },
  ];
}

function computeLoreYOffset(spec: BakedCanvasSpec): number {
  return spec.loreOnly ? -round2((10 + spec.linePadding) * spec.fontScale) : 0;
}

/**
 * Emits `cv_<canvasId>_bank_0` and `cv_<canvasId>_bank_1` JsonUI templates instantiated by the
 * `collection_panel` factory when `spec.subframes > 1`. Each subframe binds its slots via an explicit
 * `rebind_stack` -> `rebind_slot` and gates an opaque backdrop + labels on the tile tag.
 */
export function buildCanvasSubframeTemplates(
  ns: string,
  spec: BakedCanvasSpec,
  aspectPctX: string,
  texRelBase: string,
  collectionName = 'container_items',
): Record<string, unknown> {
  if (!spec.subframes || spec.subframes <= 1 || !spec.bankTiles) return {};
  const templates: Record<string, unknown> = {};
  const loreYOff = computeLoreYOffset(spec);

  for (let b = 0; b < 2; b++) {
    const bankFrames = spec.bankTiles[b];
    const rebindSlots: Array<Record<string, unknown>> = [];

    for (let sf = 0; sf < bankFrames.length; sf++) {
      const grid = bankFrames[sf];
      for (let tileIdx = 0; tileIdx < grid.length; tileIdx++) {
        const tile = grid[tileIdx];
        const tileOffX = round2(tile.offsetXGui ?? tile.x * 9 * spec.fontScale);
        const tileOffY = round2((tile.offsetYGui ?? tile.y * (10 + spec.linePadding) * spec.fontScale) + loreYOff);
        const labelControls = makeCanvasTileLabelControls(spec, tile.tag, collectionName, 1, 1);

        const moverControls: Array<Record<string, unknown>> = [];
        if (tileIdx === 0 && sf > 0) {
          moverControls.push({
            bg_cover: {
              type: 'image',
              texture: `${texRelBase}/screen_fill`,
              keep_ratio: false,
              size: ['100%', '100%'],
              anchor_from: 'top_left',
              anchor_to: 'top_left',
              layer: 0,
            },
          });
        }
        moverControls.push({
          tile_pos: {
            type: 'panel',
            anchor_from: 'top_left',
            anchor_to: 'top_left',
            offset: [tileOffX, tileOffY],
            size: ['100%', '100%'],
            clips_children: false,
            controls: labelControls,
          },
        });

        rebindSlots.push({
          [`rebind_${String(tile.slot).padStart(2, '0')}`]: {
            type: 'panel',
            size: ['100%', 0],
            clips_children: false,
            collection_index: tile.slot,
            controls: [
              {
                canvas_frame: {
                  type: 'panel',
                  size: ['100%', aspectPctX],
                  anchor_from: 'top_left',
                  anchor_to: 'top_left',
                  controls: [
                    {
                      canvas_clip: {
                        type: 'panel',
                        anchor_from: 'top_left',
                        anchor_to: 'top_left',
                        offset: [spec.xPct, spec.yPct],
                        size: [spec.wPct, spec.hPct],
                        clips_children: true,
                        layer: 6 + sf * 2,
                        bindings: tileVisibleBindings(tile.tag, collectionName),
                        controls: [
                          {
                            mover: {
                              type: 'panel',
                              anchor_from: 'top_left',
                              anchor_to: 'top_left',
                              size: ['100%', '100%'],
                              offset: `@${ns}.cv_sf${sf}_a`,
                              disable_anim_fast_forward: true,
                              clips_children: false,
                              controls: moverControls,
                            },
                          },
                        ],
                      },
                    },
                  ],
                },
              },
            ],
          },
        });
      }
    }

    templates[`cv_${spec.canvasId}_bank_${b}`] = {
      type: 'panel',
      size: ['100%', '100%'],
      anchor_from: 'top_left',
      anchor_to: 'top_left',
      clips_children: false,
      controls: [
        {
          rebind_stack: {
            type: 'stack_panel',
            orientation: 'vertical',
            anchor_from: 'top_left',
            anchor_to: 'top_left',
            size: ['100%', '100%'],
            clips_children: false,
            collection_name: collectionName,
            controls: rebindSlots,
          },
        },
      ],
    };
  }

  return templates;
}

function buildDirectTileSlotControl(
  spec: BakedCanvasSpec,
  tile: BakedCanvasTile,
  aspectPctX: string,
  collectionName: string,
  layer: number,
  gapLayer: number,
): Record<string, unknown> {
  const loreYOff = computeLoreYOffset(spec);
  const tileOffX = round2(tile.offsetXGui ?? tile.x * 9 * spec.fontScale);
  const tileOffY = round2((tile.offsetYGui ?? tile.y * (10 + spec.linePadding) * spec.fontScale) + loreYOff);
  const hasExplicitOffsets = tile.offsetXGui !== undefined || tile.offsetYGui !== undefined || spec.loreOnly;
  const clipX = hasExplicitOffsets ? spec.xPct : (tile.xPct ?? spec.xPct);
  const clipY = hasExplicitOffsets ? spec.yPct : (tile.yPct ?? spec.yPct);
  const clipW = hasExplicitOffsets ? spec.wPct : (tile.wPct ?? spec.wPct);
  const clipH = hasExplicitOffsets ? spec.hPct : (tile.hPct ?? spec.hPct);
  const tileControls = makeCanvasTileLabelControls(spec, tile.tag, collectionName, layer, gapLayer);

  const innerControls: Array<Record<string, unknown>> = hasExplicitOffsets
    ? [
        {
          tile_pos: {
            type: 'panel',
            anchor_from: 'top_left',
            anchor_to: 'top_left',
            offset: [tileOffX, tileOffY],
            size: ['100%', '100%'],
            clips_children: false,
            controls: tileControls,
          },
        },
      ]
    : tileControls;

  return {
    [`slot_${String(tile.slot).padStart(2, '0')}`]: {
      type: 'panel',
      size: ['100%', 0],
      clips_children: false,
      collection_index: tile.slot,
      controls: [
        {
          canvas_frame: {
            type: 'panel',
            size: ['100%', aspectPctX],
            anchor_from: 'top_left',
            anchor_to: 'top_left',
            controls: [
              {
                tile_clip: {
                  type: 'panel',
                  anchor_from: 'top_left',
                  anchor_to: 'top_left',
                  offset: [clipX, clipY],
                  size: [clipW, clipH],
                  clips_children: true,
                  layer,
                  controls: innerControls,
                },
              },
            ],
          },
        },
      ],
    },
  };
}

/**
 * Builds `inv_stack` slot controls for one `[data-canvas]` widget.
 * In single-frame mode, emits one direct slot panel per tile; in `subframes > 1` Ping-Pong mode,
 * emits Layer-5 non-factory Hold Fallback slots plus the `bankCtrlSlot` factory hosts.
 */
export function buildCanvasSlotControls(
  ns: string,
  spec: BakedCanvasSpec,
  aspectPctX: string,
  collectionName = 'container_items',
): Array<Record<string, unknown>> {
  if (!spec.subframes || spec.subframes <= 1 || !spec.bankTiles || spec.bankCtrlSlot === undefined || !spec.bankTags) {
    return spec.tiles.map((tile) => buildDirectTileSlotControl(spec, tile, aspectPctX, collectionName, 6, 5));
  }

  const controls: Array<Record<string, unknown>> = [];
  const holdGrid = spec.holdTiles && spec.holdTiles.length > 0 ? spec.holdTiles : spec.bankTiles[0][spec.subframes - 1];
  for (const tile of holdGrid) {
    controls.push(buildDirectTileSlotControl(spec, tile, aspectPctX, collectionName, 5, 5));
  }

  controls.push({
    [`slot_${String(spec.bankCtrlSlot).padStart(2, '0')}`]: {
      type: 'panel',
      size: ['100%', 0],
      clips_children: false,
      collection_index: spec.bankCtrlSlot,
      controls: ([0, 1] as const).map((b) => {
        const cid = `${spec.canvasId}_bank_${b}`;
        return {
          [`bank_${b}_host`]: {
            type: 'collection_panel',
            size: ['100%', aspectPctX],
            anchor_from: 'top_left',
            anchor_to: 'top_left',
            clips_children: false,
            layer: 6,
            property_bag: {
              '#if_true': [cid],
              '#if_false': [],
            },
            factory: {
              name: `cv_${spec.canvasId}_factory_${b}`,
              control_ids: {
                [cid]: `${cid}@${ns}.cv_${spec.canvasId}_bank_${b}`,
              },
            },
            bindings: [
              {
                binding_name: '#hover_text',
                binding_type: 'collection',
                binding_collection_name: collectionName,
                binding_condition: 'always',
              },
              {
                binding_type: 'view',
                source_property_name: `(not ((#hover_text - '${spec.bankTags![b]}') = #hover_text))`,
                target_property_name: '#result',
              },
              {
                binding_type: 'view',
                source_property_name: "('#if_' + #result)",
                target_property_name: '#collection_length',
              },
            ],
          },
        };
      }),
    },
  });

  return controls;
}
