import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import * as esbuild from 'esbuild';
import { bakeSite, loadConfig, scaffoldProject, validateSiteBake } from '../dist/index.js';

const here = path.dirname(fileURLToPath(import.meta.url));
const mockPath = path.join(here, 'fixtures', 'mc_server_mock.mjs');

const outDir = fs.mkdtempSync(path.join(os.tmpdir(), 'bbui-vc-test-'));
const outFile = path.join(outDir, 'bundle.mjs');
await esbuild.build({
  stdin: {
    contents: [
      `export * from ${JSON.stringify(path.join(here, '..', 'dist', 'runtime', 'menu.js'))};`,
      `export * from ${JSON.stringify(path.join(here, '..', 'dist', 'runtime', 'virtual_container.js'))};`,
      `export * as mc from '@minecraft/server';`,
    ].join('\n'),
    resolveDir: here,
    loader: 'js',
  },
  outfile: outFile,
  bundle: true,
  format: 'esm',
  platform: 'node',
  logLevel: 'silent',
  external: ['@minecraft/server-ui'],
  alias: { '@minecraft/server': mockPath },
});

const {
  BakedMenuManager,
  isRetryableVirtualOpenError,
  isVirtualContainerSupported,
  mc,
} = await import(pathToFileURL(outFile).href);

test.after(() => {
  fs.rmSync(outDir, { recursive: true, force: true });
});

const MANIFEST = {
  version: 1,
  namespace: 'vc_test',
  entityId: 'vc_test:menu',
  backend: 'virtual-container',
  containerSize: 27,
  routerTag: '§w§b',
  invTitleTag: '§b§w§n§h',
  viewport: [352, 198],
  sourceScale: 3,
  texScale: 2,
  initialState: 'home',
  hitboxCount: 4,
  stateCount: 2,
  animCount: 0,
  dynCount: 1,
  barCount: 1,
  canvasCount: 1,
  canvasSlotCount: 1,
  animations: {},
  bars: {
    hp: {
      barKey: 'hp_0',
      barId: 'hp',
      slot: 25,
      barTag: '§b§',
      direction: 'left',
      texture: 'textures/ui/vc_test/bar_hp_0',
      texturePng: 'textures/ui/vc_test/bar_hp_0.png',
      width: 100,
      height: 16,
      xPct: '10%',
      yPct: '70%',
      wPct: '30%',
      hPct: '5%',
      states: ['home'],
    },
  },
  canvases: {
    screen: {
      canvasId: 'screen',
      width: 16,
      height: 8,
      palette: 'doom16',
      paletteRgb: [[0, 0, 0]],
      packing: '2x1',
      glyphPage: 0xe5,
      glyphPages: ['font/glyph_E5.png'],
      cellPx: 16,
      fontScale: 1,
      linePadding: -1,
      gapFill: false,
      useLore: true,
      maxGlyphsPerLine: 8,
      maxLinesPerSlot: 8,
      tileCols: 1,
      tileRows: 1,
      xPct: '50%',
      yPct: '20%',
      wPct: '40%',
      hPct: '40%',
      tiles: [{ slot: 24, tileCol: 0, tileRow: 0, x: 0, y: 0, cols: 8, rows: 8, tag: '§c§0§0' }],
      states: ['home'],
    },
  },
  states: {
    home: {
      key: 'home',
      index: 0,
      tag: '§s§00',
      texture: 'textures/ui/vc_test/s_00_home',
      texturePng: 'textures/ui/vc_test/s_00_home.png',
      url: 'baked://home',
      title: 'Home',
      buttons: [
        {
          hitId: 'act_reward',
          hitTag: '§h§00',
          label: 'Reward',
          x: 10,
          y: 10,
          w: 50,
          h: 20,
          xPct: '10%',
          yPct: '10%',
          wPct: '20%',
          hPct: '10%',
          nextState: 'home',
          special: null,
        },
        {
          hitId: 'nav_shop',
          hitTag: '§h§01',
          label: 'Shop',
          x: 70,
          y: 10,
          w: 50,
          h: 20,
          xPct: '30%',
          yPct: '10%',
          wPct: '20%',
          hPct: '10%',
          nextState: 'shop',
          special: null,
        },
        {
          hitId: 'close_btn',
          hitTag: '§h§02',
          label: 'Close',
          x: 300,
          y: 10,
          w: 30,
          h: 20,
          xPct: '85%',
          yPct: '10%',
          wPct: '8%',
          hPct: '10%',
          nextState: 'home',
          special: 'close',
        },
      ],
      dynSlots: [{ slot: 26, dynId: 'coins', maskTag: '§9§0', tone: 'main' }],
      barSlots: [{ slot: 25, barId: 'hp', barKey: 'hp_0', barTag: '§b§', direction: 'left' }],
      canvasSlots: [{ slot: 24, canvasId: 'screen', tileCol: 0, tileRow: 0, tag: '§c§0§0' }],
    },
    shop: {
      key: 'shop',
      index: 1,
      tag: '§s§01',
      texture: 'textures/ui/vc_test/s_01_shop',
      texturePng: 'textures/ui/vc_test/s_01_shop.png',
      url: 'baked://shop',
      title: 'Shop',
      buttons: [
        {
          hitId: 'nav_home',
          hitTag: '§h§03',
          label: 'Back',
          x: 10,
          y: 10,
          w: 50,
          h: 20,
          xPct: '10%',
          yPct: '10%',
          wPct: '20%',
          hPct: '10%',
          nextState: 'home',
          special: null,
        },
      ],
      dynSlots: [{ slot: 26, dynId: 'coins', maskTag: '§9§0', tone: 'main' }],
      barSlots: [],
      canvasSlots: [],
    },
  },
};

test('scaffoldProject defaults to beta manifest + virtual-container backend and validateSiteBake checks beta dep', async () => {
  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'bbui-vc-scaffold-'));
  try {
    scaffoldProject({
      targetDir: tmpDir,
      namespace: 'vc_pack',
      includeHud: false,
    });
    const cfg = loadConfig(tmpDir);
    assert.equal(cfg.site.backend, 'virtual-container');
    assert.equal(cfg.site.emitEntity, false);

    const bpManifestPath = path.join(cfg.bpDir, 'manifest.json');
    const bpManifest = JSON.parse(fs.readFileSync(bpManifestPath, 'utf8'));
    assert.equal(bpManifest.dependencies.find((d) => d.module_name === '@minecraft/server')?.version, 'beta');
    assert.equal(bpManifest.dependencies.find((d) => d.module_name === '@minecraft/server-ui')?.version, 'beta');

    const res = await bakeSite(cfg);
    assert.equal(res.manifest.backend, 'virtual-container');
    assert.equal(fs.existsSync(path.join(cfg.bpDir, 'entities')), false);
    assert.equal(fs.existsSync(path.join(cfg.rpDir, 'entity')), false);
    assert.equal(fs.existsSync(path.join(cfg.rpDir, 'ui', 'chest_screen.json')), false);
    assert.equal(fs.existsSync(path.join(cfg.rpDir, 'ui', 'pocket_containers.json')), false);
    const vcScreenJson = JSON.parse(
      fs.readFileSync(path.join(cfg.rpDir, 'ui', 'virtual_container_screen.json'), 'utf8'),
    );
    assert.ok(vcScreenJson.desktop_panel && vcScreenJson.pocket_panel);
    const vcPackUiRaw = fs.readFileSync(path.join(cfg.rpDir, 'ui', 'vc_pack.json'), 'utf8');
    assert.ok(vcPackUiRaw.includes('virtual_container_items'));

    const okReport = validateSiteBake(cfg);
    assert.equal(okReport.ok, true);
    assert.equal(okReport.issues.some((i) => i.code === 'BP_MANIFEST_NOT_BETA'), false);

    // Pinning a non-beta version triggers BP_MANIFEST_NOT_BETA warning
    bpManifest.dependencies[0].version = '2.0.0';
    fs.writeFileSync(bpManifestPath, JSON.stringify(bpManifest, null, 2), 'utf8');
    const warnReport = validateSiteBake(cfg);
    assert.equal(warnReport.ok, true);
    assert.ok(warnReport.issues.some((i) => i.level === 'warning' && i.code === 'BP_MANIFEST_NOT_BETA'));

    // Auto backend emits BOTH virtual_container_screen.json (vc_overlay) and chest_screen.json (inv_overlay) with $bui_collection
    const autoCfgPath = path.join(tmpDir, 'baked-ui.config.json');
    const autoCfgJson = JSON.parse(fs.readFileSync(autoCfgPath, 'utf8'));
    autoCfgJson.site.backend = 'auto';
    fs.writeFileSync(autoCfgPath, JSON.stringify(autoCfgJson, null, 2), 'utf8');
    const autoCfg = loadConfig(tmpDir);
    const autoRes = await bakeSite(autoCfg);
    assert.equal(autoRes.manifest.backend, 'auto');
    const autoVcRaw = fs.readFileSync(path.join(autoCfg.rpDir, 'ui', 'virtual_container_screen.json'), 'utf8');
    const autoChestRaw = fs.readFileSync(path.join(autoCfg.rpDir, 'ui', 'chest_screen.json'), 'utf8');
    const autoNsRaw = fs.readFileSync(path.join(autoCfg.rpDir, 'ui', 'vc_pack.json'), 'utf8');
    assert.ok(autoVcRaw.includes('vc_pack.vc_overlay'));
    assert.ok(autoChestRaw.includes('vc_pack.inv_overlay'));
    assert.ok(autoNsRaw.includes('$bui_collection'));
    const autoReport = validateSiteBake(autoCfg);
    assert.equal(autoReport.ok, true, JSON.stringify(autoReport.issues, null, 2));
  } finally {
    fs.rmSync(tmpDir, { recursive: true, force: true });
  }
});

test('VirtualContainer runtime: zero entities, in-place navigation, canvas zero-readback, marker & reward safety', () => {
  mc.resetMockWorld();
  mc.setMockVirtualContainerEnabled(true);

  let coins = 100;
  const clicks = [];
  const mgr = new BakedMenuManager(MANIFEST, {
    dynRefreshTicks: 5,
    resolveDynamicValues: () => ({ coins: `§6${coins} G` }),
    resolveBarValues: () => ({ hp: 75 }),
    onButtonClick: (player, btn) => {
      clicks.push(btn.hitId);
      if (btn.hitId === 'act_reward') {
        coins += 50;
        player.container.addItem(new mc.ItemStack('minecraft:diamond', 1));
      }
    },
  });

  assert.equal(BakedMenuManager.isVirtualContainerSupported(), true);
  assert.equal(mgr.activeBackend, 'virtual-container');
  mgr.install();
  mc.system.flush();

  const alice = new mc.MockPlayer('Alice');
  mc.players.push(alice);

  mgr.open(alice);
  assert.equal(mc.allEntities.length, 0, 'VirtualContainer must spawn 0 entities');
  assert.equal(mgr.isOpen('Alice'), true);
  assert.deepEqual(mgr.getOpenPlayers().map((p) => p.name), ['Alice']);

  const vc = mgr.getVirtualContainer('Alice');
  assert.ok(vc);
  assert.equal(vc.size, 27);
  assert.equal(vc.title, '§b§w§n§h');
  assert.equal(vc.getViewers().length, 1);
  assert.equal(vc.getItem(1)?.nameTag, '§s§00');
  assert.equal(vc.getItem(2)?.nameTag, '§h§00Reward');
  assert.equal(vc.getItem(25)?.nameTag, '§b§15');
  assert.equal(vc.getItem(26)?.nameTag, '§9§0§r§6100 G');

  // Stream canvas tiles with zero readbacks
  const readSlots = [];
  const origGetItem = vc.getItem.bind(vc);
  vc.getItem = (slot) => {
    readSlots.push(slot);
    return origGetItem(slot);
  };
  const canvasTile = { slot: 24, nameTag: '§c§0§0§rAB', lore: ['§rCD'] };
  assert.equal(mgr.syncCanvasTiles(alice, [canvasTile]), 1);
  assert.equal(readSlots.length, 0, 'syncCanvasTiles performs zero getItem readbacks');
  assert.equal(mgr.syncCanvasTiles(alice, [canvasTile]), 0);

  // Same-state button click: grants diamond, sweeps moved marker paper safely, updates dyn, NEVER reads canvas slot 24
  readSlots.length = 0;
  const takenPaper = origGetItem(2);
  alice.container.setItem(0, takenPaper);
  mc.world.afterEvents.playerInventoryItemChange.fire({ player: alice, slot: 0, itemStack: takenPaper });
  assert.equal(alice.container.getItem(0), undefined, 'Marker paper swept from player inventory');

  vc.simulatePlayerSlotChange(alice, 2, undefined);
  assert.deepEqual(clicks, ['act_reward']);
  assert.equal(origGetItem(2)?.nameTag, '§h§00Reward');
  assert.equal(origGetItem(26)?.nameTag, '§9§0§r§6150 G');
  assert.equal(readSlots.includes(24), false, 'Same-state click must never read canvas slot 24');
  assert.equal(origGetItem(24)?.nameTag, '§c§0§0§rAB');
  assert.equal(alice.container.getItem(0)?.typeId, 'minecraft:diamond', 'Rewarded diamond preserved');

  // Calling open(alice, 'shop') while already open updates container in-place without spawning a second container
  const prevCount = mc.createdVirtualContainers.length;
  mgr.open(alice, 'shop');
  assert.equal(mc.createdVirtualContainers.length, prevCount);
  assert.equal(origGetItem(1)?.nameTag, '§s§01');
  assert.equal(origGetItem(2)?.nameTag, '§h§03Back');

  // Navigate back to home via button click, verify cached canvas tile survives refresh
  vc.simulatePlayerSlotChange(alice, 2, undefined);
  assert.equal(origGetItem(1)?.nameTag, '§s§00');
  assert.equal(origGetItem(24)?.nameTag, '§c§0§0§rAB');
  mgr.refresh(alice);
  assert.equal(origGetItem(24)?.nameTag, '§c§0§0§rAB');

  mgr.dispose();
  assert.equal(mgr.isOpen('Alice'), false);
});

test('VirtualContainer runtime: item rescue, close events, UserBusy & PreviousScreenClosing retries, itemUse trigger', () => {
  mc.resetMockWorld();
  mc.setMockVirtualContainerEnabled(true);

  const closes = [];
  const virtualCloses = [];
  const mgr = new BakedMenuManager(MANIFEST, {
    triggerItemId: 'minecraft:compass',
    virtualOpenRetries: 5,
    virtualOpenRetryTicks: 3,
    onClose: (p, st) => closes.push([p.name, st.bakedKey]),
    onVirtualClose: (p, reason, st) => virtualCloses.push([p.name, reason, st.bakedKey]),
  });
  mgr.install();

  const bob = new mc.MockPlayer('Bob');
  mc.players.push(bob);

  // Trigger via itemUse
  const compass = new mc.ItemStack('minecraft:compass', 1);
  mc.world.afterEvents.itemUse.fire({ source: bob, itemStack: compass });
  assert.equal(mgr.isOpen('Bob'), true);
  // Repeating itemUse while already open is a no-op
  const vc1 = mgr.getVirtualContainer('Bob');
  mc.world.afterEvents.itemUse.fire({ source: bob, itemStack: compass });
  assert.equal(mgr.getVirtualContainer('Bob'), vc1);

  // Putting a real item into slot 2 while clicking returns it to Bob's inventory
  const sword = new mc.ItemStack('minecraft:iron_sword', 1);
  vc1.simulatePlayerSlotChange(bob, 2, sword);
  assert.equal(bob.container.getItem(0)?.typeId, 'minecraft:iron_sword');

  // Fill Bob's inventory completely, put emerald in container slot 10 before close -> dropped via spawnItem on close
  for (let i = 0; i < bob.container.size; i++) {
    bob.container.setItem(i, new mc.ItemStack('minecraft:stone', 1));
  }
  const emerald = new mc.ItemStack('minecraft:emerald', 3);
  vc1.setItem(10, emerald);
  vc1.simulatePlayerSlotChange(bob, 4, undefined); // close_btn (special: 'close')
  assert.equal(mgr.isOpen('Bob'), false);
  assert.equal(closes.length, 1, 'onClose fired once on close button');
  mc.system.advanceTicks(1); // ServerClosed arrives
  assert.equal(closes.length, 1, 'ServerClosed does not fire duplicate onClose');
  assert.equal(mc.spawnedItems.length, 1, 'Leftover item spawned in world when player inventory is full');
  assert.equal(mc.spawnedItems[0].itemStack.typeId, 'minecraft:emerald');

  // Test close() followed immediately by open() in the same tick -> PreviousScreenClosing -> accelerates when ServerClosed fires
  bob.container.slots.fill(undefined);
  mgr.open(bob, 'home');
  const vcOld = mgr.getVirtualContainer('Bob');
  assert.ok(vcOld);
  mgr.close(bob);
  assert.equal(closes.length, 2);
  mgr.open(bob, 'shop'); // hits PreviousScreenClosing while vcOld closes
  assert.equal(mgr.isOpen('Bob'), false);
  mc.system.advanceTicks(1); // vcOld fires ServerClosed -> accelerates vcNew on next tick
  assert.equal(mgr.isOpen('Bob'), true);
  assert.equal(mgr.getState(bob).bakedKey, 'shop');

  // Test UserBusy auto-retry without firing onClose
  mgr.close(bob);
  mc.system.advanceTicks(2);
  mc.mockVirtualContainerManager.queueUserBusy('Bob', 1);
  mgr.open(bob, 'home');
  const closesBeforeBusy = closes.length;
  mc.system.advanceTicks(1); // fires UserBusy
  assert.equal(closes.length, closesBeforeBusy, 'UserBusy retry must not fire onClose');
  assert.equal(virtualCloses.some((v) => v[1] === 'UserBusy'), false);
  mc.system.advanceTicks(3); // retry opens cleanly
  assert.equal(mgr.isOpen('Bob'), true);

  // Client PlayerClosed fires both onVirtualClose and onClose once
  const vcActive = mgr.getVirtualContainer('Bob');
  vcActive.simulateClientClose(bob, 'PlayerClosed');
  assert.equal(mgr.isOpen('Bob'), false);
  assert.equal(closes.length, closesBeforeBusy + 1);
  assert.deepEqual(virtualCloses[virtualCloses.length - 1], ['Bob', 'PlayerClosed', 'home']);

  // Verify retryable open error helper
  assert.equal(isRetryableVirtualOpenError(new mc.MockVirtualContainerOpenError('PreviousScreenClosing')), true);
  assert.equal(isRetryableVirtualOpenError(new mc.MockVirtualContainerOpenError('PlayerNotReady')), true);
  assert.equal(isRetryableVirtualOpenError(new mc.MockVirtualContainerOpenError('PlayerDead')), false);

  // Dispose unsubscribes all listeners
  const prevVcCount = mc.createdVirtualContainers.length;
  mgr.dispose();
  mc.world.afterEvents.itemUse.fire({ source: bob, itemStack: compass });
  assert.equal(mc.createdVirtualContainers.length, prevVcCount);
});

test('auto & fallback backend selection when VirtualContainer API is unavailable', () => {
  mc.resetMockWorld();
  mc.setMockVirtualContainerEnabled(false);

  assert.equal(isVirtualContainerSupported(mc.world), false);
  assert.equal(BakedMenuManager.isVirtualContainerSupported(), false);

  const autoMgr = new BakedMenuManager({ ...MANIFEST, backend: 'auto' });
  assert.equal(autoMgr.activeBackend, 'entity');
  autoMgr.install();
  mc.system.flush();

  const player = new mc.MockPlayer('FallbackPlayer');
  mc.players.push(player);
  autoMgr.open(player);
  assert.equal(mc.allEntities.length, 1, 'auto backend falls back to entity when beta API is unavailable');
  autoMgr.dispose();

  // Explicit virtual-container without Beta API logs virtual.unavailable cleanly
  const errs = [];
  const strictMgr = new BakedMenuManager(MANIFEST, {
    backend: 'virtual-container',
    fallbackToActionForm: false,
    onError: (ctx) => errs.push(ctx),
  });
  assert.equal(strictMgr.activeBackend, 'virtual-container');
  strictMgr.install();
  strictMgr.open(player);
  assert.equal(errs.length, 1);
  assert.ok(errs[0].startsWith('virtual.unavailable'));
  strictMgr.dispose();
});

test('VirtualContainer runtime handles non-iterable ev.items on close cleanly', () => {
  mc.resetMockWorld();
  mc.setMockVirtualContainerEnabled(true);

  const errors = [];
  const closes = [];
  const virtualCloses = [];
  const mgr = new BakedMenuManager(MANIFEST, {
    onError: (ctx, err) => errors.push([ctx, String(err)]),
    onClose: (p, st) => closes.push([p.name, st.bakedKey]),
    onVirtualClose: (p, reason, st) => virtualCloses.push([p.name, reason, st.bakedKey]),
  });
  mgr.install();
  mc.system.flush();

  const carol = new mc.MockPlayer('Carol');
  mc.players.push(carol);

  // (a) Non-iterable array-like `{ 0: emerald, length: 1 }`
  mgr.open(carol, 'home');
  mc.system.advanceTicks(1);
  assert.equal(mgr.isOpen('Carol'), true);
  const vc1 = mgr.getVirtualContainer('Carol');
  const emerald = new mc.ItemStack('minecraft:emerald', 2);
  mc.world.afterEvents.virtualContainerClose.fire({
    container: vc1,
    items: { 0: emerald, length: 1 },
    player: carol,
    reason: 'PlayerClosed',
  });

  assert.deepEqual(errors, [], 'Non-iterable array-like ev.items must not log virtual.close error');
  assert.equal(mgr.isOpen('Carol'), false);
  assert.deepEqual(closes, [['Carol', 'home']]);
  assert.deepEqual(virtualCloses, [['Carol', 'PlayerClosed', 'home']]);
  assert.equal(carol.container.getItem(0)?.typeId, 'minecraft:emerald');
  assert.equal(carol.container.getItem(0)?.amount, 2);

  // (b) Non-iterable plain `{}` as ev.items
  const dave = new mc.MockPlayer('Dave');
  mc.players.push(dave);
  mgr.open(dave, 'shop');
  mc.system.advanceTicks(1);
  assert.equal(mgr.isOpen('Dave'), true);
  const vc2 = mgr.getVirtualContainer('Dave');
  mc.world.afterEvents.virtualContainerClose.fire({
    container: vc2,
    items: {},
    player: dave,
    reason: 'PlayerClosed',
  });

  assert.deepEqual(errors, [], 'Non-iterable empty object ev.items must not log virtual.close error');
  assert.equal(mgr.isOpen('Dave'), false);
  assert.deepEqual(closes, [
    ['Carol', 'home'],
    ['Dave', 'shop'],
  ]);
  assert.deepEqual(virtualCloses, [
    ['Carol', 'PlayerClosed', 'home'],
    ['Dave', 'PlayerClosed', 'shop'],
  ]);

  mgr.dispose();
});
