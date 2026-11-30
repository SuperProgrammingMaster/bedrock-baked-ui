// External DOOM Compute & Glyph-Tile Streaming Server for bedrock-baked-ui + @minecraft/server-net.
// Spawns native 60 FPS interpolated ozkl/doomgeneric (`doom_headless.exe`) which downsamples,
// Bayer-dithers, and LUT-quantizes frames in -O3 C, then serves flicker-free Ping-Pong (60fps)
// or Direct Hold (20fps) bursts over a zero-JSON plain-text protocol.

import fs from 'node:fs';
import http from 'node:http';
import os from 'node:os';
import path from 'node:path';
import { spawn } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import {
  diffCanvasTiles,
  encodeCanvasBurst,
  encodeCanvasDirectHold,
  encodeCanvasIndexed,
} from 'bedrock-baked-ui/runtime/canvas';

const __dirname = path.dirname(fileURLToPath(import.meta.url));

function getArg(flag, fallback) {
  const idx = process.argv.indexOf(flag);
  if (idx >= 0 && process.argv[idx + 1]) return process.argv[idx + 1];
  return fallback;
}

function resolveDefaultWad() {
  const candidates = ['wads/freedoom1.wad', 'wads/doom1.wad', 'wads/doom.wad'];
  for (const rel of candidates) {
    const abs = path.resolve(__dirname, rel);
    if (fs.existsSync(abs)) return abs;
  }
  return path.resolve(__dirname, candidates[0]);
}

function resolveInputPath(raw, fallbackAbs) {
  if (!raw) return fallbackAbs;
  const fromCwd = path.resolve(raw);
  if (fs.existsSync(fromCwd)) return fromCwd;
  const fromDir = path.resolve(__dirname, raw);
  return fs.existsSync(fromDir) ? fromDir : fromCwd;
}

const PORT = Number(getArg('--port', process.env.DOOM_PORT || '3666'));
const HOST = getArg('--host', '127.0.0.1');
const EXE_PATH = resolveInputPath(getArg('--exe', ''), path.resolve(__dirname, 'doom_headless.exe'));
const WAD_PATH = resolveInputPath(getArg('--wad', process.env.DOOM_WAD || ''), resolveDefaultWad());
const MANIFEST_PATH = resolveInputPath(
  getArg('--manifest', ''),
  path.resolve(__dirname, '../packs/bp/src/generated/baked_site.json'),
);

if (!fs.existsSync(EXE_PATH)) {
  throw new Error(`Missing doom_headless.exe at ${EXE_PATH}. Rebuild it via server/native/build-headless.ps1.`);
}
if (!fs.existsSync(WAD_PATH)) {
  throw new Error(
    `Missing IWAD file at ${WAD_PATH}. Place freedoom1.wad in examples/doom/server/wads/ (see server/wads/README.md) or pass --wad <path>.`,
  );
}
if (!fs.existsSync(MANIFEST_PATH)) {
  throw new Error(
    `Missing baked_site.json at ${MANIFEST_PATH}. Run "node dist/cli.js bake --config examples/doom" first.`,
  );
}

const manifest = JSON.parse(fs.readFileSync(MANIFEST_PATH, 'utf8'));
const canvasSpec = manifest.canvases?.screen ?? Object.values(manifest.canvases ?? {})[0];
if (!canvasSpec) {
  throw new Error(`No [data-canvas] spec found in ${MANIFEST_PATH}`);
}

const dstW = canvasSpec.width;
const dstH = canvasSpec.height;
const subframes = canvasSpec.subframes === 2 || canvasSpec.subframes === 3 ? canvasSpec.subframes : 1;
const ditherStrength = Number(getArg('--dither', canvasSpec.paletteRgb.length <= 64 ? '10' : '0'));
const targetFps = Number(getArg('--fps', '60'));

const SFX_MANIFEST_PATH = path.resolve(__dirname, 'sfx_manifest.json');
const validSfx = fs.existsSync(SFX_MANIFEST_PATH)
  ? new Set(JSON.parse(fs.readFileSync(SFX_MANIFEST_PATH, 'utf8')))
  : null;

const paletteBinPath = path.join(os.tmpdir(), `doom_palette_${process.pid}.bin`);
{
  const palBuf = Buffer.allocUnsafe(canvasSpec.paletteRgb.length * 3);
  for (let i = 0; i < canvasSpec.paletteRgb.length; i++) {
    const rgb = canvasSpec.paletteRgb[i];
    palBuf[i * 3] = rgb[0];
    palBuf[i * 3 + 1] = rgb[1];
    palBuf[i * 3 + 2] = rgb[2];
  }
  fs.writeFileSync(paletteBinPath, palBuf);
}

const nColors = canvasSpec.paletteRgb.length;
const baseCp = canvasSpec.glyphPage << 8;
const canFastLore =
  canvasSpec.useLore === true &&
  canvasSpec.loreOnly === true &&
  canvasSpec.packing === '2x1' &&
  canvasSpec.tiles.length === 1 &&
  (dstW & 1) === 0;
const fastCols = dstW >> 1;
const fastRowCodes = new Uint16Array(2 + fastCols);
fastRowCodes[0] = 0x00a7; // '§'
fastRowCodes[1] = 0x0072; // 'r'
const fastRows = new Array(dstH);

export function encodeSingleTileLore(pixels) {
  let p = 0;
  for (let y = 0; y < dstH; y++) {
    for (let x = 0; x < fastCols; x++) {
      const rawA = pixels[p++];
      const rawB = pixels[p++];
      const cA = rawA < nColors ? rawA : rawA % nColors;
      const cB = rawB < nColors ? rawB : rawB % nColors;
      fastRowCodes[2 + x] = baseCp + cA * nColors + cB;
    }
    fastRows[y] = String.fromCharCode.apply(null, fastRowCodes);
  }
  return fastRows.join('\n');
}

let frameId = 0;
let measuredFps = 0;
let fpsWindowCount = 0;
let fpsWindowStart = Date.now();
let lastAction = 'Booted E1M1';
let latestIndexed = new Uint8Array(dstW * dstH);
const recentFrames = [];

const sessions = new Map();
const releaseTimers = new Map();
let currentWeaponIdx = 1; // '2'..'7'

let doomProc = null;
let stdoutCarry = Buffer.alloc(0);
let stderrCarry = '';

const ACTION_KEYS = {
  forward: { code: 0xad, holdMs: 300, repeatMs: 200, opposite: 'back', short: 'FWD' },
  back: { code: 0xaf, holdMs: 300, repeatMs: 200, opposite: 'forward', short: 'BACK' },
  turn_left: { code: 0xac, holdMs: 180, repeatMs: 200, opposite: 'turn_right', short: 'TURN L' },
  turn_right: { code: 0xae, holdMs: 180, repeatMs: 200, opposite: 'turn_left', short: 'TURN R' },
  strafe_left: { code: 0xa0, holdMs: 300, repeatMs: 200, opposite: 'strafe_right', short: 'STRAF L' },
  strafe_right: { code: 0xa1, holdMs: 300, repeatMs: 200, opposite: 'strafe_left', short: 'STRAF R' },
  fire: { code: 0xa3, holdMs: 200, repeatMs: 200, short: 'FIRE' },
  use: { code: 0xa2, holdMs: 150, short: 'USE' },
  enter: { code: 0x0d, holdMs: 120, short: 'ENTER' },
  menu: { code: 0x1b, holdMs: 120, short: 'MENU' },
};
const HOLDABLE_ACTIONS = new Set(['forward', 'back', 'turn_left', 'turn_right', 'strafe_left', 'strafe_right', 'fire']);

function pixelsEqual(a, b) {
  if (!a || !b || a.length !== b.length) return false;
  return Buffer.compare(a, b) === 0;
}

function enqueueSfxForAll(name, vol, sep, pitch) {
  for (const s of sessions.values()) {
    let found = null;
    for (let i = 0; i < s.sfxQueue.length; i++) {
      if (s.sfxQueue[i].name === name) {
        found = s.sfxQueue[i];
        break;
      }
    }
    if (found) {
      if (vol > found.vol) {
        found.vol = vol;
        found.sep = sep;
        found.pitch = pitch;
      }
    } else if (s.sfxQueue.length < 12) {
      s.sfxQueue.push({ name, vol, sep, pitch });
    }
  }
}

function onIndexedFrame(pixels) {
  latestIndexed = pixels;
  frameId++;
  const loreStr = canFastLore ? encodeSingleTileLore(pixels) : null;
  recentFrames.push({ frameId, pixels, loreStr });
  if (recentFrames.length > 12) {
    recentFrames.shift();
  }
  fpsWindowCount++;
  const now = Date.now();
  if (now - fpsWindowStart >= 1000) {
    measuredFps = Math.round((fpsWindowCount * 1000) / (now - fpsWindowStart));
    fpsWindowCount = 0;
    fpsWindowStart = now;
  }
  for (const s of sessions.values()) {
    const w = s.waiter;
    if (w && frameId - w.since >= w.neededFrames) {
      flushSessionWaiter(s);
    }
  }
}

function releaseAllTimersAndKeys(session) {
  for (const [hex, t] of releaseTimers) {
    clearTimeout(t);
    sendDoomKey(false, hex);
  }
  releaseTimers.clear();
  if (session) {
    for (const act of session.lockedKeys) {
      const spec = ACTION_KEYS[act];
      if (spec) sendDoomKey(false, spec.code);
    }
    session.lockedKeys.clear();
  } else {
    for (const s of sessions.values()) {
      for (const act of s.lockedKeys) {
        const spec = ACTION_KEYS[act];
        if (spec) sendDoomKey(false, spec.code);
      }
      s.lockedKeys.clear();
    }
  }
}

function stopDoom() {
  releaseAllTimersAndKeys();
  if (!doomProc) return;
  const old = doomProc;
  doomProc = null;
  try { old.stdin.write('Q\n'); } catch {}
  setTimeout(() => {
    try { if (!old.killed) old.kill(); } catch {}
  }, 300).unref();
}

function startDoom() {
  stopDoom();
  stdoutCarry = Buffer.alloc(0);
  stderrCarry = '';
  recentFrames.length = 0;
  frameId = 0;
  const child = spawn(
    EXE_PATH,
    [
      '-iwad',
      WAD_PATH,
      '-warp',
      '1',
      '1',
      '-skill',
      '2',
      '--out-w',
      String(dstW),
      '--out-h',
      String(dstH),
      '--palette',
      paletteBinPath,
      '--dither',
      String(ditherStrength),
      '--fps',
      String(targetFps),
    ],
    {
      cwd: __dirname,
      stdio: ['pipe', 'pipe', 'pipe'],
    },
  );
  doomProc = child;

  child.stderr.on('data', (chunk) => {
    if (doomProc !== child) return;
    stderrCarry += chunk.toString('utf8');
    let nlIdx;
    while ((nlIdx = stderrCarry.indexOf('\n')) >= 0) {
      const line = stderrCarry.slice(0, nlIdx).trim();
      stderrCarry = stderrCarry.slice(nlIdx + 1);
      if (!line) continue;
      const m = /^SFX\s+([a-z0-9_]+)\s+(\d+)\s+(\d+)\s+(\d+)$/i.exec(line);
      if (m) {
        const name = m[1].toLowerCase();
        if (!validSfx || validSfx.has(name)) {
          const vol = Math.max(0, Math.min(127, Number(m[2])));
          const sep = Math.max(0, Math.min(254, Number(m[3])));
          const pitch = Math.max(1, Math.min(255, Number(m[4])));
          if (vol > 0) {
            enqueueSfxForAll(name, vol, sep, pitch);
          }
        }
      } else {
        console.log(`[doom_headless] ${line}`);
      }
    }
  });

  child.stdout.on('data', (chunk) => {
    if (doomProc !== child) return;
    stdoutCarry = stdoutCarry.length ? Buffer.concat([stdoutCarry, chunk]) : chunk;
    while (stdoutCarry.length >= 12) {
      if (
        stdoutCarry[0] !== 0x44 || // D
        stdoutCarry[1] !== 0x4f || // O
        stdoutCarry[2] !== 0x4f || // O
        stdoutCarry[3] !== 0x4d    // M
      ) {
        const sync = stdoutCarry.indexOf('DOOM', 1);
        if (sync < 0) {
          stdoutCarry = Buffer.alloc(0);
          break;
        }
        stdoutCarry = stdoutCarry.subarray(sync);
        continue;
      }
      const w = stdoutCarry.readUInt16LE(4);
      const h = stdoutCarry.readUInt16LE(6);
      const pktLen = 12 + w * h;
      if (stdoutCarry.length < pktLen) break;
      if (w === dstW && h === dstH) {
        const pixels = new Uint8Array(pktLen - 12);
        pixels.set(stdoutCarry.subarray(12, pktLen));
        onIndexedFrame(pixels);
      }
      stdoutCarry = stdoutCarry.subarray(pktLen);
    }
  });

  child.on('exit', (code) => {
    if (doomProc === child) {
      console.warn(`[doom_headless] exited (${code})`);
      doomProc = null;
    }
  });
}

function sendDoomKey(pressed, hexCode) {
  if (!doomProc || !doomProc.stdin.writable) return;
  try {
    doomProc.stdin.write(`K ${pressed ? 1 : 0} ${hexCode.toString(16)}\n`);
  } catch {}
}

function holdDoomKey(hexCode, holdMs) {
  const prev = releaseTimers.get(hexCode);
  if (prev) {
    clearTimeout(prev);
  } else {
    sendDoomKey(true, hexCode);
  }
  const timer = setTimeout(() => {
    releaseTimers.delete(hexCode);
    sendDoomKey(false, hexCode);
  }, holdMs);
  releaseTimers.set(hexCode, timer);
}

function releaseOpposite(session, action) {
  const opp = ACTION_KEYS[action]?.opposite;
  if (!opp) return;
  const oppSpec = ACTION_KEYS[opp];
  if (!oppSpec) return;
  if (session.lockedKeys.delete(opp)) {
    sendDoomKey(false, oppSpec.code);
  }
  const timer = releaseTimers.get(oppSpec.code);
  if (timer) {
    clearTimeout(timer);
    releaseTimers.delete(oppSpec.code);
    sendDoomKey(false, oppSpec.code);
  }
}

function getSession(player) {
  let s = sessions.get(player);
  if (!s) {
    s = {
      lastFrameId: 0,
      bankParity: 0,
      lastBankTiles: [undefined, undefined],
      lastHoldTiles: undefined,
      lastSingleTiles: undefined,
      lastShownPixels: undefined,
      lastBankLore: [new Array(subframes).fill(null), new Array(subframes).fill(null)],
      lastHoldLore: null,
      lastShownLore: null,
      sfxQueue: [],
      waiter: null,
      streamMode: subframes > 1 ? '60' : '20',
      holdMode: false,
      lockedKeys: new Set(),
      lastActionAt: new Map(),
    };
    sessions.set(player, s);
  }
  return s;
}

function flushSessionWaiter(s) {
  const w = s.waiter;
  if (!w) return;
  s.waiter = null;
  clearTimeout(w.timer);
  if (w.closed) return;
  const wire = buildBurstWirePayload(w.player, w.since);
  try {
    w.res.writeHead(200, { 'Content-Type': 'text/plain; charset=utf-8', 'Cache-Control': 'no-store' }).end(wire);
  } catch {}
}

function flushAllWaiters() {
  for (const s of sessions.values()) {
    if (s.waiter) flushSessionWaiter(s);
  }
}

function heldStateLabel(s) {
  if (s.lockedKeys.size > 0) {
    return 'HOLD:' + [...s.lockedKeys].map((a) => ACTION_KEYS[a]?.short ?? a.toUpperCase()).join('+');
  }
  return s.holdMode ? 'HOLD_ARMED' : 'TAP';
}

function buildFramePayload(player, since) {
  const s = getSession(player);
  const wadName = path.basename(WAD_PATH);
  const stats = { fps: measuredFps, wad: wadName, lastAction, mode: s.streamMode, held: heldStateLabel(s) };

  if (since > 0 && since === frameId && s.lastSingleTiles) {
    return { frameId, changed: false, tiles: [], stats };
  }

  const nextTiles = encodeCanvasIndexed(canvasSpec, latestIndexed);
  if (since <= 0 || !s.lastSingleTiles) {
    s.lastSingleTiles = nextTiles;
    s.lastFrameId = frameId;
    return { frameId, changed: true, tiles: nextTiles, stats };
  }

  const dirty = diffCanvasTiles(s.lastSingleTiles, nextTiles);
  s.lastSingleTiles = nextTiles;
  s.lastFrameId = frameId;
  return { frameId, changed: dirty.length > 0, tiles: dirty, stats };
}

function serializeTiles(tiles) {
  const parts = new Array(tiles.length);
  for (let i = 0; i < tiles.length; i++) {
    const t = tiles[i];
    parts[i] = t.lore?.length ? `${t.slot}\x1f${t.nameTag}\x1f${t.lore.join('\n')}` : `${t.slot}\x1f${t.nameTag}`;
  }
  return parts.join('\x1e');
}

function buildBurstWirePayload(player, since) {
  const s = getSession(player);
  const wadName = path.basename(WAD_PATH);
  const resStr = `${dstW}x${dstH}`;
  const heldLbl = heldStateLabel(s);
  if (since > frameId) since = 0;

  let sfxField = '';
  if (s.sfxQueue.length > 0) {
    sfxField = s.sfxQueue.map((e) => `${e.name}:${e.vol}:${e.sep}:${e.pitch}`).join(',');
    s.sfxQueue.length = 0;
  }
  const hdrSuffix = `${s.streamMode}\t${heldLbl}\t${sfxField}`;

  if (recentFrames.length === 0) {
    return `${frameId}\t0\t${measuredFps}\t${resStr}\t${wadName}\t${lastAction}\t0\t${hdrSuffix}`;
  }

  if (since > 0 && since >= frameId && s.lastFrameId > 0) {
    return `${frameId}\t0\t${measuredFps}\t${resStr}\t${wadName}\t${lastAction}\t0\t${hdrSuffix}`;
  }

  if (subframes <= 1) {
    const res = buildFramePayload(player, since);
    if (!res.changed || res.tiles.length === 0) {
      return `${frameId}\t0\t${measuredFps}\t${resStr}\t${wadName}\t${lastAction}\t0\t${hdrSuffix}`;
    }
    return `${frameId}\t1\t${measuredFps}\t${resStr}\t${wadName}\t${lastAction}\t1\t${hdrSuffix}\n${serializeTiles(res.tiles)}`;
  }

  const afterSince = since > 0 ? recentFrames.filter((f) => f.frameId > since) : [recentFrames[recentFrames.length - 1]];
  const picked = afterSince.length > 0 ? afterSince.slice(-subframes) : [recentFrames[recentFrames.length - 1]];

  if (canFastLore) {
    if (s.streamMode === '20') {
      const latest = picked[picked.length - 1];
      const directSeeded = Boolean(s.lastHoldLore && !s.lastBankLore[0][0] && !s.lastBankLore[1][0]);
      if (directSeeded && s.lastShownLore === latest.loreStr) {
        s.lastFrameId = frameId;
        return `${frameId}\t0\t${measuredFps}\t${resStr}\t${wadName}\t${lastAction}\t0\t${hdrSuffix}`;
      }
      const partsOut = [];
      const ht = canvasSpec.holdTiles && canvasSpec.holdTiles.length > 0 ? canvasSpec.holdTiles[0] : canvasSpec.tiles[0];
      if (!directSeeded || s.lastHoldLore !== latest.loreStr) {
        s.lastHoldLore = latest.loreStr;
        partsOut.push(`${ht.slot}\x1f${ht.tag} \x1f${latest.loreStr}`);
      }
      if (canvasSpec.bankCtrlSlot !== undefined) {
        partsOut.push(`${canvasSpec.bankCtrlSlot}\x1f§c§9§7`);
      }
      s.lastShownLore = latest.loreStr;
      s.lastFrameId = frameId;
      return `${frameId}\t1\t${measuredFps}\t${resStr}\t${wadName}\t${lastAction}\t1\t${hdrSuffix}\n${partsOut.join('\x1e')}`;
    }

    const bothBanksSeeded = Boolean(s.lastBankLore[0][0] && s.lastBankLore[1][0]);
    if (bothBanksSeeded && s.lastShownLore) {
      let allSame = true;
      for (let i = 0; i < picked.length; i++) {
        if (picked[i].loreStr !== s.lastShownLore) {
          allSame = false;
          break;
        }
      }
      if (allSame) {
        s.lastFrameId = frameId;
        return `${frameId}\t0\t${measuredFps}\t${resStr}\t${wadName}\t${lastAction}\t0\t${hdrSuffix}`;
      }
    }

    const holdLore = s.lastShownLore ?? picked[0].loreStr;
    s.bankParity = s.bankParity ^ 1;
    const bankIdx = s.bankParity;
    const bankGridList = canvasSpec.bankTiles[bankIdx];
    const partsOut = [];
    for (let sf = 0; sf < bankGridList.length; sf++) {
      const fObj = picked[Math.min(sf, picked.length - 1)];
      const tile = bankGridList[sf][0];
      if (s.lastBankLore[bankIdx][sf] !== fObj.loreStr) {
        s.lastBankLore[bankIdx][sf] = fObj.loreStr;
        partsOut.push(`${tile.slot}\x1f${tile.tag} \x1f${fObj.loreStr}`);
      }
    }
    if (canvasSpec.holdTiles && canvasSpec.holdTiles.length === 1) {
      const ht = canvasSpec.holdTiles[0];
      if (s.lastHoldLore !== holdLore) {
        s.lastHoldLore = holdLore;
        partsOut.push(`${ht.slot}\x1f${ht.tag} \x1f${holdLore}`);
      }
    }
    partsOut.push(`${canvasSpec.bankCtrlSlot}\x1f${canvasSpec.bankTags[bankIdx]}`);
    s.lastShownLore = picked[picked.length - 1].loreStr;
    s.lastFrameId = frameId;
    return `${frameId}\t1\t${measuredFps}\t${resStr}\t${wadName}\t${lastAction}\t${picked.length}\t${hdrSuffix}\n${partsOut.join('\x1e')}`;
  }

  const subPixels = picked.map((f) => f.pixels);

  if (s.streamMode === '20') {
    const latestPx = subPixels[subPixels.length - 1];
    const directSeeded = Boolean(s.lastHoldTiles && s.lastBankTiles[0] === undefined && s.lastBankTiles[1] === undefined);
    if (directSeeded && s.lastShownPixels && pixelsEqual(latestPx, s.lastShownPixels)) {
      s.lastFrameId = frameId;
      return `${frameId}\t0\t${measuredFps}\t${resStr}\t${wadName}\t${lastAction}\t0\t${hdrSuffix}`;
    }
    const direct = encodeCanvasDirectHold(canvasSpec, latestPx, s.lastHoldTiles);
    s.lastHoldTiles = direct.nextHoldTiles;
    s.lastShownPixels = latestPx;
    s.lastFrameId = frameId;
    if (directSeeded && direct.tiles.length === 1 && direct.tiles[0].slot === canvasSpec.bankCtrlSlot) {
      return `${frameId}\t0\t${measuredFps}\t${resStr}\t${wadName}\t${lastAction}\t0\t${hdrSuffix}`;
    }
    return `${frameId}\t1\t${measuredFps}\t${resStr}\t${wadName}\t${lastAction}\t1\t${hdrSuffix}\n${serializeTiles(direct.tiles)}`;
  }

  const subCount = subPixels.length;
  const bothBanksSeeded = Boolean(s.lastBankTiles[0] && s.lastBankTiles[1]);
  if (bothBanksSeeded && s.lastShownPixels) {
    let allSame = true;
    for (let i = 0; i < subPixels.length; i++) {
      if (!pixelsEqual(subPixels[i], s.lastShownPixels)) {
        allSame = false;
        break;
      }
    }
    if (allSame) {
      s.lastFrameId = frameId;
      return `${frameId}\t0\t${measuredFps}\t${resStr}\t${wadName}\t${lastAction}\t0\t${hdrSuffix}`;
    }
  }

  const holdFrame = s.lastShownPixels ?? subPixels[0];
  s.bankParity = s.bankParity ^ 1;
  const bankIdx = s.bankParity;
  const burst = encodeCanvasBurst(canvasSpec, bankIdx, subPixels, s.lastBankTiles[bankIdx], holdFrame, s.lastHoldTiles);
  s.lastBankTiles[bankIdx] = burst.nextBankTiles;
  if (burst.nextHoldTiles) s.lastHoldTiles = burst.nextHoldTiles;
  s.lastShownPixels = subPixels[subPixels.length - 1];
  s.lastFrameId = frameId;

  return `${frameId}\t1\t${measuredFps}\t${resStr}\t${wadName}\t${lastAction}\t${subCount}\t${hdrSuffix}\n${serializeTiles(burst.tiles)}`;
}

function readJsonBody(req) {
  return new Promise((resolve, reject) => {
    const chunks = [];
    req.on('data', (c) => chunks.push(c));
    req.on('end', () => {
      try {
        const text = Buffer.concat(chunks).toString('utf8').trim();
        resolve(text ? JSON.parse(text) : {});
      } catch (err) {
        reject(err);
      }
    });
    req.on('error', reject);
  });
}

const previewCssW = 640;
const previewCssH = 400;
const PREVIEW_HTML = `<!doctype html>
<html>
<head>
<meta charset="utf-8" />
<title>DOOM Compute Server Preview (${dstW}x${dstH} @ ${targetFps}fps)</title>
<style>
  body { background:#0c0a0e; color:#f8fafc; font:14px/1.4 system-ui,sans-serif; margin:20px; display:flex; gap:20px; align-items:flex-start; }
  canvas { width:${previewCssW}px; height:${previewCssH}px; image-rendering:pixelated; border:3px solid #7f1d1d; background:#000; }
  .pad { display:grid; grid-template-columns:repeat(3, 96px); gap:8px; }
  button { padding:12px 8px; border:0; border-radius:6px; background:#1e293b; color:#f8fafc; font-weight:700; cursor:pointer; }
  button:hover { background:#334155; }
  button.fire { grid-column:span 2; background:#dc2626; }
  #stat { margin-bottom:10px; color:#4ade80; font-family:monospace; }
</style>
</head>
<body>
<div>
  <div id="stat">Loading...</div>
  <canvas id="cv" width="${dstW}" height="${dstH}"></canvas>
</div>
<div>
  <h3>Controls</h3>
  <div class="pad">
    <button onclick="act('turn_left')">&lt;&lt; Turn</button>
    <button onclick="act('forward')">^ Fwd</button>
    <button onclick="act('turn_right')">Turn &gt;&gt;</button>
    <button onclick="act('strafe_left')">&lt; Strafe</button>
    <button onclick="act('back')">v Back</button>
    <button onclick="act('strafe_right')">Strafe &gt;</button>
    <button class="fire" onclick="act('fire')">FIRE!</button>
    <button onclick="act('use')">USE</button>
    <button onclick="act('weapon')">WEAPON</button>
    <button onclick="act('enter')">ENTER</button>
    <button onclick="act('menu')">MENU</button>
    <button onclick="act('hold_toggle')" style="grid-column:span 2;background:#1e40af;">HOLD LOCK</button>
    <button onclick="act('stop')" style="background:#b45309;">STOP</button>
    <button onclick="act('reset')" style="grid-column:span 3;background:#7f1d1d;">RESET E1M1</button>
  </div>
</div>
<script>
const cv = document.getElementById('cv');
const ctx = cv.getContext('2d');
const img = ctx.createImageData(${dstW}, ${dstH});
async function act(a) {
  await fetch('/api/session/browser/input', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ action: a })
  });
}
async function loop() {
  try {
    const [rgbRes, hRes] = await Promise.all([fetch('/api/preview.rgb'), fetch('/api/health')]);
    const buf = new Uint8Array(await rgbRes.arrayBuffer());
    const h = await hRes.json();
    for (let i = 0, p = 0; i < ${dstW * dstH}; i++, p += 3) {
      const q = i * 4;
      img.data[q] = buf[p];
      img.data[q + 1] = buf[p + 1];
      img.data[q + 2] = buf[p + 2];
      img.data[q + 3] = 255;
    }
    ctx.putImageData(img, 0, 0);
    document.getElementById('stat').textContent = 'WAD: ' + h.wad + ' | ' + h.canvas.width + 'x' + h.canvas.height + ' | Frame #' + h.frameId + ' | ' + h.fps + ' fps';
  } catch {}
  requestAnimationFrame(loop);
}
requestAnimationFrame(loop);
</script>
</body>
</html>`;

startDoom();

const server = http.createServer(async (req, res) => {
  const url = new URL(req.url || '/', `http://${HOST}:${PORT}`);
  const p = url.pathname;

  if (req.method === 'GET' && p === '/api/health') {
    res.writeHead(200, { 'Content-Type': 'application/json; charset=utf-8' }).end(
      JSON.stringify({
        ok: true,
        wad: path.basename(WAD_PATH),
        frameId,
        fps: measuredFps,
        canvas: {
          width: dstW,
          height: dstH,
          palette: canvasSpec.palette,
          packing: canvasSpec.packing,
          subframes,
          slots: manifest.canvasSlotCount ?? canvasSpec.tiles.length,
        },
      }),
    );
    return;
  }

  if (req.method === 'GET' && p === '/preview') {
    res.writeHead(200, { 'Content-Type': 'text/html; charset=utf-8' }).end(PREVIEW_HTML);
    return;
  }

  if (req.method === 'GET' && p === '/api/preview.rgb') {
    const copy = Buffer.allocUnsafe(dstW * dstH * 3);
    for (let i = 0; i < latestIndexed.length; i++) {
      const rgb = canvasSpec.paletteRgb[latestIndexed[i]] ?? [0, 0, 0];
      const o = i * 3;
      copy[o] = rgb[0];
      copy[o + 1] = rgb[1];
      copy[o + 2] = rgb[2];
    }
    res.writeHead(200, { 'Content-Type': 'application/octet-stream', 'Cache-Control': 'no-store' }).end(copy);
    return;
  }

  const burstMatch = /^\/api\/session\/([^/]+)\/burst$/.exec(p);
  if (req.method === 'GET' && burstMatch) {
    const player = decodeURIComponent(burstMatch[1]);
    let since = Number(url.searchParams.get('since') || '0') || 0;
    const waitMs = Math.max(0, Math.min(44, Number(url.searchParams.get('wait') || '0') || 0));
    const s = getSession(player);
    if (since > frameId) since = 0;
    const neededFrames = s.streamMode === '20' ? 1 : subframes;
    if (waitMs > 0 && since > 0 && frameId - since < neededFrames) {
      if (s.waiter) flushSessionWaiter(s);
      const waiter = {
        player,
        since,
        neededFrames,
        res,
        closed: false,
        timer: null,
      };
      waiter.timer = setTimeout(() => {
        if (s.waiter === waiter) flushSessionWaiter(s);
      }, waitMs);
      s.waiter = waiter;
      res.on('close', () => {
        if (!res.writableEnded && s.waiter === waiter) {
          waiter.closed = true;
          clearTimeout(waiter.timer);
          s.waiter = null;
        }
      });
      return;
    }
    const wire = buildBurstWirePayload(player, since);
    res.writeHead(200, { 'Content-Type': 'text/plain; charset=utf-8', 'Cache-Control': 'no-store' }).end(wire);
    return;
  }

  const frameMatch = /^\/api\/session\/([^/]+)\/frame$/.exec(p);
  if (req.method === 'GET' && frameMatch) {
    const player = decodeURIComponent(frameMatch[1]);
    const since = Number(url.searchParams.get('since') || '0') || 0;
    const payload = buildFramePayload(player, since);
    res.writeHead(200, { 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'no-store' }).end(
      JSON.stringify(payload),
    );
    return;
  }

  const inputMatch = /^\/api\/session\/([^/]+)\/input$/.exec(p);
  if (req.method === 'POST' && inputMatch) {
    const player = decodeURIComponent(inputMatch[1]);
    try {
      const s = getSession(player);
      const body = await readJsonBody(req);
      const action = String(body.action || '').toLowerCase();
      lastAction = action.toUpperCase();

      if (action === 'reset') {
        flushAllWaiters();
        sessions.clear();
        releaseAllTimersAndKeys();
        startDoom();
      } else if (action === 'hold_toggle') {
        s.holdMode = !s.holdMode;
        if (!s.holdMode) {
          for (const act of s.lockedKeys) {
            const spec = ACTION_KEYS[act];
            if (spec) sendDoomKey(false, spec.code);
          }
          s.lockedKeys.clear();
        }
      } else if (action === 'stop') {
        releaseAllTimersAndKeys(s);
        s.holdMode = false;
      } else if (action === 'mode_20' || action === 'mode_60') {
        if (s.waiter) flushSessionWaiter(s);
        s.streamMode = action === 'mode_20' ? '20' : '60';
        s.lastBankTiles = [undefined, undefined];
        s.lastHoldTiles = undefined;
        s.lastShownPixels = undefined;
        s.lastBankLore = [new Array(subframes).fill(null), new Array(subframes).fill(null)];
        s.lastHoldLore = null;
        s.lastShownLore = null;
        s.lastFrameId = 0;
      } else if (action === 'weapon') {
        const weapons = [0x32, 0x33, 0x34, 0x35, 0x36, 0x37, 0x31];
        const key = weapons[currentWeaponIdx % weapons.length];
        currentWeaponIdx++;
        holdDoomKey(key, 120);
      } else if (ACTION_KEYS[action]) {
        const spec = ACTION_KEYS[action];
        releaseOpposite(s, action);
        if (s.holdMode && HOLDABLE_ACTIONS.has(action)) {
          if (s.lockedKeys.has(action)) {
            s.lockedKeys.delete(action);
            sendDoomKey(false, spec.code);
          } else {
            const prevTimer = releaseTimers.get(spec.code);
            if (prevTimer) {
              clearTimeout(prevTimer);
              releaseTimers.delete(spec.code);
              sendDoomKey(true, spec.code);
            } else {
              sendDoomKey(true, spec.code);
            }
            s.lockedKeys.add(action);
          }
        } else {
          const now = Date.now();
          const prevAt = s.lastActionAt.get(action) ?? 0;
          s.lastActionAt.set(action, now);
          const dur = spec.repeatMs && now - prevAt <= 550 ? spec.repeatMs : spec.holdMs;
          holdDoomKey(spec.code, dur);
        }
      }

      res.writeHead(200, { 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'no-store' }).end(
        JSON.stringify({ ok: true, action, mode: s.streamMode, holdMode: s.holdMode, held: heldStateLabel(s), frameId }),
      );
    } catch (err) {
      res.writeHead(400, { 'Content-Type': 'application/json; charset=utf-8' }).end(JSON.stringify({ error: String(err) }));
    }
    return;
  }

  res.writeHead(404, { 'Content-Type': 'application/json; charset=utf-8' }).end(JSON.stringify({ error: 'Not found' }));
});

server.listen(PORT, HOST, () => {
  console.log(
    `[doom-engine] Streaming ${path.basename(WAD_PATH)} (${dstW}x${dstH} ${canvasSpec.palette} ${canvasSpec.packing} x${subframes} @ ${targetFps}fps) on http://${HOST}:${PORT}`,
  );
  console.log(`[doom-engine] Live browser preview: http://${HOST}:${PORT}/preview`);
});

const shutdown = () => {
  flushAllWaiters();
  stopDoom();
  try { fs.rmSync(paletteBinPath, { force: true }); } catch {}
  server.close(() => process.exit(0));
};
process.on('SIGINT', shutdown);
process.on('SIGTERM', shutdown);
