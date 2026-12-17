// Bakes, validates, generates custom geo texture + pack_icon.png, bundles BP TypeScript via esbuild,
// and exports mp_demo_bp.mcpack, mp_demo_rp.mcpack, and mp_demo.mcaddon.

import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import * as esbuild from 'esbuild';
import {
  bakeSite,
  buildZipBuffer,
  collectDirZipEntries,
  loadConfig,
  makeRgbaPng,
  validateSiteBake,
} from '../../dist/index.js';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const repoRoot = path.resolve(__dirname, '..', '..');

function makeCrystalDroneTexture() {
  return makeRgbaPng(64, 64, (x, y) => {
    // Halo strip region (y >= 32, x < 40): bright gold/amber
    if (y >= 32 && x < 40) {
      const edge = x % 4 === 0 || y % 4 === 0;
      return edge ? [254, 240, 138, 255] : [234, 179, 8, 255];
    }
    // Wings region (x >= 40, y < 32): deep indigo with cyan trim
    if (x >= 40 && y < 32) {
      const trim = x === 40 || x === 63 || y % 8 === 0;
      return trim ? [56, 189, 248, 255] : [49, 46, 129, 255];
    }
    // Core crystal faces: faceted cyan / teal gradient with glowing eye strip
    const checker = ((x >> 2) + (y >> 2)) & 1;
    if (y >= 10 && y <= 14 && x >= 10 && x <= 20) {
      return [224, 242, 254, 255];
    }
    return checker ? [6, 182, 212, 255] : [14, 116, 144, 255];
  });
}

function makePackIcon() {
  return makeRgbaPng(128, 128, (x, y) => {
    if (x < 4 || y < 4 || x >= 124 || y >= 124) return [14, 165, 233, 255];
    const cx = 64;
    const cy = 64;
    const dx = Math.abs(x - cx);
    const dy = Math.abs(y - cy);
    // Floating crystal emblem + halo ring
    if (dy >= 34 && dy <= 40 && dx <= 28) return [250, 204, 21, 255];
    if (dx + dy <= 28) {
      if (x < cx && y < cy) return [186, 230, 253, 255];
      return [6, 182, 212, 255];
    }
    return [14, 18, 28, 255];
  });
}

async function main() {
  // Ensure custom geo texture exists before baking
  const droneTexPath = path.join(__dirname, 'assets', 'crystal_drone.png');
  fs.mkdirSync(path.dirname(droneTexPath), { recursive: true });
  fs.writeFileSync(droneTexPath, makeCrystalDroneTexture());

  const config = loadConfig(__dirname);

  console.log('[mp_demo] Baking UI + 3D model hijack...');
  const bakeRes = await bakeSite(config);
  console.log(
    `[mp_demo] Baked ${bakeRes.stateCount} states, ${bakeRes.hitboxCount} hitboxes, ` +
      `${bakeRes.dynCount} dyn, ${bakeRes.modelCount} 3D models.`,
  );

  const report = validateSiteBake(config);
  for (const issue of report.issues) {
    console.log(`[mp_demo] ${issue.level.toUpperCase()} (${issue.code}): ${issue.message}`);
  }
  if (!report.ok) {
    throw new Error('Validation failed for model-profile-demo.');
  }

  const iconPng = makePackIcon();
  fs.writeFileSync(path.join(config.bpDir, 'pack_icon.png'), iconPng);
  fs.writeFileSync(path.join(config.rpDir, 'pack_icon.png'), iconPng);

  fs.mkdirSync(path.join(config.bpDir, 'scripts'), { recursive: true });
  await esbuild.build({
    entryPoints: [path.join(config.bpDir, 'src', 'main.ts')],
    outfile: path.join(config.bpDir, 'scripts', 'main.js'),
    bundle: true,
    format: 'esm',
    platform: 'neutral',
    target: 'es2022',
    mainFields: ['module', 'main'],
    external: ['@minecraft/server', '@minecraft/server-ui'],
    alias: {
      'bedrock-baked-ui/runtime': path.join(repoRoot, 'dist', 'runtime', 'index.js'),
    },
  });

  const outDir = path.join(__dirname, 'dist');
  fs.mkdirSync(outDir, { recursive: true });

  const excludeBp = (rel) => !(rel === 'src/' || rel.startsWith('src/') || rel.endsWith('.ts') || rel.endsWith('.map'));
  const rpEntries = collectDirZipEntries(config.rpDir, '');
  const bpEntries = collectDirZipEntries(config.bpDir, '', excludeBp);

  const rpPackPath = path.join(outDir, 'mp_demo_rp.mcpack');
  const bpPackPath = path.join(outDir, 'mp_demo_bp.mcpack');
  const addonPath = path.join(outDir, 'mp_demo.mcaddon');

  fs.writeFileSync(rpPackPath, buildZipBuffer(rpEntries));
  fs.writeFileSync(bpPackPath, buildZipBuffer(bpEntries));
  fs.writeFileSync(
    addonPath,
    buildZipBuffer([
      ...rpEntries.map((e) => ({ name: `mp_demo_rp/${e.name}`, data: e.data })),
      ...bpEntries.map((e) => ({ name: `mp_demo_bp/${e.name}`, data: e.data })),
    ]),
  );

  for (const p of [rpPackPath, bpPackPath, addonPath]) {
    const kb = (fs.statSync(p).size / 1024).toFixed(1);
    console.log(`[mp_demo] wrote ${path.basename(p)} (${kb} KB) -> ${p}`);
  }
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
