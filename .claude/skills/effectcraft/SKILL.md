---
name: effectcraft
description: Make motion graphics with EffectCraft (an After Effects-style engine) - animated titles, lower thirds, logo reveals, effects on a video, intros for Clean Video - and render MP4, GIF, WebM, ProRes or Lottie. Use when the user asks for an animated title, intro, motion graphic, video effect, or Lottie animation.
---

# EffectCraft

Renders motion graphics locally with the EffectCraft engine, through its MCP server (`mcp__effectcraft__*` tools).

## Setup (once per machine / cloud session)
1. Run `bash tools/effectcraft-setup.sh` (downloads the engine release and builds the pinned MCP server under `~/effectcraft-tools`).
2. Run the `claude mcp add effectcraft ...` line it prints, then restart Claude Code so the tools load.
3. Check with the `get_effectcraft_status` tool.

If the MCP tools are not loaded in the current session, drive the server directly over stdio with `EFFECTCRAFT_DIR` set to the engine folder (see `tools/effectcraft-setup.sh`); do not guess.

## Using it
- `create_motion_graphic`: size, fps, duration, background and a layer list (text, shapes, media, solids). Entrances: fade, slide, pop, zoom, blur, typewriter, spin. Effects such as `Glow`.
- `use_template`: Lower Third, Title Card, Logo Reveal, Kinetic Type, Social Square, Vertical Story, Slideshow, 3D Text Orbit.
- `apply_effects`: effects, trim, speed or titles on an existing video.
- `render_frame` to preview a frame before a long render; `list_effectcraft_catalog` for the 306 effects and their parameter ids.
- Paths must be absolute; positions are pixels from the top-left, times are seconds. Existing files are never overwritten unless `overwrite: true`.

## Rules for this project
- Output goes to a scratch/output folder, never into `web/` unless the user asks for that file to ship.
- Brand: blue `#3b9cff`, dark `#060e20`, fonts Outfit (Latin) and Tajawal (Arabic). Arabic text needs a font with Arabic glyphs; check a rendered frame before delivering.
- Do not use it to process or distribute videos the user does not own.
