// Minimal in-memory stand-in for `@minecraft/server` supporting both Entity Inventory UI and Beta VirtualContainer UI tests.

function signal() {
  const subs = [];
  return {
    subs,
    subscribe(fn) {
      subs.push(fn);
      return fn;
    },
    unsubscribe(fn) {
      const i = subs.indexOf(fn);
      if (i >= 0) subs.splice(i, 1);
    },
    clear() {
      subs.length = 0;
    },
    fire(ev) {
      for (const fn of [...subs]) fn(ev);
      return ev;
    },
  };
}

export const EntityComponentTypes = { Inventory: 'minecraft:inventory', Health: 'minecraft:health' };
export const EntityDamageCause = { entityAttack: 'entityAttack' };

export class ItemStack {
  constructor(typeId, amount = 1) {
    this.typeId = typeId;
    this.amount = amount;
    this.nameTag = undefined;
    this._lore = [];
  }
  setLore(loreList = []) {
    if (loreList.length > 100) {
      throw new RangeError(`Lore line count ${loreList.length} exceeds 100`);
    }
    for (const line of loreList) {
      if (String(line).length > 1000) {
        throw new RangeError(`Lore line length ${String(line).length} exceeds 1000`);
      }
    }
    this._lore = loreList.map((l) => String(l));
  }
  getLore() {
    return [...this._lore];
  }
}

export class MockContainer {
  constructor(size) {
    this.size = size;
    this.slots = new Array(size).fill(undefined);
  }
  getItem(i) {
    return this.slots[i];
  }
  setItem(i, item) {
    this.slots[i] = item;
  }
  addItem(item) {
    for (let i = 0; i < this.size; i++) {
      if (this.slots[i] === undefined) {
        this.slots[i] = item;
        return undefined;
      }
    }
    return item;
  }
}

let nextEntityId = 1;
let defaultContainerSize = 27;
export const allEntities = [];
export const spawnedItems = [];

export function setMockContainerSize(size) {
  defaultContainerSize = size;
}

export class MockEntity {
  constructor(typeId, location) {
    this.id = String(-(nextEntityId++));
    this.typeId = typeId;
    this.location = location;
    this.isValid = true;
    this.nameTag = '';
    this.container = new MockContainer(defaultContainerSize);
    allEntities.push(this);
  }
  getComponent(id) {
    return id === EntityComponentTypes.Inventory ? { container: this.container } : undefined;
  }
  addEffect() {}
  teleport(loc) {
    this.location = loc;
  }
  remove() {
    this.isValid = false;
    const i = allEntities.indexOf(this);
    if (i >= 0) allEntities.splice(i, 1);
  }
}

const dimension = {
  spawnEntity(typeId, location) {
    return new MockEntity(typeId, location);
  },
  getEntities({ type } = {}) {
    return allEntities.filter((e) => !type || e.typeId === type);
  },
  spawnItem(itemStack, location) {
    const rec = { itemStack, location };
    spawnedItems.push(rec);
    return rec;
  },
};

export class MockPlayer {
  constructor(name) {
    this.name = name;
    this.id = `player-${name}`;
    this.typeId = 'minecraft:player';
    this.isValid = true;
    this.dimension = dimension;
    this.location = { x: 0, y: 64, z: 0 };
    this.selectedSlotIndex = 0;
    this.container = new MockContainer(36);
  }
  getComponent(id) {
    return id === EntityComponentTypes.Inventory ? { container: this.container } : undefined;
  }
  getHeadLocation() {
    return { x: 0, y: 65.6, z: 0 };
  }
  getViewDirection() {
    return { x: 0, y: 0, z: 1 };
  }
  getEntitiesFromViewDirection() {
    return [];
  }
}

export const players = [];

let nextRunId = 1;
const queuedRuns = [];
const timeouts = new Map();
const intervals = new Map();

export const system = {
  currentTick: 0,
  run(fn) {
    const id = nextRunId++;
    queuedRuns.push({ id, fn });
    return id;
  },
  runTimeout(fn, delay = 1) {
    const id = nextRunId++;
    timeouts.set(id, { fn, targetTick: this.currentTick + Math.max(1, delay) });
    return id;
  },
  runInterval(fn, interval = 1) {
    const id = nextRunId++;
    const step = Math.max(1, interval);
    intervals.set(id, { fn, interval: step, nextTick: this.currentTick + step });
    return id;
  },
  clearRun(id) {
    timeouts.delete(id);
    intervals.delete(id);
    const idx = queuedRuns.findIndex((r) => r.id === id);
    if (idx >= 0) queuedRuns.splice(idx, 1);
  },
  /** Test helper: drains callbacks queued via `system.run` and any due timeouts. */
  flush() {
    let guard = 0;
    while (guard++ < 1000) {
      if (queuedRuns.length > 0) {
        const task = queuedRuns.shift();
        task.fn();
        continue;
      }
      let ranDue = false;
      for (const [id, t] of [...timeouts.entries()]) {
        if (t.targetTick <= this.currentTick) {
          timeouts.delete(id);
          t.fn();
          ranDue = true;
        }
      }
      if (!ranDue) break;
    }
  },
  /** Test helper: advances `currentTick` by `ticks`, executing timeouts, intervals, and `system.run` callbacks. */
  advanceTicks(ticks = 1) {
    for (let i = 0; i < ticks; i++) {
      this.currentTick += 1;
      this.flush();
      for (const [id, iv] of [...intervals.entries()]) {
        if (!intervals.has(id)) continue;
        if (iv.nextTick <= this.currentTick) {
          iv.nextTick = this.currentTick + iv.interval;
          iv.fn();
        }
      }
      this.flush();
    }
  },
};

export class MockVirtualContainerOpenError extends Error {
  constructor(reason) {
    super(`VirtualContainerOpenError: ${reason}`);
    this.name = 'VirtualContainerOpenError';
    this.reason = reason;
  }
}

const virtualCloseSignal = signal();
const virtualItemChangeSignal = signal();
const itemUseSignal = signal();

const activeVirtualViewers = new Map(); // playerName -> MockVirtualContainer
const closingVirtualPlayers = new Set(); // playerName currently finishing close
const queuedOpenErrors = new Map(); // playerName -> reason[]
const queuedOpenBusyClose = new Map(); // playerName -> number (count of UserBusy declines)
export const createdVirtualContainers = [];

export class MockVirtualContainer {
  constructor(size, title = '') {
    this.size = size;
    this.title = title;
    this.slots = new Array(size).fill(undefined);
    this.viewers = new Set();
    createdVirtualContainers.push(this);
  }
  getItem(slot) {
    return this.slots[slot];
  }
  setItem(slot, item) {
    this.slots[slot] = item;
  }
  getViewers() {
    return [...this.viewers];
  }
  open(player) {
    if (!player?.isValid) {
      throw new Error('InvalidEntityError');
    }
    const errQueue = queuedOpenErrors.get(player.name);
    if (errQueue && errQueue.length > 0) {
      const reason = errQueue.shift();
      throw new MockVirtualContainerOpenError(reason);
    }
    if (closingVirtualPlayers.has(player.name)) {
      throw new MockVirtualContainerOpenError('PreviousScreenClosing');
    }
    if (activeVirtualViewers.has(player.name)) {
      throw new MockVirtualContainerOpenError('ContainerScreenOpen');
    }

    const busyCount = queuedOpenBusyClose.get(player.name) ?? 0;
    if (busyCount > 0) {
      queuedOpenBusyClose.set(player.name, busyCount - 1);
      system.runTimeout(() => {
        virtualCloseSignal.fire({
          container: this,
          items: [...this.slots],
          player,
          reason: 'UserBusy',
        });
      }, 1);
      return;
    }

    this.viewers.add(player);
    activeVirtualViewers.set(player.name, this);
  }
  close(player) {
    const targets = player ? (this.viewers.has(player) ? [player] : []) : [...this.viewers];
    if (targets.length === 0) return 0;
    for (const p of targets) {
      this.viewers.delete(p);
      if (activeVirtualViewers.get(p.name) === this) {
        activeVirtualViewers.delete(p.name);
      }
      closingVirtualPlayers.add(p.name);
      system.runTimeout(() => {
        closingVirtualPlayers.delete(p.name);
        virtualCloseSignal.fire({
          container: this,
          items: [...this.slots],
          player: p,
          reason: 'ServerClosed',
        });
      }, 1);
    }
    return targets.length;
  }
  simulatePlayerSlotChange(player, slot, nextItem) {
    const beforeItemStack = this.slots[slot];
    this.slots[slot] = nextItem;
    virtualItemChangeSignal.fire({
      beforeItemStack,
      container: this,
      itemStack: nextItem,
      player,
      slot,
    });
  }
  simulateClientClose(player, reason = 'PlayerClosed') {
    this.viewers.delete(player);
    if (activeVirtualViewers.get(player.name) === this) {
      activeVirtualViewers.delete(player.name);
    }
    closingVirtualPlayers.delete(player.name);
    virtualCloseSignal.fire({
      container: this,
      items: [...this.slots],
      player,
      reason,
    });
  }
}

export const mockVirtualContainerManager = {
  create({ size, title = '' }) {
    if (!Number.isInteger(size) || size < 1 || size > 54) {
      throw new RangeError(`VirtualContainer size out of bounds: ${size}`);
    }
    return new MockVirtualContainer(size, title);
  },
  queueOpenError(playerName, reason) {
    const arr = queuedOpenErrors.get(playerName) ?? [];
    arr.push(reason);
    queuedOpenErrors.set(playerName, arr);
  },
  queueUserBusy(playerName, count = 1) {
    queuedOpenBusyClose.set(playerName, count);
  },
};

export const world = {
  afterEvents: {
    playerInventoryItemChange: signal(),
    entityHitEntity: signal(),
    playerLeave: signal(),
  },
  beforeEvents: {
    playerInteractWithEntity: signal(),
  },
  getAllPlayers() {
    return players.filter((p) => p.isValid);
  },
  getDimension() {
    return dimension;
  },
};

export function setMockVirtualContainerEnabled(enabled) {
  if (enabled) {
    world.virtualContainerManager = mockVirtualContainerManager;
    world.afterEvents.virtualContainerClose = virtualCloseSignal;
    world.afterEvents.virtualContainerItemChange = virtualItemChangeSignal;
    world.afterEvents.itemUse = itemUseSignal;
  } else {
    delete world.virtualContainerManager;
    delete world.afterEvents.virtualContainerClose;
    delete world.afterEvents.virtualContainerItemChange;
    delete world.afterEvents.itemUse;
  }
}

export function resetMockWorld() {
  players.length = 0;
  allEntities.length = 0;
  spawnedItems.length = 0;
  createdVirtualContainers.length = 0;
  activeVirtualViewers.clear();
  closingVirtualPlayers.clear();
  queuedOpenErrors.clear();
  queuedOpenBusyClose.clear();
  queuedRuns.length = 0;
  timeouts.clear();
  intervals.clear();
  system.currentTick = 0;
  world.afterEvents.playerInventoryItemChange.clear();
  world.afterEvents.entityHitEntity.clear();
  world.afterEvents.playerLeave.clear();
  world.beforeEvents.playerInteractWithEntity.clear();
  virtualCloseSignal.clear();
  virtualItemChangeSignal.clear();
  itemUseSignal.clear();
}

export class Entity {}
export class Player {}
