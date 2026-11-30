# DOOM IWAD Directory

Place a compatible DOOM IWAD file in this folder before starting `server.mjs`, for example:

- `freedoom1.wad` — [Freedoom: Phase 1](https://freedoom.github.io/download.html) (BSD-3-Clause open-source IWAD, default auto-detected)
- `doom1.wad` — DOOM Shareware IWAD
- `doom.wad` — Registered / Ultimate DOOM IWAD

Or pass an explicit WAD path when starting the server:

```bash
node examples/doom/server/server.mjs --wad /path/to/freedoom1.wad
```
