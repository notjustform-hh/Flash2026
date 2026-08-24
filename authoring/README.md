# Flash2026 — Authoring App

Browser-native Flash successor. This folder is the macOS Electron authoring tool. The published runtime lives at `../runtime/`.

## Stack

- React 19 + Vite + TypeScript
- Electron 41 (macOS-first)
- PixiJS 8 for the stage display list
- Paper.js for vector geometry (drawing tool — wired in v0.2)
- Zustand for the document store + command bus
- fflate for `.nj` zip projects
- react-feather for icons
- Tailwind v4

## Run

```bash
npm install
npm run electron:dev   # boots Vite + Electron
```

`npm run dev` alone starts Vite at http://localhost:5173 if you want
to iterate the UI in a browser. PixiJS, the document store, and the
playhead loop all run identically — only the Electron menus and
file-save IPC are unavailable.

## Build a distributable

```bash
npm run dist           # → dist-electron/Flash2026-*.dmg
```

## Layout

```
electron/
  main.js              Electron main process (window, menus, file IPC)
  preload.js           Context-isolated bridge → window.flash2026
src/
  App.tsx              Top-level layout
  main.tsx             React mount
  index.css            NJF dark theme (mint accent #a2d4ce)
  components/
    TopBar.tsx         Project name · transport · frame counter · publish
    ToolsRail.tsx      Vertical tool buttons + colour swatches
    Stage.tsx          PixiJS canvas + drawing interaction
    Library.tsx        Symbol list (top of right pane)
    Inspector.tsx      Selection properties (bottom of right pane)
    Timeline.tsx       Layer list × frames grid + playhead
  engine/
    document/          Document types, Zustand store, command bus
      types.ts         Document, Symbol, Layer, FrameSpan, Transform
      store.ts         useStore — single source of truth
      factory.ts       newDocument, newId
    timeline/
      playhead.ts      rAF ticker
      resolver.ts      Frame-span → display-node interpolation
    tween/
      easings.ts       Robert Penner easings (public domain)
      interpolate.ts   Transform interpolation
    render/
      pixiStage.ts     PixiJS Application wrapper (create / draw / destroy)
      shapes.ts        SVG path helpers (rect, ellipse, line)
    symbols/           (reserved — symbol type-specific runtime, v0.2+)
    publish/           (reserved — static bundle output, v0.2+)
  services/
    projectFile.ts     .nj encoder/decoder (zipped JSON via fflate)
    electronBridge.ts  Typed wrapper around window.flash2026
  hooks/
    usePlayheadLoop.ts rAF loop while isPlaying
    useKeyboardShortcuts.ts  V/T/P/B/R/O/A/I tools, F5/F6/F7 frames, space
    useElectronMenu.ts Wires menu IPC → store actions
```

## What works in v0.2

**Drawing tools (all keyboard shortcuts match Flash):**
- `V` Select · click to pick a shape, drag to move it
- `T` Free Transform · placeholder — same as V plus bbox overlay
- `P` Pen · click to add anchors, double-click to finish, Esc to cancel (polyline for v0.2 — beziers come later)
- `B` Pencil · drag to free-draw a polyline
- `R` Rectangle · drag to draw
- `O` Ellipse · drag to draw
- `A` Text · click to place, prompt for content, editable in Inspector
- `I` Eyedropper · click a shape to grab its fill colour

**Timeline:**
- Scrub the playhead via ruler or frame cell click
- Space to play/stop at the symbol's fps, loops by default
- `F5` extend frame · `F6` insert keyframe (clones state, preserves ids for tweening) · `F7` blank keyframe
- **Tween →** button creates a Motion Tween between the current keyframe and the next one
- Tween-active frames interpolate x/y/scale/rotation/alpha with Penner easings
- **+ Script** button adds a frame script at the current frame
- `F9` toggles the script panel on the current frame (create-if-missing)

**Script editing:**
- Monaco editor docked at the bottom, syntax-highlighted JavaScript
- Ambient TypeScript types for the Flash2026 frame-script API (`self.stop()`, `gotoAndPlay`, `this.scope`, etc.) so you get autocomplete inside scripts
- Per-script Monaco model (editor keeps cursor/undo across span switches)

**Other:**
- PixiJS stage with text and shape rendering, selection overlay
- Inspector: transform props + text content / font size / fill for TextNodes + fill/stroke inspection for shapes
- Save / Save As / Open `.nj` (zipped JSON via fflate) through Electron
- Undo / redo via full-document snapshots (script edits don't pollute undo stack — only structural changes do)
- Mutations scoped to the **active keyframe only** — dragging a node at frame 30 doesn't back-propagate to frame 1

## Still stubbed

- Proper Bezier pen tool — v0.2 is polyline-only
- Free-Transform handles with scale/rotate interaction
- Click-to-select on a running animation snaps mid-tween but the user can't edit there (must be on a keyframe) — a "convert to keyframe" shortcut is planned
- P5Sketch symbol rendering — v0.3
- Audio / video timeline tracks — v0.3
- Symbol editing (double-click a symbol instance to drill into it) — v0.3
- Publish pipeline emitting a standalone `stage.js` bundle — v0.4
- Bitmap / asset import — v0.4

See `../../research.md` §9.2 for the full week-by-week plan and
`../../planning/open-questions.md` for unresolved decisions.

## Source-of-truth links

- Figma layout: file `PEO6LJaNpMMXs3EZqFVGYV`, node `613:2`
- Project research: `../../research.md`
- Brief: `../../Brief.md`
