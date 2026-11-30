// Behavior Pack entry for high-res 60fps DOOM over bedrock-baked-ui + @minecraft/server-net.
// Supports cumulative Ping-Pong 60fps & Direct-Hold 20fps streaming, plus Hold-Lock controls.

import { Player, system, world } from '@minecraft/server';
import { http, HttpHeader, HttpRequest, HttpRequestMethod } from '@minecraft/server-net';
import { BakedMenuManager, fitText, type BakedCanvasTilePayload } from 'bedrock-baked-ui/runtime';
import manifest from './generated/baked_site.json';

const ENGINE_URL = 'http://127.0.0.1:3666';

interface DoomSfxEvent {
  name: string;
  vol: number;
  sep: number;
  pitch: number;
}

interface ParsedBurst {
  frameId: number;
  changed: boolean;
  engineFps: number;
  res: string;
  wad: string;
  lastAction: string;
  subCount: number;
  mode: string;
  held: string;
  sfx: DoomSfxEvent[];
  tiles: BakedCanvasTilePayload[];
}

interface RateTracker {
  windowStartMs: number;
  bursts: number;
  subframes: number;
  burstHz: number;
  effectiveFps: number;
  lastSubCount: number;
}

const lastFrameByPlayer = new Map<string, number>();
const lastRttByPlayer = new Map<string, number>();
const lastActionByPlayer = new Map<string, string>();
const lastDispatchedTick = new Map<string, number>();
const modeByPlayer = new Map<string, string>();
const heldByPlayer = new Map<string, string>();
const ratesByPlayer = new Map<string, RateTracker>();
const inFlight = new Set<string>();
const firstFrameLogged = new Set<string>();

let backendSummary = 'Connecting...';
let backendRes = '320x100';
let backendWad = 'doom';
let backendOfflineLogged = false;

function parseBurstResponse(body: string): ParsedBurst {
  const nl = body.indexOf('\n');
  const hdr = nl >= 0 ? body.slice(0, nl) : body;
  const parts = hdr.split('\t');
  const frameId = Number(parts[0] || '0') || 0;
  const changed = parts[1] === '1';
  const engineFps = Number(parts[2] || '0') || 0;
  const res = parts[3] || '320x100';
  const wad = parts[4] || 'doom';
  const lastAction = parts[5] || 'Ready';
  const subCount = Number(parts[6] || '0') || 0;
  const mode = parts[7] || '60';
  const held = parts[8] || 'TAP';

  const sfx: DoomSfxEvent[] = [];
  const sfxRaw = parts[9];
  if (sfxRaw) {
    let sPos = 0;
    while (sPos < sfxRaw.length) {
      const comma = sfxRaw.indexOf(',', sPos);
      const sEnd = comma >= 0 ? comma : sfxRaw.length;
      const c1 = sfxRaw.indexOf(':', sPos);
      if (c1 > sPos && c1 < sEnd) {
        const c2 = sfxRaw.indexOf(':', c1 + 1);
        const c3 = c2 > c1 ? sfxRaw.indexOf(':', c2 + 1) : -1;
        if (c2 > c1 && c3 > c2 && c3 < sEnd) {
          const name = sfxRaw.slice(sPos, c1);
          const vol = Number(sfxRaw.slice(c1 + 1, c2)) || 0;
          const sep = Number(sfxRaw.slice(c2 + 1, c3)) || 128;
          const pitch = Number(sfxRaw.slice(c3 + 1, sEnd)) || 128;
          if (name && vol > 0) sfx.push({ name, vol, sep, pitch });
        }
      }
      sPos = sEnd + 1;
    }
  }

  const tiles: BakedCanvasTilePayload[] = [];
  if (nl >= 0 && nl + 1 < body.length) {
    let pos = nl + 1;
    const bodyLen = body.length;
    while (pos < bodyLen) {
      const rs = body.indexOf('\x1e', pos);
      const end = rs >= 0 ? rs : bodyLen;
      if (end > pos) {
        const f1 = body.indexOf('\x1f', pos);
        if (f1 > pos && f1 < end) {
          const slot = Number(body.slice(pos, f1));
          if (Number.isFinite(slot)) {
            const f2 = body.indexOf('\x1f', f1 + 1);
            if (f2 < 0 || f2 >= end) {
              tiles.push({ slot, nameTag: body.slice(f1 + 1, end) });
            } else {
              const nameTag = body.slice(f1 + 1, f2);
              if (f2 + 1 < end) {
                const lore: string[] = [];
                let lp = f2 + 1;
                while (lp <= end) {
                  const lnl = body.indexOf('\n', lp);
                  const lend = lnl >= 0 && lnl < end ? lnl : end;
                  lore.push(body.slice(lp, lend));
                  if (lnl < 0 || lnl >= end) break;
                  lp = lnl + 1;
                }
                tiles.push({ slot, nameTag, lore });
              } else {
                tiles.push({ slot, nameTag });
              }
            }
          }
        }
      }
      pos = end + 1;
    }
  }

  return { frameId, changed, engineFps, res, wad, lastAction, subCount, mode, held, sfx, tiles };
}

function playDoomSfx(player: Player, sfxList: readonly DoomSfxEvent[]): void {
  if (sfxList.length === 0 || !player.isValid) return;
  let head: { x: number; y: number; z: number } | undefined;
  let rx = 0;
  let rz = 0;
  try {
    head = player.getHeadLocation();
    const view = player.getViewDirection();
    const len = Math.hypot(view.x, view.z);
    if (len > 1e-4) {
      rx = -view.z / len;
      rz = view.x / len;
    }
  } catch {}

  for (let i = 0; i < sfxList.length; i++) {
    const ev = sfxList[i];
    const volume = Math.max(0.05, Math.min(1.0, ev.vol / 127));
    const pitch = Math.max(0.5, Math.min(2.0, ev.pitch / 128));
    const pan = Math.max(-1, Math.min(1, (ev.sep - 128) / 96));
    const opts: { volume: number; pitch: number; location?: { x: number; y: number; z: number } } = {
      volume,
      pitch,
    };
    if (head && (rx !== 0 || rz !== 0) && Math.abs(pan) > 0.08) {
      const offset = pan * 1.4;
      opts.location = {
        x: head.x + rx * offset,
        y: head.y,
        z: head.z + rz * offset,
      };
    }
    try {
      player.playSound(`doom.${ev.name}`, opts);
    } catch {}
  }
}

function recordBurstRate(playerName: string, engineFps: number, subCount: number, mode: string): void {
  const now = Date.now();
  let rt = ratesByPlayer.get(playerName);
  if (!rt) {
    rt = {
      windowStartMs: now,
      bursts: 0,
      subframes: 0,
      burstHz: 20,
      effectiveFps: mode === '20' ? 20 : (engineFps || 60),
      lastSubCount: Math.max(1, subCount),
    };
    ratesByPlayer.set(playerName, rt);
  }
  rt.bursts++;
  const effSub = mode === '20' ? 1 : (subCount > 0 ? subCount : 3);
  rt.subframes += effSub;
  if (subCount > 0) rt.lastSubCount = effSub;
  const dt = now - rt.windowStartMs;
  if (dt >= 1000) {
    rt.burstHz = Math.round((rt.bursts * 1000) / dt);
    rt.effectiveFps = mode === '20' ? rt.burstHz : Math.min(engineFps || 60, Math.round((rt.subframes * 1000) / dt));
    rt.bursts = 0;
    rt.subframes = 0;
    rt.windowStartMs = now;
  }
}

const menu = new BakedMenuManager(manifest, {
  triggerItemId: 'minecraft:compass',
  dynRefreshTicks: 20,
  pvpDodge: false,
  resolveDynamicValues(player) {
    const frameId = lastFrameByPlayer.get(player.name) ?? 0;
    const rtt = lastRttByPlayer.get(player.name);
    const act = lastActionByPlayer.get(player.name) ?? 'Ready';
    const mode = modeByPlayer.get(player.name) ?? '60';
    const held = heldByPlayer.get(player.name) ?? 'TAP';
    const rt = ratesByPlayer.get(player.name);
    const rttStr = rtt !== undefined ? `${rtt}ms` : '--';
    const head = rt
      ? `§aLIVE ${rt.effectiveFps}fps §7[${mode}fps ${backendRes}]`
      : backendSummary;
    const actText = held.startsWith('HOLD:')
      ? `§bLOCK: §e${held.slice(5)} §8| §f${act}`
      : held === 'HOLD_ARMED'
        ? `§bHOLD ARMED §8| §f${act}`
        : `§eLast: §f${act} §7[TAP]`;
    return {
      status: fitText(`${head} §8| §fF#${frameId} §8| §bRTT ${rttStr}`, 72),
      action: fitText(actText, 36),
    };
  },
  onButtonClick(player, button) {
    lastActionByPlayer.set(player.name, button.hitId.toUpperCase());
    void sendInput(player, button.hitId);
  },
  onClose(player) {
    lastFrameByPlayer.delete(player.name);
    lastDispatchedTick.delete(player.name);
    modeByPlayer.delete(player.name);
    heldByPlayer.delete(player.name);
    ratesByPlayer.delete(player.name);
    inFlight.delete(player.name);
    void sendInput(player, 'stop');
  },
  onError(ctx, err) {
    console.warn(`[DOOM-UI] ${ctx}: ${String(err)}`);
  },
});

async function sendInput(player: Player, action: string): Promise<void> {
  const pname = player.name;
  try {
    const req = new HttpRequest(`${ENGINE_URL}/api/session/${encodeURIComponent(pname)}/input`);
    req.method = HttpRequestMethod.Post;
    req.timeout = 2;
    req.headers = [new HttpHeader('Content-Type', 'application/json')];
    req.body = JSON.stringify({ action });
    const res = await http.request(req);
    if (res.status >= 200 && res.status < 300) {
      const info = JSON.parse(res.body) as { mode?: string; held?: string };
      if (info.mode) modeByPlayer.set(pname, info.mode);
      if (info.held) heldByPlayer.set(pname, info.held);
    }
  } catch (err) {
    backendSummary = '§cENGINE OFFLINE (127.0.0.1:3666)';
    if (!backendOfflineLogged) {
      backendOfflineLogged = true;
      console.warn(`[DOOM-UI] Input error: ${String(err)}`);
    }
  }
}

async function pollBurst(player: Player): Promise<void> {
  const pname = player.name;
  const nowTick = system.currentTick;
  if (!player.isValid || !menu.isOpen(pname) || inFlight.has(pname)) return;
  if (lastDispatchedTick.get(pname) === nowTick) return;

  inFlight.add(pname);
  lastDispatchedTick.set(pname, nowTick);
  const since = lastFrameByPlayer.get(pname) ?? 0;
  const waitMs = since > 0 ? 40 : 0;
  const t0 = Date.now();
  let shouldChain = false;

  try {
    const req = new HttpRequest(
      `${ENGINE_URL}/api/session/${encodeURIComponent(pname)}/burst?since=${since}&wait=${waitMs}`,
    );
    req.method = HttpRequestMethod.Get;
    req.timeout = 2;
    const res = await http.request(req);
    if (res.status < 200 || res.status >= 300) {
      throw new Error(`HTTP ${res.status}: ${res.body}`);
    }

    const parsed = parseBurstResponse(res.body);
    lastRttByPlayer.set(pname, Math.max(1, Date.now() - t0));
    backendRes = parsed.res;
    backendWad = parsed.wad;
    modeByPlayer.set(pname, parsed.mode);
    heldByPlayer.set(pname, parsed.held);
    backendSummary = `§aLIVE ${parsed.engineFps}fps §7(${backendRes} ${backendWad})`;
    backendOfflineLogged = false;
    recordBurstRate(pname, parsed.engineFps, parsed.subCount, parsed.mode);

    if (parsed.frameId > 0) {
      lastFrameByPlayer.set(pname, parsed.frameId);
    }

    shouldChain =
      player.isValid && menu.isOpen(pname) && system.currentTick > (lastDispatchedTick.get(pname) ?? -1);
    if (shouldChain) {
      inFlight.delete(pname);
      void pollBurst(player);
    }

    if (parsed.sfx.length > 0) {
      playDoomSfx(player, parsed.sfx);
    }

    if (parsed.changed && parsed.tiles.length > 0 && player.isValid && menu.isOpen(pname)) {
      const updated = menu.syncCanvasTiles(player, parsed.tiles, { trustDirty: true });
      if (updated > 0 && !firstFrameLogged.has(pname)) {
        firstFrameLogged.add(pname);
        const tFirst = parsed.tiles[0];
        console.warn(
          `[DOOM-UI] First burst pushed for ${pname}: mode=${parsed.mode} res=${parsed.res} sub=${parsed.subCount} tiles=${parsed.tiles.length} updated=${updated} firstLore=${tFirst.lore?.length ?? 0}x${tFirst.lore?.[0]?.length ?? 0}`,
        );
      }
    }
  } catch (err) {
    backendSummary = '§cENGINE OFFLINE (127.0.0.1:3666)';
    if (!backendOfflineLogged) {
      backendOfflineLogged = true;
      console.warn(`[DOOM-UI] Stream error: ${String(err)}`);
    }
  } finally {
    if (!shouldChain) {
      inFlight.delete(pname);
    }
  }
}

menu.install();

// 20Hz watchdog kicks off and maintains pipelined bursts for all active DOOM players.
system.runInterval(() => {
  for (const player of menu.getOpenPlayers()) {
    void pollBurst(player);
  }
}, 1);

// Boot-time backend health check
system.run(async () => {
  try {
    const req = new HttpRequest(`${ENGINE_URL}/api/health`);
    req.method = HttpRequestMethod.Get;
    req.timeout = 2;
    const res = await http.request(req);
    if (res.status < 200 || res.status >= 300) throw new Error(`HTTP ${res.status}`);
    const data = JSON.parse(res.body) as {
      ok: boolean;
      wad?: string;
      frameId?: number;
      fps?: number;
      canvas?: { width: number; height: number; palette?: string; subframes?: number };
    };
    backendWad = data.wad ?? 'doom';
    backendRes = `${data.canvas?.width ?? 320}x${data.canvas?.height ?? 100}`;
    backendSummary = `§aLIVE §7(${backendRes} ${backendWad})`;
    console.warn(
      `[DOOM-UI] Backend OK: wad=${backendWad} canvas=${backendRes} palette=${data.canvas?.palette ?? '?'} x${data.canvas?.subframes ?? 1} fps=${data.fps ?? 0}`,
    );
  } catch (err) {
    backendSummary = '§cENGINE OFFLINE (127.0.0.1:3666)';
    console.warn(`[DOOM-UI] Backend ping failed (start server/server.mjs first): ${String(err)}`);
  }
});

world.beforeEvents.chatSend?.subscribe((ev) => {
  const msg = ev.message.trim().toLowerCase();
  if (msg === '!doom') {
    ev.cancel = true;
    const p = ev.sender;
    system.run(() => {
      lastFrameByPlayer.delete(p.name);
      lastDispatchedTick.delete(p.name);
      ratesByPlayer.delete(p.name);
      menu.open(p);
      p.sendMessage(
        '§6[DOOM] §fHold §bCompass §f& right-click! Use §bHOLD LOCK§f + §6STOP ALL§f for continuous move. Chat: §e!doom 20 §f/ §a!doom 60§f.',
      );
      void pollBurst(p);
    });
  } else if (msg === '!doom reset') {
    ev.cancel = true;
    const p = ev.sender;
    system.run(() => {
      lastFrameByPlayer.delete(p.name);
      lastDispatchedTick.delete(p.name);
      lastActionByPlayer.set(p.name, 'RESET');
      void sendInput(p, 'reset');
      p.sendMessage('§6[DOOM] §aRestarted DOOM E1M1 session.');
    });
  } else if (msg === '!doom 20') {
    ev.cancel = true;
    const p = ev.sender;
    system.run(() => {
      lastFrameByPlayer.delete(p.name);
      void sendInput(p, 'mode_20');
      p.sendMessage('§6[DOOM] §eSwitched to 20 FPS Direct-Hold mode (100% zero-flicker).');
    });
  } else if (msg === '!doom 60') {
    ev.cancel = true;
    const p = ev.sender;
    system.run(() => {
      lastFrameByPlayer.delete(p.name);
      void sendInput(p, 'mode_60');
      p.sendMessage('§6[DOOM] §aSwitched to 60 FPS Ping-Pong Burst mode.');
    });
  }
});
