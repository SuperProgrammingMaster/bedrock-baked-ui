// Structural types and safe feature-detection helpers for Bedrock Beta VirtualContainer APIs.
// Uses type-only @minecraft/server imports so downstream TypeScript builds succeed across API versions.

import type { ItemStack, Player } from '@minecraft/server';

export type VirtualContainerCloseReasonLike =
  | 'PlayerClosed'
  | 'PlayerDied'
  | 'PlayerLeft'
  | 'PlayerSpectating'
  | 'ServerClosed'
  | 'UserBusy';

export type VirtualContainerOpenErrorReasonLike =
  | 'ContainerScreenOpen'
  | 'PlayerDead'
  | 'PlayerNotReady'
  | 'PlayerSleeping'
  | 'PlayerSpectating'
  | 'PreviousScreenClosing';

export interface VirtualContainerOptionsLike {
  size: number;
  title?: string;
}

export interface VirtualContainerLike {
  readonly size: number;
  readonly title: string;
  getItem(slot: number): ItemStack | undefined;
  setItem(slot: number, item?: ItemStack): void;
  open(player: Player): void;
  close(player?: Player): number;
  getViewers(): Player[];
}

export interface VirtualContainerManagerLike {
  create(options: VirtualContainerOptionsLike): VirtualContainerLike;
}

export interface VirtualContainerCloseAfterEventLike {
  readonly container: VirtualContainerLike;
  readonly items: (ItemStack | undefined)[];
  readonly player: Player;
  readonly reason: VirtualContainerCloseReasonLike;
}

export interface VirtualContainerItemChangeAfterEventLike {
  readonly beforeItemStack?: ItemStack;
  readonly container: VirtualContainerLike;
  readonly itemStack?: ItemStack;
  readonly player: Player;
  readonly slot: number;
}

export interface VirtualContainerEventOptionsLike {
  containers?: VirtualContainerLike[];
}

export interface VirtualContainerEventSignalLike<T> {
  subscribe(callback: (ev: T) => void, options?: VirtualContainerEventOptionsLike): (ev: T) => void;
  unsubscribe(callback: (ev: T) => void): void;
}

export interface VirtualContainerAfterEventsLike {
  readonly virtualContainerClose: VirtualContainerEventSignalLike<VirtualContainerCloseAfterEventLike>;
  readonly virtualContainerItemChange: VirtualContainerEventSignalLike<VirtualContainerItemChangeAfterEventLike>;
}

const VALID_OPEN_ERROR_REASONS = new Set<string>([
  'ContainerScreenOpen',
  'PlayerDead',
  'PlayerNotReady',
  'PlayerSleeping',
  'PlayerSpectating',
  'PreviousScreenClosing',
]);

function isSignalLike(val: unknown): val is { subscribe: unknown; unsubscribe: unknown } {
  return Boolean(
    val &&
      typeof val === 'object' &&
      typeof (val as { subscribe?: unknown }).subscribe === 'function' &&
      typeof (val as { unsubscribe?: unknown }).unsubscribe === 'function',
  );
}

/** Safely returns `world.virtualContainerManager` if running on a Bedrock Beta runtime that exposes it. */
export function getVirtualContainerManager(worldObj?: unknown): VirtualContainerManagerLike | undefined {
  try {
    if (!worldObj || typeof worldObj !== 'object') return undefined;
    const mgr = (worldObj as { virtualContainerManager?: unknown }).virtualContainerManager;
    if (!mgr || typeof mgr !== 'object') return undefined;
    if (typeof (mgr as { create?: unknown }).create !== 'function') return undefined;
    return mgr as VirtualContainerManagerLike;
  } catch {
    return undefined;
  }
}

/** Safely returns `virtualContainerClose` and `virtualContainerItemChange` after-event signals if supported. */
export function getVirtualContainerAfterEvents(worldObj?: unknown): VirtualContainerAfterEventsLike | undefined {
  try {
    if (!worldObj || typeof worldObj !== 'object') return undefined;
    const after = (worldObj as { afterEvents?: unknown }).afterEvents;
    if (!after || typeof after !== 'object') return undefined;
    const closeSig = (after as { virtualContainerClose?: unknown }).virtualContainerClose;
    const changeSig = (after as { virtualContainerItemChange?: unknown }).virtualContainerItemChange;
    if (!isSignalLike(closeSig) || !isSignalLike(changeSig)) return undefined;
    return {
      virtualContainerClose: closeSig as VirtualContainerEventSignalLike<VirtualContainerCloseAfterEventLike>,
      virtualContainerItemChange: changeSig as VirtualContainerEventSignalLike<VirtualContainerItemChangeAfterEventLike>,
    };
  } catch {
    return undefined;
  }
}

/** Returns true if both `virtualContainerManager` and virtual container after-events are available on `worldObj`. */
export function isVirtualContainerSupported(worldObj?: unknown): boolean {
  return Boolean(getVirtualContainerManager(worldObj) && getVirtualContainerAfterEvents(worldObj));
}

/** Extracts `VirtualContainerOpenErrorReason` from a thrown error if present. */
export function getVirtualOpenErrorReason(err: unknown): VirtualContainerOpenErrorReasonLike | undefined {
  try {
    if (!err || typeof err !== 'object') return undefined;
    const reason = (err as { reason?: unknown }).reason;
    if (typeof reason === 'string' && VALID_OPEN_ERROR_REASONS.has(reason)) {
      return reason as VirtualContainerOpenErrorReasonLike;
    }
    return undefined;
  } catch {
    return undefined;
  }
}

/** Returns true when `VirtualContainer.open()` failed due to a transient retryable state (`PreviousScreenClosing` or `PlayerNotReady`). */
export function isRetryableVirtualOpenError(err: unknown): boolean {
  const reason = getVirtualOpenErrorReason(err);
  return reason === 'PreviousScreenClosing' || reason === 'PlayerNotReady';
}
