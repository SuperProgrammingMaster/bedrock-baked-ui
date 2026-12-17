import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import test from 'node:test';
import {
  bakeSite,
  makeRgbaPng,
  resolveConfig,
  validateSiteBake,
} from '../dist/index.js';
import {
  resolveCustomModelIndex,
} from '../dist/runtime/sim.js';

const DEMO_HTML = `<!doctype html>
<html>
<head>
<meta charset="utf-8" />
<style>
  html, body { margin: 0; padding: 0; width: 1056px; height: 594px; background: #101420; color: #f8fafc; font-family: sans-serif; overflow: hidden; }
  .shell { position: relative; width: 1056px; height: 594px; }
  .tab { position: absolute; top: 20px; width: 160px; height: 48px; background: #1e293b; border-radius: 8px; }
  .tab-a { left: 40px; }
  .tab-b { left: 220px; }
  .stage-a { position: absolute; left: 60px; top: 100px; width: 260px; height: 340px; background: #1e293b; }
  .stage-b { position: absolute; left: 360px; top: 100px; width: 260px; height: 340px; background: #1e293b; }
</style>
</head>
<body>
<div class="shell" id="root"></div>
<script>
  let cur = 'models';
  function render() {
    const root = document.getElementById('root');
    if (cur === 'models') {
      root.innerHTML =
        '<div class="tab tab-a" data-hit="tab_models">Models</div>' +
        '<div class="tab tab-b" data-hit="tab_mobs">Mobs</div>' +
        '<div class="stage-a" data-model="hero" data-model-look="cursor" data-model-scale="0.85" data-model-geo="creeper">Hero</div>' +
        '<div class="stage-b" data-model="spin" data-model-look="auto" data-model-rot-y="45">Spin</div>';
    } else {
      root.innerHTML =
        '<div class="tab tab-a" data-hit="tab_models">Models</div>' +
        '<div class="tab tab-b" data-hit="tab_mobs">Mobs</div>' +
        '<div class="stage-a" data-model="mob_view" data-model-look="auto" data-model-geo="drone">Mob</div>';
    }
  }
  render();
  window.__BAKE__ = {
    getStateKey: () => cur,
    setStateKey: (k) => { cur = k; render(); },
    clickHit: (id) => {
      if (id === 'tab_models') cur = 'models';
      if (id === 'tab_mobs') cur = 'mobs';
      render();
      return cur;
    },
    getMeta: () => ({ url: '/' + cur, title: 'Demo ' + cur }),
  };
</script>
</body>
</html>`;

test('3D [data-model] (multiple paperdolls + custom geo hijack) bake & validate', async () => {
  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'bui-models-'));
  try {
    const uiDir = path.join(tmp, 'ui-src');
    const assetsDir = path.join(tmp, 'assets');
    fs.mkdirSync(uiDir, { recursive: true });
    fs.mkdirSync(assetsDir, { recursive: true });
    fs.writeFileSync(path.join(uiDir, 'index.html'), DEMO_HTML);

    const customGeoPath = path.join(assetsDir, 'drone.geo.json');
    fs.writeFileSync(
      customGeoPath,
      JSON.stringify({
        format_version: '1.12.0',
        'minecraft:geometry': [
          {
            description: { identifier: 'geometry.test_drone', texture_width: 16, texture_height: 16 },
            bones: [{ name: 'body', pivot: [0, 8, 0], cubes: [{ origin: [-4, 4, -4], size: [8, 8, 8], uv: [0, 0] }] }],
          },
        ],
      }),
    );
    const customTexPath = path.join(assetsDir, 'drone.png');
    fs.writeFileSync(customTexPath, makeRgbaPng(16, 16, () => [56, 189, 248, 255]));

    const config = resolveConfig(
      {
        namespace: 'mp_test',
        site: {
          entry: 'ui-src/index.html',
          backend: 'virtual-container',
          texScale: 1,
          models: [
            { id: 'creeper', geometry: 'geometry.creeper', texture: 'textures/entity/creeper/creeper' },
            {
              id: 'drone',
              geometry: 'geometry.test_drone',
              geometryFile: 'assets/drone.geo.json',
              texture: 'textures/entity/test_drone',
              textureFile: 'assets/drone.png',
            },
          ],
        },
      },
      tmp,
    );

    const res = await bakeSite(config);
    assert.equal(res.stateCount, 2);
    assert.equal(res.modelCount, 3);

    const validation = validateSiteBake(config);
    assert.equal(validation.ok, true, JSON.stringify(validation.issues));
    assert.equal(validation.stats.modelCount, 3);

    // Verify RP & BP hijack files
    const rpPlayer = JSON.parse(fs.readFileSync(path.join(config.rpDir, 'entity', 'player.entity.json'), 'utf8'));
    const rpRc = JSON.parse(
      fs.readFileSync(path.join(config.rpDir, 'render_controllers', 'mp_test_ui_models.render_controllers.json'), 'utf8'),
    );
    const bpPlayer = JSON.parse(fs.readFileSync(path.join(config.bpDir, 'entities', 'player.json'), 'utf8'));

    assert.equal(rpPlayer['minecraft:client_entity'].description.geometry.bui_m0, 'geometry.creeper');
    assert.equal(rpPlayer['minecraft:client_entity'].description.geometry.bui_m1, 'geometry.test_drone');
    assert.ok(rpRc.render_controllers['controller.render.mp_test_ui_models']);
    assert.equal(bpPlayer['minecraft:entity'].description.properties['mp_test:ui_model'].client_sync, true);
    assert.ok(fs.existsSync(path.join(config.rpDir, 'models', 'entity', 'drone.geo.json')));
    assert.ok(fs.existsSync(path.join(config.rpDir, 'textures', 'entity', 'test_drone.png')));

    // Verify JsonUI controls
    const uiText = fs.readFileSync(path.join(config.rpDir, 'ui', 'mp_test.json'), 'utf8');
    assert.ok(uiText.includes('"live_player_renderer"'));

    // Verify runtime sim helpers
    assert.equal(resolveCustomModelIndex(res.manifest, 'player'), 0);
    assert.equal(resolveCustomModelIndex(res.manifest, 'creeper'), 1);
    assert.equal(resolveCustomModelIndex(res.manifest, 'drone'), 2);
  } finally {
    fs.rmSync(tmp, { recursive: true, force: true });
  }
});
