// examples/model-profile-demo/packs/bp/src/main.ts
import { EntityComponentTypes as EntityComponentTypes2, ItemStack as ItemStack2, system as system3, world as world3 } from "@minecraft/server";

// dist/runtime/canvas.js
var GLYPH_CHAR_TABLES = /* @__PURE__ */ new Map();
function getGlyphCharTable(baseCp, count) {
  const key = baseCp << 16 | count;
  let tbl = GLYPH_CHAR_TABLES.get(key);
  if (!tbl) {
    tbl = new Array(count);
    for (let i = 0; i < count; i++) {
      tbl[i] = String.fromCharCode(baseCp + i);
    }
    GLYPH_CHAR_TABLES.set(key, tbl);
  }
  return tbl;
}
function encodeCanvasTilesForSet(spec, tiles, indexedPixels) {
  const nColors = spec.paletteRgb.length;
  const baseCp = spec.glyphPage << 8;
  const glyphCount = spec.packing === "1x1" ? nColors : nColors * nColors;
  const charTbl = getGlyphCharTable(baseCp, glyphCount);
  const w = spec.width;
  const h = spec.height;
  const out = new Array(tiles.length);
  for (let ti = 0; ti < tiles.length; ti++) {
    const tile = tiles[ti];
    const lines = new Array(tile.rows);
    for (let dy = 0; dy < tile.rows; dy++) {
      const gy = tile.y + dy;
      let rowStr = "";
      if (spec.packing === "1x1") {
        const rowOff = gy * w + tile.x;
        for (let dx = 0; dx < tile.cols; dx++) {
          const c = indexedPixels[rowOff + dx] ?? 0;
          rowStr += charTbl[c < nColors ? c : c % nColors];
        }
      } else if (spec.packing === "2x1") {
        const rowOff = gy * w + tile.x * 2;
        for (let dx = 0; dx < tile.cols; dx++) {
          const px = tile.x * 2 + dx * 2;
          const rawA = indexedPixels[rowOff + dx * 2] ?? 0;
          const rawB = px + 1 < w ? indexedPixels[rowOff + dx * 2 + 1] ?? 0 : 0;
          const cA = rawA < nColors ? rawA : rawA % nColors;
          const cB = rawB < nColors ? rawB : rawB % nColors;
          rowStr += charTbl[cA * nColors + cB];
        }
      } else {
        const pyTop = gy * 2;
        const pyBot = pyTop + 1;
        const topOff = pyTop * w + tile.x;
        const botOff = pyBot * w + tile.x;
        for (let dx = 0; dx < tile.cols; dx++) {
          const rawA = indexedPixels[topOff + dx] ?? 0;
          const rawB = pyBot < h ? indexedPixels[botOff + dx] ?? 0 : 0;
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
          lore: lines.map((l) => `\xA7r${l}`)
        };
      } else {
        out[ti] = {
          slot: tile.slot,
          nameTag: `${tile.tag}\xA7r${lines[0] ?? ""}`,
          ...lines.length > 1 ? { lore: lines.slice(1).map((l) => `\xA7r${l}`) } : {}
        };
      }
    } else {
      out[ti] = {
        slot: tile.slot,
        nameTag: `${tile.tag}\xA7r${lines.join("\n\xA7r")}`
      };
    }
  }
  return out;
}
function encodeCanvasIndexed(spec, indexedPixels) {
  return encodeCanvasTilesForSet(spec, spec.tiles, indexedPixels);
}
function buildBlankCanvasTiles(spec) {
  const blank = new Uint8Array(spec.width * spec.height);
  if (spec.subframes && spec.subframes > 1 && spec.bankTiles && spec.bankCtrlSlot !== void 0 && spec.bankTags) {
    const out = [];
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

// dist/runtime/sim.js
var MENU_MARKER_ITEM = "minecraft:paper";
function isBakedMarkerTag(nameTag) {
  if (!nameTag)
    return false;
  return /^§[sh9bc]§\d(§\d)?/.test(nameTag);
}
function resolveCustomModelIndex(manifest2, model) {
  if (model === null || model === void 0 || model === "" || model === "player" || model === "default" || model === 0) {
    return 0;
  }
  const list = manifest2.customModels ?? [];
  if (typeof model === "number") {
    if (!Number.isFinite(model))
      return 0;
    return Math.max(0, Math.min(list.length, Math.round(model)));
  }
  const found = list.find((m) => m.id === model || m.geometry === model);
  return found ? found.index : 0;
}
function resolveRouteKey(manifest2, route) {
  if (route) {
    const trimmed = route.trim();
    if (manifest2.states[trimmed])
      return trimmed;
    const lower = trimmed.toLowerCase();
    if (manifest2.states[lower])
      return lower;
    const found = Object.values(manifest2.states).find((s) => s.key.toLowerCase() === lower || s.url.toLowerCase().includes(lower));
    if (found)
      return found.key;
  }
  return manifest2.initialState;
}
function createMenuState(manifest2, initialRoute) {
  return {
    bakedKey: resolveRouteKey(manifest2, initialRoute),
    clicks: 0,
    openedTick: 0
  };
}
function getBakedState(manifest2, state) {
  return manifest2.states[state.bakedKey] ?? manifest2.states[manifest2.initialState];
}
function applyBakedButton(manifest2, state, button) {
  state.clicks += 1;
  if (button.nextState && button.nextState in manifest2.states) {
    state.bakedKey = button.nextState;
  }
  return getBakedState(manifest2, state);
}
function formatDynTag(spec, text) {
  return `${spec.maskTag}\xA7r${text}`;
}
function formatBarTag(spec, percent) {
  const clamped = Number.isFinite(percent) ? Math.max(0, Math.min(100, percent)) : 0;
  const step = clamped <= 0 ? 0 : Math.max(1, Math.min(20, Math.round(clamped / 5)));
  const prefix = spec.barTag || "\xA7b\xA7";
  return `${prefix}${String(step).padStart(2, "0")}`;
}
function buildInvSlotPlan(manifest2, state, dynValues = {}, barValues = {}, canvasFrames = {}) {
  const maxSlots = manifest2.containerSize ?? 27;
  const cur = getBakedState(manifest2, state);
  const out = [{ slot: 1, nameTag: cur.tag }];
  for (let j = 0; j < cur.buttons.length && 2 + j < maxSlots; j++) {
    out.push({ slot: 2 + j, nameTag: `${cur.buttons[j].hitTag}${cur.buttons[j].label}` });
  }
  if (cur.dynSlots?.length) {
    for (const ds of cur.dynSlots) {
      const raw = dynValues[ds.dynId] ?? "";
      const safe = raw.length > 240 ? raw.slice(0, 240) : raw;
      out.push({ slot: ds.slot, nameTag: formatDynTag(ds, safe) });
    }
  }
  if (cur.barSlots?.length) {
    for (const bs of cur.barSlots) {
      const pctVal = barValues[bs.barId] ?? 0;
      out.push({ slot: bs.slot, nameTag: formatBarTag(bs, pctVal) });
    }
  }
  if (cur.canvasSlots?.length && manifest2.canvases) {
    const emittedCanvas = /* @__PURE__ */ new Set();
    for (const cs of cur.canvasSlots) {
      if (emittedCanvas.has(cs.canvasId))
        continue;
      emittedCanvas.add(cs.canvasId);
      const spec = manifest2.canvases[cs.canvasId];
      if (!spec)
        continue;
      const custom = canvasFrames[cs.canvasId];
      const tiles = custom && custom.length > 0 ? custom : buildBlankCanvasTiles(spec);
      for (const t of tiles) {
        out.push({ slot: t.slot, nameTag: t.nameTag, ...t.lore ? { lore: t.lore } : {} });
      }
    }
  }
  return out;
}
function buildActionFormSpec(manifest2, state) {
  const cur = getBakedState(manifest2, state);
  return {
    title: `${manifest2.routerTag}${cur.tag}${cur.url}`,
    body: `${cur.title} (${cur.key})`,
    buttons: cur.buttons.map((b) => ({
      text: `${b.hitTag}${b.label}`,
      action: b
    }))
  };
}
function textUnits(s) {
  let u = 0;
  for (let i = 0; i < s.length; i++) {
    const c = s.charCodeAt(i);
    if (c === 167) {
      i++;
      continue;
    }
    u += c < 8192 ? 1 : 2;
  }
  return u;
}
function fitText(s, maxUnits) {
  if (textUnits(s) <= maxUnits)
    return s;
  let out = "";
  let u = 0;
  for (let i = 0; i < s.length; i++) {
    const c = s.charCodeAt(i);
    if (c === 167) {
      out += s.slice(i, i + 2);
      i++;
      continue;
    }
    const w = c < 8192 ? 1 : 2;
    if (u + w > maxUnits - 1)
      break;
    out += s[i];
    u += w;
  }
  return out + "\u2026";
}
function spotInFront(head, view, distance, drop) {
  return {
    x: head.x + view.x * distance,
    y: head.y + view.y * distance - drop,
    z: head.z + view.z * distance
  };
}

// dist/runtime/menu.js
import { EntityComponentTypes, EntityDamageCause, ItemStack, system, world } from "@minecraft/server";

// dist/runtime/virtual_container.js
var VALID_OPEN_ERROR_REASONS = /* @__PURE__ */ new Set([
  "ContainerScreenOpen",
  "PlayerDead",
  "PlayerNotReady",
  "PlayerSleeping",
  "PlayerSpectating",
  "PreviousScreenClosing"
]);
function isSignalLike(val) {
  return Boolean(val && typeof val === "object" && typeof val.subscribe === "function" && typeof val.unsubscribe === "function");
}
function getVirtualContainerManager(worldObj) {
  try {
    if (!worldObj || typeof worldObj !== "object")
      return void 0;
    const mgr = worldObj.virtualContainerManager;
    if (!mgr || typeof mgr !== "object")
      return void 0;
    if (typeof mgr.create !== "function")
      return void 0;
    return mgr;
  } catch {
    return void 0;
  }
}
function getVirtualContainerAfterEvents(worldObj) {
  try {
    if (!worldObj || typeof worldObj !== "object")
      return void 0;
    const after = worldObj.afterEvents;
    if (!after || typeof after !== "object")
      return void 0;
    const closeSig = after.virtualContainerClose;
    const changeSig = after.virtualContainerItemChange;
    if (!isSignalLike(closeSig) || !isSignalLike(changeSig))
      return void 0;
    return {
      virtualContainerClose: closeSig,
      virtualContainerItemChange: changeSig
    };
  } catch {
    return void 0;
  }
}
function isVirtualContainerSupported(worldObj) {
  return Boolean(getVirtualContainerManager(worldObj) && getVirtualContainerAfterEvents(worldObj));
}
function getVirtualOpenErrorReason(err) {
  try {
    if (!err || typeof err !== "object")
      return void 0;
    const reason = err.reason;
    if (typeof reason === "string" && VALID_OPEN_ERROR_REASONS.has(reason)) {
      return reason;
    }
    return void 0;
  } catch {
    return void 0;
  }
}
function isRetryableVirtualOpenError(err) {
  const reason = getVirtualOpenErrorReason(err);
  return reason === "PreviousScreenClosing" || reason === "PlayerNotReady";
}

// dist/runtime/menu.js
function invOf(entity) {
  return entity.getComponent(EntityComponentTypes.Inventory)?.container;
}
var BakedMenuManager = class {
  manifest;
  entityId;
  opts;
  resolvedBackend;
  armTicks;
  dynRefreshTicks;
  orphanSweepTicks;
  pvpDodge;
  virtualOpenRetries;
  virtualOpenRetryTicks;
  fallbackToActionForm;
  playerStates = /* @__PURE__ */ new Map();
  menuEntities = /* @__PURE__ */ new Map();
  /** Reverse index: menu entity id -> owning player name (used to block foreign interactions). */
  entityOwners = /* @__PURE__ */ new Map();
  virtualSessions = /* @__PURE__ */ new Map();
  containerSessions = /* @__PURE__ */ new Map();
  openTokens = /* @__PURE__ */ new Map();
  parkUntilTick = /* @__PURE__ */ new Map();
  armedUntil = /* @__PURE__ */ new Map();
  lastHeld = /* @__PURE__ */ new Map();
  lastTakenMarker = /* @__PURE__ */ new Map();
  formTokens = /* @__PURE__ */ new Map();
  cachedCanvasSlots = /* @__PURE__ */ new Map();
  unsubscribers = [];
  installed = false;
  pollRunId;
  sweepRunId;
  /** Returns true if the current Bedrock runtime exposes the Beta `VirtualContainer` APIs. */
  static isVirtualContainerSupported() {
    return isVirtualContainerSupported(world);
  }
  constructor(manifest2, opts = {}) {
    this.manifest = manifest2;
    this.entityId = manifest2.entityId;
    this.opts = opts;
    this.armTicks = opts.armTicks ?? 1200;
    this.dynRefreshTicks = Math.max(1, opts.dynRefreshTicks ?? 10);
    this.orphanSweepTicks = Math.max(20, opts.orphanSweepTicks ?? 100);
    this.pvpDodge = opts.pvpDodge ?? true;
    this.virtualOpenRetries = Math.max(0, Math.round(opts.virtualOpenRetries ?? 10));
    this.virtualOpenRetryTicks = Math.max(1, Math.round(opts.virtualOpenRetryTicks ?? 4));
    this.fallbackToActionForm = opts.fallbackToActionForm ?? true;
    const wantedBackend = opts.backend ?? manifest2.backend ?? "auto";
    if (wantedBackend === "entity") {
      this.resolvedBackend = "entity";
    } else if (wantedBackend === "virtual-container") {
      this.resolvedBackend = "virtual-container";
    } else {
      this.resolvedBackend = isVirtualContainerSupported(world) ? "virtual-container" : "entity";
    }
  }
  /** Returns the resolved container backend active for this manager (`'virtual-container'` or `'entity'`). */
  get activeBackend() {
    return this.resolvedBackend;
  }
  /** Returns the player's currently tracked `VirtualContainer`, if any. */
  getVirtualContainer(playerName) {
    return this.virtualSessions.get(playerName)?.container;
  }
  logErr(context, err) {
    try {
      this.opts.onError?.(context, err);
    } catch {
    }
  }
  trackSub(signal, cb) {
    if (!signal)
      return;
    const bound = signal.subscribe(cb);
    this.unsubscribers.push(() => {
      try {
        signal.unsubscribe(bound);
      } catch {
      }
    });
  }
  /** Gets or initializes the player's menu state. */
  getState(player) {
    let st = this.playerStates.get(player.name);
    if (!st) {
      st = createMenuState(this.manifest);
      this.playerStates.set(player.name, st);
    }
    return st;
  }
  /** Returns the current menu state by player name if initialized. */
  getStateByName(playerName) {
    return this.playerStates.get(playerName);
  }
  /** Returns true if the player currently has an active menu container open. */
  isOpen(playerName) {
    if (this.resolvedBackend === "virtual-container") {
      const session = this.virtualSessions.get(playerName);
      return Boolean(session && session.phase === "open");
    }
    try {
      return this.menuEntities.get(playerName)?.isValid === true;
    } catch {
      return false;
    }
  }
  /** Returns the name of the player that owns the given menu entity id, if any. */
  getOwnerName(entityId) {
    return this.entityOwners.get(entityId);
  }
  /** Returns all valid online players that currently have an active menu container open. */
  getOpenPlayers() {
    const out = [];
    for (const p of world.getAllPlayers()) {
      if (!p.isValid)
        continue;
      if (this.isOpen(p.name))
        out.push(p);
    }
    return out;
  }
  getActiveContainer(playerName) {
    if (this.resolvedBackend === "virtual-container") {
      const s = this.virtualSessions.get(playerName);
      return s && s.phase === "open" ? s.container : void 0;
    }
    const e = this.menuEntities.get(playerName);
    return e?.isValid ? invOf(e) : void 0;
  }
  payloadEqual(a, b) {
    if (a.nameTag !== b.nameTag)
      return false;
    const la = a.lore;
    const lb = b.lore;
    const lenA = la?.length ?? 0;
    const lenB = lb?.length ?? 0;
    if (lenA !== lenB)
      return false;
    for (let i = 0; i < lenA; i++) {
      if (la[i] !== lb[i])
        return false;
    }
    return true;
  }
  /**
   * Immediately writes (dirty or full) `[data-canvas]` tile payloads into the player's open menu
   * container without touching button or dynamic slots. Compares against in-memory cache so
   * unchanged tiles incur zero `getItem`/`getLore` readbacks.
   */
  syncCanvasTiles(player, tiles, opts) {
    if (!player.isValid || tiles.length === 0)
      return 0;
    let cache = this.cachedCanvasSlots.get(player.name);
    if (!cache) {
      cache = /* @__PURE__ */ new Map();
      this.cachedCanvasSlots.set(player.name, cache);
    }
    const c = this.getActiveContainer(player.name);
    if (!c) {
      for (const t of tiles)
        cache.set(t.slot, t);
      return 0;
    }
    const trustDirty = opts?.trustDirty === true;
    const maxSlots = Math.min(this.manifest.containerSize ?? 27, c.size);
    let updated = 0;
    for (const t of tiles) {
      if (t.slot < 1 || t.slot >= maxSlots)
        continue;
      if (!trustDirty) {
        const prev = cache.get(t.slot);
        if (prev && this.payloadEqual(prev, t))
          continue;
      }
      cache.set(t.slot, t);
      const item = new ItemStack(MENU_MARKER_ITEM, 1);
      item.nameTag = t.nameTag;
      if (t.lore && t.lore.length > 0) {
        item.setLore(t.lore);
      }
      c.setItem(t.slot, item);
      updated++;
    }
    return updated;
  }
  /**
   * Installs event handlers and polling loops for the resolved backend (`virtual-container` or `entity`).
   */
  install() {
    if (this.installed)
      return;
    this.installed = true;
    this.trackSub(world.afterEvents.playerInventoryItemChange, (ev) => {
      try {
        const it = ev.itemStack;
        if (it?.typeId !== MENU_MARKER_ITEM || !isBakedMarkerTag(it.nameTag))
          return;
        if (it.nameTag) {
          this.lastTakenMarker.set(ev.player.name, { tag: it.nameTag, tick: system.currentTick });
        }
        const c = invOf(ev.player);
        const now = c?.getItem(ev.slot);
        if (now?.typeId === MENU_MARKER_ITEM && isBakedMarkerTag(now.nameTag)) {
          c?.setItem(ev.slot, void 0);
        }
      } catch {
      }
    });
    this.trackSub(world.afterEvents.playerLeave, (ev) => {
      this.closeByName(ev.playerName);
      this.playerStates.delete(ev.playerName);
    });
    if (this.resolvedBackend === "virtual-container") {
      const vEvents = getVirtualContainerAfterEvents(world);
      if (vEvents) {
        this.trackSub(vEvents.virtualContainerItemChange, (ev) => this.handleVirtualItemChange(ev));
        this.trackSub(vEvents.virtualContainerClose, (ev) => this.handleVirtualClose(ev));
      }
      const itemUseSig = world.afterEvents.itemUse;
      if ((this.opts.triggerItemId || this.opts.isTriggerHeld) && itemUseSig) {
        this.trackSub(itemUseSig, (ev) => {
          try {
            const player = ev.source;
            if (!player || player.typeId !== "minecraft:player" || !player.isValid)
              return;
            const matches = this.opts.isTriggerHeld ? this.opts.isTriggerHeld(player) : Boolean(this.opts.triggerItemId && ev.itemStack?.typeId === this.opts.triggerItemId && (!this.opts.triggerItemNameTag || ev.itemStack.nameTag === this.opts.triggerItemNameTag));
            if (!matches)
              return;
            const curSession = this.virtualSessions.get(player.name);
            if (curSession && curSession.phase !== "closed")
              return;
            this.open(player);
          } catch (err) {
            this.logErr("virtual.itemUse", err);
          }
        });
      }
      this.pollRunId = system.runInterval(() => {
        if (this.virtualSessions.size === 0)
          return;
        for (const session of [...this.virtualSessions.values()]) {
          if (session.phase !== "open")
            continue;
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
    system.run(() => {
      try {
        this.sweepOrphanMenus();
      } catch (err) {
        this.logErr("sweep.init", err);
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
    this.trackSub(world.beforeEvents.playerInteractWithEntity, (ev) => {
      try {
        if (ev.target.typeId !== this.entityId)
          return;
        const ownerName = this.entityOwners.get(ev.target.id);
        if (ownerName !== void 0 && ownerName === ev.player.name)
          return;
        ev.cancel = true;
        const intruder = ev.player;
        if (this.opts.onForeignInteract) {
          system.run(() => {
            try {
              if (intruder.isValid)
                this.opts.onForeignInteract?.(intruder, ownerName);
            } catch (err) {
              this.logErr("onForeignInteract", err);
            }
          });
        }
      } catch (err) {
        try {
          if (ev.target.typeId === this.entityId)
            ev.cancel = true;
        } catch {
        }
        this.logErr("interactGuard", err);
      }
    });
    if (this.pvpDodge) {
      this.trackSub(world.afterEvents.entityHitEntity, (ev) => {
        try {
          if (ev.hitEntity?.typeId !== this.entityId)
            return;
          const rawAttacker = ev.damagingEntity;
          if (!rawAttacker || rawAttacker.typeId !== "minecraft:player" || !rawAttacker.isValid)
            return;
          const attacker = rawAttacker;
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
            target.applyKnockback({ x: v.x / len * 0.4, z: v.z / len * 0.4 }, 0.36);
          }
        } catch {
        }
      });
    }
  }
  /** Opens or updates the baked UI for `player` and navigates to `route` if given. */
  open(player, route) {
    if (!player.isValid)
      return;
    if (this.resolvedBackend === "virtual-container") {
      this.openVirtual(player, route);
      return;
    }
    const st = this.getState(player);
    if (route)
      st.bakedKey = resolveRouteKey(this.manifest, route);
    const now = system.currentTick;
    this.armedUntil.set(player.name, now + this.armTicks);
    if (this.opts.triggerItemId) {
      const c = invOf(player);
      if (c) {
        for (let i = 0; i < Math.min(9, c.size); i++) {
          const it = c.getItem(i);
          if (it?.typeId === this.opts.triggerItemId && (!this.opts.triggerItemNameTag || it.nameTag === this.opts.triggerItemNameTag)) {
            try {
              player.selectedSlotIndex = i;
            } catch {
            }
            break;
          }
        }
      }
    }
    this.lastHeld.set(player.name, this.isHoldingTrigger(player));
    const entity = this.ensureMenuEntity(player);
    const ec = entity ? invOf(entity) : void 0;
    if (ec)
      this.syncContainer(ec, st, player);
  }
  /** Immediately refreshes the player's menu container (e.g. after external game state changes). */
  refresh(player) {
    const c = this.getActiveContainer(player.name);
    if (!c || !player.isValid)
      return;
    this.syncContainer(c, this.getState(player), player);
  }
  /** Navigates a player's menu to `route` in-place (zero flicker) without reopening. */
  navigate(player, route) {
    const st = this.getState(player);
    st.bakedKey = resolveRouteKey(this.manifest, route);
    this.refresh(player);
  }
  /**
   * Switches the active 3D model rendered by `live_player_renderer` (paperdoll-only)
   * using the manifest's configured `modelPropertyId` (`0` / `'player'` / `null` restores vanilla player skin).
   */
  setModel(player, model) {
    const propId = this.manifest.modelPropertyId;
    if (!propId)
      return false;
    const idx = resolveCustomModelIndex(this.manifest, model);
    try {
      const setter = player.setProperty;
      if (typeof setter !== "function")
        return false;
      setter.call(player, propId, idx);
      return true;
    } catch (err) {
      this.logErr(`setModel(${player.name}, ${String(model)})`, err);
      return false;
    }
  }
  syncPlayerModel(player, state) {
    if (!this.manifest.modelPropertyId)
      return;
    if (this.opts.resolveModel) {
      this.setModel(player, this.opts.resolveModel(player, state));
      return;
    }
    const cur = getBakedState(this.manifest, state);
    if (cur.defaultModel !== void 0) {
      this.setModel(player, cur.defaultModel);
    }
  }
  resetPlayerModel(player) {
    if (this.opts.resetModelOnClose === false)
      return;
    if (!this.manifest.modelPropertyId)
      return;
    this.setModel(player, 0);
  }
  /** Closes the menu container for `player`. */
  close(player) {
    this.resetPlayerModel(player);
    if (this.resolvedBackend === "virtual-container") {
      this.closeVirtual(player);
      return;
    }
    this.armedUntil.delete(player.name);
    this.lastTakenMarker.delete(player.name);
    this.cachedCanvasSlots.delete(player.name);
    this.removeMenuEntity(player.name);
    const st = this.playerStates.get(player.name);
    if (st)
      this.opts.onClose?.(player, st);
  }
  /** Closes and cleans up menu state by player name. */
  closeByName(playerName) {
    if (this.resolvedBackend === "virtual-container") {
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
  async openActionFormFallback(player, route) {
    if (!player.isValid)
      return;
    if (this.resolvedBackend === "virtual-container") {
      this.detachVirtualSession(player.name, player);
    } else {
      this.removeMenuEntity(player.name);
    }
    const serverUi = await import("@minecraft/server-ui");
    const ActionFormData = serverUi.ActionFormData;
    const FormCancelationReason = serverUi.FormCancelationReason;
    const st = this.getState(player);
    if (route)
      st.bakedKey = resolveRouteKey(this.manifest, route);
    const token = (this.formTokens.get(player.name) ?? 0) + 1;
    this.formTokens.set(player.name, token);
    let retries = 0;
    while (player.isValid && this.formTokens.get(player.name) === token) {
      const view = buildActionFormSpec(this.manifest, st);
      const form = new ActionFormData().title(view.title).body(view.body);
      for (const btn of view.buttons)
        form.button(btn.text);
      let res;
      try {
        res = await form.show(player);
      } catch (err) {
        this.logErr(`actionForm.show(${player.name})`, err);
        return;
      }
      if (!player.isValid || this.formTokens.get(player.name) !== token)
        return;
      if (res.canceled) {
        if (res.cancelationReason === FormCancelationReason.UserBusy && retries < 2) {
          retries += 1;
          await new Promise((resolve) => system.runTimeout(() => resolve(), 4));
          continue;
        }
        return;
      }
      retries = 0;
      const picked = res.selection !== void 0 ? view.buttons[res.selection]?.action : void 0;
      if (!picked || picked.special === "close") {
        this.opts.onClose?.(player, st);
        return;
      }
      applyBakedButton(this.manifest, st, picked);
      this.opts.onButtonClick?.(player, picked, st);
    }
  }
  /** Closes all active menus, clears intervals/timers, and unsubscribes all listeners. */
  dispose() {
    for (const name of [...this.menuEntities.keys()])
      this.removeMenuEntity(name);
    for (const name of [...this.virtualSessions.keys()])
      this.detachVirtualSession(name);
    for (const session of [...this.containerSessions.values()]) {
      if (session.retryRunId !== void 0) {
        try {
          system.clearRun(session.retryRunId);
        } catch {
        }
        session.retryRunId = void 0;
      }
      session.phase = "closed";
      session.closeNotified = true;
      try {
        session.container.close();
      } catch {
      }
    }
    this.virtualSessions.clear();
    this.containerSessions.clear();
    this.openTokens.clear();
    for (const id of [this.pollRunId, this.sweepRunId]) {
      if (id !== void 0) {
        try {
          system.clearRun(id);
        } catch {
        }
      }
    }
    this.pollRunId = void 0;
    this.sweepRunId = void 0;
    while (this.unsubscribers.length > 0) {
      const unsub = this.unsubscribers.pop();
      try {
        unsub();
      } catch {
      }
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
  openVirtual(player, route) {
    const mgr = getVirtualContainerManager(world);
    const vEvents = getVirtualContainerAfterEvents(world);
    if (!mgr || !vEvents) {
      this.logErr(`virtual.unavailable(${player.name})`, new Error("VirtualContainer API is unavailable (requires Bedrock Beta APIs)."));
      if (this.fallbackToActionForm) {
        void this.openActionFormFallback(player, route);
      }
      return;
    }
    const st = this.getState(player);
    if (route)
      st.bakedKey = resolveRouteKey(this.manifest, route);
    const existing = this.virtualSessions.get(player.name);
    if (existing && existing.phase !== "closed") {
      this.syncContainer(existing.container, st, player);
      return;
    }
    const token = (this.openTokens.get(player.name) ?? 0) + 1;
    this.openTokens.set(player.name, token);
    this.cachedCanvasSlots.delete(player.name);
    const container = mgr.create({
      size: this.manifest.containerSize ?? 27,
      title: this.manifest.invTitleTag
    });
    const session = {
      player,
      playerName: player.name,
      container,
      token,
      phase: "opening",
      retriesLeft: this.virtualOpenRetries,
      closeNotified: false
    };
    this.virtualSessions.set(player.name, session);
    this.containerSessions.set(container, session);
    st.openedTick = system.currentTick;
    this.syncContainer(container, st, player);
    this.tryOpenVirtualSession(session);
  }
  tryOpenVirtualSession(session) {
    if (session.phase === "closed")
      return;
    if (this.virtualSessions.get(session.playerName) !== session)
      return;
    if (this.openTokens.get(session.playerName) !== session.token)
      return;
    if (!session.player.isValid) {
      this.cleanupVirtualSession(session);
      return;
    }
    if (session.retryRunId !== void 0) {
      try {
        system.clearRun(session.retryRunId);
      } catch {
      }
      session.retryRunId = void 0;
    }
    const st = this.getState(session.player);
    this.syncContainer(session.container, st, session.player);
    session.phase = "open";
    try {
      session.container.open(session.player);
    } catch (err) {
      if (isRetryableVirtualOpenError(err) && session.retriesLeft > 0) {
        session.phase = "opening";
        session.retriesLeft -= 1;
        session.retryRunId = system.runTimeout(() => {
          session.retryRunId = void 0;
          this.tryOpenVirtualSession(session);
        }, this.virtualOpenRetryTicks);
        return;
      }
      this.logErr(`virtual.open(${session.playerName})`, err);
      this.cleanupVirtualSession(session);
    }
  }
  cleanupVirtualSession(session) {
    session.phase = "closed";
    if (session.retryRunId !== void 0) {
      try {
        system.clearRun(session.retryRunId);
      } catch {
      }
      session.retryRunId = void 0;
    }
    this.containerSessions.delete(session.container);
    if (this.virtualSessions.get(session.playerName) === session) {
      this.virtualSessions.delete(session.playerName);
      this.cachedCanvasSlots.delete(session.playerName);
    }
  }
  detachVirtualSession(playerName, playerForClose) {
    this.openTokens.set(playerName, (this.openTokens.get(playerName) ?? 0) + 1);
    this.cachedCanvasSlots.delete(playerName);
    const session = this.virtualSessions.get(playerName);
    if (!session)
      return void 0;
    this.virtualSessions.delete(playerName);
    if (session.retryRunId !== void 0) {
      try {
        system.clearRun(session.retryRunId);
      } catch {
      }
      session.retryRunId = void 0;
    }
    session.phase = "closed";
    session.closeNotified = true;
    let closedCount = 0;
    let remainingViewers = 0;
    try {
      if (playerForClose?.isValid) {
        closedCount = session.container.close(playerForClose);
      } else {
        closedCount = session.container.close();
      }
    } catch {
    }
    try {
      remainingViewers = session.container.getViewers().length;
    } catch {
    }
    if (closedCount === 0 && remainingViewers === 0) {
      this.containerSessions.delete(session.container);
    }
    return session;
  }
  closeVirtual(player) {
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
  isMarkerItem(item) {
    return Boolean(item && item.typeId === MENU_MARKER_ITEM && isBakedMarkerTag(item.nameTag));
  }
  returnItemToPlayer(player, item) {
    if (!player.isValid)
      return;
    try {
      const pInv = invOf(player);
      let leftover = item;
      if (pInv && typeof pInv.addItem === "function") {
        leftover = pInv.addItem(item);
      }
      if (leftover) {
        player.dimension.spawnItem(leftover, player.location);
      }
    } catch (err) {
      this.logErr(`virtual.returnItem(${player.name})`, err);
    }
  }
  handleVirtualItemChange(ev) {
    try {
      const session = this.containerSessions.get(ev.container);
      if (!session || session.phase !== "open")
        return;
      if (this.virtualSessions.get(session.playerName) !== session)
        return;
      const player = ev.player;
      if (!player?.isValid || player.name !== session.playerName)
        return;
      const slot = ev.slot;
      if (ev.itemStack && !this.isMarkerItem(ev.itemStack)) {
        const curAtSlot = session.container.getItem(slot);
        if (curAtSlot && !this.isMarkerItem(curAtSlot)) {
          session.container.setItem(slot, void 0);
        }
        this.returnItemToPlayer(player, ev.itemStack);
      }
      this.sweepMarkerItems(player);
      const st = this.getState(player);
      const cur = getBakedState(this.manifest, st);
      const maxSlots = Math.min(this.manifest.containerSize ?? 27, session.container.size);
      if (slot === 0) {
        if (session.container.getItem(0) !== void 0)
          session.container.setItem(0, void 0);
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
      if (btn.special === "close") {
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
      if (!player.isValid)
        return;
      if (this.virtualSessions.get(session.playerName) !== session || session.phase !== "open")
        return;
      if (st.bakedKey !== prevKey) {
        this.syncContainer(session.container, st, player);
      } else {
        this.applySlotItem(session.container, slot, expected);
        this.syncDynamicSlotsOnly(session.container, st, player);
      }
    } catch (err) {
      this.logErr("virtual.itemChange", err);
    }
  }
  rescueVirtualCloseItems(player, ev) {
    try {
      const rawItems = ev.items;
      if (!rawItems || typeof rawItems !== "object")
        return;
      const rawLength = rawItems.length;
      if (typeof rawLength === "number" && Number.isFinite(rawLength)) {
        if (rawLength <= 0)
          return;
        const indexed = rawItems;
        for (let i = 0; i < rawLength; i++) {
          const it = indexed[i];
          if (it && !this.isMarkerItem(it)) {
            this.returnItemToPlayer(player, it);
          }
        }
        return;
      }
      const rawSize = rawItems.size;
      const rawGetItem = rawItems.getItem;
      if (typeof rawSize === "number" && Number.isFinite(rawSize) && typeof rawGetItem === "function") {
        if (rawSize <= 0)
          return;
        const containerLike = rawItems;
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
          const it = rawItems[key];
          if (it && !this.isMarkerItem(it)) {
            this.returnItemToPlayer(player, it);
          }
        }
      }
    } catch {
    }
  }
  handleVirtualClose(ev) {
    try {
      const session = this.containerSessions.get(ev.container);
      if (!session)
        return;
      const isLeft = ev.reason === "PlayerLeft";
      const playerValid = !isLeft && Boolean(ev.player?.isValid);
      if (playerValid) {
        this.rescueVirtualCloseItems(ev.player, ev);
        try {
          this.sweepMarkerItems(ev.player);
        } catch {
        }
      }
      if (ev.reason === "UserBusy" && playerValid && this.virtualSessions.get(session.playerName) === session && !session.closeNotified && session.phase !== "closed" && session.retriesLeft > 0 && this.openTokens.get(session.playerName) === session.token) {
        session.phase = "opening";
        session.retriesLeft -= 1;
        if (session.retryRunId !== void 0) {
          try {
            system.clearRun(session.retryRunId);
          } catch {
          }
        }
        session.retryRunId = system.runTimeout(() => {
          session.retryRunId = void 0;
          this.tryOpenVirtualSession(session);
        }, this.virtualOpenRetryTicks);
        return;
      }
      this.containerSessions.delete(ev.container);
      if (session.retryRunId !== void 0) {
        try {
          system.clearRun(session.retryRunId);
        } catch {
        }
        session.retryRunId = void 0;
      }
      session.phase = "closed";
      const currentForPlayer = this.virtualSessions.get(session.playerName);
      if (currentForPlayer === session) {
        this.virtualSessions.delete(session.playerName);
        this.cachedCanvasSlots.delete(session.playerName);
      } else if (currentForPlayer && currentForPlayer.phase === "opening" && currentForPlayer.retryRunId !== void 0) {
        try {
          system.clearRun(currentForPlayer.retryRunId);
        } catch {
        }
        currentForPlayer.retryRunId = system.run(() => {
          currentForPlayer.retryRunId = void 0;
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
      this.logErr("virtual.close", err);
    }
  }
  // --- Shared container synchronization & Entity backend internals ---
  isHoldingTrigger(player) {
    if (this.opts.isTriggerHeld)
      return this.opts.isTriggerHeld(player);
    if (!this.opts.triggerItemId)
      return false;
    const c = invOf(player);
    if (!c)
      return false;
    const held = c.getItem(player.selectedSlotIndex);
    if (held?.typeId !== this.opts.triggerItemId)
      return false;
    if (this.opts.triggerItemNameTag && held.nameTag !== this.opts.triggerItemNameTag)
      return false;
    return true;
  }
  sweepMarkerItems(player) {
    const c = invOf(player);
    if (!c)
      return;
    for (let i = 0; i < c.size; i++) {
      const it = c.getItem(i);
      if (it?.typeId === MENU_MARKER_ITEM && isBakedMarkerTag(it.nameTag)) {
        c.setItem(i, void 0);
      }
    }
  }
  loreEquals(existing, nextLore) {
    const wantedLen = nextLore?.length ?? 0;
    let curLore = [];
    try {
      const fn = existing.getLore;
      if (typeof fn === "function")
        curLore = fn.call(existing) ?? [];
      else
        return wantedLen === 0;
    } catch {
      return false;
    }
    if (curLore.length !== wantedLen)
      return false;
    for (let i = 0; i < wantedLen; i++) {
      if (curLore[i] !== nextLore[i])
        return false;
    }
    return true;
  }
  applySlotItem(c, slot, nameTag, lore) {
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
  syncContainer(c, state, player) {
    this.syncPlayerModel(player, state);
    const dynValues = this.opts.resolveDynamicValues ? this.opts.resolveDynamicValues(player, state) : {};
    const barValues = this.opts.resolveBarValues ? this.opts.resolveBarValues(player, state) : {};
    const canvasFrames = this.opts.resolveCanvasFrames ? this.opts.resolveCanvasFrames(player, state) : {};
    const plan = buildInvSlotPlan(this.manifest, state, dynValues, barValues, canvasFrames);
    const wanted = /* @__PURE__ */ new Map();
    for (const s of plan)
      wanted.set(s.slot, s);
    if (!this.opts.resolveCanvasFrames) {
      const cached = this.cachedCanvasSlots.get(player.name);
      const cur = getBakedState(this.manifest, state);
      if (cached && cur.canvasSlots?.length) {
        const activeCanvasSlotNums = new Set(cur.canvasSlots.map((cs) => cs.slot));
        for (const [slotNum, tile] of cached) {
          if (activeCanvasSlotNums.has(slotNum)) {
            wanted.set(slotNum, { slot: slotNum, nameTag: tile.nameTag, ...tile.lore ? { lore: tile.lore } : {} });
          }
        }
      }
    }
    const maxSlots = Math.min(this.manifest.containerSize ?? 27, c.size);
    if (c.getItem(0) !== void 0)
      c.setItem(0, void 0);
    for (let slot = 1; slot < maxSlots; slot++) {
      const spec = wanted.get(slot);
      if (!spec) {
        if (c.getItem(slot) !== void 0)
          c.setItem(slot, void 0);
        continue;
      }
      this.applySlotItem(c, slot, spec.nameTag, spec.lore);
    }
  }
  syncDynamicSlotsOnly(c, state, player) {
    const cur = getBakedState(this.manifest, state);
    const maxSlots = Math.min(this.manifest.containerSize ?? 27, c.size);
    if (cur.dynSlots?.length) {
      const dynValues = this.opts.resolveDynamicValues ? this.opts.resolveDynamicValues(player, state) : {};
      for (const ds of cur.dynSlots) {
        if (ds.slot < 1 || ds.slot >= maxSlots)
          continue;
        const raw = dynValues[ds.dynId] ?? "";
        const safe = raw.length > 240 ? raw.slice(0, 240) : raw;
        this.applySlotItem(c, ds.slot, `${ds.maskTag}\xA7r${safe}`);
      }
    }
    if (cur.barSlots?.length) {
      const barValues = this.opts.resolveBarValues ? this.opts.resolveBarValues(player, state) : {};
      for (const bs of cur.barSlots) {
        if (bs.slot < 1 || bs.slot >= maxSlots)
          continue;
        const pctVal = barValues[bs.barId] ?? 0;
        const clamped = Number.isFinite(pctVal) ? Math.max(0, Math.min(100, pctVal)) : 0;
        const step = clamped <= 0 ? 0 : Math.max(1, Math.min(20, Math.round(clamped / 5)));
        const prefix = bs.barTag || "\xA7b\xA7";
        this.applySlotItem(c, bs.slot, `${prefix}${String(step).padStart(2, "0")}`);
      }
    }
  }
  clearEntitySafely(e) {
    try {
      if (!e.isValid)
        return;
      const c = invOf(e);
      if (c) {
        for (let i = 0; i < c.size; i++) {
          if (c.getItem(i) !== void 0)
            c.setItem(i, void 0);
        }
      }
      e.remove();
    } catch (err) {
      this.logErr("entity.remove", err);
    }
  }
  removeMenuEntity(playerName) {
    this.parkUntilTick.delete(playerName);
    const e = this.menuEntities.get(playerName);
    this.menuEntities.delete(playerName);
    if (e) {
      for (const [id, owner] of this.entityOwners) {
        if (owner === playerName)
          this.entityOwners.delete(id);
      }
      this.clearEntitySafely(e);
    }
  }
  findPvpTargetInView(player) {
    try {
      const hits = player.getEntitiesFromViewDirection({
        maxDistance: 3.8,
        excludeTypes: [this.entityId]
      });
      for (const h of hits) {
        const target = h.entity;
        if (!target?.isValid || target.id === player.id)
          continue;
        if (target.getComponent(EntityComponentTypes.Health))
          return target;
      }
    } catch {
    }
    return void 0;
  }
  desiredMenuSpot(player) {
    const head = player.getHeadLocation();
    const view = player.getViewDirection();
    const parked = this.pvpDodge && (system.currentTick < (this.parkUntilTick.get(player.name) ?? 0) || this.findPvpTargetInView(player) !== void 0);
    return parked ? spotInFront(head, view, -1.5, 0.2) : spotInFront(head, view, 1.35, 0.5);
  }
  ensureMenuEntity(player) {
    let e = this.menuEntities.get(player.name);
    const pos = this.desiredMenuSpot(player);
    if (!e || !e.isValid) {
      try {
        this.cachedCanvasSlots.delete(player.name);
        e = player.dimension.spawnEntity(this.entityId, pos);
        e.nameTag = this.manifest.invTitleTag;
        try {
          e.addEffect("invisibility", 2e7, { showParticles: false });
        } catch {
        }
        this.menuEntities.set(player.name, e);
        this.entityOwners.set(e.id, player.name);
        const st = this.getState(player);
        st.openedTick = system.currentTick;
        const ec = invOf(e);
        if (ec)
          this.syncContainer(ec, st, player);
      } catch (err) {
        this.logErr(`entity.spawn(${player.name})`, err);
        return void 0;
      }
    } else {
      try {
        e.teleport(pos);
      } catch {
      }
    }
    return e;
  }
  pollPlayer(player) {
    if (!player.isValid)
      return;
    const held = this.isHoldingTrigger(player);
    const now = system.currentTick;
    const armed = (this.armedUntil.get(player.name) ?? 0) > now;
    const prevHeld = this.lastHeld.get(player.name) ?? false;
    if (prevHeld !== held) {
      this.lastHeld.set(player.name, held);
      if (!held && (this.opts.triggerItemId || this.opts.isTriggerHeld)) {
        this.armedUntil.delete(player.name);
        if (this.menuEntities.has(player.name))
          this.removeMenuEntity(player.name);
        return;
      }
    }
    if (!held && !armed) {
      if (this.menuEntities.has(player.name))
        this.removeMenuEntity(player.name);
      return;
    }
    const menu = this.ensureMenuEntity(player);
    const c = menu ? invOf(menu) : void 0;
    if (!menu || !c)
      return;
    const state = this.getState(player);
    const cur = getBakedState(this.manifest, state);
    const slot1 = c.getItem(1);
    if (slot1?.typeId !== MENU_MARKER_ITEM || slot1.nameTag !== cur.tag) {
      this.sweepMarkerItems(player);
      this.syncContainer(c, state, player);
      return;
    }
    const maxSlots = Math.min(this.manifest.containerSize ?? 27, c.size);
    const triggered = [];
    for (let j = 0; j < cur.buttons.length && 2 + j < maxSlots; j++) {
      const slot = 2 + j;
      const item = c.getItem(slot);
      const expected = `${cur.buttons[j].hitTag}${cur.buttons[j].label}`;
      if (item?.typeId === MENU_MARKER_ITEM && item.nameTag === expected)
        continue;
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
        if (cur.buttons[j].special === "close") {
          this.close(player);
          return;
        }
      }
      if (armed)
        this.armedUntil.set(player.name, now + this.armTicks);
      const prevKey = state.bakedKey;
      for (const j of triggered) {
        const btn = cur.buttons[j];
        applyBakedButton(this.manifest, state, btn);
        this.opts.onButtonClick?.(player, btn, state);
        if (!player.isValid)
          return;
      }
      const still = this.menuEntities.get(player.name);
      const sc = still?.isValid ? invOf(still) : void 0;
      if (!sc)
        return;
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
  sweepOrphanMenus() {
    const online = new Set(world.getAllPlayers().filter((p) => p.isValid).map((p) => p.name));
    const owned = /* @__PURE__ */ new Set();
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
    for (const dimId of ["overworld", "nether", "the_end"]) {
      try {
        for (const e of world.getDimension(dimId).getEntities({ type: this.entityId })) {
          if (!owned.has(e.id))
            this.clearEntitySafely(e);
        }
      } catch {
      }
    }
  }
};

// dist/runtime/hud.js
import { system as system2, world as world2 } from "@minecraft/server";

// examples/model-profile-demo/packs/bp/src/generated/baked_site.json
var baked_site_default = {
  version: 1,
  namespace: "mp_demo",
  entityId: "mp_demo:menu",
  backend: "virtual-container",
  containerSize: 27,
  routerTag: "\xA7w\xA7b",
  invTitleTag: "\xA7b\xA7w\xA7n\xA7h",
  viewport: [
    528,
    297
  ],
  sourceScale: 2,
  texScale: 2,
  initialState: "player",
  hitboxCount: 11,
  hitFxCount: 11,
  stateCount: 2,
  animCount: 0,
  motionCount: 0,
  dynCount: 3,
  barCount: 0,
  canvasCount: 0,
  canvasSlotCount: 0,
  modelCount: 3,
  modelPropertyId: "mp_demo:ui_model",
  customModels: [
    {
      id: "creeper",
      index: 1,
      geometry: "geometry.creeper",
      texture: "textures/entity/creeper/creeper",
      material: "entity_alphatest",
      scale: 1
    },
    {
      id: "zombie",
      index: 2,
      geometry: "geometry.zombie.v1.8",
      texture: "textures/entity/zombie/zombie",
      material: "entity_alphatest",
      scale: 1
    },
    {
      id: "iron_golem",
      index: 3,
      geometry: "geometry.irongolem",
      texture: "textures/entity/iron_golem",
      material: "entity_alphatest",
      scale: 1
    },
    {
      id: "crystal_drone",
      index: 4,
      geometry: "geometry.mp_demo_crystal_drone",
      texture: "textures/entity/mp_demo_crystal_drone",
      material: "entity_alphatest",
      scale: 1
    }
  ],
  animations: {},
  motions: {},
  bars: {},
  canvases: {},
  models: [
    {
      modelId: "hero_cursor",
      renderer: "player",
      look: "cursor",
      scale: 1.05,
      offsetX: "0%",
      offsetY: "-18%",
      layer: 7,
      clip: true,
      xPct: "27.367%",
      yPct: "31.987%",
      wPct: "30.303%",
      hPct: "41.751%",
      states: [
        "player"
      ]
    },
    {
      modelId: "hero_spin",
      renderer: "player",
      look: "auto",
      scale: 1.05,
      offsetX: "0%",
      offsetY: "-18%",
      layer: 7,
      clip: true,
      xPct: "64.299%",
      yPct: "31.987%",
      wPct: "30.303%",
      hPct: "41.751%",
      states: [
        "player"
      ]
    },
    {
      modelId: "mob_stage",
      renderer: "player",
      look: "auto",
      scale: 1.05,
      offsetX: "0%",
      offsetY: "-18%",
      layer: 7,
      clip: true,
      xPct: "27.367%",
      yPct: "31.313%",
      wPct: "32.197%",
      hPct: "46.465%",
      states: [
        "mobs"
      ]
    }
  ],
  states: {
    player: {
      key: "player",
      index: 0,
      tag: "\xA7s\xA70\xA70",
      texture: "textures/ui/mp_demo/s_00_player",
      texturePng: "textures/ui/mp_demo/s_00_player.png",
      url: "baked://player",
      title: "3D Model Demo \xB7 PLAYER",
      buttons: [
        {
          hitId: "close",
          hitTag: "\xA7h\xA70\xA70",
          label: "\uB2EB\uAE30",
          x: 494,
          y: 13,
          w: 20,
          h: 19,
          xPct: "93.561%",
          yPct: "4.377%",
          wPct: "3.788%",
          hPct: "6.397%",
          nextState: "player",
          special: null,
          hitFxHover: "textures/ui/mp_demo/hitfx_player_close_hover.png",
          hitFxPress: "textures/ui/mp_demo/hitfx_player_close_hover.png"
        },
        {
          hitId: "nav_player",
          hitTag: "\xA7h\xA70\xA71",
          label: "\uBA40\uD2F0 3D \uD50C\uB808\uC774\uC5B4",
          x: 16,
          y: 66,
          w: 92,
          h: 23,
          xPct: "3.03%",
          yPct: "22.222%",
          wPct: "17.424%",
          hPct: "7.744%",
          nextState: "player",
          special: null,
          hitFxHover: "textures/ui/mp_demo/hitfx_player_nav_player_hover.png",
          hitFxPress: "textures/ui/mp_demo/hitfx_player_nav_player_hover.png"
        },
        {
          hitId: "nav_mobs",
          hitTag: "\xA7h\xA70\xA72",
          label: "\uBAB9 / \uCEE4\uC2A4\uD140 Geo",
          x: 16,
          y: 94,
          w: 92,
          h: 23,
          xPct: "3.03%",
          yPct: "31.65%",
          wPct: "17.424%",
          hPct: "7.744%",
          nextState: "mobs",
          special: null,
          hitFxHover: "textures/ui/mp_demo/hitfx_player_nav_mobs_hover.png",
          hitFxPress: "textures/ui/mp_demo/hitfx_player_nav_mobs_hover.png"
        }
      ],
      dynSlots: [
        {
          slot: 26,
          dynId: "header_status",
          maskTag: "\xA79\xA70",
          tone: "main"
        },
        {
          slot: 25,
          dynId: "footer_log",
          maskTag: "\xA79\xA70",
          tone: "main"
        }
      ],
      barSlots: []
    },
    mobs: {
      key: "mobs",
      index: 1,
      tag: "\xA7s\xA70\xA71",
      texture: "textures/ui/mp_demo/s_01_mobs",
      texturePng: "textures/ui/mp_demo/s_01_mobs.png",
      url: "baked://mobs",
      title: "3D Model Demo \xB7 MOBS",
      buttons: [
        {
          hitId: "close",
          hitTag: "\xA7h\xA70\xA73",
          label: "\uB2EB\uAE30",
          x: 494,
          y: 13,
          w: 20,
          h: 19,
          xPct: "93.561%",
          yPct: "4.377%",
          wPct: "3.788%",
          hPct: "6.397%",
          nextState: "mobs",
          special: null,
          hitFxHover: "textures/ui/mp_demo/hitfx_mobs_close_hover.png",
          hitFxPress: "textures/ui/mp_demo/hitfx_mobs_close_hover.png"
        },
        {
          hitId: "nav_player",
          hitTag: "\xA7h\xA70\xA74",
          label: "\uBA40\uD2F0 3D \uD50C\uB808\uC774\uC5B4",
          x: 16,
          y: 66,
          w: 92,
          h: 23,
          xPct: "3.03%",
          yPct: "22.222%",
          wPct: "17.424%",
          hPct: "7.744%",
          nextState: "player",
          special: null,
          hitFxHover: "textures/ui/mp_demo/hitfx_mobs_nav_player_hover.png",
          hitFxPress: "textures/ui/mp_demo/hitfx_mobs_nav_player_hover.png"
        },
        {
          hitId: "nav_mobs",
          hitTag: "\xA7h\xA70\xA75",
          label: "\uBAB9 / \uCEE4\uC2A4\uD140 Geo",
          x: 16,
          y: 94,
          w: 92,
          h: 23,
          xPct: "3.03%",
          yPct: "31.65%",
          wPct: "17.424%",
          hPct: "7.744%",
          nextState: "mobs",
          special: null,
          hitFxHover: "textures/ui/mp_demo/hitfx_mobs_nav_mobs_hover.png",
          hitFxPress: "textures/ui/mp_demo/hitfx_mobs_nav_mobs_hover.png"
        },
        {
          hitId: "model_player",
          hitTag: "\xA7h\xA70\xA76",
          label: "\uD50C\uB808\uC774\uC5B4 \uAE30\uBCF8",
          x: 336,
          y: 72,
          w: 175,
          h: 28,
          xPct: "63.636%",
          yPct: "24.242%",
          wPct: "33.144%",
          hPct: "9.428%",
          nextState: "mobs",
          special: null,
          hitFxHover: "textures/ui/mp_demo/hitfx_mobs_model_player_hover.png",
          hitFxPress: "textures/ui/mp_demo/hitfx_mobs_model_player_press.png",
          sound: "random.click"
        },
        {
          hitId: "model_creeper",
          hitTag: "\xA7h\xA70\xA77",
          label: "\uD06C\uB9AC\uD37C",
          x: 336,
          y: 105,
          w: 175,
          h: 28,
          xPct: "63.636%",
          yPct: "35.354%",
          wPct: "33.144%",
          hPct: "9.428%",
          nextState: "mobs",
          special: null,
          hitFxHover: "textures/ui/mp_demo/hitfx_mobs_model_creeper_hover.png",
          hitFxPress: "textures/ui/mp_demo/hitfx_mobs_model_creeper_press.png",
          sound: "random.orb"
        },
        {
          hitId: "model_zombie",
          hitTag: "\xA7h\xA70\xA78",
          label: "\uC880\uBE44",
          x: 336,
          y: 138,
          w: 175,
          h: 28,
          xPct: "63.636%",
          yPct: "46.465%",
          wPct: "33.144%",
          hPct: "9.428%",
          nextState: "mobs",
          special: null,
          hitFxHover: "textures/ui/mp_demo/hitfx_mobs_model_zombie_hover.png",
          hitFxPress: "textures/ui/mp_demo/hitfx_mobs_model_zombie_press.png",
          sound: "random.orb"
        },
        {
          hitId: "model_iron_golem",
          hitTag: "\xA7h\xA70\xA79",
          label: "\uCCA0 \uACE8\uB818",
          x: 336,
          y: 171,
          w: 175,
          h: 28,
          xPct: "63.636%",
          yPct: "57.576%",
          wPct: "33.144%",
          hPct: "9.428%",
          nextState: "mobs",
          special: null,
          hitFxHover: "textures/ui/mp_demo/hitfx_mobs_model_iron_golem_hover.png",
          hitFxPress: "textures/ui/mp_demo/hitfx_mobs_model_iron_golem_press.png",
          sound: "random.orb"
        },
        {
          hitId: "model_crystal_drone",
          hitTag: "\xA7h\xA71\xA70",
          label: "\uD06C\uB9AC\uC2A4\uD0C8 \uB4DC\uB860",
          x: 336,
          y: 204,
          w: 175,
          h: 33,
          xPct: "63.636%",
          yPct: "68.687%",
          wPct: "33.144%",
          hPct: "11.111%",
          nextState: "mobs",
          special: null,
          hitFxHover: "textures/ui/mp_demo/hitfx_mobs_model_crystal_drone_hover.png",
          hitFxPress: "textures/ui/mp_demo/hitfx_mobs_model_crystal_drone_press.png",
          sound: "random.levelup"
        }
      ],
      dynSlots: [
        {
          slot: 26,
          dynId: "header_status",
          maskTag: "\xA79\xA70",
          tone: "main"
        },
        {
          slot: 25,
          dynId: "footer_log",
          maskTag: "\xA79\xA70",
          tone: "main"
        },
        {
          slot: 24,
          dynId: "active_model",
          maskTag: "\xA79\xA70",
          tone: "main"
        }
      ],
      barSlots: []
    }
  }
};

// examples/model-profile-demo/packs/bp/src/main.ts
var manifest = baked_site_default;
var MODEL_LABELS = {
  player: "\uD50C\uB808\uC774\uC5B4 \uAE30\uBCF8 (0)",
  creeper: "\uD06C\uB9AC\uD37C (1)",
  zombie: "\uC880\uBE44 (2)",
  iron_golem: "\uCCA0 \uACE8\uB818 (3)",
  crystal_drone: "\uD06C\uB9AC\uC2A4\uD0C8 \uB4DC\uB860 \xB7 Custom Geo (4)"
};
var stateByPlayer = /* @__PURE__ */ new Map();
function demoOf(player) {
  let s = stateByPlayer.get(player.name);
  if (!s) {
    s = {
      modelId: null,
      lastLog: "\uB098\uCE68\uBC18 \uC6B0\uD074\uB9AD \uB610\uB294 !demo | \uBAB9/\uCEE4\uC2A4\uD140 Geo \uC804\uD658: !mobs"
    };
    stateByPlayer.set(player.name, s);
  }
  return s;
}
var demoMenu = new BakedMenuManager(manifest, {
  backend: "virtual-container",
  triggerItemId: "minecraft:compass",
  dynRefreshTicks: 5,
  resetModelOnClose: true,
  resolveModel(player, state) {
    if (state.bakedKey !== "mobs") return 0;
    return demoOf(player).modelId ?? 0;
  },
  resolveDynamicValues(player, state) {
    const s = demoOf(player);
    const activeModelLabel = MODEL_LABELS[s.modelId ?? "player"] ?? String(s.modelId);
    let propVal = "?";
    try {
      const getter = player.getProperty;
      if (typeof getter === "function" && manifest.modelPropertyId) {
        propVal = String(getter.call(player, manifest.modelPropertyId));
      }
    } catch {
    }
    return {
      header_status: fitText(
        `\xA7b${demoMenu.activeBackend} \xA77| \uD0ED: \xA7f${state.bakedKey} \xA77| \uBAA8\uB378: \xA7e${s.modelId ?? "player"} (${propVal})`,
        48
      ),
      active_model: fitText(`\uD604\uC7AC \uBAA8\uB378: ${activeModelLabel} [prop=${propVal}]`, 38),
      footer_log: fitText(s.lastLog, 92)
    };
  },
  onButtonClick(player, button) {
    const s = demoOf(player);
    const id = button.hitId;
    if (id === "model_player") {
      s.modelId = null;
      const ok = demoMenu.setModel(player, 0);
      s.lastLog = ok ? "\xA7a\uBAA8\uB378 \uC804\uD658: \xA7f\uD50C\uB808\uC774\uC5B4 \uAE30\uBCF8 (prop=0)" : "\xA7csetProperty \uC2E4\uD328 (BP player.json \uD655\uC778 \uD544\uC694)";
      return;
    }
    if (id === "model_creeper") {
      s.modelId = "creeper";
      const ok = demoMenu.setModel(player, "creeper");
      s.lastLog = ok ? "\xA7a\uBAA8\uB378 \uC804\uD658: \xA7f\uD06C\uB9AC\uD37C (prop=1)" : "\xA7csetProperty \uC2E4\uD328 (BP player.json \uD655\uC778 \uD544\uC694)";
      return;
    }
    if (id === "model_zombie") {
      s.modelId = "zombie";
      const ok = demoMenu.setModel(player, "zombie");
      s.lastLog = ok ? "\xA7a\uBAA8\uB378 \uC804\uD658: \xA7f\uC880\uBE44 (prop=2)" : "\xA7csetProperty \uC2E4\uD328 (BP player.json \uD655\uC778 \uD544\uC694)";
      return;
    }
    if (id === "model_iron_golem") {
      s.modelId = "iron_golem";
      const ok = demoMenu.setModel(player, "iron_golem");
      s.lastLog = ok ? "\xA7a\uBAA8\uB378 \uC804\uD658: \xA7f\uCCA0 \uACE8\uB818 (prop=3)" : "\xA7csetProperty \uC2E4\uD328 (BP player.json \uD655\uC778 \uD544\uC694)";
      return;
    }
    if (id === "model_crystal_drone") {
      s.modelId = "crystal_drone";
      const ok = demoMenu.setModel(player, "crystal_drone");
      s.lastLog = ok ? "\xA7b\uBAA8\uB378 \uC804\uD658: \xA7f\uD06C\uB9AC\uC2A4\uD0C8 \uB4DC\uB860 Custom Geo (prop=4)" : "\xA7csetProperty \uC2E4\uD328 (BP player.json \uD655\uC778 \uD544\uC694)";
      return;
    }
  },
  onError(context, err) {
    try {
      console.warn(`[mp_demo] ${context}: ${String(err?.message ?? err)}`);
    } catch {
    }
  }
});
demoMenu.install();
world3.afterEvents.playerSpawn.subscribe((ev) => {
  if (!ev.initialSpawn) return;
  const p = ev.player;
  try {
    const inv = p.getComponent(EntityComponentTypes2.Inventory)?.container;
    if (inv) {
      let hasCompass = false;
      for (let i = 0; i < inv.size; i++) {
        if (inv.getItem(i)?.typeId === "minecraft:compass") {
          hasCompass = true;
          break;
        }
      }
      if (!hasCompass) {
        const compass = new ItemStack2("minecraft:compass", 1);
        compass.nameTag = "\xA7b3D \uBAA8\uB378 & Geo \uD14C\uC2A4\uD2B8";
        inv.addItem(compass);
      }
    }
    p.sendMessage(
      "\xA7b[3D \uBAA8\uB378 \uB370\uBAA8] \xA7e\uB098\uCE68\uBC18 \uC6B0\uD074\uB9AD \xA7f\uB610\uB294 \xA7e!demo \xA77| \uBAB9/\uCEE4\uC2A4\uD140 Geo: \xA7e!mobs"
    );
  } catch {
  }
});
world3.beforeEvents.chatSend.subscribe((ev) => {
  const raw = ev.message.trim();
  const lower = raw.toLowerCase();
  if (lower === "!demo" || lower === "!\uBAA8\uB378" || lower === "!model") {
    ev.cancel = true;
    system3.run(() => {
      demoMenu.open(ev.sender, "player");
    });
    return;
  }
  if (lower === "!mobs" || lower === "!\uBAB9") {
    ev.cancel = true;
    system3.run(() => {
      demoMenu.open(ev.sender, "mobs");
    });
    return;
  }
});
system3.afterEvents.scriptEventReceive.subscribe((ev) => {
  const player = ev.sourceEntity;
  if (!player || player.typeId !== "minecraft:player") return;
  if (ev.id === "mp_demo:open") {
    const tab = ev.message.trim() || "player";
    demoMenu.open(player, tab);
  }
});
export {
  demoMenu
};
