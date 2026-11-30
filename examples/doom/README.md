# DOOM in Minecraft Bedrock (`bedrock-baked-ui` + `@minecraft/server-net`)

Live **320x100 DOOM** rendered inside a native Minecraft Bedrock chest inventory UI using `bedrock-baked-ui`'s `[data-canvas]` glyph-tile framebuffer (`doom64` 64-color palette, `2x1` pixel packing, `loreOnly` single-slot streaming, `subframes: 3` Ping-Pong bursting for **60 FPS** smoothness) paired with a local native headless DOOM compute server and **69 real stereo SFX** extracted from the WAD.

## Requirements

- **Windows x64** (the bundled `doom_headless.exe` binary and `doomgeneric_headless.c` use Win32 APIs)
- **Node.js >= 22**
- **Minecraft Bedrock Dedicated Server (BDS)** — `@minecraft/server-net` is only available on BDS (not singleplayer/local worlds or Realms)
- **A DOOM IWAD** (`freedoom1.wad`, `doom1.wad`, or `doom.wad`)

## Features

- **60 FPS Ping-Pong Burst & 20 FPS Direct-Hold**: Pre-encodes frames into compact `§`-glyph lore strings and streams diffs over `@minecraft/server-net` with pre-dispatched long-polling (`?wait=40`) and zero-copy wire parsing.
- **Authentic OreUI Cabinet Layout**: Styled after [Spectrollay-OreUI/OreUI](https://github.com/Spectrollay-OreUI/OreUI) (`#48494A` / `#313233` panels, sharp bevel 3D control buttons, `HOLD LOCK · TOGGLE` continuous movement + `STOP ALL`, and bundled Minecraft/Noto fonts).
- **Real WAD Stereo SFX**: Hooks DOOM's `S_StartSound` (`s_sound.c`) to stream sound triggers (`name`, `volume`, `sep`, `pitch`) and plays `.ogg` sounds spatially via `player.playSound('doom.<name>', ...)`.
- **Isolated Background Stack**: Uses unbound `static_bg` + isolated `canvas_stack` so the cabinet frame never flickers during tile bursts.

## Directory Layout

```text
examples/doom/
  baked-ui.config.json        # BakedUI build configuration (320x100 canvas, viewport 1056x594)
  start-doom.ps1              # Helper script to launch server/server.mjs
  ui-src/
    index.html                # OreUI DOOM cabinet + [data-canvas] + [data-hit-fx] buttons
    fonts/                    # Bundled UI fonts (Minecraft-Ten, Minecraft-Seven, NotoSans-Bold)
  packs/
    bp/                       # Behavior Pack (@minecraft/server + @minecraft/server-net streaming script)
    rp/                       # Resource Pack (JsonUI, glyph atlases, OreUI textures, 69 .ogg SFX)
  server/
    server.mjs                # Local HTTP streaming & browser-preview server (default port 3666)
    extract-sfx.mjs           # Extracts DS* DMX lumps from WAD -> packs/rp/sounds/doom/*.ogg (requires ffmpeg)
    doom_headless.exe         # Prebuilt Windows x64 headless 60fps interpolated doomgeneric binary
    sfx_manifest.json         # Valid extracted SFX names
    wads/                     # Place freedoom1.wad / doom1.wad / doom.wad here
    native/                   # C source (doomgeneric_headless.c), 60fps/SFX patch & build-headless.ps1
```

## Quick Start

### 1. Clone, Install Dependencies & Build Compiler

From the repository root (`bedrock-baked-ui`):

```bash
git clone https://github.com/SuperProgrammingMaster/bedrock-baked-ui.git
cd bedrock-baked-ui
npm install
npm run build
```

Place `freedoom1.wad` ([Freedoom: Phase 1](https://freedoom.github.io/download.html), recommended), `doom1.wad`, or `doom.wad` inside `examples/doom/server/wads/` (see [server/wads/README.md](server/wads/README.md)).

### 2. Configure Bedrock Dedicated Server (BDS)

1. **Allow `@minecraft/server-net`** in `<BDS>/config/default/permissions.json`:
   ```json
   {
     "allowed_modules": [
       "@minecraft/server",
       "@minecraft/server-ui",
       "@minecraft/server-net"
     ]
   }
   ```
2. **Configure `server.properties`** in `<BDS>/server.properties`:
   ```properties
   compression-algorithm=snappy
   texturepack-required=true
   ```
   - `compression-algorithm=snappy` prevents deflate bottlenecks during 60 FPS bursts.
   - `texturepack-required=true` ensures connecting clients download the custom glyph font pages, OreUI textures, and 69 DOOM `.ogg` sounds.
3. **Install the BP & RP packs** onto your BDS server (either copy `examples/doom/packs/bp` & `examples/doom/packs/rp`, or extract `doom_ui_bp` & `doom_ui_rp` from GitHub Release `doom_ui.mcaddon` / locally built `dist/doom_ui.mcaddon`):
   - `<BDS>/development_behavior_packs/doom_ui_bp`
   - `<BDS>/development_resource_packs/doom_ui_rp`
4. **Activate the packs on your BDS world**:
   - `<BDS>/worlds/<world>/world_behavior_packs.json`:
     ```json
     [
       { "pack_id": "a1b2c3d4-1111-4222-8333-000000000001", "version": [1, 0, 9] }
     ]
     ```
   - `<BDS>/worlds/<world>/world_resource_packs.json`:
     ```json
     [
       { "pack_id": "a1b2c3d4-1111-4222-8333-000000000010", "version": [1, 0, 9] }
     ]
     ```
5. **Enable Beta APIs** on the world (the Behavior Pack depends on `@minecraft/server` `beta` and `@minecraft/server-net` `1.0.0-beta`). You can prepare an empty world in singleplayer with **Beta APIs** toggled on and copy it into `<BDS>/worlds/`.
6. **Same-PC Windows client loopback (if needed)**: If Minecraft Bedrock on the same Windows PC cannot connect to `127.0.0.1:19132`, run once in an elevated PowerShell prompt:
   ```powershell
   CheckNetIsolation LoopbackExempt -a -n="Microsoft.MinecraftUWP_8wekyb3d8bbwe"
   ```

### 3. Start the DOOM Compute Server & BDS

1. Start the local DOOM streaming server first:
   ```powershell
   .\examples\doom\start-doom.ps1 -Port 3666
   ```
   Or with Node directly:
   ```bash
   node examples/doom/server/server.mjs --port 3666 --wad examples/doom/server/wads/freedoom1.wad
   ```
   - CLI options: `--wad <path>` (or env `DOOM_WAD`), `--port <num>` (or env `DOOM_PORT`, default `3666`), `--fps <num>` (default `60`).
   - Verify DOOM renders cleanly in your browser at `http://127.0.0.1:3666/preview`.
2. Start `<BDS>/bedrock_server.exe` and confirm the BDS console prints `[DOOM-UI] Backend OK: ...`.

### 4. Connect & Play In-Game

- Join your BDS world (`127.0.0.1:19132`), accept the required resource pack download, then hold a **Compass** (`minecraft:compass`) and right-click / use, or type `!doom` in chat.
- Chat commands:
  - `!doom` — Open DOOM cabinet
  - `!doom 60` — Switch to 60 FPS Ping-Pong Burst mode
  - `!doom 20` — Switch to 20 FPS Direct-Hold mode
  - `!doom reset` — Restart E1M1 session
- In the cabinet UI, toggle **`HOLD LOCK`** so movement/turn/fire buttons stay latched until tapped again or cleared with **`STOP ALL`**.

## Modifying, Re-Baking, & Packing the Add-on

From the repository root (`bedrock-baked-ui`):

```bash
node dist/cli.js dev --config examples/doom
node dist/cli.js pack --config examples/doom
node dist/cli.js validate --config examples/doom
```

`pack` rebuilds `packs/bp/scripts/main.js` and emits `examples/doom/dist/doom_ui.mcaddon`.

## Rebuilding Native Binary & Re-extracting SFX (Optional)

- **Re-extract WAD sound effects** (requires `ffmpeg` on `PATH`):
  ```bash
  node examples/doom/server/extract-sfx.mjs --wad examples/doom/server/wads/freedoom1.wad
  ```
- **Rebuild `doom_headless.exe` from source** (requires `git` and MinGW `gcc` on `PATH`):
  ```powershell
  .\examples\doom\server\native\build-headless.ps1
  ```

## Third-Party Licenses & Credits

- **DOOM Engine**: Based on [ozkl/doomgeneric](https://github.com/ozkl/doomgeneric) (GPL-2.0). Modified sources (`doomgeneric_headless.c` and `doomgeneric-60fps.patch`) are included in [server/native/](server/native/).
- **IWAD Compatibility**: Designed for [Freedoom](https://freedoom.github.io/) (`freedoom1.wad`, BSD-3-Clause) or commercial DOOM IWADs supplied by the user.
- **UI Styling & Fonts**: Cabinet styling and bundled fonts inspired by/sourced from [Spectrollay-OreUI/OreUI](https://github.com/Spectrollay-OreUI/OreUI) (MIT License).
