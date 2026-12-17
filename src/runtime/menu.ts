// Bedrock Behavior Pack Runtime Controller for HTML-Baked UI (VirtualContainer Beta API, Entity Inventory UI, and ActionFormData fallback).

import {
  Entity,
  EntityComponentTypes,
  EntityDamageCause,
  ItemStack,
  Player,
  system,
  world,
} from '@minecraft/server';
import type {
  BakedButton,
  BakedCanvasTilePayload,
  BakedSiteManifest,
  MenuBackend,
} from '../types.js';
import {
  applyBakedButton,
  buildActionFormSpec,
  buildInvSlotPlan,
  createMenuState,
  getBakedState,
  isBakedMarkerTag,
  MENU_MARKER_ITEM,
  resolveCustomModelIndex,
  resolveRouteKey,
  spotInFront,
  type BakedMenuState,
  type InvSlotSpec,
} from './sim.js';
import {
  getVirtualContainerAfterEvents,
  getVirtualContainerManager,
  isRetryableVirtualOpenError,
  isVirtualContainerSupported,
  type VirtualContainerCloseAfterEventLike,
  type VirtualContainerCloseReasonLike,
  type VirtualContainerItemChangeAfterEventLike,
  type VirtualContainerLike,
} from './virtual_container.js';

export interface BakedMenuOptions {
  /** Optional hotbar item typeId that triggers/arms the chest menu (`itemUse` in VirtualContainer mode, held-item in Entity mode). */
  triggerItemId?: string;
  /** Optional exact nameTag check on the trigger item (if omitted, any item matching triggerItemId qualifies). */
  triggerItemNameTag?: string;
  /** Optional custom predicate to decide whether a player's menu trigger is active. */
  isTriggerHeld?: (player: Player) => boolean;
  /** Duration in ticks that `open(player)` keeps the entity menu armed even without holding a trigger item (default: 1200). */
  armTicks?: number;
  /** Dynamic `[data-dyn]` and `[data-bar]` refresh interval in ticks (default: 10 = 0.5s). */
  dynRefreshTicks?: number;
  /** Orphan menu entity sweep interval in ticks (entity backend only, default: 100 = 5s). */
  orphanSweepTicks?: number;
  /** Forward melee swings & auto-dodge when a living target is in front of the player (entity backend only, default: true). */
  pvpDodge?: boolean;
  /** Container UI backend: `'virtual-container'` (Beta API), `'entity'` (legacy), or `'auto'` (defaults to `manifest.backend ?? 'auto'`). */
  backend?: MenuBackend;
  /** Maximum automatic retries when `VirtualContainer.open()` hits `PreviousScreenClosing`, `PlayerNotReady`, or `UserBusy` (default: 10). */
  virtualOpenRetries?: number;
  /** Delay in ticks between automatic `VirtualContainer.open()` retries (default: 4). */
  virtualOpenRetryTicks?: number;
  /** Fall back to `ActionFormData` if `'virtual-container'` backend is requested on a runtime without Beta APIs (default: true). */
  fallbackToActionForm?: boolean;
  /** Resolves live string values for every `[data-dyn="id"]` present in the current state. */
  resolveDynamicValues?: (player: Player, state: BakedMenuState) => Record<string, string>;
  /** Resolves live 0..100 percentage values for every `[data-bar="id"]` present in the current state. */
  resolveBarValues?: (player: Player, state: BakedMenuState) => Record<string, number>;
  /** Resolves synchronous `[data-canvas="id"]` tile payloads on container sync (optional; use `syncCanvasTiles` for async streaming). */
  resolveCanvasFrames?: (player: Player, state: BakedMenuState) => Record<string, readonly BakedCanvasTilePayload[]>;
  /** Resolves live 3D custom model ID/index (`0`/`'player'` = vanilla) for `live_player_renderer` paperdoll hijacking. */
  resolveModel?: (player: Player, state: BakedMenuState) => string | number | null | undefined;
  /** Automatically reset the player's hijacked 3D model property back to `0` when the menu closes (default: `true`). */
  resetModelOnClose?: boolean;
  /** Called whenever a player clicks a baked button (after `state.bakedKey` advances to `button.nextState`). */
  onButtonClick?: (player: Player, button: BakedButton, state: BakedMenuState) => void;
  /** Called when a `data-special="close"` button is clicked or the menu is closed. */
  onClose?: (player: Player, state: BakedMenuState) => void;
  /** Called when a `VirtualContainer` screen closes with its Bedrock close reason (not fired during automatic `UserBusy` retries). */
  onVirtualClose?: (player: Player, reason: VirtualContainerCloseReasonLike, state: BakedMenuState) => void;
  /**
   * Called (one tick later, outside the restricted before-event) when a player's right-click on someone
   * else's menu entity — or an orphaned one — was blocked. `ownerName` is undefined for orphaned entities.
   */
  onForeignInteract?: (player: Player, ownerName: string | undefined) => void;
  /** Optional error logger (defaults to silent safe handling so tick loops never crash). */
  onError?: (context: string, error: unknown) => void;
}

type InvContainer = {
  size: number;
  getItem(slot: number): ItemStack | undefined;
  setItem(slot: number, item?: ItemStack): void;
  addItem?(itemStack: ItemStack): ItemStack | undefined;
};

interface VirtualSession {
  player: Player;
  playerName: string;
  container: VirtualContainerLike;
  token: number;
  phase: 'opening' | 'open' | 'closed';
  retriesLeft: number;
  closeNotified: boolean;
  retryRunId?: number;
}

function invOf(entity: { getComponent(id: string): unknown }): InvContainer | undefined {
  return (entity.getComponent(EntityComponentTypes.Inventory) as { container?: InvContainer } | undefined)?.container;
}

/**
 * Manages zero-flicker baked UI menus over Bedrock Beta `VirtualContainer`, legacy Entity Inventory UI,
 * and optional `ActionFormData` fallback for all online players in a Behavior Pack.
 */
export class BakedMenuManager {
  readonly manifest: BakedSiteManifest;
  readonly entityId: string;
  private readonly opts: BakedMenuOptions;
  private readonly resolvedBackend: 'virtual-container' | 'entity';
  private readonly armTicks: number;
  private readonly dynRefreshTicks: number;
  private readonly orphanSweepTicks: number;
  private readonly pvpDodge: boolean;
  private readonly virtualOpenRetries: number;
  private readonly virtualOpenRetryTicks: number;
  private readonly fallbackToActionForm: boolean;

  private readonly playerStates = new Map<string, BakedMenuState>();
  private readonly menuEntities = new Map<string, Entity>();
  /** Reverse index: menu entity id -> owning player name (used to block foreign interactions). */
  private readonly entityOwners = new Map<string, string>();
  private readonly virtualSessions = new Map<string, VirtualSession>();
  private readonly containerSessions = new Map<VirtualContainerLike, VirtualSession>();
  private readonly openTokens = new Map<string, number>();
  private readonly parkUntilTick = new Map<string, number>();
  private readonly armedUntil = new Map<string, number>();
  private readonly lastHeld = new Map<string, boolean>();
  private readonly lastTakenMarker = new Map<string, { tag: string; tick: number }>();
  private readonly formTokens = new Map<string, number>();
  private readonly cachedCanvasSlots = new Map<string, Map<number, BakedCanvasTilePayload>>();
  private readonly unsubscribers: Array<() => void> = [];

  private installed = false;
  private pollRunId: number | undefined;
  private sweepRunId: number | undefined;

  /** Returns true if the current Bedrock runtime exposes the Beta `VirtualContainer` APIs. */
  static isVirtualContainerSupported(): boolean {
    return isVirtualContainerSupported(world);
  }

  constructor(manifest: BakedSiteManifest, opts: BakedMenuOptions = {}) {
    this.manifest = manifest;
    this.entityId = manifest.entityId;
    this.opts = opts;
    this.armTicks = opts.armTicks ?? 1200;
    this.dynRefreshTicks = Math.max(1, opts.dynRefreshTicks ?? 10);
    this.orphanSweepTicks = Math.max(20, opts.orphanSweepTicks ?? 100);
    this.pvpDodge = opts.pvpDodge ?? true;
    this.virtualOpenRetries = Math.max(0, Math.round(opts.virtualOpenRetries ?? 10));
    this.virtualOpenRetryTicks = Math.max(1, Math.round(opts.virtualOpenRetryTicks ?? 4));
    this.fallbackToActionForm = opts.fallbackToActionForm ?? true;

    const wantedBackend = opts.backend ?? manifest.backend ?? 'auto';
    if (wantedBackend === 'entity') {
      this.resolvedBackend = 'entity';
    } else if (wantedBackend === 'virtual-container') {
      this.resolvedBackend = 'virtual-container';
    } else {
      this.resolvedBackend = isVirtualContainerSupported(world) ? 'virtual-container' : 'entity';
    }
  }

  /** Returns the resolved container backend active for this manager (`'virtual-container'` or `'entity'`). */
  get activeBackend(): 'virtual-container' | 'entity' {
    return this.resolvedBackend;
  }

  /** Returns the player's currently tracked `VirtualContainer`, if any. */
  getVirtualContainer(playerName: string): VirtualContainerLike | undefined {
    return this.virtualSessions.get(playerName)?.container;
  }

  private logErr(context: string, err: unknown): void {
    try {
      this.opts.onError?.(context, err);
    } catch {}
  }

  private trackSub<T>(
    signal: { subscribe(cb: (ev: T) => void): (ev: T) => void; unsubscribe(cb: (ev: T) => void): void } | undefined,
    cb: (ev: T) => void,
  ): void {
    if (!signal) return;
    const bound = signal.subscribe(cb);
    this.unsubscribers.push(() => {
      try {
        signal.unsubscribe(bound);
      } catch {}
    });
  }

  /** Gets or initializes the player's menu state. */
  getState(player: Player): BakedMenuState {
    let st = this.playerStates.get(player.name);
    if (!st) {
      st = createMenuState(this.manifest);
      this.playerStates.set(player.name, st);
    }
    return st;
  }

  /** Returns the current menu state by player name if initialized. */
  getStateByName(playerName: string): BakedMenuState | undefined {
    return this.playerStates.get(playerName);
  }

  /** Returns true if the player currently has an active menu container open. */
  isOpen(playerName: string): boolean {
    if (this.resolvedBackend === 'virtual-container') {
      const session = this.virtualSessions.get(playerName);
      return Boolean(session && session.phase === 'open');
    }
    try {
      return this.menuEntities.get(playerName)?.isValid === true;
    } catch {
      return false;
    }
  }

  /** Returns the name of the player that owns the given menu entity id, if any. */
  getOwnerName(entityId: string): string | undefined {
    return this.entityOwners.get(entityId);
  }

  /** Returns all valid online players that currently have an active menu container open. */
  getOpenPlayers(): Player[] {
    const out: Player[] = [];
    for (const p of world.getAllPlayers()) {
      if (!p.isValid) continue;
      if (this.isOpen(p.name)) out.push(p);
    }
    return out;
  }

  private getActiveContainer(playerName: string): InvContainer | undefined {
    if (this.resolvedBackend === 'virtual-container') {
      const s = this.virtualSessions.get(playerName);
      return s && s.phase === 'open' ? s.container : undefined;
    }
    const e = this.menuEntities.get(playerName);
    return e?.isValid ? invOf(e) : undefined;
  }

  private payloadEqual(a: BakedCanvasTilePayload, b: BakedCanvasTilePayload): boolean {
    if (a.nameTag !== b.nameTag) return false;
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

  /**
   * Immediately writes (dirty or full) `[data-canvas]` tile payloads into the player's open menu
   * container without touching button or dynamic slots. Compares against in-memory cache so
   * unchanged tiles incur zero `getItem`/`getLore` readbacks.
   */
  syncCanvasTiles(
    player: Player,
    tiles: readonly BakedCanvasTilePayload[],
    opts?: { trustDirty?: boolean },
  ): number {
    if (!player.isValid || tiles.length === 0) return 0;
    let cache = this.cachedCanvasSlots.get(player.name);
    if (!cache) {
      cache = new Map();
      this.cachedCanvasSlots.set(player.name, cache);
    }

    const c = this.getActiveContainer(player.name);
    if (!c) {
      for (const t of tiles) cache.set(t.slot, t);
      return 0;
    }

    const trustDirty = opts?.trustDirty === true;
    const maxSlots = Math.min(this.manifest.containerSize ?? 27, c.size);
    let updated = 0;
    for (const t of tiles) {
      if (t.slot < 1 || t.slot >= maxSlots) continue;
      if (!trustDirty) {
        const prev = cache.get(t.slot);
        if (prev && this.payloadEqual(prev, t)) continue;
      }
      cache.set(t.slot, t);
      const item = new ItemStack(MENU_MARKER_ITEM, 1);
      item.nameTag = t.nameTag;
      if (t.lore && t.lore.length > 0) {
        item.setLore(t.lore as string[]);
      }
      c.setItem(t.slot, item);
      updated++;
    }
    return updated;
  }

  /**
   * Installs event handlers and polling loops for the resolved backend (`virtual-container` or `entity`).
   */
  install(): void {
    if (this.installed) return;
    this.installed = true;

    // Marker sweep rule: playerInventoryItemChange can fire a tick late; always re-read the slot before clearing
    // so an item rewarded by the same button click is never erased.
    this.trackSub(world.afterEvents.playerInventoryItemChange, (ev) => {
      try {
        const it = ev.itemStack;
        if (it?.typeId !== MENU_MARKER_ITEM || !isBakedMarkerTag(it.nameTag)) return;
        if (it.nameTag) {
          this.lastTakenMarker.set(ev.player.name, { tag: it.nameTag, tick: system.currentTick });
        }
        const c = invOf(ev.player);
        const now = c?.getItem(ev.slot);
        if (now?.typeId === MENU_MARKER_ITEM && isBakedMarkerTag(now.nameTag)) {
          c?.setItem(ev.slot, undefined);
        }
      } catch {}
    });

    this.trackSub(world.afterEvents.playerLeave, (ev) => {
      this.closeByName(ev.playerName);
      this.playerStates.delete(ev.playerName);
    });

    if (this.resolvedBackend === 'virtual-container') {
      const vEvents = getVirtualContainerAfterEvents(world);
      if (vEvents) {
        this.trackSub(vEvents.virtualContainerItemChange, (ev) => this.handleVirtualItemChange(ev));
        this.trackSub(vEvents.virtualContainerClose, (ev) => this.handleVirtualClose(ev));
      }

      const itemUseSig = (
        world.afterEvents as unknown as {
          itemUse?: {
            subscribe(cb: (ev: { source?: Player; itemStack?: ItemStack }) => void): (ev: {
              source?: Player;
              itemStack?: ItemStack;
            }) => void;
            unsubscribe(cb: (ev: { source?: Player; itemStack?: ItemStack }) => void): void;
          };
        }
      ).itemUse;
      if ((this.opts.triggerItemId || this.opts.isTriggerHeld) && itemUseSig) {
        this.trackSub(itemUseSig, (ev) => {
          try {
            const player = ev.source;
            if (!player || player.typeId !== 'minecraft:player' || !player.isValid) return;
            const matches = this.opts.isTriggerHeld
              ? this.opts.isTriggerHeld(player)
              : Boolean(
                  this.opts.triggerItemId &&
                    ev.itemStack?.typeId === this.opts.triggerItemId &&
                    (!this.opts.triggerItemNameTag || ev.itemStack.nameTag === this.opts.triggerItemNameTag),
                );
            if (!matches) return;
            const curSession = this.virtualSessions.get(player.name);
            if (curSession && curSession.phase !== 'closed') return;
            this.open(player);
          } catch (err) {
            this.logErr('virtual.itemUse', err);
          }
        });
      }

      this.pollRunId = system.runInterval(() => {
        if (this.virtualSessions.size === 0) return;
        for (const session of [...this.virtualSessions.values()]) {
          if (session.phase !== 'open') continue;
          try {
            if (!session.player.isValid) {
              this.closeByName(session.playerName);
              continue;
            }
            const st = this.getState(session.player);
            const cur = getBakedState(this.manifest, st);
            if (this.opts.resolveCanvasFrames && cur.canvasSlots?.length) {
              this.syncContainer(session.container, st, session.player);
            } else if (cur.dynSlots?.length || cur.barSlots?.length) {
              this.syncDynamicSlotsOnly(session.container, st, session.player);
            }
          } catch (err) {
            this.logErr(`virtual.refresh(${session.playerName})`, err);
          }
        }
      }, this.dynRefreshTicks);
      return;
    }

    // Legacy Entity Inventory UI backend:
    // Defer initial sweep out of early execution (World::getAllPlayers is disallowed at module top-level in Bedrock 2.x)
    system.run(() => {
      try {
        this.sweepOrphanMenus();
      } catch (err) {
        this.logErr('sweep.init', err);
      }
    });

    this.pollRunId = system.runInterval(() => {
      for (const p of world.getAllPlayers()) {
        try {
          this.pollPlayer(p);
        } catch (err) {
          this.logErr(`poll(${p.name})`, err);
        }
      }
    }, 1);

    this.sweepRunId = system.runInterval(() => this.sweepOrphanMenus(), this.orphanSweepTicks);

    // Ownership guard: every menu entity is a real 27-slot container floating in front of its owner, so any
    // nearby player could right-click it, open the owner's menu, and drive it (clicks are applied to the
    // owner's state). Cancel the interaction before the container opens unless the clicker owns that entity.
    // Orphaned menu entities (no owner, e.g. left over from a reload) are blocked for everyone.
    this.trackSub(world.beforeEvents.playerInteractWithEntity, (ev) => {
      try {
        if (ev.target.typeId !== this.entityId) return;
        const ownerName = this.entityOwners.get(ev.target.id);
        if (ownerName !== undefined && ownerName === ev.player.name) return;
        ev.cancel = true;
        const intruder = ev.player;
        if (this.opts.onForeignInteract) {
          system.run(() => {
            try {
              if (intruder.isValid) this.opts.onForeignInteract?.(intruder, ownerName);
            } catch (err) {
              this.logErr('onForeignInteract', err);
            }
          });
        }
      } catch (err) {
        // Fail closed for our own entity type: never let an unverified player open a menu container.
        try {
          if (ev.target.typeId === this.entityId) ev.cancel = true;
        } catch {}
        this.logErr('interactGuard', err);
      }
    });

    if (this.pvpDodge) {
      this.trackSub(world.afterEvents.entityHitEntity, (ev) => {
        try {
          if (ev.hitEntity?.typeId !== this.entityId) return;
          const rawAttacker = ev.damagingEntity;
          if (!rawAttacker || rawAttacker.typeId !== 'minecraft:player' || !rawAttacker.isValid) return;
          const attacker = rawAttacker as Player;
          this.parkUntilTick.set(attacker.name, system.currentTick + 15);
          const owned = this.menuEntities.get(attacker.name);
          if (owned?.isValid) {
            owned.teleport(spotInFront(attacker.getHeadLocation(), attacker.getViewDirection(), -1.5, 0.2));
          }
          const target = this.findPvpTargetInView(attacker);
          if (target) {
            target.applyDamage(1, { cause: EntityDamageCause.entityAttack, damagingEntity: attacker });
            const v = attacker.getViewDirection();
            const len = Math.hypot(v.x, v.z) || 1;
            target.applyKnockback({ x: (v.x / len) * 0.4, z: (v.z / len) * 0.4 }, 0.36);
          }
        } catch {}
      });
    }
  }

  /** Opens or updates the baked UI for `player` and navigates to `route` if given. */
  open(player: Player, route?: string): void {
    if (!player.isValid) return;
    if (this.resolvedBackend === 'virtual-container') {
      this.openVirtual(player, route);
      return;
    }

    const st = this.getState(player);
    if (route) st.bakedKey = resolveRouteKey(this.manifest, route);

    const now = system.currentTick;
    this.armedUntil.set(player.name, now + this.armTicks);

    // If a trigger item is configured and present on hotbar, focus it for smoother UX
    if (this.opts.triggerItemId) {
      const c = invOf(player);
      if (c) {
        for (let i = 0; i < Math.min(9, c.size); i++) {
          const it = c.getItem(i);
          if (
            it?.typeId === this.opts.triggerItemId &&
            (!this.opts.triggerItemNameTag || it.nameTag === this.opts.triggerItemNameTag)
          ) {
            try {
              player.selectedSlotIndex = i;
            } catch {}
            break;
          }
        }
      }
    }

    this.lastHeld.set(player.name, this.isHoldingTrigger(player));
    const entity = this.ensureMenuEntity(player);
    const ec = entity ? invOf(entity) : undefined;
    if (ec) this.syncContainer(ec, st, player);
  }

  /** Immediately refreshes the player's menu container (e.g. after external game state changes). */
  refresh(player: Player): void {
    const c = this.getActiveContainer(player.name);
    if (!c || !player.isValid) return;
    this.syncContainer(c, this.getState(player), player);
  }

  /** Navigates a player's menu to `route` in-place (zero flicker) without reopening. */
  navigate(player: Player, route: string): void {
    const st = this.getState(player);
    st.bakedKey = resolveRouteKey(this.manifest, route);
    this.refresh(player);
  }

  /**
   * Switches the active 3D model rendered by `live_player_renderer` (paperdoll-only)
   * using the manifest's configured `modelPropertyId` (`0` / `'player'` / `null` restores vanilla player skin).
   */
  setModel(player: Player, model: string | number | null | undefined): boolean {
    const propId = this.manifest.modelPropertyId;
    if (!propId) return false;
    const idx = resolveCustomModelIndex(this.manifest, model);
    try {
      const setter = (player as unknown as { setProperty?: (id: string, val: number) => void }).setProperty;
      if (typeof setter !== 'function') return false;
      setter.call(player, propId, idx);
      return true;
    } catch (err) {
      this.logErr(`setModel(${player.name}, ${String(model)})`, err);
      return false;
    }
  }

  private syncPlayerModel(player: Player, state: BakedMenuState): void {
    if (!this.manifest.modelPropertyId) return;
    if (this.opts.resolveModel) {
      this.setModel(player, this.opts.resolveModel(player, state));
      return;
    }
    const cur = getBakedState(this.manifest, state);
    if (cur.defaultModel !== undefined) {
      this.setModel(player, cur.defaultModel);
    }
  }

  private resetPlayerModel(player: Player): void {
    if (this.opts.resetModelOnClose === false) return;
    if (!this.manifest.modelPropertyId) return;
    this.setModel(player, 0);
  }

  /** Closes the menu container for `player`. */
  close(player: Player): void {
    this.resetPlayerModel(player);
    if (this.resolvedBackend === 'virtual-container') {
      this.closeVirtual(player);
      return;
    }
    this.armedUntil.delete(player.name);
    this.lastTakenMarker.delete(player.name);
    this.cachedCanvasSlots.delete(player.name);
    this.removeMenuEntity(player.name);
    const st = this.playerStates.get(player.name);
    if (st) this.opts.onClose?.(player, st);
  }

  /** Closes and cleans up menu state by player name. */
  closeByName(playerName: string): void {
    if (this.resolvedBackend === 'virtual-container') {
      this.lastTakenMarker.delete(playerName);
      this.formTokens.set(playerName, (this.formTokens.get(playerName) ?? 0) + 1);
      this.detachVirtualSession(playerName);
      return;
    }
    this.armedUntil.delete(playerName);
    this.lastHeld.delete(playerName);
    this.lastTakenMarker.delete(playerName);
    this.cachedCanvasSlots.delete(playerName);
    this.formTokens.set(playerName, (this.formTokens.get(playerName) ?? 0) + 1);
    this.removeMenuEntity(playerName);
  }

  /**
   * Opens the baked menu using `@minecraft/server-ui` `ActionFormData` (`ui/server_form.json` fallback).
   * Useful for chat commands or environments where chest container UIs are unavailable.
   */
  async openActionFormFallback(player: Player, route?: string): Promise<void> {
    if (!player.isValid) return;
    if (this.resolvedBackend === 'virtual-container') {
      this.detachVirtualSession(player.name, player);
    } else {
      this.removeMenuEntity(player.name);
    }

    const serverUi = await import('@minecraft/server-ui');
    const ActionFormData = serverUi.ActionFormData;
    const FormCancelationReason = serverUi.FormCancelationReason;

    const st = this.getState(player);
    if (route) st.bakedKey = resolveRouteKey(this.manifest, route);

    const token = (this.formTokens.get(player.name) ?? 0) + 1;
    this.formTokens.set(player.name, token);
    let retries = 0;

    while (player.isValid && this.formTokens.get(player.name) === token) {
      const view = buildActionFormSpec(this.manifest, st);
      const form = new ActionFormData().title(view.title).body(view.body);
      for (const btn of view.buttons) form.button(btn.text);

      let res;
      try {
        res = await form.show(player);
      } catch (err) {
        this.logErr(`actionForm.show(${player.name})`, err);
        return;
      }

      if (!player.isValid || this.formTokens.get(player.name) !== token) return;

      if (res.canceled) {
        if (res.cancelationReason === FormCancelationReason.UserBusy && retries < 2) {
          retries += 1;
          await new Promise<void>((resolve) => system.runTimeout(() => resolve(), 4));
          continue;
        }
        return;
      }

      retries = 0;
      const picked = res.selection !== undefined ? view.buttons[res.selection]?.action : undefined;
      if (!picked || picked.special === 'close') {
        this.opts.onClose?.(player, st);
        return;
      }

      applyBakedButton(this.manifest, st, picked);
      this.opts.onButtonClick?.(player, picked, st);
    }
  }

  /** Closes all active menus, clears intervals/timers, and unsubscribes all listeners. */
  dispose(): void {
    for (const name of [...this.menuEntities.keys()]) this.removeMenuEntity(name);
    for (const name of [...this.virtualSessions.keys()]) this.detachVirtualSession(name);
    for (const session of [...this.containerSessions.values()]) {
      if (session.retryRunId !== undefined) {
        try {
          system.clearRun(session.retryRunId);
        } catch {}
        session.retryRunId = undefined;
      }
      session.phase = 'closed';
      session.closeNotified = true;
      try {
        session.container.close();
      } catch {}
    }
    this.virtualSessions.clear();
    this.containerSessions.clear();
    this.openTokens.clear();

    for (const id of [this.pollRunId, this.sweepRunId]) {
      if (id !== undefined) {
        try {
          system.clearRun(id);
        } catch {}
      }
    }
    this.pollRunId = undefined;
    this.sweepRunId = undefined;

    while (this.unsubscribers.length > 0) {
      const unsub = this.unsubscribers.pop()!;
      try {
        unsub();
      } catch {}
    }

    this.installed = false;
    this.playerStates.clear();
    this.entityOwners.clear();
    this.parkUntilTick.clear();
    this.armedUntil.clear();
    this.lastHeld.clear();
    this.lastTakenMarker.clear();
    this.formTokens.clear();
    this.cachedCanvasSlots.clear();
  }

  // --- VirtualContainer backend internals ---

  private openVirtual(player: Player, route?: string): void {
    const mgr = getVirtualContainerManager(world);
    const vEvents = getVirtualContainerAfterEvents(world);
    if (!mgr || !vEvents) {
      this.logErr(
        `virtual.unavailable(${player.name})`,
        new Error('VirtualContainer API is unavailable (requires Bedrock Beta APIs).'),
      );
      if (this.fallbackToActionForm) {
        void this.openActionFormFallback(player, route);
      }
      return;
    }

    const st = this.getState(player);
    if (route) st.bakedKey = resolveRouteKey(this.manifest, route);

    const existing = this.virtualSessions.get(player.name);
    if (existing && existing.phase !== 'closed') {
      this.syncContainer(existing.container, st, player);
      return;
    }

    const token = (this.openTokens.get(player.name) ?? 0) + 1;
    this.openTokens.set(player.name, token);
    this.cachedCanvasSlots.delete(player.name);

    const container = mgr.create({
      size: this.manifest.containerSize ?? 27,
      title: this.manifest.invTitleTag,
    });
    const session: VirtualSession = {
      player,
      playerName: player.name,
      container,
      token,
      phase: 'opening',
      retriesLeft: this.virtualOpenRetries,
      closeNotified: false,
    };
    this.virtualSessions.set(player.name, session);
    this.containerSessions.set(container, session);

    st.openedTick = system.currentTick;
    this.syncContainer(container, st, player);
    this.tryOpenVirtualSession(session);
  }

  private tryOpenVirtualSession(session: VirtualSession): void {
    if (session.phase === 'closed') return;
    if (this.virtualSessions.get(session.playerName) !== session) return;
    if (this.openTokens.get(session.playerName) !== session.token) return;
    if (!session.player.isValid) {
      this.cleanupVirtualSession(session);
      return;
    }

    if (session.retryRunId !== undefined) {
      try {
        system.clearRun(session.retryRunId);
      } catch {}
      session.retryRunId = undefined;
    }

    const st = this.getState(session.player);
    this.syncContainer(session.container, st, session.player);
    session.phase = 'open';
    try {
      session.container.open(session.player);
    } catch (err) {
      if (isRetryableVirtualOpenError(err) && session.retriesLeft > 0) {
        session.phase = 'opening';
        session.retriesLeft -= 1;
        session.retryRunId = system.runTimeout(() => {
          session.retryRunId = undefined;
          this.tryOpenVirtualSession(session);
        }, this.virtualOpenRetryTicks);
        return;
      }
      this.logErr(`virtual.open(${session.playerName})`, err);
      this.cleanupVirtualSession(session);
    }
  }

  private cleanupVirtualSession(session: VirtualSession): void {
    session.phase = 'closed';
    if (session.retryRunId !== undefined) {
      try {
        system.clearRun(session.retryRunId);
      } catch {}
      session.retryRunId = undefined;
    }
    this.containerSessions.delete(session.container);
    if (this.virtualSessions.get(session.playerName) === session) {
      this.virtualSessions.delete(session.playerName);
      this.cachedCanvasSlots.delete(session.playerName);
    }
  }

  private detachVirtualSession(playerName: string, playerForClose?: Player): VirtualSession | undefined {
    this.openTokens.set(playerName, (this.openTokens.get(playerName) ?? 0) + 1);
    this.cachedCanvasSlots.delete(playerName);
    const session = this.virtualSessions.get(playerName);
    if (!session) return undefined;
    this.virtualSessions.delete(playerName);
    if (session.retryRunId !== undefined) {
      try {
        system.clearRun(session.retryRunId);
      } catch {}
      session.retryRunId = undefined;
    }
    session.phase = 'closed';
    session.closeNotified = true;

    let closedCount = 0;
    let remainingViewers = 0;
    try {
      if (playerForClose?.isValid) {
        closedCount = session.container.close(playerForClose);
      } else {
        closedCount = session.container.close();
      }
    } catch {}
    try {
      remainingViewers = session.container.getViewers().length;
    } catch {}

    if (closedCount === 0 && remainingViewers === 0) {
      this.containerSessions.delete(session.container);
    }
    return session;
  }

  private closeVirtual(player: Player): void {
    this.lastTakenMarker.delete(player.name);
    const session = this.detachVirtualSession(player.name, player);
    this.sweepMarkerItems(player);
    const st = this.playerStates.get(player.name);
    if (session && st) {
      try {
        this.opts.onClose?.(player, st);
      } catch (err) {
        this.logErr(`onClose(${player.name})`, err);
      }
    }
  }

  private isMarkerItem(item: ItemStack | undefined): boolean {
    return Boolean(item && item.typeId === MENU_MARKER_ITEM && isBakedMarkerTag(item.nameTag));
  }

  private returnItemToPlayer(player: Player, item: ItemStack): void {
    if (!player.isValid) return;
    try {
      const pInv = invOf(player);
      let leftover: ItemStack | undefined = item;
      if (pInv && typeof pInv.addItem === 'function') {
        leftover = pInv.addItem(item);
      }
      if (leftover) {
        player.dimension.spawnItem(leftover, player.location);
      }
    } catch (err) {
      this.logErr(`virtual.returnItem(${player.name})`, err);
    }
  }

  private handleVirtualItemChange(ev: VirtualContainerItemChangeAfterEventLike): void {
    try {
      const session = this.containerSessions.get(ev.container);
      if (!session || session.phase !== 'open') return;
      if (this.virtualSessions.get(session.playerName) !== session) return;

      const player = ev.player;
      if (!player?.isValid || player.name !== session.playerName) return;

      const slot = ev.slot;
      if (ev.itemStack && !this.isMarkerItem(ev.itemStack)) {
        const curAtSlot = session.container.getItem(slot);
        if (curAtSlot && !this.isMarkerItem(curAtSlot)) {
          session.container.setItem(slot, undefined);
        }
        this.returnItemToPlayer(player, ev.itemStack);
      }

      this.sweepMarkerItems(player);

      const st = this.getState(player);
      const cur = getBakedState(this.manifest, st);
      const maxSlots = Math.min(this.manifest.containerSize ?? 27, session.container.size);

      if (slot === 0) {
        if (session.container.getItem(0) !== undefined) session.container.setItem(0, undefined);
        return;
      }

      const slot1 = session.container.getItem(1);
      if (slot === 1 || slot1?.typeId !== MENU_MARKER_ITEM || slot1.nameTag !== cur.tag) {
        this.syncContainer(session.container, st, player);
        return;
      }

      const btnIdx = slot - 2;
      if (btnIdx < 0 || btnIdx >= cur.buttons.length || slot >= maxSlots) {
        this.syncContainer(session.container, st, player);
        return;
      }

      const btn = cur.buttons[btnIdx];
      const expected = `${btn.hitTag}${btn.label}`;
      if (ev.itemStack?.typeId === MENU_MARKER_ITEM && ev.itemStack.nameTag === expected) {
        return;
      }
      if (ev.beforeItemStack?.typeId !== MENU_MARKER_ITEM || ev.beforeItemStack.nameTag !== expected) {
        this.applySlotItem(session.container, slot, expected);
        return;
      }

      if (btn.special === 'close') {
        this.close(player);
        return;
      }

      const prevKey = st.bakedKey;
      applyBakedButton(this.manifest, st, btn);
      try {
        this.opts.onButtonClick?.(player, btn, st);
      } catch (err) {
        this.logErr(`onButtonClick(${player.name})`, err);
      }

      if (!player.isValid) return;
      if (this.virtualSessions.get(session.playerName) !== session || session.phase !== 'open') return;

      if (st.bakedKey !== prevKey) {
        this.syncContainer(session.container, st, player);
      } else {
        this.applySlotItem(session.container, slot, expected);
        this.syncDynamicSlotsOnly(session.container, st, player);
      }
    } catch (err) {
      this.logErr('virtual.itemChange', err);
    }
  }

  private rescueVirtualCloseItems(player: Player, ev: VirtualContainerCloseAfterEventLike): void {
    try {
      const rawItems = (ev as { items?: unknown }).items;
      if (!rawItems || typeof rawItems !== 'object') return;
      type ItemLike = VirtualContainerCloseAfterEventLike['items'][number];

      const rawLength = (rawItems as { length?: unknown }).length;
      if (typeof rawLength === 'number' && Number.isFinite(rawLength)) {
        if (rawLength <= 0) return;
        const indexed = rawItems as { [index: number]: ItemLike };
        for (let i = 0; i < rawLength; i++) {
          const it = indexed[i];
          if (it && !this.isMarkerItem(it)) {
            this.returnItemToPlayer(player, it);
          }
        }
        return;
      }

      const rawSize = (rawItems as { size?: unknown }).size;
      const rawGetItem = (rawItems as { getItem?: unknown }).getItem;
      if (
        typeof rawSize === 'number' &&
        Number.isFinite(rawSize) &&
        typeof rawGetItem === 'function'
      ) {
        if (rawSize <= 0) return;
        const containerLike = rawItems as { size: number; getItem(slot: number): ItemLike };
        for (let i = 0; i < containerLike.size; i++) {
          const it = containerLike.getItem(i);
          if (it && !this.isMarkerItem(it)) {
            this.returnItemToPlayer(player, it);
          }
        }
        return;
      }

      for (const key of Object.keys(rawItems)) {
        if (/^\d+$/.test(key)) {
          const it = (rawItems as Record<string, ItemLike>)[key];
          if (it && !this.isMarkerItem(it)) {
            this.returnItemToPlayer(player, it);
          }
        }
      }
    } catch {
      // VirtualContainerCloseAfterEvent.items may be non-iterable in Bedrock native runtimes
    }
  }

  private handleVirtualClose(ev: VirtualContainerCloseAfterEventLike): void {
    try {
      const session = this.containerSessions.get(ev.container);
      if (!session) return;

      const isLeft = ev.reason === 'PlayerLeft';
      const playerValid = !isLeft && Boolean(ev.player?.isValid);
      if (playerValid) {
        this.rescueVirtualCloseItems(ev.player, ev);
        try {
          this.sweepMarkerItems(ev.player);
        } catch {
          // Ignore marker sweep errors during close
        }
      }

      if (
        ev.reason === 'UserBusy' &&
        playerValid &&
        this.virtualSessions.get(session.playerName) === session &&
        !session.closeNotified &&
        session.phase !== 'closed' &&
        session.retriesLeft > 0 &&
        this.openTokens.get(session.playerName) === session.token
      ) {
        session.phase = 'opening';
        session.retriesLeft -= 1;
        if (session.retryRunId !== undefined) {
          try {
            system.clearRun(session.retryRunId);
          } catch {}
        }
        session.retryRunId = system.runTimeout(() => {
          session.retryRunId = undefined;
          this.tryOpenVirtualSession(session);
        }, this.virtualOpenRetryTicks);
        return;
      }

      this.containerSessions.delete(ev.container);
      if (session.retryRunId !== undefined) {
        try {
          system.clearRun(session.retryRunId);
        } catch {}
        session.retryRunId = undefined;
      }
      session.phase = 'closed';

      const currentForPlayer = this.virtualSessions.get(session.playerName);
      if (currentForPlayer === session) {
        this.virtualSessions.delete(session.playerName);
        this.cachedCanvasSlots.delete(session.playerName);
      } else if (currentForPlayer && currentForPlayer.phase === 'opening' && currentForPlayer.retryRunId !== undefined) {
        try {
          system.clearRun(currentForPlayer.retryRunId);
        } catch {}
        currentForPlayer.retryRunId = system.run(() => {
          currentForPlayer.retryRunId = undefined;
          this.tryOpenVirtualSession(currentForPlayer);
        });
      }

      if (!session.closeNotified) {
        session.closeNotified = true;
        if (playerValid) {
          this.resetPlayerModel(ev.player);
          const st = this.playerStates.get(session.playerName);
          if (st) {
            try {
              this.opts.onVirtualClose?.(ev.player, ev.reason, st);
            } catch (err) {
              this.logErr(`onVirtualClose(${session.playerName})`, err);
            }
            try {
              this.opts.onClose?.(ev.player, st);
            } catch (err) {
              this.logErr(`onClose(${session.playerName})`, err);
            }
          }
        }
      }
    } catch (err) {
      this.logErr('virtual.close', err);
    }
  }

  // --- Shared container synchronization & Entity backend internals ---

  private isHoldingTrigger(player: Player): boolean {
    if (this.opts.isTriggerHeld) return this.opts.isTriggerHeld(player);
    if (!this.opts.triggerItemId) return false;
    const c = invOf(player);
    if (!c) return false;
    const held = c.getItem(player.selectedSlotIndex);
    if (held?.typeId !== this.opts.triggerItemId) return false;
    if (this.opts.triggerItemNameTag && held.nameTag !== this.opts.triggerItemNameTag) return false;
    return true;
  }

  private sweepMarkerItems(player: Player): void {
    const c = invOf(player);
    if (!c) return;
    for (let i = 0; i < c.size; i++) {
      const it = c.getItem(i);
      if (it?.typeId === MENU_MARKER_ITEM && isBakedMarkerTag(it.nameTag)) {
        c.setItem(i, undefined);
      }
    }
  }

  private loreEquals(existing: ItemStack, nextLore: readonly string[] | undefined): boolean {
    const wantedLen = nextLore?.length ?? 0;
    let curLore: string[] = [];
    try {
      const fn = (existing as { getLore?: () => string[] }).getLore;
      if (typeof fn === 'function') curLore = fn.call(existing) ?? [];
      else return wantedLen === 0;
    } catch {
      return false;
    }
    if (curLore.length !== wantedLen) return false;
    for (let i = 0; i < wantedLen; i++) {
      if (curLore[i] !== nextLore![i]) return false;
    }
    return true;
  }

  private applySlotItem(c: InvContainer, slot: number, nameTag: string, lore?: readonly string[]): boolean {
    const existing = c.getItem(slot);
    if (existing?.typeId === MENU_MARKER_ITEM && existing.nameTag === nameTag && this.loreEquals(existing, lore)) {
      return false;
    }
    const item = new ItemStack(MENU_MARKER_ITEM, 1);
    item.nameTag = nameTag;
    if (lore && lore.length > 0) {
      item.setLore([...lore]);
    }
    c.setItem(slot, item);
    return true;
  }

  private syncContainer(c: InvContainer, state: BakedMenuState, player: Player): void {
    this.syncPlayerModel(player, state);
    const dynValues = this.opts.resolveDynamicValues ? this.opts.resolveDynamicValues(player, state) : {};
    const barValues = this.opts.resolveBarValues ? this.opts.resolveBarValues(player, state) : {};
    const canvasFrames = this.opts.resolveCanvasFrames ? this.opts.resolveCanvasFrames(player, state) : {};
    const plan = buildInvSlotPlan(this.manifest, state, dynValues, barValues, canvasFrames);

    const wanted = new Map<number, InvSlotSpec>();
    for (const s of plan) wanted.set(s.slot, s);

    if (!this.opts.resolveCanvasFrames) {
      const cached = this.cachedCanvasSlots.get(player.name);
      const cur = getBakedState(this.manifest, state);
      if (cached && cur.canvasSlots?.length) {
        const activeCanvasSlotNums = new Set(cur.canvasSlots.map((cs) => cs.slot));
        for (const [slotNum, tile] of cached) {
          if (activeCanvasSlotNums.has(slotNum)) {
            wanted.set(slotNum, { slot: slotNum, nameTag: tile.nameTag, ...(tile.lore ? { lore: tile.lore } : {}) });
          }
        }
      }
    }

    const maxSlots = Math.min(this.manifest.containerSize ?? 27, c.size);
    if (c.getItem(0) !== undefined) c.setItem(0, undefined);
    for (let slot = 1; slot < maxSlots; slot++) {
      const spec = wanted.get(slot);
      if (!spec) {
        if (c.getItem(slot) !== undefined) c.setItem(slot, undefined);
        continue;
      }
      this.applySlotItem(c, slot, spec.nameTag, spec.lore);
    }
  }

  private syncDynamicSlotsOnly(c: InvContainer, state: BakedMenuState, player: Player): void {
    const cur = getBakedState(this.manifest, state);
    const maxSlots = Math.min(this.manifest.containerSize ?? 27, c.size);

    if (cur.dynSlots?.length) {
      const dynValues = this.opts.resolveDynamicValues ? this.opts.resolveDynamicValues(player, state) : {};
      for (const ds of cur.dynSlots) {
        if (ds.slot < 1 || ds.slot >= maxSlots) continue;
        const raw = dynValues[ds.dynId] ?? '';
        const safe = raw.length > 240 ? raw.slice(0, 240) : raw;
        this.applySlotItem(c, ds.slot, `${ds.maskTag}§r${safe}`);
      }
    }

    if (cur.barSlots?.length) {
      const barValues = this.opts.resolveBarValues ? this.opts.resolveBarValues(player, state) : {};
      for (const bs of cur.barSlots) {
        if (bs.slot < 1 || bs.slot >= maxSlots) continue;
        const pctVal = barValues[bs.barId] ?? 0;
        const clamped = Number.isFinite(pctVal) ? Math.max(0, Math.min(100, pctVal)) : 0;
        const step = clamped <= 0 ? 0 : Math.max(1, Math.min(20, Math.round(clamped / 5)));
        const prefix = bs.barTag || '§b§';
        this.applySlotItem(c, bs.slot, `${prefix}${String(step).padStart(2, '0')}`);
      }
    }
  }

  private clearEntitySafely(e: Entity): void {
    try {
      if (!e.isValid) return;
      const c = invOf(e);
      if (c) {
        for (let i = 0; i < c.size; i++) {
          if (c.getItem(i) !== undefined) c.setItem(i, undefined);
        }
      }
      e.remove();
    } catch (err) {
      this.logErr('entity.remove', err);
    }
  }

  private removeMenuEntity(playerName: string): void {
    this.parkUntilTick.delete(playerName);
    const e = this.menuEntities.get(playerName);
    this.menuEntities.delete(playerName);
    if (e) {
      for (const [id, owner] of this.entityOwners) {
        if (owner === playerName) this.entityOwners.delete(id);
      }
      this.clearEntitySafely(e);
    }
  }

  private findPvpTargetInView(player: Player): Entity | undefined {
    try {
      const hits = player.getEntitiesFromViewDirection({
        maxDistance: 3.8,
        excludeTypes: [this.entityId],
      });
      for (const h of hits) {
        const target = h.entity;
        if (!target?.isValid || target.id === player.id) continue;
        if (target.getComponent(EntityComponentTypes.Health)) return target;
      }
    } catch {}
    return undefined;
  }

  private desiredMenuSpot(player: Player): { x: number; y: number; z: number } {
    const head = player.getHeadLocation();
    const view = player.getViewDirection();
    const parked =
      this.pvpDodge &&
      (system.currentTick < (this.parkUntilTick.get(player.name) ?? 0) ||
        this.findPvpTargetInView(player) !== undefined);
    return parked ? spotInFront(head, view, -1.5, 0.2) : spotInFront(head, view, 1.35, 0.5);
  }

  private ensureMenuEntity(player: Player): Entity | undefined {
    let e = this.menuEntities.get(player.name);
    const pos = this.desiredMenuSpot(player);
    if (!e || !e.isValid) {
      try {
        this.cachedCanvasSlots.delete(player.name);
        e = player.dimension.spawnEntity(this.entityId as Parameters<typeof player.dimension.spawnEntity>[0], pos);
        e.nameTag = this.manifest.invTitleTag;
        try {
          e.addEffect('invisibility', 20000000, { showParticles: false });
        } catch {}
        this.menuEntities.set(player.name, e);
        this.entityOwners.set(e.id, player.name);
        const st = this.getState(player);
        st.openedTick = system.currentTick;
        const ec = invOf(e);
        if (ec) this.syncContainer(ec, st, player);
      } catch (err) {
        this.logErr(`entity.spawn(${player.name})`, err);
        return undefined;
      }
    } else {
      try {
        e.teleport(pos);
      } catch {}
    }
    return e;
  }

  private pollPlayer(player: Player): void {
    if (!player.isValid) return;
    const held = this.isHoldingTrigger(player);
    const now = system.currentTick;
    const armed = (this.armedUntil.get(player.name) ?? 0) > now;

    const prevHeld = this.lastHeld.get(player.name) ?? false;
    if (prevHeld !== held) {
      this.lastHeld.set(player.name, held);
      if (!held && (this.opts.triggerItemId || this.opts.isTriggerHeld)) {
        // Disarm immediately when moving off the trigger item so right-clicking other items never opens the chest UI
        this.armedUntil.delete(player.name);
        if (this.menuEntities.has(player.name)) this.removeMenuEntity(player.name);
        return;
      }
    }

    if (!held && !armed) {
      if (this.menuEntities.has(player.name)) this.removeMenuEntity(player.name);
      return;
    }

    const menu = this.ensureMenuEntity(player);
    const c = menu ? invOf(menu) : undefined;
    if (!menu || !c) return;

    const state = this.getState(player);
    const cur = getBakedState(this.manifest, state);

    // Verify Slot 1 state marker BEFORE scanning button slots so page transitions never look like phantom clicks
    const slot1 = c.getItem(1);
    if (slot1?.typeId !== MENU_MARKER_ITEM || slot1.nameTag !== cur.tag) {
      this.sweepMarkerItems(player);
      this.syncContainer(c, state, player);
      return;
    }

    const maxSlots = Math.min(this.manifest.containerSize ?? 27, c.size);
    const triggered: number[] = [];
    for (let j = 0; j < cur.buttons.length && 2 + j < maxSlots; j++) {
      const slot = 2 + j;
      const item = c.getItem(slot);
      const expected = `${cur.buttons[j].hitTag}${cur.buttons[j].label}`;
      if (item?.typeId === MENU_MARKER_ITEM && item.nameTag === expected) continue;
      triggered.push(j);
    }

    if (triggered.length > 0) {
      const taken = this.lastTakenMarker.get(player.name);
      this.lastTakenMarker.delete(player.name);
      if (triggered.length === 1) {
        const j0 = triggered[0];
        const expected0 = `${cur.buttons[j0].hitTag}${cur.buttons[j0].label}`;
        if (taken && now - taken.tick <= 2 && taken.tag !== expected0) {
          this.sweepMarkerItems(player);
          this.syncContainer(c, state, player);
          return;
        }
      }

      this.sweepMarkerItems(player);
      for (const j of triggered) {
        if (cur.buttons[j].special === 'close') {
          this.close(player);
          return;
        }
      }

      if (armed) this.armedUntil.set(player.name, now + this.armTicks);
      const prevKey = state.bakedKey;
      for (const j of triggered) {
        const btn = cur.buttons[j];
        applyBakedButton(this.manifest, state, btn);
        this.opts.onButtonClick?.(player, btn, state);
        if (!player.isValid) return;
      }

      const still = this.menuEntities.get(player.name);
      const sc = still?.isValid ? invOf(still) : undefined;
      if (!sc) return;
      if (state.bakedKey !== prevKey) {
        this.syncContainer(sc, state, player);
      } else {
        for (const j of triggered) {
          const btn = cur.buttons[j];
          this.applySlotItem(sc, 2 + j, `${btn.hitTag}${btn.label}`);
        }
        this.syncDynamicSlotsOnly(sc, state, player);
      }
      return;
    }

    if (now % this.dynRefreshTicks === 0) {
      if (this.opts.resolveCanvasFrames && cur.canvasSlots?.length) {
        this.syncContainer(c, state, player);
      } else if (cur.dynSlots?.length || cur.barSlots?.length) {
        this.syncDynamicSlotsOnly(c, state, player);
      }
    }
  }

  private sweepOrphanMenus(): void {
    const online = new Set(world.getAllPlayers().filter((p) => p.isValid).map((p) => p.name));
    const owned = new Set<string>();
    for (const [name, e] of [...this.menuEntities.entries()]) {
      let valid = false;
      try {
        valid = Boolean(e?.isValid) && online.has(name);
      } catch {
        valid = false;
      }
      if (!valid) {
        this.removeMenuEntity(name);
        continue;
      }
      owned.add(e.id);
    }

    for (const dimId of ['overworld', 'nether', 'the_end'] as const) {
      try {
        for (const e of world.getDimension(dimId).getEntities({ type: this.entityId })) {
          if (!owned.has(e.id)) this.clearEntitySafely(e);
        }
      } catch {}
    }
  }
}
