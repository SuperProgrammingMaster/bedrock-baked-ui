// Pure TypeScript live glyph framebuffer runtime helpers for bedrock-baked-ui.
// Zero Node.js and zero `@minecraft/*` imports so it runs both inside BDS QuickJS and Node.js.

import type { BakedCanvasSpec, BakedCanvasTile, BakedCanvasTilePayload } from '../types.js';

const BAYER_4X4 = [
  0, 8, 2, 10,
  12, 4, 14, 6,
  3, 11, 1, 9,
  15, 7, 13, 5,
];

const GLYPH_CHAR_TABLES = new Map<number, string[]>();

function getGlyphCharTable(baseCp: number, count: number): string[] {
  const key = (baseCp << 16) | count;
  let tbl = GLYPH_CHAR_TABLES.get(key);
  if (!tbl) {
    tbl = new Array<string>(count);
    for (let i = 0; i < count; i++) {
      tbl[i] = String.fromCharCode(baseCp + i);
    }
    GLYPH_CHAR_TABLES.set(key, tbl);
  }
  return tbl;
}

/**
 * Builds a 32,768-entry RGB555 -> palette index lookup table for O(1) per-pixel quantization.
 */
export function buildRgb555Lut(paletteRgb: readonly (readonly [number, number, number])[]): Uint8Array {
  const lut = new Uint8Array(32 * 32 * 32);
  const len = paletteRgb.length;
  for (let r5 = 0; r5 < 32; r5++) {
    const r = (r5 << 3) | (r5 >> 2);
    for (let g5 = 0; g5 < 32; g5++) {
      const g = (g5 << 3) | (g5 >> 2);
      for (let b5 = 0; b5 < 32; b5++) {
        const b = (b5 << 3) | (b5 >> 2);
        let bestIdx = 0;
        let bestDist = 0x7fffffff;
        for (let i = 0; i < len; i++) {
          const p = paletteRgb[i];
          const dr = r - p[0];
          const dg = g - p[1];
          const db = b - p[2];
          // Weighted RGB distance preserves human sensitivity to green/red skin & brick tones
          const dist = 3 * dr * dr + 4 * dg * dg + 2 * db * db;
          if (dist < bestDist) {
            bestDist = dist;
            bestIdx = i;
          }
        }
        lut[(r5 << 10) | (g5 << 5) | b5] = bestIdx;
      }
    }
  }
  return lut;
}

/** Quantizes a single `[r, g, b]` pixel through a precomputed RGB555 lookup table. */
export function quantizeRgb555(lut: Uint8Array, r: number, g: number, b: number): number {
  return lut[((r & 0xf8) << 7) | ((g & 0xf8) << 2) | (b >> 3)];
}

/**
 * Thresholded 4x4 Bayer ordered dithering over RGB555 LUT.
 * Preserves flat exact regions (low quantization error) without checkerboard artifacts while smoothly
 * trading subpixel variance across gradients in 32/64-color palettes.
 */
export function quantizeRgb555Dithered(
  lut: Uint8Array,
  paletteRgb: readonly (readonly [number, number, number])[],
  x: number,
  y: number,
  r: number,
  g: number,
  b: number,
  strength = 10,
): number {
  const baseIdx = lut[((r & 0xf8) << 7) | ((g & 0xf8) << 2) | (b >> 3)];
  if (strength <= 0) return baseIdx;
  const p = paletteRgb[baseIdx];
  if (p) {
    const dr = r - p[0];
    const dg = g - p[1];
    const db = b - p[2];
    if (dr * dr + dg * dg + db * db <= 36) return baseIdx;
  }
  const bayer = BAYER_4X4[((y & 3) << 2) | (x & 3)];
  const delta = (((bayer - 7.5) * strength) >> 3) | 0;
  const rr = Math.max(0, Math.min(255, r + delta));
  const gg = Math.max(0, Math.min(255, g + delta));
  const bb = Math.max(0, Math.min(255, b + delta));
  return lut[((rr & 0xf8) << 7) | ((gg & 0xf8) << 2) | (bb >> 3)];
}

/** Encodes a full `spec.width * spec.height` indexed palette buffer into the specified canvas tile list. */
export function encodeCanvasTilesForSet(
  spec: BakedCanvasSpec,
  tiles: readonly BakedCanvasTile[],
  indexedPixels: Uint8Array,
): BakedCanvasTilePayload[] {
  const nColors = spec.paletteRgb.length;
  const baseCp = spec.glyphPage << 8;
  const glyphCount = spec.packing === '1x1' ? nColors : nColors * nColors;
  const charTbl = getGlyphCharTable(baseCp, glyphCount);
  const w = spec.width;
  const h = spec.height;
  const out: BakedCanvasTilePayload[] = new Array<BakedCanvasTilePayload>(tiles.length);

  for (let ti = 0; ti < tiles.length; ti++) {
    const tile = tiles[ti];
    const lines = new Array<string>(tile.rows);
    for (let dy = 0; dy < tile.rows; dy++) {
      const gy = tile.y + dy;
      let rowStr = '';

      if (spec.packing === '1x1') {
        const rowOff = gy * w + tile.x;
        for (let dx = 0; dx < tile.cols; dx++) {
          const c = indexedPixels[rowOff + dx] ?? 0;
          rowStr += charTbl[c < nColors ? c : c % nColors];
        }
      } else if (spec.packing === '2x1') {
        const rowOff = gy * w + tile.x * 2;
        for (let dx = 0; dx < tile.cols; dx++) {
          const px = tile.x * 2 + dx * 2;
          const rawA = indexedPixels[rowOff + dx * 2] ?? 0;
          const rawB = px + 1 < w ? (indexedPixels[rowOff + dx * 2 + 1] ?? 0) : 0;
          const cA = rawA < nColors ? rawA : rawA % nColors;
          const cB = rawB < nColors ? rawB : rawB % nColors;
          rowStr += charTbl[cA * nColors + cB];
        }
      } else {
        // '1x2': top pixel + bottom pixel
        const pyTop = gy * 2;
        const pyBot = pyTop + 1;
        const topOff = pyTop * w + tile.x;
        const botOff = pyBot * w + tile.x;
        for (let dx = 0; dx < tile.cols; dx++) {
          const rawA = indexedPixels[topOff + dx] ?? 0;
          const rawB = pyBot < h ? (indexedPixels[botOff + dx] ?? 0) : 0;
          const cA = rawA < nColors ? rawA : rawA % nColors;
          const cB = rawB < nColors ? rawB : rawB % nColors;
          rowStr += charTbl[cA * nColors + cB];
        }
      }

      lines[dy] = rowStr;
    }

    if (spec.useLore) {
      if (spec.loreOnly) {
        out[ti] = {
          slot: tile.slot,
          nameTag: `${tile.tag} `,
          lore: lines.map((l) => `§r${l}`),
        };
      } else {
        out[ti] = {
          slot: tile.slot,
          nameTag: `${tile.tag}§r${lines[0] ?? ''}`,
          ...(lines.length > 1 ? { lore: lines.slice(1).map((l) => `§r${l}`) } : {}),
        };
      }
    } else {
      out[ti] = {
        slot: tile.slot,
        nameTag: `${tile.tag}§r${lines.join('\n§r')}`,
      };
    }
  }

  return out;
}

/** Encodes a full `spec.width * spec.height` indexed palette buffer into Bedrock slot payloads. */
export function encodeCanvasIndexed(spec: BakedCanvasSpec, indexedPixels: Uint8Array): BakedCanvasTilePayload[] {
  return encodeCanvasTilesForSet(spec, spec.tiles, indexedPixels);
}

/**
 * Encodes a multi-subframe Ping-Pong burst for one alternating bank (`0` or `1`), diffs against that
 * bank's previous payloads, and appends `bankCtrl` LAST so data slots settle before the UI flips banks.
 */
export function encodeCanvasBurst(
  spec: BakedCanvasSpec,
  bankIdx: 0 | 1,
  indexedFrames: readonly Uint8Array[],
  prevBankTiles?: readonly BakedCanvasTilePayload[],
  holdFrame?: Uint8Array,
  prevHoldTiles?: readonly BakedCanvasTilePayload[],
): {
  tiles: BakedCanvasTilePayload[];
  nextBankTiles: BakedCanvasTilePayload[];
  nextHoldTiles?: BakedCanvasTilePayload[];
  bankCtrl: BakedCanvasTilePayload;
} {
  if (!spec.subframes || spec.subframes <= 1 || !spec.bankTiles || spec.bankCtrlSlot === undefined || !spec.bankTags) {
    throw new Error(`Canvas '${spec.canvasId}' is not configured with Ping-Pong subframes.`);
  }
  if (indexedFrames.length === 0) {
    throw new Error(`encodeCanvasBurst requires at least 1 frame.`);
  }
  const bankGridList = spec.bankTiles[bankIdx];
  const nextBankTiles: BakedCanvasTilePayload[] = [];
  for (let sf = 0; sf < bankGridList.length; sf++) {
    const frameIdx = Math.min(sf, indexedFrames.length - 1);
    const encoded = encodeCanvasTilesForSet(spec, bankGridList[sf], indexedFrames[frameIdx]);
    for (const p of encoded) nextBankTiles.push(p);
  }
  const outTiles = diffCanvasTiles(prevBankTiles, nextBankTiles);

  let nextHoldTiles: BakedCanvasTilePayload[] | undefined;
  if (spec.holdTiles && spec.holdTiles.length > 0 && holdFrame) {
    nextHoldTiles = encodeCanvasTilesForSet(spec, spec.holdTiles, holdFrame);
    const dirtyHold = diffCanvasTiles(prevHoldTiles, nextHoldTiles);
    for (const t of dirtyHold) outTiles.push(t);
  }

  const bankCtrl: BakedCanvasTilePayload = {
    slot: spec.bankCtrlSlot,
    nameTag: spec.bankTags[bankIdx],
  };
  outTiles.push(bankCtrl);
  return {
    tiles: outTiles,
    nextBankTiles,
    ...(nextHoldTiles ? { nextHoldTiles } : {}),
    bankCtrl,
  };
}

/**
 * Encodes a single frame directly into `spec.holdTiles` (or `spec.tiles`) and unmounts Ping-Pong
 * factories with `§c§9§7` on `bankCtrlSlot` for guaranteed zero-flicker 20 FPS fallback mode.
 */
export function encodeCanvasDirectHold(
  spec: BakedCanvasSpec,
  framePixels: Uint8Array,
  prevHoldTiles?: readonly BakedCanvasTilePayload[],
): {
  tiles: BakedCanvasTilePayload[];
  nextHoldTiles: BakedCanvasTilePayload[];
  bankCtrl?: BakedCanvasTilePayload;
} {
  const targetTiles = spec.holdTiles && spec.holdTiles.length > 0 ? spec.holdTiles : spec.tiles;
  const nextHoldTiles = encodeCanvasTilesForSet(spec, targetTiles, framePixels);
  const outTiles = diffCanvasTiles(prevHoldTiles, nextHoldTiles);
  let bankCtrl: BakedCanvasTilePayload | undefined;
  if (spec.bankCtrlSlot !== undefined) {
    bankCtrl = { slot: spec.bankCtrlSlot, nameTag: '§c§9§7' };
    outTiles.push(bankCtrl);
  }
  return {
    tiles: outTiles,
    nextHoldTiles,
    ...(bankCtrl ? { bankCtrl } : {}),
  };
}

/** Quantizes an RGB24 (`stride=3`) or RGBA32 (`stride=4`) pixel buffer and encodes canvas tile payloads. */
export function encodeCanvasRgb(
  spec: BakedCanvasSpec,
  rgb: Uint8Array,
  stride: 3 | 4 = 3,
  lut?: Uint8Array,
): BakedCanvasTilePayload[] {
  const table = lut ?? buildRgb555Lut(spec.paletteRgb);
  const total = spec.width * spec.height;
  const indexed = new Uint8Array(total);
  for (let i = 0, p = 0; i < total; i++, p += stride) {
    indexed[i] = table[((rgb[p] & 0xf8) << 7) | ((rgb[p + 1] & 0xf8) << 2) | (rgb[p + 2] >> 3)];
  }
  return encodeCanvasIndexed(spec, indexed);
}

/** Generates blank (color index 0) tile payloads for initializing empty canvas slots. */
export function buildBlankCanvasTiles(spec: BakedCanvasSpec): BakedCanvasTilePayload[] {
  const blank = new Uint8Array(spec.width * spec.height);
  if (spec.subframes && spec.subframes > 1 && spec.bankTiles && spec.bankCtrlSlot !== undefined && spec.bankTags) {
    const out: BakedCanvasTilePayload[] = [];
    if (spec.holdTiles && spec.holdTiles.length > 0) {
      out.push(...encodeCanvasTilesForSet(spec, spec.holdTiles, blank));
    }
    for (let b = 0; b < 2; b++) {
      for (const grid of spec.bankTiles[b]) {
        out.push(...encodeCanvasTilesForSet(spec, grid, blank));
      }
    }
    out.push({ slot: spec.bankCtrlSlot, nameTag: spec.bankTags[0] });
    return out;
  }
  return encodeCanvasIndexed(spec, blank);
}

function tileEqual(a: BakedCanvasTilePayload | undefined, b: BakedCanvasTilePayload): boolean {
  if (!a || a.slot !== b.slot || a.nameTag !== b.nameTag) return false;
  const la = a.lore;
  const lb = b.lore;
  const lenA = la?.length ?? 0;
  const lenB = lb?.length ?? 0;
  if (lenA !== lenB) return false;
  for (let i = 0; i < lenA; i++) {
    if (la![i] !== lb![i]) return false;
  }
  return true;
}

/** Returns only the canvas tiles whose `nameTag` or `lore` changed relative to `prev`. */
export function diffCanvasTiles(
  prev: readonly BakedCanvasTilePayload[] | undefined,
  next: readonly BakedCanvasTilePayload[],
): BakedCanvasTilePayload[] {
  if (!prev || prev.length === 0) return [...next];
  const prevBySlot = new Map<number, BakedCanvasTilePayload>();
  for (const t of prev) prevBySlot.set(t.slot, t);
  const changed: BakedCanvasTilePayload[] = [];
  for (const t of next) {
    if (!tileEqual(prevBySlot.get(t.slot), t)) {
      changed.push(t);
    }
  }
  return changed;
}

/**
 * Mutable indexed pixel framebuffer with built-in RGB555 LUT quantization and dirty-tile diffing.
 */
export class BakedCanvasBuffer {
  readonly spec: BakedCanvasSpec;
  readonly width: number;
  readonly height: number;
  readonly pixels: Uint8Array;
  readonly lut: Uint8Array;
  private lastEncoded: BakedCanvasTilePayload[] | undefined;

  constructor(spec: BakedCanvasSpec) {
    this.spec = spec;
    this.width = spec.width;
    this.height = spec.height;
    this.pixels = new Uint8Array(spec.width * spec.height);
    this.lut = buildRgb555Lut(spec.paletteRgb);
  }

  clear(colorIndex = 0): void {
    this.pixels.fill(colorIndex);
  }

  setPixel(x: number, y: number, colorIndex: number): void {
    const ix = x | 0;
    const iy = y | 0;
    if (ix < 0 || iy < 0 || ix >= this.width || iy >= this.height) return;
    this.pixels[iy * this.width + ix] = colorIndex;
  }

  setPixelRgb(x: number, y: number, r: number, g: number, b: number): void {
    this.setPixel(x, y, quantizeRgb555(this.lut, r, g, b));
  }

  fillRect(x: number, y: number, w: number, h: number, colorIndex: number): void {
    const x0 = Math.max(0, x | 0);
    const y0 = Math.max(0, y | 0);
    const x1 = Math.min(this.width, (x + w) | 0);
    const y1 = Math.min(this.height, (y + h) | 0);
    for (let yy = y0; yy < y1; yy++) {
      this.pixels.fill(colorIndex, yy * this.width + x0, yy * this.width + x1);
    }
  }

  blitIndexed(src: Uint8Array): void {
    const n = Math.min(this.pixels.length, src.length);
    this.pixels.set(src.subarray(0, n));
  }

  blitRgb(rgb: Uint8Array, stride: 3 | 4 = 3): void {
    const total = this.pixels.length;
    for (let i = 0, p = 0; i < total && p + 2 < rgb.length; i++, p += stride) {
      this.pixels[i] = this.lut[((rgb[p] & 0xf8) << 7) | ((rgb[p + 1] & 0xf8) << 2) | (rgb[p + 2] >> 3)];
    }
  }

  encode(): BakedCanvasTilePayload[] {
    return encodeCanvasIndexed(this.spec, this.pixels);
  }

  encodeDirty(): BakedCanvasTilePayload[] {
    const next = encodeCanvasIndexed(this.spec, this.pixels);
    const dirty = diffCanvasTiles(this.lastEncoded, next);
    this.lastEncoded = next;
    return dirty;
  }

  resetDirty(): void {
    this.lastEncoded = undefined;
  }
}
