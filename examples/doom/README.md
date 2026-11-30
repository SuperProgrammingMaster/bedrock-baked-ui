# DOOM in Minecraft Bedrock (`bedrock-baked-ui` + `@minecraft/server-net`)

Live **320x100 DOOM** rendered inside a native Minecraft Bedrock chest inventory UI using `bedrock-baked-ui`'s glyph-tile framebuffer (`doom64` 64-color palette, `2x1` pixel packing, `subframes: 3` Ping-Pong bursting for **60 FPS** smoothness) paired with a local native headless DOOM compute server and **69 real stereo SFX** extracted from the WAD.

## Features

- **60 FPS Ping-Pong Burst & 20 FPS Direct-Hold**: Pre-encodes frames into compact `§`-glyph lore strings and streams diffs over `@minecraft/server-net` with pre-dispatched long-polling (`?wait=40`) and zero-copy wire parsing.
- **Authentic OreUI Cabinet Layout**: Styled after [Spectrollay-OreUI/OreUI](https://github.com/Spectrollay-OreUI/OreUI) (`#48494A` / `#313233` panels, sharp bevel 3D control buttons, `HOLD LOCK · TOGGLE` continuous movement + `STOP ALL`, and bundled Minecraft/Noto fonts).
- **Real WAD Stereo SFX**: Hooks DOOM's `S_StartSound` (`s_sound.c`) to stream sound triggers (`name`, `volume`, `sep`, `pitch`) and plays `.ogg` sounds spatially via `player.playSound('doom.<name>', ...)`.
- **Isolated Background Stack**: Uses `static_bg` + isolated `canvas_stack` so the cabinet frame never flickers during tile bursts.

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

### 1. Add a DOOM IWAD

Place `freedoom1.wad` (Freedoom Phase 1, recommended), `doom1.wad`, or `doom.wad` inside `examples/doom/server/wads/` (see [server/wads/README.md](server/wads/README.md)).

### 2. Build & Pack the Add-on

From the repository root (`bedrock-baked-ui`):

```bash
npm run build
node dist/cli.js pack --config examples/doom
node dist/cli.js validate --config examples/doom
```

This bundles `packs/bp/src/main.ts` -> `packs/bp/scripts/main.js` and outputs `examples/doom/dist/doom_ui.mcaddon`.

To inspect or re-bake UI changes in the browser first:

```bash
node dist/cli.js dev --config examples/doom
```

### 3. Configure Bedrock Dedicated Server (BDS)

`@minecraft/server-net` is required on BDS to stream frames from `http://127.0.0.1:3666`:

1. Allow `@minecraft/server-net` in `<BDS>/config/default/permissions.json`:
   ```json
   {
     "allowed_modules": [
       "@minecraft/server",
       "@minecraft/server-ui",
       "@minecraft/server-net"
     ]
   }
   ```
2. For smooth 60 FPS bursting without deflate bottlenecking, set snappy compression in `<BDS>/server.properties`:
   ```properties
   compression-algorithm=snappy
   ```
3. Install `doom_ui_bp` and `doom_ui_rp` (from `examples/doom/dist/doom_ui.mcaddon` or `examples/doom/packs/`) into your BDS world.

### 4. Start the Local DOOM Compute Server

```bash
node examples/doom/server/server.mjs
```

Or with PowerShell:

```powershell
.\examples\doom\start-doom.ps1 -Port 3666
```

Options:
- `--wad <path>` (or env `DOOM_WAD`): Custom IWAD path.
- `--port <num>` (or env `DOOM_PORT`): HTTP port (default `3666`).
- `--fps <num>`: Target engine render rate (default `60`).

Live standalone browser preview is also available at `http://127.0.0.1:3666/preview`.

### 5. Play In-Game

- Hold a **Compass** (`minecraft:compass`) and right-click / use, or type `!doom` in chat.
- Chat commands:
  - `!doom` — Open DOOM cabinet
  - `!doom 60` — Switch to 60 FPS Ping-Pong Burst mode
  - `!doom 20` — Switch to 20 FPS Direct-Hold mode
  - `!doom reset` — Restart E1M1 session
- In the cabinet UI, toggle **`HOLD LOCK`** so movement/turn/fire buttons stay latched until tapped again or cleared with **`STOP ALL`**.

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
