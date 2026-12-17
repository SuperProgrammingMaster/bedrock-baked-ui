// Sample pack demonstrating:
// 1. Multiple simultaneous 3D live_player_renderer viewports
// 2. Paperdoll hijacking to render vanilla mobs (Creeper, Zombie, Iron Golem) & custom .geo.json (Crystal Drone)

import { EntityComponentTypes, ItemStack, system, world, type Player } from '@minecraft/server';
import {
  BakedMenuManager,
  fitText,
  type BakedSiteManifest,
} from 'bedrock-baked-ui/runtime';
import rawManifest from './generated/baked_site.json';

const manifest = rawManifest as unknown as BakedSiteManifest;

interface DemoPlayerState {
  modelId: string | null;
  lastLog: string;
}

const MODEL_LABELS: Record<string, string> = {
  player: '플레이어 기본 (0)',
  creeper: '크리퍼 (1)',
  zombie: '좀비 (2)',
  iron_golem: '철 골렘 (3)',
  crystal_drone: '크리스탈 드론 · Custom Geo (4)',
};

const stateByPlayer = new Map<string, DemoPlayerState>();

function demoOf(player: Player): DemoPlayerState {
  let s = stateByPlayer.get(player.name);
  if (!s) {
    s = {
      modelId: null,
      lastLog: '나침반 우클릭 또는 !demo | 몹/커스텀 Geo 전환: !mobs',
    };
    stateByPlayer.set(player.name, s);
  }
  return s;
}

export const demoMenu: BakedMenuManager = new BakedMenuManager(manifest, {
  backend: 'virtual-container',
  triggerItemId: 'minecraft:compass',
  dynRefreshTicks: 5,
  resetModelOnClose: true,

  resolveModel(player, state) {
    // Only apply mob/custom geo hijack on the "mobs" tab; keep vanilla player on other tabs
    if (state.bakedKey !== 'mobs') return 0;
    return demoOf(player).modelId ?? 0;
  },

  resolveDynamicValues(player, state) {
    const s = demoOf(player);
    const activeModelLabel = MODEL_LABELS[s.modelId ?? 'player'] ?? String(s.modelId);
    let propVal = '?';
    try {
      const getter = (player as unknown as { getProperty?: (id: string) => unknown }).getProperty;
      if (typeof getter === 'function' && manifest.modelPropertyId) {
        propVal = String(getter.call(player, manifest.modelPropertyId));
      }
    } catch {}
    return {
      header_status: fitText(
        `§b${demoMenu.activeBackend} §7| 탭: §f${state.bakedKey} §7| 모델: §e${s.modelId ?? 'player'} (${propVal})`,
        48,
      ),
      active_model: fitText(`현재 모델: ${activeModelLabel} [prop=${propVal}]`, 38),
      footer_log: fitText(s.lastLog, 92),
    };
  },

  onButtonClick(player, button) {
    const s = demoOf(player);
    const id = button.hitId;

    if (id === 'model_player') {
      s.modelId = null;
      const ok = demoMenu.setModel(player, 0);
      s.lastLog = ok ? '§a모델 전환: §f플레이어 기본 (prop=0)' : '§csetProperty 실패 (BP player.json 확인 필요)';
      return;
    }
    if (id === 'model_creeper') {
      s.modelId = 'creeper';
      const ok = demoMenu.setModel(player, 'creeper');
      s.lastLog = ok ? '§a모델 전환: §f크리퍼 (prop=1)' : '§csetProperty 실패 (BP player.json 확인 필요)';
      return;
    }
    if (id === 'model_zombie') {
      s.modelId = 'zombie';
      const ok = demoMenu.setModel(player, 'zombie');
      s.lastLog = ok ? '§a모델 전환: §f좀비 (prop=2)' : '§csetProperty 실패 (BP player.json 확인 필요)';
      return;
    }
    if (id === 'model_iron_golem') {
      s.modelId = 'iron_golem';
      const ok = demoMenu.setModel(player, 'iron_golem');
      s.lastLog = ok ? '§a모델 전환: §f철 골렘 (prop=3)' : '§csetProperty 실패 (BP player.json 확인 필요)';
      return;
    }
    if (id === 'model_crystal_drone') {
      s.modelId = 'crystal_drone';
      const ok = demoMenu.setModel(player, 'crystal_drone');
      s.lastLog = ok ? '§b모델 전환: §f크리스탈 드론 Custom Geo (prop=4)' : '§csetProperty 실패 (BP player.json 확인 필요)';
      return;
    }
  },

  onError(context, err) {
    try {
      console.warn(`[mp_demo] ${context}: ${String((err as Error)?.message ?? err)}`);
    } catch {}
  },
});

demoMenu.install();

world.afterEvents.playerSpawn.subscribe((ev) => {
  if (!ev.initialSpawn) return;
  const p = ev.player;
  try {
    const inv = (p.getComponent(EntityComponentTypes.Inventory) as {
      container?: { size: number; getItem(i: number): ItemStack | undefined; addItem(it: ItemStack): unknown };
    } | undefined)?.container;
    if (inv) {
      let hasCompass = false;
      for (let i = 0; i < inv.size; i++) {
        if (inv.getItem(i)?.typeId === 'minecraft:compass') {
          hasCompass = true;
          break;
        }
      }
      if (!hasCompass) {
        const compass = new ItemStack('minecraft:compass', 1);
        compass.nameTag = '§b3D 모델 & Geo 테스트';
        inv.addItem(compass);
      }
    }
    p.sendMessage(
      '§b[3D 모델 데모] §e나침반 우클릭 §f또는 §e!demo §7| 몹/커스텀 Geo: §e!mobs',
    );
  } catch {}
});

world.beforeEvents.chatSend.subscribe((ev) => {
  const raw = ev.message.trim();
  const lower = raw.toLowerCase();

  if (lower === '!demo' || lower === '!모델' || lower === '!model') {
    ev.cancel = true;
    system.run(() => { demoMenu.open(ev.sender, 'player'); });
    return;
  }
  if (lower === '!mobs' || lower === '!몹') {
    ev.cancel = true;
    system.run(() => { demoMenu.open(ev.sender, 'mobs'); });
    return;
  }
});

system.afterEvents.scriptEventReceive.subscribe((ev) => {
  const player = ev.sourceEntity as Player | undefined;
  if (!player || player.typeId !== 'minecraft:player') return;

  if (ev.id === 'mp_demo:open') {
    const tab = ev.message.trim() || 'player';
    demoMenu.open(player, tab);
  }
});
