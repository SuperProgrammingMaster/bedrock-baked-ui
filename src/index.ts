// Programmatic Node.js API for bedrock-baked-ui.

export * from './types.js';
export { DEFAULT_CONFIG_FILENAME, loadConfig, resolveConfig } from './config.js';
export { bakeSite } from './bakers/site.js';
export { bakeHud } from './bakers/hud.js';
export { validateSiteBake } from './validate.js';
export { startPreviewServer, type PreviewServerOptions } from './preview.js';
export { packAddon, type PackAddonOptions, type PackAddonResult } from './pack.js';
export { scaffoldProject, type InitOptions, type InitResult } from './init.js';
export { findBrowser } from './core/browser.js';
export { encodeTag, isBakedMarkerTag } from './core/tags.js';
export {
  buildModelControl,
  resolveModelLookMode,
  resolveModelRendererKind,
  writePlayerModelHijackFiles,
} from './core/models.js';
export {
  buildCanvasSlotControls,
  buildCanvasSubframeTemplates,
  compileCanvasSubframeAnimations,
  computeCanvasTileLayout,
  DOOM16_PALETTE,
  DOOM32_PALETTE,
  DOOM64_PALETTE,
  DOOM_PALETTE_256,
  RGB16_PALETTE,
  RGB332_PALETTE_256,
  requiredGlyphPages,
  resolveCanvasPacking,
  resolveCanvasPalette,
  writeCanvasGlyphSheets,
} from './core/canvas.js';
export { buildZipBuffer, collectDirZipEntries, type ZipInputEntry } from './core/zip.js';
export {
  decodePng,
  encodeRgbaPng,
  imagesPixelEqual,
  makeRgbaPng,
  optimizePngBuffer,
  readPngDimensions,
  resizeRgba,
  stitchHorizontal,
  type RgbaImage,
} from './core/png.js';
