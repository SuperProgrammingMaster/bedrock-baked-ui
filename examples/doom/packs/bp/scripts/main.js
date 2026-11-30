// packs/bp/src/main.ts
import { system as system3, world as world3 } from "@minecraft/server";
import { http, HttpHeader, HttpRequest, HttpRequestMethod } from "@minecraft/server-net";

// ../../dist/runtime/canvas.js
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

// ../../dist/runtime/sim.js
var MENU_MARKER_ITEM = "minecraft:paper";
function isBakedMarkerTag(nameTag) {
  if (!nameTag)
    return false;
  return /^§[sh9bc]§\d(§\d)?/.test(nameTag);
}
function resolveRouteKey(manifest, route) {
  if (route) {
    const trimmed = route.trim();
    if (manifest.states[trimmed])
      return trimmed;
    const lower = trimmed.toLowerCase();
    if (manifest.states[lower])
      return lower;
    const found = Object.values(manifest.states).find((s) => s.key.toLowerCase() === lower || s.url.toLowerCase().includes(lower));
    if (found)
      return found.key;
  }
  return manifest.initialState;
}
function createMenuState(manifest, initialRoute) {
  return {
    bakedKey: resolveRouteKey(manifest, initialRoute),
    clicks: 0,
    openedTick: 0
  };
}
function getBakedState(manifest, state) {
  return manifest.states[state.bakedKey] ?? manifest.states[manifest.initialState];
}
function applyBakedButton(manifest, state, button) {
  state.clicks += 1;
  if (button.nextState && button.nextState in manifest.states) {
    state.bakedKey = button.nextState;
  }
  return getBakedState(manifest, state);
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
function buildInvSlotPlan(manifest, state, dynValues = {}, barValues = {}, canvasFrames = {}) {
  const maxSlots = manifest.containerSize ?? 27;
  const cur = getBakedState(manifest, state);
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
  if (cur.canvasSlots?.length && manifest.canvases) {
    const emittedCanvas = /* @__PURE__ */ new Set();
    for (const cs of cur.canvasSlots) {
      if (emittedCanvas.has(cs.canvasId))
        continue;
      emittedCanvas.add(cs.canvasId);
      const spec = manifest.canvases[cs.canvasId];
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
function buildActionFormSpec(manifest, state) {
  const cur = getBakedState(manifest, state);
  return {
    title: `${manifest.routerTag}${cur.tag}${cur.url}`,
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

// ../../dist/runtime/menu.js
import { EntityComponentTypes, EntityDamageCause, ItemStack, system, world } from "@minecraft/server";
function invOf(entity) {
  return entity.getComponent(EntityComponentTypes.Inventory)?.container;
}
var BakedMenuManager = class {
  manifest;
  entityId;
  opts;
  armTicks;
  dynRefreshTicks;
  orphanSweepTicks;
  pvpDodge;
  playerStates = /* @__PURE__ */ new Map();
  menuEntities = /* @__PURE__ */ new Map();
  /** Reverse index: menu entity id -> owning player name (used to block foreign interactions). */
  entityOwners = /* @__PURE__ */ new Map();
  parkUntilTick = /* @__PURE__ */ new Map();
  armedUntil = /* @__PURE__ */ new Map();
  lastHeld = /* @__PURE__ */ new Map();
  lastTakenMarker = /* @__PURE__ */ new Map();
  formTokens = /* @__PURE__ */ new Map();
  cachedCanvasSlots = /* @__PURE__ */ new Map();
  installed = false;
  pollRunId;
  sweepRunId;
  constructor(manifest, opts = {}) {
    this.manifest = manifest;
    this.entityId = manifest.entityId;
    this.opts = opts;
    this.armTicks = opts.armTicks ?? 1200;
    this.dynRefreshTicks = Math.max(1, opts.dynRefreshTicks ?? 10);
    this.orphanSweepTicks = Math.max(20, opts.orphanSweepTicks ?? 100);
    this.pvpDodge = opts.pvpDodge ?? true;
  }
  logErr(context, err) {
    try {
      this.opts.onError?.(context, err);
    } catch {
    }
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
  /** Returns true if the player currently has an active menu entity spawned. */
  isOpen(playerName) {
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
  /** Returns all valid online players that currently have an active menu entity spawned. */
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
    const e = this.menuEntities.get(player.name);
    if (!e?.isValid) {
      for (const t of tiles)
        cache.set(t.slot, t);
      return 0;
    }
    const c = invOf(e);
    if (!c)
      return 0;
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
   * Installs tick polling, tick-late marker sweep, orphan entity cleanup, foreign-interaction guard,
   * and PvP melee pass-through.
   */
  install() {
    if (this.installed)
      return;
    this.installed = true;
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
    world.beforeEvents.playerInteractWithEntity.subscribe((ev) => {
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
    world.afterEvents.playerInventoryItemChange.subscribe((ev) => {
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
    if (this.pvpDodge) {
      world.afterEvents.entityHitEntity.subscribe((ev) => {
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
    world.afterEvents.playerLeave.subscribe((ev) => {
      this.closeByName(ev.playerName);
      this.playerStates.delete(ev.playerName);
    });
  }
  /** Arms the zero-flicker Entity Inventory UI for `player` and navigates to `route` if given. */
  open(player, route) {
    if (!player.isValid)
      return;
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
    if (entity)
      this.syncContainer(entity, st, player);
  }
  /** Immediately refreshes the player's menu container (e.g. after external game state changes). */
  refresh(player) {
    const e = this.menuEntities.get(player.name);
    if (!e?.isValid || !player.isValid)
      return;
    this.syncContainer(e, this.getState(player), player);
  }
  /** Navigates a player's menu to `route` in-place (zero flicker) without reopening. */
  navigate(player, route) {
    const st = this.getState(player);
    st.bakedKey = resolveRouteKey(this.manifest, route);
    this.refresh(player);
  }
  /** Closes the menu entity for `player`. */
  close(player) {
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
    this.armedUntil.delete(playerName);
    this.lastHeld.delete(playerName);
    this.lastTakenMarker.delete(playerName);
    this.cachedCanvasSlots.delete(playerName);
    this.formTokens.set(playerName, (this.formTokens.get(playerName) ?? 0) + 1);
    this.removeMenuEntity(playerName);
  }
  /**
   * Opens the baked menu using `@minecraft/server-ui` `ActionFormData` (`ui/server_form.json` fallback).
   * Useful for chat commands or environments where Entity Inventory UI is unavailable.
   */
  async openActionFormFallback(player, route) {
    if (!player.isValid)
      return;
    this.removeMenuEntity(player.name);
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
  /** Removes all active menu entities and clears intervals (useful for tests or hot reload). */
  dispose() {
    for (const name of [...this.menuEntities.keys()])
      this.removeMenuEntity(name);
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
  syncContainer(entity, state, player) {
    const c = invOf(entity);
    if (!c)
      return;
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
  syncDynamicSlotsOnly(entity, state, player) {
    const c = invOf(entity);
    if (!c)
      return;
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
        this.syncContainer(e, st, player);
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
    const menu2 = this.ensureMenuEntity(player);
    const c = menu2 ? invOf(menu2) : void 0;
    if (!menu2 || !c)
      return;
    const state = this.getState(player);
    const cur = getBakedState(this.manifest, state);
    const slot1 = c.getItem(1);
    if (slot1?.typeId !== MENU_MARKER_ITEM || slot1.nameTag !== cur.tag) {
      this.sweepMarkerItems(player);
      this.syncContainer(menu2, state, player);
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
          this.syncContainer(menu2, state, player);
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
      if (!still?.isValid)
        return;
      if (state.bakedKey !== prevKey) {
        this.syncContainer(still, state, player);
      } else {
        const sc = invOf(still);
        if (sc) {
          for (const j of triggered) {
            const btn = cur.buttons[j];
            this.applySlotItem(sc, 2 + j, `${btn.hitTag}${btn.label}`);
          }
        }
        this.syncDynamicSlotsOnly(still, state, player);
      }
      return;
    }
    if (now % this.dynRefreshTicks === 0) {
      if (this.opts.resolveCanvasFrames && cur.canvasSlots?.length) {
        this.syncContainer(menu2, state, player);
      } else if (cur.dynSlots?.length || cur.barSlots?.length) {
        this.syncDynamicSlotsOnly(menu2, state, player);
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

// ../../dist/runtime/hud.js
import { system as system2, world as world2 } from "@minecraft/server";

// packs/bp/src/generated/baked_site.json
var baked_site_default = {
  version: 1,
  namespace: "doom_ui",
  entityId: "doom_ui:cabinet",
  containerSize: 27,
  routerTag: "\xA7w\xA7b",
  invTitleTag: "\xA7b\xA7w\xA7n\xA7h",
  viewport: [
    352,
    198
  ],
  sourceScale: 3,
  texScale: 2,
  initialState: "doom_play",
  hitboxCount: 14,
  hitFxCount: 14,
  stateCount: 1,
  animCount: 0,
  motionCount: 0,
  dynCount: 2,
  barCount: 0,
  canvasCount: 1,
  canvasSlotCount: 8,
  animations: {},
  motions: {},
  bars: {},
  canvases: {
    screen: {
      canvasId: "screen",
      width: 320,
      height: 100,
      palette: "doom64",
      paletteRgb: [
        [
          0,
          0,
          0
        ],
        [
          24,
          24,
          25
        ],
        [
          48,
          48,
          51
        ],
        [
          72,
          72,
          76
        ],
        [
          101,
          101,
          105
        ],
        [
          131,
          131,
          135
        ],
        [
          160,
          160,
          164
        ],
        [
          192,
          192,
          194
        ],
        [
          223,
          223,
          225
        ],
        [
          255,
          255,
          255
        ],
        [
          43,
          27,
          16
        ],
        [
          79,
          52,
          33
        ],
        [
          116,
          78,
          50
        ],
        [
          150,
          105,
          73
        ],
        [
          182,
          133,
          97
        ],
        [
          211,
          162,
          125
        ],
        [
          233,
          193,
          160
        ],
        [
          255,
          224,
          194
        ],
        [
          28,
          16,
          8
        ],
        [
          52,
          31,
          17
        ],
        [
          76,
          47,
          27
        ],
        [
          102,
          65,
          37
        ],
        [
          130,
          83,
          49
        ],
        [
          157,
          106,
          65
        ],
        [
          186,
          135,
          90
        ],
        [
          214,
          164,
          116
        ],
        [
          16,
          18,
          22
        ],
        [
          34,
          37,
          42
        ],
        [
          52,
          56,
          61
        ],
        [
          75,
          79,
          86
        ],
        [
          99,
          105,
          112
        ],
        [
          128,
          134,
          142
        ],
        [
          163,
          169,
          178
        ],
        [
          198,
          204,
          214
        ],
        [
          32,
          4,
          4
        ],
        [
          68,
          8,
          7
        ],
        [
          104,
          13,
          11
        ],
        [
          141,
          18,
          15
        ],
        [
          179,
          24,
          19
        ],
        [
          211,
          40,
          33
        ],
        [
          233,
          76,
          64
        ],
        [
          255,
          112,
          96
        ],
        [
          48,
          20,
          4
        ],
        [
          94,
          42,
          6
        ],
        [
          141,
          65,
          7
        ],
        [
          179,
          93,
          11
        ],
        [
          215,
          125,
          17
        ],
        [
          240,
          160,
          38
        ],
        [
          248,
          202,
          93
        ],
        [
          255,
          244,
          148
        ],
        [
          8,
          28,
          8
        ],
        [
          18,
          64,
          18
        ],
        [
          30,
          104,
          28
        ],
        [
          50,
          152,
          40
        ],
        [
          96,
          202,
          70
        ],
        [
          156,
          252,
          108
        ],
        [
          24,
          30,
          14
        ],
        [
          74,
          86,
          44
        ],
        [
          136,
          152,
          86
        ],
        [
          196,
          212,
          144
        ],
        [
          8,
          16,
          48
        ],
        [
          24,
          62,
          164
        ],
        [
          58,
          136,
          244
        ],
        [
          168,
          224,
          255
        ]
      ],
      packing: "2x1",
      glyphPage: 229,
      glyphPages: [
        "font/glyph_E5.png",
        "font/glyph_E6.png",
        "font/glyph_E7.png",
        "font/glyph_E8.png",
        "font/glyph_E9.png",
        "font/glyph_EA.png",
        "font/glyph_EB.png",
        "font/glyph_EC.png",
        "font/glyph_ED.png",
        "font/glyph_EE.png",
        "font/glyph_EF.png",
        "font/glyph_F0.png",
        "font/glyph_F1.png",
        "font/glyph_F2.png",
        "font/glyph_F3.png",
        "font/glyph_F4.png"
      ],
      cellPx: 8,
      fontType: "default",
      fontScale: 0.2,
      linePadding: -1,
      gapFill: false,
      useLore: true,
      loreOnly: true,
      subframes: 3,
      bankCtrlSlot: 17,
      bankTags: [
        "\xA7c\xA79\xA78",
        "\xA7c\xA79\xA79"
      ],
      bankTiles: [
        [
          [
            {
              slot: 23,
              tileCol: 0,
              tileRow: 0,
              x: 0,
              y: 0,
              cols: 160,
              rows: 100,
              tag: "\xA7c\xA70\xA71",
              xPct: "2.462%",
              yPct: "15.488%",
              wPct: "59.848%",
              hPct: "67.34%",
              offsetXGui: 0,
              offsetYGui: 0
            }
          ],
          [
            {
              slot: 22,
              tileCol: 0,
              tileRow: 0,
              x: 0,
              y: 0,
              cols: 160,
              rows: 100,
              tag: "\xA7c\xA70\xA72",
              xPct: "2.462%",
              yPct: "15.488%",
              wPct: "59.848%",
              hPct: "67.34%",
              offsetXGui: 0,
              offsetYGui: 0
            }
          ],
          [
            {
              slot: 21,
              tileCol: 0,
              tileRow: 0,
              x: 0,
              y: 0,
              cols: 160,
              rows: 100,
              tag: "\xA7c\xA70\xA73",
              xPct: "2.462%",
              yPct: "15.488%",
              wPct: "59.848%",
              hPct: "67.34%",
              offsetXGui: 0,
              offsetYGui: 0
            }
          ]
        ],
        [
          [
            {
              slot: 20,
              tileCol: 0,
              tileRow: 0,
              x: 0,
              y: 0,
              cols: 160,
              rows: 100,
              tag: "\xA7c\xA70\xA74",
              xPct: "2.462%",
              yPct: "15.488%",
              wPct: "59.848%",
              hPct: "67.34%",
              offsetXGui: 0,
              offsetYGui: 0
            }
          ],
          [
            {
              slot: 19,
              tileCol: 0,
              tileRow: 0,
              x: 0,
              y: 0,
              cols: 160,
              rows: 100,
              tag: "\xA7c\xA70\xA75",
              xPct: "2.462%",
              yPct: "15.488%",
              wPct: "59.848%",
              hPct: "67.34%",
              offsetXGui: 0,
              offsetYGui: 0
            }
          ],
          [
            {
              slot: 18,
              tileCol: 0,
              tileRow: 0,
              x: 0,
              y: 0,
              cols: 160,
              rows: 100,
              tag: "\xA7c\xA70\xA76",
              xPct: "2.462%",
              yPct: "15.488%",
              wPct: "59.848%",
              hPct: "67.34%",
              offsetXGui: 0,
              offsetYGui: 0
            }
          ]
        ]
      ],
      holdTiles: [
        {
          slot: 24,
          tileCol: 0,
          tileRow: 0,
          x: 0,
          y: 0,
          cols: 160,
          rows: 100,
          tag: "\xA7c\xA70\xA70",
          xPct: "2.462%",
          yPct: "15.488%",
          wPct: "59.848%",
          hPct: "67.34%",
          offsetXGui: 0,
          offsetYGui: 0
        }
      ],
      maxGlyphsPerLine: 160,
      maxLinesPerSlot: 100,
      tileCols: 1,
      tileRows: 1,
      xPct: "2.462%",
      yPct: "15.488%",
      wPct: "59.848%",
      hPct: "67.34%",
      tiles: [
        {
          slot: 23,
          tileCol: 0,
          tileRow: 0,
          x: 0,
          y: 0,
          cols: 160,
          rows: 100,
          tag: "\xA7c\xA70\xA71",
          xPct: "2.462%",
          yPct: "15.488%",
          wPct: "59.848%",
          hPct: "67.34%",
          offsetXGui: 0,
          offsetYGui: 0
        }
      ],
      states: [
        "doom_play"
      ]
    }
  },
  states: {
    doom_play: {
      key: "doom_play",
      index: 0,
      tag: "\xA7s\xA70\xA70",
      texture: "textures/ui/doom_ui/s_00_doom_play",
      texturePng: "textures/ui/doom_ui/s_00_doom_play.png",
      url: "baked://doom",
      title: "DOOM Arcade",
      buttons: [
        {
          hitId: "close",
          hitTag: "\xA7h\xA70\xA70",
          label: "Exit",
          x: 317,
          y: 0,
          w: 35,
          h: 13,
          xPct: "90.152%",
          yPct: "0%",
          wPct: "9.848%",
          hPct: "6.734%",
          nextState: "doom_play",
          special: "close",
          hitFxHover: "textures/ui/doom_ui/hitfx_doom_play_close_hover.png",
          hitFxPress: "textures/ui/doom_ui/hitfx_doom_play_close_press.png",
          sound: "random.pop"
        },
        {
          hitId: "turn_left",
          hitTag: "\xA7h\xA70\xA71",
          label: "Turn L",
          x: 233,
          y: 39,
          w: 36,
          h: 21,
          xPct: "66.288%",
          yPct: "19.529%",
          wPct: "10.227%",
          hPct: "10.438%",
          nextState: "doom_play",
          special: null,
          hitFxHover: "textures/ui/doom_ui/hitfx_doom_play_turn_left_hover.png",
          hitFxPress: "textures/ui/doom_ui/hitfx_doom_play_turn_left_press.png",
          sound: "random.click",
          soundVolume: 0.15
        },
        {
          hitId: "forward",
          hitTag: "\xA7h\xA70\xA72",
          label: "Forward",
          x: 272,
          y: 39,
          w: 36,
          h: 21,
          xPct: "77.367%",
          yPct: "19.529%",
          wPct: "10.227%",
          hPct: "10.438%",
          nextState: "doom_play",
          special: null,
          hitFxHover: "textures/ui/doom_ui/hitfx_doom_play_forward_hover.png",
          hitFxPress: "textures/ui/doom_ui/hitfx_doom_play_forward_press.png",
          sound: "random.click",
          soundVolume: 0.15
        },
        {
          hitId: "turn_right",
          hitTag: "\xA7h\xA70\xA73",
          label: "Turn R",
          x: 311,
          y: 39,
          w: 36,
          h: 21,
          xPct: "88.447%",
          yPct: "19.529%",
          wPct: "10.227%",
          hPct: "10.438%",
          nextState: "doom_play",
          special: null,
          hitFxHover: "textures/ui/doom_ui/hitfx_doom_play_turn_right_hover.png",
          hitFxPress: "textures/ui/doom_ui/hitfx_doom_play_turn_right_press.png",
          sound: "random.click",
          soundVolume: 0.15
        },
        {
          hitId: "strafe_left",
          hitTag: "\xA7h\xA70\xA74",
          label: "Strafe L",
          x: 233,
          y: 62,
          w: 36,
          h: 21,
          xPct: "66.288%",
          yPct: "31.313%",
          wPct: "10.227%",
          hPct: "10.438%",
          nextState: "doom_play",
          special: null,
          hitFxHover: "textures/ui/doom_ui/hitfx_doom_play_strafe_left_hover.png",
          hitFxPress: "textures/ui/doom_ui/hitfx_doom_play_strafe_left_press.png",
          sound: "random.click",
          soundVolume: 0.15
        },
        {
          hitId: "back",
          hitTag: "\xA7h\xA70\xA75",
          label: "Back",
          x: 272,
          y: 62,
          w: 36,
          h: 21,
          xPct: "77.367%",
          yPct: "31.313%",
          wPct: "10.227%",
          hPct: "10.438%",
          nextState: "doom_play",
          special: null,
          hitFxHover: "textures/ui/doom_ui/hitfx_doom_play_back_hover.png",
          hitFxPress: "textures/ui/doom_ui/hitfx_doom_play_back_press.png",
          sound: "random.click",
          soundVolume: 0.15
        },
        {
          hitId: "strafe_right",
          hitTag: "\xA7h\xA70\xA76",
          label: "Strafe R",
          x: 311,
          y: 62,
          w: 36,
          h: 21,
          xPct: "88.447%",
          yPct: "31.313%",
          wPct: "10.227%",
          hPct: "10.438%",
          nextState: "doom_play",
          special: null,
          hitFxHover: "textures/ui/doom_ui/hitfx_doom_play_strafe_right_hover.png",
          hitFxPress: "textures/ui/doom_ui/hitfx_doom_play_strafe_right_press.png",
          sound: "random.click",
          soundVolume: 0.15
        },
        {
          hitId: "fire",
          hitTag: "\xA7h\xA70\xA77",
          label: "FIRE",
          x: 233,
          y: 97,
          w: 71,
          h: 25,
          xPct: "66.288%",
          yPct: "48.822%",
          wPct: "20.076%",
          hPct: "12.458%",
          nextState: "doom_play",
          special: null,
          hitFxHover: "textures/ui/doom_ui/hitfx_doom_play_fire_hover.png",
          hitFxPress: "textures/ui/doom_ui/hitfx_doom_play_fire_press.png",
          sound: "random.click",
          soundVolume: 0.01
        },
        {
          hitId: "use",
          hitTag: "\xA7h\xA70\xA78",
          label: "USE",
          x: 307,
          y: 97,
          w: 40,
          h: 25,
          xPct: "87.216%",
          yPct: "48.822%",
          wPct: "11.458%",
          hPct: "12.458%",
          nextState: "doom_play",
          special: null,
          hitFxHover: "textures/ui/doom_ui/hitfx_doom_play_use_hover.png",
          hitFxPress: "textures/ui/doom_ui/hitfx_doom_play_use_press.png",
          sound: "random.click",
          soundVolume: 0.01
        },
        {
          hitId: "weapon",
          hitTag: "\xA7h\xA70\xA79",
          label: "Weapon",
          x: 233,
          y: 135,
          w: 36,
          h: 18,
          xPct: "66.288%",
          yPct: "68.35%",
          wPct: "10.227%",
          hPct: "9.091%",
          nextState: "doom_play",
          special: null,
          hitFxHover: "textures/ui/doom_ui/hitfx_doom_play_weapon_hover.png",
          hitFxPress: "textures/ui/doom_ui/hitfx_doom_play_weapon_press.png",
          sound: "random.click"
        },
        {
          hitId: "enter",
          hitTag: "\xA7h\xA71\xA70",
          label: "Enter",
          x: 272,
          y: 135,
          w: 36,
          h: 18,
          xPct: "77.367%",
          yPct: "68.35%",
          wPct: "10.227%",
          hPct: "9.091%",
          nextState: "doom_play",
          special: null,
          hitFxHover: "textures/ui/doom_ui/hitfx_doom_play_enter_hover.png",
          hitFxPress: "textures/ui/doom_ui/hitfx_doom_play_enter_press.png",
          sound: "random.orb"
        },
        {
          hitId: "menu",
          hitTag: "\xA7h\xA71\xA71",
          label: "Menu",
          x: 311,
          y: 135,
          w: 36,
          h: 18,
          xPct: "88.447%",
          yPct: "68.35%",
          wPct: "10.227%",
          hPct: "9.091%",
          nextState: "doom_play",
          special: null,
          hitFxHover: "textures/ui/doom_ui/hitfx_doom_play_menu_hover.png",
          hitFxPress: "textures/ui/doom_ui/hitfx_doom_play_menu_press.png",
          sound: "random.click"
        },
        {
          hitId: "hold_toggle",
          hitTag: "\xA7h\xA71\xA72",
          label: "HoldLock",
          x: 233,
          y: 157,
          w: 71,
          h: 17,
          xPct: "66.288%",
          yPct: "79.125%",
          wPct: "20.076%",
          hPct: "8.418%",
          nextState: "doom_play",
          special: null,
          hitFxHover: "textures/ui/doom_ui/hitfx_doom_play_hold_toggle_hover.png",
          hitFxPress: "textures/ui/doom_ui/hitfx_doom_play_hold_toggle_press.png",
          sound: "random.click"
        },
        {
          hitId: "stop",
          hitTag: "\xA7h\xA71\xA73",
          label: "StopAll",
          x: 307,
          y: 157,
          w: 40,
          h: 17,
          xPct: "87.216%",
          yPct: "79.125%",
          wPct: "11.458%",
          hPct: "8.418%",
          nextState: "doom_play",
          special: null,
          hitFxHover: "textures/ui/doom_ui/hitfx_doom_play_stop_hover.png",
          hitFxPress: "textures/ui/doom_ui/hitfx_doom_play_stop_press.png",
          sound: "random.pop"
        }
      ],
      dynSlots: [
        {
          slot: 26,
          dynId: "status",
          maskTag: "\xA79\xA70",
          tone: "main"
        },
        {
          slot: 25,
          dynId: "action",
          maskTag: "\xA79\xA70",
          tone: "main"
        }
      ],
      barSlots: [],
      canvasSlots: [
        {
          slot: 23,
          canvasId: "screen",
          tileCol: 0,
          tileRow: 0,
          tag: "\xA7c\xA70\xA71"
        },
        {
          slot: 22,
          canvasId: "screen",
          tileCol: 0,
          tileRow: 0,
          tag: "\xA7c\xA70\xA72"
        },
        {
          slot: 21,
          canvasId: "screen",
          tileCol: 0,
          tileRow: 0,
          tag: "\xA7c\xA70\xA73"
        },
        {
          slot: 20,
          canvasId: "screen",
          tileCol: 0,
          tileRow: 0,
          tag: "\xA7c\xA70\xA74"
        },
        {
          slot: 19,
          canvasId: "screen",
          tileCol: 0,
          tileRow: 0,
          tag: "\xA7c\xA70\xA75"
        },
        {
          slot: 18,
          canvasId: "screen",
          tileCol: 0,
          tileRow: 0,
          tag: "\xA7c\xA70\xA76"
        },
        {
          slot: 24,
          canvasId: "screen",
          tileCol: 0,
          tileRow: 0,
          tag: "\xA7c\xA70\xA70"
        },
        {
          slot: 17,
          canvasId: "screen",
          tileCol: 0,
          tileRow: 0,
          tag: "\xA7c\xA79\xA78"
        }
      ]
    }
  }
};

// packs/bp/src/main.ts
var ENGINE_URL = "http://127.0.0.1:3666";
var lastFrameByPlayer = /* @__PURE__ */ new Map();
var lastRttByPlayer = /* @__PURE__ */ new Map();
var lastActionByPlayer = /* @__PURE__ */ new Map();
var lastDispatchedTick = /* @__PURE__ */ new Map();
var modeByPlayer = /* @__PURE__ */ new Map();
var heldByPlayer = /* @__PURE__ */ new Map();
var ratesByPlayer = /* @__PURE__ */ new Map();
var inFlight = /* @__PURE__ */ new Set();
var firstFrameLogged = /* @__PURE__ */ new Set();
var backendSummary = "Connecting...";
var backendRes = "320x100";
var backendWad = "doom";
var backendOfflineLogged = false;
function parseBurstResponse(body) {
  const nl = body.indexOf("\n");
  const hdr = nl >= 0 ? body.slice(0, nl) : body;
  const parts = hdr.split("	");
  const frameId = Number(parts[0] || "0") || 0;
  const changed = parts[1] === "1";
  const engineFps = Number(parts[2] || "0") || 0;
  const res = parts[3] || "320x100";
  const wad = parts[4] || "doom";
  const lastAction = parts[5] || "Ready";
  const subCount = Number(parts[6] || "0") || 0;
  const mode = parts[7] || "60";
  const held = parts[8] || "TAP";
  const sfx = [];
  const sfxRaw = parts[9];
  if (sfxRaw) {
    let sPos = 0;
    while (sPos < sfxRaw.length) {
      const comma = sfxRaw.indexOf(",", sPos);
      const sEnd = comma >= 0 ? comma : sfxRaw.length;
      const c1 = sfxRaw.indexOf(":", sPos);
      if (c1 > sPos && c1 < sEnd) {
        const c2 = sfxRaw.indexOf(":", c1 + 1);
        const c3 = c2 > c1 ? sfxRaw.indexOf(":", c2 + 1) : -1;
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
  const tiles = [];
  if (nl >= 0 && nl + 1 < body.length) {
    let pos = nl + 1;
    const bodyLen = body.length;
    while (pos < bodyLen) {
      const rs = body.indexOf("", pos);
      const end = rs >= 0 ? rs : bodyLen;
      if (end > pos) {
        const f1 = body.indexOf("", pos);
        if (f1 > pos && f1 < end) {
          const slot = Number(body.slice(pos, f1));
          if (Number.isFinite(slot)) {
            const f2 = body.indexOf("", f1 + 1);
            if (f2 < 0 || f2 >= end) {
              tiles.push({ slot, nameTag: body.slice(f1 + 1, end) });
            } else {
              const nameTag = body.slice(f1 + 1, f2);
              if (f2 + 1 < end) {
                const lore = [];
                let lp = f2 + 1;
                while (lp <= end) {
                  const lnl = body.indexOf("\n", lp);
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
function playDoomSfx(player, sfxList) {
  if (sfxList.length === 0 || !player.isValid) return;
  let head;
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
  } catch {
  }
  for (let i = 0; i < sfxList.length; i++) {
    const ev = sfxList[i];
    const volume = Math.max(0.05, Math.min(1, ev.vol / 127));
    const pitch = Math.max(0.5, Math.min(2, ev.pitch / 128));
    const pan = Math.max(-1, Math.min(1, (ev.sep - 128) / 96));
    const opts = {
      volume,
      pitch
    };
    if (head && (rx !== 0 || rz !== 0) && Math.abs(pan) > 0.08) {
      const offset = pan * 1.4;
      opts.location = {
        x: head.x + rx * offset,
        y: head.y,
        z: head.z + rz * offset
      };
    }
    try {
      player.playSound(`doom.${ev.name}`, opts);
    } catch {
    }
  }
}
function recordBurstRate(playerName, engineFps, subCount, mode) {
  const now = Date.now();
  let rt = ratesByPlayer.get(playerName);
  if (!rt) {
    rt = {
      windowStartMs: now,
      bursts: 0,
      subframes: 0,
      burstHz: 20,
      effectiveFps: mode === "20" ? 20 : engineFps || 60,
      lastSubCount: Math.max(1, subCount)
    };
    ratesByPlayer.set(playerName, rt);
  }
  rt.bursts++;
  const effSub = mode === "20" ? 1 : subCount > 0 ? subCount : 3;
  rt.subframes += effSub;
  if (subCount > 0) rt.lastSubCount = effSub;
  const dt = now - rt.windowStartMs;
  if (dt >= 1e3) {
    rt.burstHz = Math.round(rt.bursts * 1e3 / dt);
    rt.effectiveFps = mode === "20" ? rt.burstHz : Math.min(engineFps || 60, Math.round(rt.subframes * 1e3 / dt));
    rt.bursts = 0;
    rt.subframes = 0;
    rt.windowStartMs = now;
  }
}
var menu = new BakedMenuManager(baked_site_default, {
  triggerItemId: "minecraft:compass",
  dynRefreshTicks: 20,
  pvpDodge: false,
  resolveDynamicValues(player) {
    const frameId = lastFrameByPlayer.get(player.name) ?? 0;
    const rtt = lastRttByPlayer.get(player.name);
    const act = lastActionByPlayer.get(player.name) ?? "Ready";
    const mode = modeByPlayer.get(player.name) ?? "60";
    const held = heldByPlayer.get(player.name) ?? "TAP";
    const rt = ratesByPlayer.get(player.name);
    const rttStr = rtt !== void 0 ? `${rtt}ms` : "--";
    const head = rt ? `\xA7aLIVE ${rt.effectiveFps}fps \xA77[${mode}fps ${backendRes}]` : backendSummary;
    const actText = held.startsWith("HOLD:") ? `\xA7bLOCK: \xA7e${held.slice(5)} \xA78| \xA7f${act}` : held === "HOLD_ARMED" ? `\xA7bHOLD ARMED \xA78| \xA7f${act}` : `\xA7eLast: \xA7f${act} \xA77[TAP]`;
    return {
      status: fitText(`${head} \xA78| \xA7fF#${frameId} \xA78| \xA7bRTT ${rttStr}`, 72),
      action: fitText(actText, 36)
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
    void sendInput(player, "stop");
  },
  onError(ctx, err) {
    console.warn(`[DOOM-UI] ${ctx}: ${String(err)}`);
  }
});
async function sendInput(player, action) {
  const pname = player.name;
  try {
    const req = new HttpRequest(`${ENGINE_URL}/api/session/${encodeURIComponent(pname)}/input`);
    req.method = HttpRequestMethod.Post;
    req.timeout = 2;
    req.headers = [new HttpHeader("Content-Type", "application/json")];
    req.body = JSON.stringify({ action });
    const res = await http.request(req);
    if (res.status >= 200 && res.status < 300) {
      const info = JSON.parse(res.body);
      if (info.mode) modeByPlayer.set(pname, info.mode);
      if (info.held) heldByPlayer.set(pname, info.held);
    }
  } catch (err) {
    backendSummary = "\xA7cENGINE OFFLINE (127.0.0.1:3666)";
    if (!backendOfflineLogged) {
      backendOfflineLogged = true;
      console.warn(`[DOOM-UI] Input error: ${String(err)}`);
    }
  }
}
async function pollBurst(player) {
  const pname = player.name;
  const nowTick = system3.currentTick;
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
      `${ENGINE_URL}/api/session/${encodeURIComponent(pname)}/burst?since=${since}&wait=${waitMs}`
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
    backendSummary = `\xA7aLIVE ${parsed.engineFps}fps \xA77(${backendRes} ${backendWad})`;
    backendOfflineLogged = false;
    recordBurstRate(pname, parsed.engineFps, parsed.subCount, parsed.mode);
    if (parsed.frameId > 0) {
      lastFrameByPlayer.set(pname, parsed.frameId);
    }
    shouldChain = player.isValid && menu.isOpen(pname) && system3.currentTick > (lastDispatchedTick.get(pname) ?? -1);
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
          `[DOOM-UI] First burst pushed for ${pname}: mode=${parsed.mode} res=${parsed.res} sub=${parsed.subCount} tiles=${parsed.tiles.length} updated=${updated} firstLore=${tFirst.lore?.length ?? 0}x${tFirst.lore?.[0]?.length ?? 0}`
        );
      }
    }
  } catch (err) {
    backendSummary = "\xA7cENGINE OFFLINE (127.0.0.1:3666)";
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
system3.runInterval(() => {
  for (const player of menu.getOpenPlayers()) {
    void pollBurst(player);
  }
}, 1);
system3.run(async () => {
  try {
    const req = new HttpRequest(`${ENGINE_URL}/api/health`);
    req.method = HttpRequestMethod.Get;
    req.timeout = 2;
    const res = await http.request(req);
    if (res.status < 200 || res.status >= 300) throw new Error(`HTTP ${res.status}`);
    const data = JSON.parse(res.body);
    backendWad = data.wad ?? "doom";
    backendRes = `${data.canvas?.width ?? 320}x${data.canvas?.height ?? 100}`;
    backendSummary = `\xA7aLIVE \xA77(${backendRes} ${backendWad})`;
    console.warn(
      `[DOOM-UI] Backend OK: wad=${backendWad} canvas=${backendRes} palette=${data.canvas?.palette ?? "?"} x${data.canvas?.subframes ?? 1} fps=${data.fps ?? 0}`
    );
  } catch (err) {
    backendSummary = "\xA7cENGINE OFFLINE (127.0.0.1:3666)";
    console.warn(`[DOOM-UI] Backend ping failed (start server/server.mjs first): ${String(err)}`);
  }
});
world3.beforeEvents.chatSend?.subscribe((ev) => {
  const msg = ev.message.trim().toLowerCase();
  if (msg === "!doom") {
    ev.cancel = true;
    const p = ev.sender;
    system3.run(() => {
      lastFrameByPlayer.delete(p.name);
      lastDispatchedTick.delete(p.name);
      ratesByPlayer.delete(p.name);
      menu.open(p);
      p.sendMessage(
        "\xA76[DOOM] \xA7fHold \xA7bCompass \xA7f& right-click! Use \xA7bHOLD LOCK\xA7f + \xA76STOP ALL\xA7f for continuous move. Chat: \xA7e!doom 20 \xA7f/ \xA7a!doom 60\xA7f."
      );
      void pollBurst(p);
    });
  } else if (msg === "!doom reset") {
    ev.cancel = true;
    const p = ev.sender;
    system3.run(() => {
      lastFrameByPlayer.delete(p.name);
      lastDispatchedTick.delete(p.name);
      lastActionByPlayer.set(p.name, "RESET");
      void sendInput(p, "reset");
      p.sendMessage("\xA76[DOOM] \xA7aRestarted DOOM E1M1 session.");
    });
  } else if (msg === "!doom 20") {
    ev.cancel = true;
    const p = ev.sender;
    system3.run(() => {
      lastFrameByPlayer.delete(p.name);
      void sendInput(p, "mode_20");
      p.sendMessage("\xA76[DOOM] \xA7eSwitched to 20 FPS Direct-Hold mode (100% zero-flicker).");
    });
  } else if (msg === "!doom 60") {
    ev.cancel = true;
    const p = ev.sender;
    system3.run(() => {
      lastFrameByPlayer.delete(p.name);
      void sendInput(p, "mode_60");
      p.sendMessage("\xA76[DOOM] \xA7aSwitched to 60 FPS Ping-Pong Burst mode.");
    });
  }
});
