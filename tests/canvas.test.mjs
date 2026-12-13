import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import * as esbuild from 'esbuild';
import {
  bakeSite,
  decodePng,
  DOOM64_PALETTE,
  loadConfig,
  readPngDimensions,
  scaffoldProject,
  startPreviewServer,
  validateSiteBake,
} from '../dist/index.js';
import {
  BakedCanvasBuffer,
  buildRgb555Lut,
  encodeCanvasBurst,
  encodeCanvasDirectHold,
  quantizeRgb555Dithered,
} from '../dist/runtime/canvas.js';
import { buildInvSlotPlan, createMenuState, isBakedMarkerTag } from '../dist/runtime/sim.js';

const here = path.dirname(fileURLToPath(import.meta.url));
const mockPath = path.join(here, 'fixtures', 'mc_server_mock.mjs');

const mockBundleDir = fs.mkdtempSync(path.join(os.tmpdir(), 'bbui-canvas-menu-'));
const mockBundleFile = path.join(mockBundleDir, 'bundle.mjs');
await esbuild.build({
  stdin: {
    contents: `export * from ${JSON.stringify(path.join(here, '..', 'dist', 'runtime', 'menu.js'))};\nexport * as mc from '@minecraft/server';`,
    resolveDir: here,
    loader: 'js',
  },
  outfile: mockBundleFile,
  bundle: true,
  format: 'esm',
  platform: 'node',
  logLevel: 'silent',
  external: ['@minecraft/server-ui'],
  alias: { '@minecraft/server': mockPath },
});
const { BakedMenuManager, mc } = await import(pathToFileURL(mockBundleFile).href);

test.after(() => {
  fs.rmSync(mockBundleDir, { recursive: true, force: true });
});

test('live [data-canvas] (1x1 doom + 2x1 doom16), containerSize=54, glyph sheets & runtime streaming', async () => {
  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'bedrock-baked-ui-canvas-'));
  try {
    scaffoldProject({
      targetDir: tmpDir,
      namespace: 'cv_ui',
      entityId: 'cv_ui:menu',
      theme: 'neon',
      backend: 'entity',
      includeHud: false,
    });

    const cfgPath = path.join(tmpDir, 'baked-ui.config.json');
    const rawCfg = JSON.parse(fs.readFileSync(cfgPath, 'utf8'));
    rawCfg.site.containerSize = 54;
    fs.writeFileSync(cfgPath, JSON.stringify(rawCfg, null, 2), 'utf8');

    const config = loadConfig(tmpDir);
    assert.equal(config.site.containerSize, 54);

    const html = `<!doctype html>
<html>
<head>
<meta charset="utf-8" />
<style>
  * { box-sizing: border-box; margin: 0; padding: 0; }
  html, body { width: 1056px; height: 594px; background: #0c0a0e; overflow: hidden; }
  #app { position: relative; width: 1056px; height: 594px; background: #0c0a0e; }
  #crt { position: absolute; left: 24px; top: 24px; width: 640px; height: 400px; background: #050507; }
  #mini { position: absolute; left: 700px; top: 24px; width: 320px; height: 120px; background: #111; }
  #status_box { position: absolute; left: 700px; top: 180px; width: 320px; height: 44px; background-color: #161822; color: #f8fafc; }
  .btn { position: absolute; left: 700px; top: 260px; width: 150px; height: 48px; background: #b91c1c; color: #fff; }
  .close { position: absolute; left: 870px; top: 260px; width: 150px; height: 48px; background: #334155; color: #fff; }
</style>
</head>
<body>
<div id="app">
  <div id="crt" data-canvas="screen" data-canvas-width="80" data-canvas-height="50" data-canvas-palette="doom" data-canvas-packing="1x1" data-canvas-max-lines="10"></div>
  <div id="mini" data-canvas="minimap" data-canvas-width="160" data-canvas-height="30" data-canvas-palette="doom16" data-canvas-packing="2x1" data-canvas-glyph-page="0xE6"></div>
  <div id="status_box" data-dyn="status">FPS 20</div>
  <div class="btn" data-hit="fire">FIRE</div>
  <div class="close" data-hit="close" data-special="close">EXIT</div>
</div>
<script>
  window.__BAKE__ = {
    getStateKey: () => 'play',
    setStateKey: () => {},
    clickHit: () => 'play',
    getMeta: () => ({ url: 'baked://play', title: 'Canvas Play' }),
  };
</script>
</body>
</html>`;
    fs.writeFileSync(config.site.entry, html, 'utf8');

    // 1. Preview server includes [data-canvas] inspector and 52-slot budget (54 - 2)
    const srv = await startPreviewServer(config, { port: 0 });
    try {
      const pageHtml = await fetch(srv.url).then((r) => r.text());
      assert.ok(pageHtml.includes('[data-canvas]'));
      assert.ok(pageHtml.includes('var maxBudget = 54 - 2;'));
    } finally {
      await srv.close();
    }

    // 2. Bake verifies 80x50 with max-lines=10 (5 slots) + 160x30 default max-lines=60 (1 slot) = 6 canvas slots
    const res = await bakeSite(config);
    assert.equal(res.canvasCount, 2);
    assert.equal(res.canvasSlotCount, 6);
    assert.equal(res.manifest.containerSize, 54);
    assert.equal(res.manifest.canvases?.screen.glyphPage, 0xe5);
    assert.equal(res.manifest.canvases?.screen.tiles.length, 5);
    assert.equal(res.manifest.canvases?.minimap.tiles.length, 1);
    assert.equal(res.manifest.canvases?.minimap.gapFill, false);
    assert.equal(res.manifest.canvases?.screen.gapFill, true);

    // 3. Entity inventory_size=54, chest_screen patches large_chest_panel, sync_grid uses 54
    const bpEnt = JSON.parse(fs.readFileSync(path.join(config.bpDir, 'entities', 'cv_ui_menu.json'), 'utf8'));
    assert.equal(bpEnt['minecraft:entity'].components['minecraft:inventory'].inventory_size, 54);

    const chestJson = JSON.parse(fs.readFileSync(path.join(config.rpDir, 'ui', 'chest_screen.json'), 'utf8'));
    assert.ok(chestJson.small_chest_panel && chestJson.large_chest_panel);
    assert.equal(chestJson['small_chest_panel/flying_item_renderer'], undefined);
    assert.ok(chestJson['small_chest_panel/root_panel'] && chestJson['small_chest_panel/container_gamepad_helpers']);

    const uiJson = JSON.parse(fs.readFileSync(path.join(config.rpDir, 'ui', 'cv_ui.json'), 'utf8'));
    const keepWrap = uiJson.inv_overlay.controls[0].vanilla_keep_wrap;
    assert.equal(keepWrap.ignored, "($bui_title = '§b§w§n§h')");
    assert.equal(keepWrap.controls[0].entity_ui_hide_vanilla.property_bag['#entity_ui_vanilla_visible'], true);
    const hostCtrl = uiJson.inv_overlay.controls[1].host;
    assert.equal(hostCtrl.ignored, "(not ($bui_title = '§b§w§n§h'))");
    assert.equal(hostCtrl.controls[0].entity_ui_hide_vanilla.property_bag['#entity_ui_vanilla_visible'], false);
    const coverControls = hostCtrl.controls[1].cover.controls;
    assert.equal(coverControls[1].sync_grid.maximum_grid_items, 54);
    assert.ok(coverControls[2]['window@cv_ui.inv_window']);
    assert.equal(coverControls.some((c) => Boolean(c.fit_frame)), false);
    const invWindowControls = uiJson.inv_window.controls;
    assert.equal(invWindowControls.find((c) => c.static_bg)?.static_bg.layer, 1);
    assert.equal(invWindowControls.find((c) => c.static_bg)?.static_bg.bindings, undefined);
    const invStackControls = invWindowControls[0].inv_stack.controls;
    assert.equal(invStackControls.find((c) => c.slot_52), undefined, 'Canvas slots must be isolated out of inv_stack');
    const canvasStackControls = invWindowControls.find((c) => c.canvas_stack)?.canvas_stack.controls;
    assert.ok(canvasStackControls, 'canvas_stack must exist in inv_window');
    const screenSlotCtrl = canvasStackControls.find((c) => c.slot_52)?.slot_52;
    assert.ok(screenSlotCtrl?.controls[0]?.canvas_frame?.controls[0]?.tile_clip, 'Canvas tiles must render inside canvas_stack');
    const uiStr = JSON.stringify(uiJson);
    assert.equal(uiStr.includes('"100%c"'), false, 'Should not use collapsing 100%c stack_panels for canvas tiles');

    // 4. Verify glyph_E5.png (default) & glyph_E6.png are 256x256 and ALL pixels are opaque with RGB >= 1
    for (const rel of ['font/glyph_E5.png', 'font/glyph_E6.png']) {
      const p = path.join(config.rpDir, rel);
      assert.ok(fs.existsSync(p), `${rel} should exist`);
      const buf = fs.readFileSync(p);
      assert.deepEqual(readPngDimensions(buf), { width: 256, height: 256 });
      const decoded = decodePng(buf);
      for (let i = 0; i < decoded.data.length; i += 4) {
        assert.ok(decoded.data[i] >= 1 || decoded.data[i + 1] >= 1 || decoded.data[i + 2] >= 1, 'Glyph pixel RGB must be >= 1');
        assert.equal(decoded.data[i + 3], 255, 'Glyph pixel alpha must be 255');
      }
    }

    // 5. Validator passes and catches missing glyph sheet
    const report = validateSiteBake(config);
    assert.equal(report.ok, true, JSON.stringify(report.issues, null, 2));
    assert.equal(report.stats.canvasCount, 2);
    assert.equal(report.stats.canvasSlotCount, 6);
    assert.equal(report.stats.maxSlotBudget, 45); // 52 - 1 dyn - 6 canvas = 45

    // 6. Runtime BakedCanvasBuffer quantization, Bedrock limit safety, & dirty diffing
    const screenSpec = res.manifest.canvases.screen;
    const buf = new BakedCanvasBuffer(screenSpec);
    for (let y = 0; y < 50; y++) {
      for (let x = 0; x < 80; x++) {
        buf.setPixelRgb(x, y, (x * 3) & 255, (y * 5) & 255, 40);
      }
    }
    const first = buf.encodeDirty();
    assert.equal(first.length, 5);
    for (const tile of first) {
      assert.ok(Buffer.byteLength(tile.nameTag, 'utf8') <= 255, 'Tile nameTag must fit 255 UTF-8 bytes');
      assert.equal(isBakedMarkerTag(tile.nameTag), true);
      assert.ok((tile.lore?.length ?? 0) <= 100, 'Lore line count <= 100');
      for (const line of tile.lore ?? []) {
        assert.ok(line.length <= 1000, 'Lore line <= 1000 chars');
      }
    }
    assert.equal(buf.encodeDirty().length, 0, 'Unchanged buffer emits 0 dirty tiles');

    // Mutate a pixel only inside tile row 2 (y=25) -> exactly 1 dirty tile!
    buf.setPixelRgb(10, 25, 255, 40, 40);
    const second = buf.encodeDirty();
    assert.equal(second.length, 1);
    assert.equal(second[0].slot, screenSpec.tiles[2].slot);

    // 2x1 packing verification on minimap (single seamless slot)
    const miniBuf = new BakedCanvasBuffer(res.manifest.canvases.minimap);
    miniBuf.fillRect(0, 0, 160, 30, 7);
    const miniTiles = miniBuf.encode();
    assert.equal(miniTiles.length, 1);
    assert.equal(miniTiles[0].nameTag.length, '§c§0§5§r'.length + 80);
    assert.equal(miniTiles[0].lore?.length, 29);

    // sim.ts buildInvSlotPlan places canvas tiles
    const st = createMenuState(res.manifest);
    const plan = buildInvSlotPlan(res.manifest, st, { status: 'OK' }, {}, { screen: first });
    const slot53 = plan.find((p) => p.slot === screenSpec.tiles[0].slot);
    assert.equal(slot53?.nameTag, first[0].nameTag);
    assert.deepEqual(slot53?.lore, first[0].lore);

    // 7. BakedMenuManager.syncCanvasTiles preserves async frames across dyn syncContainer refreshes
    mc.setMockContainerSize(54);
    const mgr = new BakedMenuManager(res.manifest, {
      resolveDynamicValues: () => ({ status: `Tick ${mc.system.currentTick}` }),
    });
    mgr.install();
    mc.system.flush();

    const player = new mc.MockPlayer('DoomGuy');
    mc.players.push(player);
    mgr.open(player);
    assert.deepEqual(mgr.getOpenPlayers().map((p) => p.name), ['DoomGuy']);

    const pushed = mgr.syncCanvasTiles(player, first);
    assert.equal(pushed, 5);
    assert.equal(mgr.syncCanvasTiles(player, first), 0, 'Identical tiles skip redundant setItem');

    const menuEntity = mc.allEntities.find((e) => mgr.getOwnerName(e.id) === 'DoomGuy');
    assert.ok(menuEntity);
    assert.equal(menuEntity.container.size, 54);
    assert.equal(menuEntity.container.getItem(screenSpec.tiles[0].slot).nameTag, first[0].nameTag);
    assert.deepEqual(menuEntity.container.getItem(screenSpec.tiles[0].slot).getLore(), first[0].lore);

    // External refresh (e.g. dynRefreshTicks) MUST NOT clobber pushed canvas frames!
    mc.system.currentTick = 20;
    mgr.refresh(player);
    assert.equal(menuEntity.container.getItem(screenSpec.tiles[0].slot).nameTag, first[0].nameTag);
    assert.deepEqual(menuEntity.container.getItem(screenSpec.tiles[0].slot).getLore(), first[0].lore);

    mgr.dispose();
    mc.setMockContainerSize(27);

    // Deleting a glyph sheet fails validation
    fs.rmSync(path.join(config.rpDir, 'font/glyph_E5.png'));
    const badReport = validateSiteBake(config);
    assert.equal(badReport.ok, false);
    assert.ok(badReport.issues.some((i) => i.code === 'MISSING_CANVAS_GLYPH_PNG'));
  } finally {
    fs.rmSync(tmpDir, { recursive: true, force: true });
  }
});

test('doom64 320x100 loreOnly 1-slot + 3-subframe cumulative hold + data-key + multi-click menu sync', async () => {
  assert.equal(DOOM64_PALETTE.length, 64);

  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'bedrock-baked-ui-doom64-'));
  try {
    scaffoldProject({
      targetDir: tmpDir,
      namespace: 'pp_ui',
      entityId: 'pp_ui:cabinet',
      theme: 'neon',
      backend: 'entity',
      includeHud: false,
    });
    const config = loadConfig(tmpDir);
    assert.equal(config.site.containerSize, 27);

    const html = `<!doctype html>
<html>
<head>
<meta charset="utf-8" />
<style>
  * { box-sizing: border-box; margin: 0; padding: 0; }
  html, body { width: 1056px; height: 594px; background: #0c0a0e; overflow: hidden; }
  #app { position: relative; width: 1056px; height: 594px; background: #0c0a0e; }
  #crt { position: absolute; left: 14px; top: 64px; width: 632px; height: 400px; background: #050507; }
  #status_box { position: absolute; left: 16px; top: 530px; width: 640px; height: 40px; background-color: #141019; color: #f8fafc; }
  .btn { position: absolute; left: 700px; top: 80px; width: 150px; height: 50px; background: #dc2626; color: #fff; }
  .fwd { position: absolute; left: 700px; top: 150px; width: 150px; height: 50px; background: #1e293b; color: #fff; }
</style>
</head>
<body>
<div id="app">
  <div id="crt"
       data-canvas="screen"
       data-canvas-width="320"
       data-canvas-height="100"
       data-canvas-palette="doom64"
       data-canvas-packing="2x1"
       data-canvas-cell-px="8"
       data-canvas-lore-only="1"
       data-canvas-subframes="3"
       data-canvas-gap-fill="0"
       data-canvas-scale="0.20"
       data-canvas-line-padding="-1"></div>
  <div id="status_box" data-dyn="status">LIVE</div>
  <div class="btn" data-hit="fire" data-key="button.menu_ok">FIRE</div>
  <div class="fwd" data-hit="forward" data-key="button.menu_up">FWD</div>
</div>
<script>
  window.__BAKE__ = {
    getStateKey: () => 'play',
    setStateKey: () => {},
    clickHit: () => 'play',
    getMeta: () => ({ url: 'baked://pp', title: 'PingPong 60fps' }),
  };
</script>
</body>
</html>`;
    fs.writeFileSync(config.site.entry, html, 'utf8');

    // 1. Bake verifies 16 glyph sheets (0xE5..0xF4), 8 canvas slots (1 hold + 6 bank + 1 ctrl), loreOnly=true, subframes=3
    const res = await bakeSite(config);
    const cv = res.manifest.canvases?.screen;
    assert.ok(cv);
    assert.equal(res.canvasSlotCount, 8);
    assert.equal(cv.loreOnly, true);
    assert.equal(cv.subframes, 3);
    assert.equal(cv.gapFill, false);
    assert.equal(cv.glyphPages.length, 16);
    assert.equal(cv.glyphPages[0], 'font/glyph_E5.png');
    assert.equal(cv.glyphPages[15], 'font/glyph_F4.png');
    assert.equal(cv.holdTiles?.length, 1);
    assert.equal(cv.bankTiles?.[0].length, 3);
    assert.equal(cv.bankTiles?.[1].length, 3);
    assert.ok(cv.bankCtrlSlot !== undefined);
    assert.deepEqual(cv.bankTags, ['§c§9§8', '§c§9§9']);
    assert.deepEqual(readPngDimensions(fs.readFileSync(path.join(config.rpDir, 'font/glyph_F4.png'))), {
      width: 128,
      height: 128,
    });

    // 2. JsonUI uses cumulative subframe animations (no cv_sf0_b/cv_sf1_c jumps), no bg_cover on sf=0, single holdTile, global data-key
    const uiJson = JSON.parse(fs.readFileSync(path.join(config.rpDir, 'ui', 'pp_ui.json'), 'utf8'));
    assert.ok(uiJson.cv_sf0_a && uiJson.cv_sf1_a && uiJson.cv_sf1_b && uiJson.cv_sf2_a && uiJson.cv_sf2_b);
    assert.equal(uiJson.cv_sf0_b, undefined, 'Cumulative layering keeps sf=0 static without cv_sf0_b jump');
    assert.equal(uiJson.cv_sf1_c, undefined, 'Cumulative layering keeps sf=1 static without cv_sf1_c jump');

    const bank0Slots = uiJson.cv_screen_bank_0.controls[0].rebind_stack.controls;
    const sf0MoverControls = Object.values(bank0Slots[0])[0].controls[0].canvas_frame.controls[0].canvas_clip.controls[0].mover.controls;
    assert.equal(sf0MoverControls.some((c) => Boolean(c.bg_cover)), false, 'sf=0 must not draw solid black bg_cover on mount');
    const sf1MoverControls = Object.values(bank0Slots[1])[0].controls[0].canvas_frame.controls[0].canvas_clip.controls[0].mover.controls;
    assert.equal(sf1MoverControls.some((c) => Boolean(c.bg_cover)), true, 'sf>=1 draws opaque bg_cover before revealing');

    const invWindowControls = uiJson.inv_window.controls;
    assert.ok(invWindowControls.find((c) => c.static_bg)?.static_bg, 'Single-state DOOM UI must use unbound static_bg');
    assert.equal(invWindowControls.find((c) => c.static_bg)?.static_bg.bindings, undefined);
    const invStackControls = invWindowControls[0].inv_stack.controls;
    const st00Controls = invStackControls[0].slot_01_state.controls[0].stpanel_00.controls;
    assert.equal(st00Controls.some((c) => Boolean(c.bg)), false, 'Single-state stpanel_00 should omit redundant bg');

    const holdSlot = cv.holdTiles[0].slot;
    assert.equal(invStackControls.find((c) => c[`slot_${String(cv.bankCtrlSlot).padStart(2, '0')}`]), undefined);
    assert.equal(invStackControls.find((c) => c[`slot_${String(holdSlot).padStart(2, '0')}`]), undefined);

    const canvasStackControls = invWindowControls.find((c) => c.canvas_stack)?.canvas_stack.controls;
    assert.ok(canvasStackControls, 'canvas_stack must isolate live canvas controls');
    const ctrlEntry = canvasStackControls.find((c) => c[`slot_${String(cv.bankCtrlSlot).padStart(2, '0')}`]);
    assert.ok(ctrlEntry, 'bankCtrlSlot host control must exist inside canvas_stack');
    assert.ok(canvasStackControls.find((c) => c[`slot_${String(holdSlot).padStart(2, '0')}`]), 'Dedicated holdTile Layer-5 bridge must exist inside canvas_stack');
    assert.equal(
      canvasStackControls.find((c) => c[`slot_${String(cv.bankTiles[0][2][0].slot).padStart(2, '0')}`]),
      undefined,
      'Bank subframes must not render directly inside canvas_stack',
    );

    // Check data-key templates and focused menu_ok removal when global button.menu_ok exists
    assert.equal(uiJson.inv_hitbox_btn.button_mappings.some((m) => m.from_button_id === 'button.menu_ok'), false);
    const upTpl = uiJson['inv_keybtn_button_menu_up@pp_ui.inv_hitbox_btn'];
    assert.ok(upTpl);
    assert.ok(upTpl.button_mappings.some((m) => m.from_button_id === 'button.menu_up' && m.mapping_type === 'global' && m.consume_event === true));

    const report = validateSiteBake(config);
    assert.equal(report.ok, true, JSON.stringify(report.issues, null, 2));
    assert.equal(report.stats.canvasSlotCount, 8);

    // 3. encodeCanvasBurst (with holdFrame bridge) & encodeCanvasDirectHold (§c§9§7)
    const lut = buildRgb555Lut(cv.paletteRgb);
    const dithered = quantizeRgb555Dithered(lut, cv.paletteRgb, 3, 2, 180, 90, 60, 10);
    assert.ok(dithered >= 0 && dithered < 64);

    const f0 = new Uint8Array(320 * 100).fill(5);
    const f1 = new Uint8Array(320 * 100).fill(20);
    const f2 = new Uint8Array(320 * 100).fill(45);
    const fHold = new Uint8Array(320 * 100).fill(2);
    const burstA = encodeCanvasBurst(cv, 0, [f0, f1, f2], undefined, fHold);
    assert.equal(burstA.tiles.length, 5); // 3 subframes + 1 holdTile + bankCtrl LAST
    assert.equal(burstA.tiles[3].slot, holdSlot);
    assert.equal(burstA.tiles[4].slot, cv.bankCtrlSlot);
    assert.equal(burstA.tiles[4].nameTag, '§c§9§8');
    assert.equal(burstA.tiles[0].nameTag, `${cv.bankTiles[0][0][0].tag} `);
    assert.equal(burstA.tiles[0].lore?.length, 100);
    assert.equal(burstA.tiles[0].lore?.[0].length, 2 + 160);

    // Identical repeat burst emits 0 dirty data/hold tiles + only bankCtrl
    const burstARepeat = encodeCanvasBurst(cv, 0, [f0, f1, f2], burstA.nextBankTiles, fHold, burstA.nextHoldTiles);
    assert.equal(burstARepeat.tiles.length, 1);
    assert.equal(burstARepeat.tiles[0].slot, cv.bankCtrlSlot);

    // 20fps Direct Hold mode
    const direct = encodeCanvasDirectHold(cv, f2, burstA.nextHoldTiles);
    assert.equal(direct.tiles.length, 2); // holdTile + §c§9§7 bankCtrl
    assert.equal(direct.tiles[0].slot, holdSlot);
    assert.equal(direct.tiles[1].slot, cv.bankCtrlSlot);
    assert.equal(direct.tiles[1].nameTag, '§c§9§7');

    // 4. BakedMenuManager zero-readback syncCanvasTiles + simultaneous multi-button same-state fast path
    mc.setMockContainerSize(27);
    const clickedHits = [];
    const mgr = new BakedMenuManager(res.manifest, {
      dynRefreshTicks: 10,
      resolveDynamicValues: () => ({ status: `Tick ${mc.system.currentTick}` }),
      onButtonClick: (_p, btn) => clickedHits.push(btn.hitId),
    });
    mgr.install();
    mc.system.flush();

    const player = new mc.MockPlayer('Slayer');
    mc.players.push(player);
    mgr.open(player);
    const menuEntity = mc.allEntities.find((e) => mgr.getOwnerName(e.id) === 'Slayer');
    assert.ok(menuEntity);

    const readSlots = [];
    const origGetItem = menuEntity.container.getItem.bind(menuEntity.container);
    menuEntity.container.getItem = (slot) => {
      readSlots.push(slot);
      return origGetItem(slot);
    };

    assert.equal(mgr.syncCanvasTiles(player, burstA.tiles), 5);
    assert.equal(readSlots.length, 0, 'syncCanvasTiles must perform zero container.getItem() readbacks');
    assert.equal(mgr.syncCanvasTiles(player, burstA.tiles), 0);
    assert.equal(mgr.syncCanvasTiles(player, burstA.tiles, { trustDirty: true }), 5);
    assert.equal(readSlots.length, 0);

    // Simulate holding BOTH FIRE (slot 2) and FWD (slot 3) in the same tick!
    readSlots.length = 0;
    menuEntity.container.setItem(2, undefined);
    menuEntity.container.setItem(3, undefined);
    mc.system.currentTick = 11;
    mgr.pollPlayer(player);
    assert.deepEqual(clickedHits, ['fire', 'forward']);
    const canvasSlotSet = new Set([
      ...cv.bankTiles.flat(2).map((t) => t.slot),
      holdSlot,
      cv.bankCtrlSlot,
    ]);
    for (const s of readSlots) {
      assert.equal(canvasSlotSet.has(s), false, `Same-state click must never touch or read canvas slot ${s}`);
    }
    assert.ok(origGetItem(2) && origGetItem(3), 'Triggered button slots must be restored immediately');

    // Periodic dynRefreshTicks pollPlayer updates dyn slots without touching any canvas slot
    readSlots.length = 0;
    mc.system.currentTick = 20;
    mgr.pollPlayer(player);
    for (const s of readSlots) {
      assert.equal(canvasSlotSet.has(s), false, `dynRefreshTicks must not read canvas slot ${s}`);
    }
    assert.equal(origGetItem(cv.bankTiles[0][0][0].slot).getLore().length, 100);

    mgr.dispose();
  } finally {
    fs.rmSync(tmpDir, { recursive: true, force: true });
  }
});
