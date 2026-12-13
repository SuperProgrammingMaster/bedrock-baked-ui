<div align="center">

<img src="https://raw.githubusercontent.com/SuperProgrammingMaster/bedrock-baked-ui/main/docs/assets/logo.png" width="128" height="128" alt="bedrock-baked-ui logo" />

# bedrock-baked-ui

**Compile HTML, CSS, SVG, and Canvas into native Minecraft Bedrock JsonUI**

Zero-flicker Entity Inventory UI + Pure-Node Compiler & TypeScript Runtime SDK

[![npm](https://img.shields.io/npm/v/bedrock-baked-ui?style=flat&color=cb3837&logo=npm&logoColor=white)](https://www.npmjs.com/package/bedrock-baked-ui)
[![Discord](https://img.shields.io/badge/Discord-Join%20Server-5865F2?style=flat&logo=discord&logoColor=white)](https://discord.gg/rNKWYb2V7v)
[![Minecraft Bedrock](https://img.shields.io/badge/minecraft-1.26.65%2B%20(Bedrock)-52a535?style=flat)](https://www.minecraft.net)
[![Node.js](https://img.shields.io/badge/node-%3E%3D22-339933?style=flat&logo=node.js&logoColor=white)](https://nodejs.org)
[![Zero Runtime Deps](https://img.shields.io/badge/runtime%20deps-0-2ea043?style=flat)](#why-baked-ui)
[![TypeScript](https://img.shields.io/badge/typescript-5.6-3178c6?style=flat&logo=typescript&logoColor=white)](https://www.typescriptlang.org)
[![License: MIT](https://img.shields.io/badge/license-MIT-eab308?style=flat)](#license)

</div>

---

## Showcase

Built with standard HTML, CSS, and **[Lucide Icons](https://lucide.dev)** (`examples/guild-codex`), then compiled directly into native Bedrock JsonUI (`ui/chest_screen.json`, `ui/pocket_containers.json`, `ui/server_form.json`) with **2x HiDPI PNGs**, **Lucide SVG `flip_book` animations**, and **zero-flicker in-place state switching**.

<table>
  <tr>
    <td><img src="https://raw.githubusercontent.com/SuperProgrammingMaster/bedrock-baked-ui/main/examples/guild-codex/packs/rp/textures/ui/guild_codex/s_00_en_home.png" alt="Field Study Hero" /></td>
    <td><img src="https://raw.githubusercontent.com/SuperProgrammingMaster/bedrock-baked-ui/main/examples/guild-codex/packs/rp/textures/ui/guild_codex/s_01_en_shop.png" alt="Runic Armory" /></td>
  </tr>
  <tr>
    <td><img src="https://raw.githubusercontent.com/SuperProgrammingMaster/bedrock-baked-ui/main/examples/guild-codex/packs/rp/textures/ui/guild_codex/s_02_en_quests.png" alt="Field Contracts" /></td>
    <td><img src="https://raw.githubusercontent.com/SuperProgrammingMaster/bedrock-baked-ui/main/examples/guild-codex/packs/rp/textures/ui/guild_codex/s_03_en_profile.png" alt="Build Notes & Settings" /></td>
  </tr>
</table>

<div align="center">
  <sub>Animated Lucide SVG <code>flip_book</code> spritesheets baked automatically in pure Node.js:</sub><br/><br/>
  <img src="https://raw.githubusercontent.com/SuperProgrammingMaster/bedrock-baked-ui/main/examples/guild-codex/packs/rp/textures/ui/guild_codex/anim_tactical_reticle.png" alt="Tactical Reticle Flipbook" width="85%" /><br/>
  <img src="https://raw.githubusercontent.com/SuperProgrammingMaster/bedrock-baked-ui/main/examples/guild-codex/packs/rp/textures/ui/guild_codex/anim_forge_flame.png" alt="Forge Flame Flipbook" width="85%" />
</div>

```bash
node dist/cli.js dev --config examples/guild-codex
node dist/cli.js bake --config examples/guild-codex
node dist/cli.js validate --config examples/guild-codex
node examples/guild-codex/build_mcpack.mjs
```

> Want real-time video or games streamed into Bedrock JsonUI? See **[`examples/doom`](examples/doom/README.md)** — live **320x100 DOOM at 60 FPS** with 69 stereo WAD sound effects powered by `[data-canvas]` and `@minecraft/server-net`.

---

## Why Baked UI?

Writing rich Minecraft Bedrock UIs directly in **JsonUI** (`ui/chest_screen.json`, `ui/pocket_containers.json`, `ui/server_form.json`, `ui/hud_screen.json`) is verbose and slow to iterate on, yet standard JsonUI works reliably across normal `.mcpack` resource packs, Realms, and dedicated servers.

`bedrock-baked-ui` lets you author interfaces using web standards and compiles them into Bedrock-native assets with **zero runtime npm dependencies**, **no Puppeteer/Playwright**, and **no Python/Pillow**:

- **Zero-flicker Fullscreen Menus (`baked-ui bake`)**: Supports Minecraft Bedrock Beta **`VirtualContainer`** (`world.virtualContainerManager`, zero world entities via `ui/virtual_container_screen.json` and `virtual_container_items`) as well as legacy invisible 27/54-slot container entities (`chest_screen.json` + `pocket_containers.json`), updating screens and dynamic text **in-place** without closing or reopening the UI.
- **`ActionFormData` Fallback (`server_form.json`)**: Automatically emitted alongside Entity Inventory UI for chat commands or fallback environments.
- **HiDPI Static Screens + Pure-JS PNG Quantization**: Renders crisp `2x`/`3x` screenshots using your system Chrome/Edge via raw CDP and shrinks opaque PNGs with a built-in median-cut 256-color quantizer.
- **Real CSS `:hover` & `:active` Button States (`data-hit-fx="1"`)**: Forces pseudo-states via CDP to bake genuine HTML/CSS hover and pressed button textures directly into JsonUI (`$hover_tex` / `$press_tex`) alongside per-button custom sounds (`data-sound`).
- **Native 60fps JsonUI Motions (`[data-motion]`)**: Extracts clean transparent RGBA sprites (with ghost-free static backgrounds) and compiles chained Bedrock native `offset`, `size`, `alpha`, and `wait` animations for both looping motions (`float`, `pulse`, `glow`, `slide-x`) and staggered one-shot entrances (`enter-up`, `enter-fade`, `enter-pop`) in Menus & HUDs, with live CSS preview in `baked-ui dev`.
- **Real-Time Progress Bars (`[data-bar]`)**: Renders live server `0..100` percentages in 20 smooth 5% steps over your custom HTML/CSS gradient bar textures (`left|right|up|down`).
- **Live Pixel Canvas (`[data-canvas]`)**: Compiles custom `font/glyph_XX.png` pixel atlases (`doom`, `doom64`, `doom32`, `doom16`, `rgb332`, `rgb16` palettes; `1x1` / `2x1` / `1x2` packing) and streams live pixel buffers in-game via `BakedCanvasBuffer` or `bedrock-baked-ui/runtime/canvas` + `BakedMenuManager.syncCanvasTiles` at up to **60 FPS** using 2/3-subframe Ping-Pong bursting, `loreOnly` single-slot streaming, and isolated flicker-free `static_bg` / `canvas_stack` layers.
- **One-Click `.mcaddon` Packaging (`baked-ui pack`)**: Pure-Node POSIX ZIP packager + `dev --watch --auto-bake` live reload + full `init` manifests.
- **`flip_book` SVG/Canvas/CSS Animations (`[data-anim]`)**: Captures seamless loop frames and stitches horizontal spritesheets + JsonUI `flip_book` bindings automatically in pure Node.js.
- **Live Server-Driven Text (`[data-dyn]`)**: Samples parent solid background colors to mask placeholder text and overlays live `ItemStack.nameTag` values directly in JsonUI.
- **Behavior Pack Runtime SDK (`bedrock-baked-ui/runtime`)**: Drop-in `BakedMenuManager` supporting `VirtualContainer` (`backend: 'virtual-container' | 'auto' | 'entity'`, with automatic `"version": "beta"` manifest scaffolding, `PreviousScreenClosing` / `UserBusy` retry, and stray-item rescue) plus legacy Entity Inventory guards (`pvpDodge`, orphan entity cleanup, and foreign-interact blocking).
- **Experimental Transparent HUD (`baked-ui bake-hud`)**: Compiles transparent `[data-hud-widget]` overlays and byte-sliced `[data-hud-dyn]` live telemetry fields (supports both `subtitle` and `title` channels).

---

## Requirements

- **Node.js >= 22** (uses built-in `WebSocket`, `fetch`, and `node:zlib`)
- **Microsoft Edge, Google Chrome, or Chromium** installed locally (auto-detected on Windows/macOS/Linux, or set `BAKED_UI_BROWSER=/path/to/chrome`)

---

## Quick Start

### 1. Scaffold a starter project

```bash
npx bedrock-baked-ui init ./my-addon --namespace my_ui --theme gold
cd my-addon
npm i -D bedrock-baked-ui esbuild
```

Install `bedrock-baked-ui` and `esbuild` **locally** in the project. `npx` alone runs the CLI, but your Behavior Pack script imports `bedrock-baked-ui/runtime`, and esbuild can only bundle that import from the project's own `node_modules`. Without it, `pack` fails with `Could not resolve "bedrock-baked-ui/runtime"`.

`init` creates:
- `baked-ui.config.json`: compiler configuration
- `ui-src/index.html`: interactive 3-tab starter menu (`[data-hit]`, `[data-dyn]`, `[data-anim]`)
- `ui-src/hud.html`: experimental transparent HUD template
- `packs/bp/src/menu_example.ts`: Behavior Pack wiring example

### 2. Preview & inspect budgets in your browser

```bash
npx bedrock-baked-ui dev
```

Open `http://127.0.0.1:4173/` and press **`Shift+I`** (or click **Boxes: OFF**) to toggle the live Inspector overlay showing hitbox bounds, `[data-dyn]` opaque-background warnings, animation sheet limits, and your `buttons + dyn <= 25` slot budget.

### 3. Bake into Bedrock Resource Pack & Behavior Pack

```bash
npx bedrock-baked-ui bake
npx bedrock-baked-ui validate
```

Generated outputs:
- **RP**: `textures/ui/<subdir>/*.png`, `ui/<ns>.json`, `ui/virtual_container_screen.json` (`virtual-container` / `auto`), `ui/chest_screen.json` & `ui/pocket_containers.json` (`entity` / `auto`), `ui/server_form.json`, `ui/_ui_defs.json` (plus invisible client entity/geometry/render controller when `site.backend` is `'entity'` or `'auto'`).
- **BP**: `src/generated/baked_site.json` manifest (and `entities/<ns>_<name>.json` when `site.emitEntity` is enabled; `init` defaults to `backend: 'virtual-container'` with `"version": "beta"` dependencies in `packs/bp/manifest.json`).

### 4. Wire the Behavior Pack Runtime SDK

Put this code in **`packs/bp/src/main.ts`**, the Behavior Pack script entry that `baked-ui pack` bundles. `init` scaffolds a starter copy at `packs/bp/src/menu_example.ts`, so you can rename it to `main.ts`. The `./generated/baked_site.json` import is the manifest that `bake` writes next to it (`packs/bp/src/generated/baked_site.json`). The `bedrock-baked-ui/runtime` import needs the local install from step 1 (`npm i -D bedrock-baked-ui`).

```ts
// packs/bp/src/main.ts
import { system, world } from '@minecraft/server';
import { BakedMenuManager, fitText } from 'bedrock-baked-ui/runtime';
import manifest from './generated/baked_site.json';

const menu = new BakedMenuManager(manifest, {
  triggerItemId: 'minecraft:compass',
  resolveDynamicValues(player, state) {
    return {
      coins: '§6§l1,250 G',
      gems: '§b§l12 Gems',
      line1: fitText(`§aWelcome, ${player.name}!`, 58),
      line2: fitText(`§7Page: ${state.bakedKey}`, 58),
    };
  },
  onButtonClick(player, button) {
    if (button.hitId === 'act_claim') {
      player.playSound('random.levelup', { volume: 0.6, pitch: 1.2 });
    }
  },
});

menu.install();

world.beforeEvents.chatSend.subscribe((ev) => {
  if (ev.message.trim() === '!menu') {
    ev.cancel = true;
    system.run(() => menu.open(ev.sender));
  }
});
```

### 5. Pack into a `.mcaddon`

Bedrock can't load TypeScript, npm imports, or JSON imports directly, so the script has to be bundled. `pack` does this with the local `esbuild` and `bedrock-baked-ui` from step 1. If you skipped that step, run the install line first:

```bash
npm i -D bedrock-baked-ui esbuild
npx bedrock-baked-ui pack
```

`pack` runs these steps in order:
1. Bakes the UI again (skip with `--no-bake`).
2. Validates the result.
3. Bundles `packs/bp/src/main.ts` into `packs/bp/scripts/main.js` with esbuild. This file is the `entry` in the BP `manifest.json`. `@minecraft/server` and `@minecraft/server-ui` stay external.
4. Writes `dist/<ns>.mcaddon` containing `<ns>_bp/` and `<ns>_rp/`.

To install the add-on, double-click the `.mcaddon` file.

```text
packs/bp/
  manifest.json              # script entry: scripts/main.js
  src/
    main.ts                  # your runtime code (step 4)
    generated/baked_site.json
  scripts/main.js            # produced by `pack`
```

> If esbuild isn't found in `node_modules`, `pack` skips bundling without an error. Look for `BP bundled` in its output. To use your own bundler instead, pass `--no-bundle` and write the output to `packs/bp/scripts/main.js`. Use `--out <path>` to change where the `.mcaddon` is written.

---

## HTML Authoring Contract

Your HTML page exposes `window.__BAKE__` so the headless crawler can discover every reachable UI state:

```js
window.__BAKE__ = {
  getStateKey() { return state.tab; },
  setStateKey(key) { state.tab = key; render(); },
  clickHit(hitId) { /* trigger click */ return state.tab; },
  // Optional:
  getMeta() { return { url: 'baked://' + state.tab, title: document.title }; },
  setAnimFrame(phase) { /* phase in [0, 1) */ redrawAnim(phase); },
  whenReady() { return Promise.all(/* wait for images/fonts */); },
};
```

### Supported `data-*` Attributes

| Attribute | Target | Description |
| --- | --- | --- |
| `data-hit="<id>"` | Menu | Interactive button hitbox (`>= 6x6px`). |
| `data-hit-fx="1"` | Menu | Captures real CSS `:hover` & `:active` styles for this button (`data-hit-fx-key` to share across states). |
| `data-sound="<id>"` | Menu | Custom Bedrock sound played on button click (`data-sound-pitch`, `data-sound-volume`). |
| `data-label="<text>"` | Menu | Short label attached to the slot marker / ActionForm button. |
| `data-special="close"` | Menu | Maps click to `button.menu_exit` and closes the menu. |
| `data-dyn="<id>"` | Menu | Live server-updated text slot. Ancestor must have opaque `background-color` (alpha > 0.85). |
| `data-dyn-scale="0.95"` | Menu / HUD | JsonUI `font_scale_factor`. |
| `data-dyn-align="left"` | Menu / HUD | JsonUI `text_alignment` (`left` \| `center` \| `right`). |
| `data-bar="<id>"` | Menu | Real-time `0..100` progress bar clipped natively via `#clip_ratio` (`data-bar-dir="left\|right\|up\|down"`). |
| `data-canvas="<id>"` | Menu | Live pixel framebuffer (`data-canvas-width="4..320"`, `data-canvas-height="4..200"`). |
| `data-canvas-palette` / `data-canvas-packing` | Menu | Palette (`doom` \| `doom64` \| `doom32` \| `doom16` \| `rgb332` \| `rgb16`) and pixel packing (`1x1` \| `2x1` \| `1x2`). |
| `data-canvas-subframes` | Menu | `1` (20 FPS direct), `2`, or `3` (60 FPS cumulative Ping-Pong bank bursting with Direct-Hold fallback). |
| `data-canvas-use-lore` / `data-canvas-lore-only` | Menu | Streams pixel rows via `ItemStack.setLore` (`data-canvas-lore-only="1"` packs a full `320x100` `2x1` frame into 1 tile slot). |
| `data-canvas-scale` / `data-canvas-line-padding` / `data-canvas-cell-px` / `data-canvas-glyph-page` / `data-canvas-gap-fill` / `data-canvas-font-type` / `data-canvas-max-cols` / `data-canvas-max-lines` | Menu | Tuning for glyph scale, line spacing, glyph cell px (`4..32`), atlas start page (`0xE5`), gap fill, `default` \| `smooth` font, and tile split caps. |
| `data-anim="<id>"` | Menu / HUD | Animated region baked into a `flip_book` spritesheet (`data-frames`, `data-fps`, optional `data-anim-key`). |
| `data-motion="<id>"` | Menu / HUD | Smooth 60fps native JsonUI sprite (`float\|pulse\|glow\|slide-x\|slide-y\|enter-up\|enter-down\|enter-left\|enter-right\|enter-fade\|enter-pop`, combinable with `+`). |
| `data-motion-*` | Menu / HUD | Motion tuning: `data-motion-amp` (px), `data-motion-scale` (`1.08`), `data-motion-min`/`max` (`0.35`..`1.0`), `data-motion-duration` (sec), `data-motion-delay` (sec), `data-motion-easing` (`in_out_sine`), `data-motion-pad` (px for shadows), `data-motion-key`. |
| `data-hud-widget="<id>"` | HUD | Transparent HUD card captured cleanly without placeholder text. |
| `data-hud-dyn="<id>"` | HUD | Fixed-byte ASCII field (`data-dyn-len="20"`) or single UTF-8/color tail (`data-dyn-tail="1"`). |

### Live Pixel Canvas (`[data-canvas]`)

Place a `[data-canvas]` element in your HTML to generate the glyph sprite sheets (`font/glyph_XX.png`), isolated `canvas_stack` JsonUI controls, and a `canvases.<id>` spec in `baked_site.json`:

```html
<!-- Simple in-script 80x50 canvas -->
<div data-canvas="screen"
     data-canvas-width="80"
     data-canvas-height="50"
     data-canvas-palette="doom16"
     data-canvas-packing="2x1"
     style="left:24px;top:24px;width:640px;height:400px;"></div>
```

For high-resolution **60 FPS** external streaming (see [`examples/doom`](examples/doom/README.md)), combine `data-canvas-palette="doom64"`, `data-canvas-packing="2x1"`, `data-canvas-lore-only="1"`, and `data-canvas-subframes="3"` (`320x100` per slot).

Draw and push dirty tiles inside your Behavior Pack script with `BakedCanvasBuffer`:

```ts
import { system } from '@minecraft/server';
import { BakedCanvasBuffer, BakedMenuManager } from 'bedrock-baked-ui/runtime';
import manifest from './generated/baked_site.json';

const menu = new BakedMenuManager(manifest, { /* ... */ });
const fb = new BakedCanvasBuffer(manifest.canvases.screen);
menu.install();

system.runInterval(() => {
  fb.clear(0);
  fb.fillRect(10, 10, 20, 12, 4);
  const dirty = fb.encodeDirty();
  if (dirty.length > 0) {
    for (const player of menu.getOpenPlayers()) {
      menu.syncCanvasTiles(player, dirty, { trustDirty: true });
    }
  }
}, 1);
```

Need to encode bursts from a Node.js server or custom worker? Import `bedrock-baked-ui/runtime/canvas` (`encodeCanvasBurst`, `encodeCanvasDirectHold`, `buildRgb555Lut`, `quantizeRgb555Dithered`) — it has zero Node.js and zero `@minecraft/*` dependencies.

---

## Bedrock Constraints at a Glance

| Constraint | Hard Limit | Notes |
| --- | --- | --- |
| Slots per menu page | **25 total** for `containerSize: 27` (`52` for `54`) | `buttons + unique [data-dyn] + [data-bar] + [data-canvas]` share usable slots (Slot 0 blank, Slot 1 state tag `§s§XX`). Reuse coordinates across pages to share 1 slot. |
| Live `[data-canvas]` grid & glyph pages | `4..320` x `4..200` | `2x1` / `1x2` packing emits `N^2` glyphs across consecutive `font/glyph_XX.png` pages (e.g. `doom64` `2x1` = 4,096 glyphs = 16 pages `E5..F4`). |
| Reachable states | Default **64** (hard cap **100**: `§s§00..§s§99`) | Keep `getStateKey()` additive across tabs instead of multiplicative. |
| Unique hitbox rectangles | **100** (`§h§00..§h§99`) | Align button grids across tabs to reuse hitbox tags. |
| Dynamic bg mask variants | **10 per dyn slot** (`§9§0..§9§9`) | Parent of `[data-dyn]` must have solid opaque `background-color`. |
| Flipbook sheet width | **2800px** (`frameW * frames`) | Automatically downscaled if wider; frame 0 and frame 1 must differ. |
| HUD fixed fields | **Single-byte ASCII** (`0x20..0x7E`) | Place non-ASCII (CJK, emoji) & `§` colors in the single `data-dyn-tail="1"` slot. |

See [docs/guide.md](docs/guide.md) for the complete architecture reference, troubleshooting tips, and experimental HUD notes.

---

## CLI Reference

```bash
baked-ui init [dir] [--namespace <ns>] [--entity <ns:name>] [--theme gold|classic|neon|minimal] [--backend virtual-container|auto|entity] [--no-hud] [--force]
baked-ui dev [--config <path>] [--port 4173] [--hud] [--watch] [--auto-bake]
baked-ui bake [--config <path>] [--scale 1..3] [--no-quantize]
baked-ui bake-hud [--config <path>] [--scale 1..4] [--channel subtitle|title]
baked-ui validate [--config <path>]
baked-ui pack [--config <path>] [--out <path>] [--no-bake] [--no-bundle]
```

## Community

Have questions, feedback, or showcase UIs built with `bedrock-baked-ui`? Join the Discord server:

- **Discord**: https://discord.gg/rNKWYb2V7v

## License

MIT
