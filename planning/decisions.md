# Flash2026 — Decisions

Locked architectural, UX, and tooling decisions. Each has a reason attached. If one of these needs to change, read the reason first — it's there to prevent accidental regression.

Distinct from `open-questions.md`: that file lists things still undecided with working assumptions. This file lists things committed to.

Order within each section is chronological — most recent decisions at the bottom of each section so the reasoning lineage stays visible.

---

## Product

### The thing we are building
A browser-native successor to Flash — one tool for drawing, timeline-based animation, tweening, audio/video, and frame scripts, producing static HTML/JS output. Not an SWF runtime, not an emulator. A fresh authoring model with the Flash temporal/scripting insight preserved.
*Reason:* research.md §1–4.

### Positioning (not marketing, but scope)
"Animation authoring for the web, with code." Flash is the reference, not the target. We don't compete with Adobe Animate on feature breadth; we compete on the clean "timeline × code" surface nobody else has shipped for the modern web.
*Reason:* research.md §10 (risk: competing with Animate directly).

### The P5Sketch symbol is the strategic lever
The fifth symbol type (alongside MovieClip, Graphic, Button, Bitmap) is a p5.js sketch that composites into the timeline as a texture. This is the formal convergence point with p5ai: p5ai becomes "the P5Sketch authoring experience as a standalone tool."
*Reason:* research.md §6.10, §11. Also present in open-questions.md → "p5ai convergence."

---

## Scripting

### Frame scripts are modern JavaScript, not AS3
We do not implement ActionScript 3 syntax. Frame scripts are JavaScript functions scoped to their MovieClip via `self`/`this`, with a small Flash-flavoured API (`self.stop()`, `gotoAndPlay(labelOrFrame)`, `self.exposed.<instanceName>`, `self.scope`, `globals`, `audio.*`, `video.*`).
*Reason:* AS3 implementation is a 6–12 month project for a vanishing audience. Modern JS + TS-in-JSDoc beats AS3's static typing on every metric. Output stays pure HTML/JS. Discussed with user on 2026-04-18 — user agreed.
*See also:* research.md §6.5, §7.5.

### p5.js is used ONLY inside P5Sketch symbols
Not as the base runtime, not as the frame-script environment. p5's immediate-mode paradigm is wrong for retained-mode display list and wrong for event-driven scripting. It is right for generative drawing inside its own symbol boundary.
*Reason:* Paradigm mismatch (research §6.2, §6.10 and 2026-04-18 conversation). Also keeps LGPL surface area contained.

### Ambient TypeScript types in the script editor
Monaco loads a set of ambient `.d.ts` declarations for the frame-script API so users get autocomplete/hover/error-checking without a build step. Types live inline in `components/ScriptPanel.tsx` for now; they'll migrate to a `engine/scripting/ambient.d.ts` when the publish pipeline starts consuming them.
*Reason:* Gets AS3-grade type safety in a pure-JS world.

---

## Runtime & rendering

### PixiJS 8 is the display list
WebGL-backed retained-mode scene graph, one renderer for both authoring preview and published output. Not p5.js (immediate-mode, wrong paradigm). Not raw Canvas 2D (slower at scale). Konva is the only viable fallback if PixiJS text rendering or Safari blend modes bite us.
*Reason:* research.md §6.2. Benchmarks (slaylines.io).

### Paper.js is the vector geometry model
Shapes are stored as SVG-compatible path strings (`d`). Paper.js handles boolean path operations (union, intersect, subtract — Flash's merge-on-overlap equivalent) when we get to the real drawing tools.
*Reason:* research.md §6.1. MIT-licensed. The `d` string is SVG-compatible so published output is trivial.

### Shapes are rendered via Pixi's SVG parser, wrapped in a full SVG document
PixiJS 8's `graphics.svg()` expects a full SVG document, not a bare path-data string. The renderer wraps `shape.d` in `<svg><path d=… fill=… stroke=… stroke-width=…/></svg>` so Pixi's parser applies fill/stroke attributes correctly.
*Reason:* Bug caught 2026-04-18. Bare path strings silently parsed to zero pixels.
*File:* `dev/authoring/src/engine/render/pixiStage.ts` → `drawShape`.

### Tweener: not GSAP
Built-in interpolation on `requestAnimationFrame` with Robert Penner easings (public-domain). Motion One (MIT) is an acceptable upgrade; GSAP is NOT, because its licence prohibits use inside visual animation builders competing with Webflow.
*Reason:* GSAP standard licence, 2026 Webflow-competitor clause. research.md §6.4.
*File:* `dev/authoring/src/engine/tween/{easings.ts, interpolate.ts}`.

### Mutations scope to the active keyframe only
Editing a node's transform, style, or text only touches the keyframe at the current frame — not every keyframe that holds that node id. This matches Flash's "you can only edit on a keyframe" invariant and is what makes tweens editable endpoint-by-endpoint.
*Reason:* Initial implementation had a bug where dragging a tweened shape moved both endpoints. Fixed 2026-04-18.
*File:* `dev/authoring/src/engine/document/store.ts` → `updateNodeTransform`, `updateShapeStyle`, `updateTextProps`, `moveSelectedBy`.

### Insert Keyframe preserves node ids (does NOT clone with fresh ids)
When F6 copies the previous keyframe's state into a new keyframe, nodes keep their original id. This is the precondition for motion tweens: the resolver matches start↔end nodes by id.
*Reason:* Without id preservation, the first tween you try would have no matching nodes and render nothing. 2026-04-18.
*File:* `store.ts` → `copyNodePreservingId`.

---

## File format

### `.nj` = zipped JSON, modelled on Flash's XFL
Zip archive via fflate. Contains `manifest.json`, `movie.json` (the whole Document), and `assets/<id>` files for binary payloads (bitmaps, audio). Assets are base64 in the JSON today but will move to binary files once we import media.
*Reason:* research.md §6.8. Human-readable, diffable in git, fast to load, trivial to publish.
*File:* `dev/authoring/src/services/projectFile.ts`.

### TextNode is a first-class DisplayNode kind
Not a "text symbol" and not a subclass of ShapeNode. Its own `kind: 'text'` with text/fontSize/fontFamily/fill fields. Rendered by Pixi Text. Hit-tested via cached bounds like shapes.
*Reason:* Text has different rendering (Pixi Text, not Graphics), different edit affordances (textarea in Inspector), different interpolation semantics during tween (content doesn't interpolate; transform and fontSize optionally do).
*File:* `dev/authoring/src/engine/document/types.ts`.

---

## UI & design language

### Accent colour: mint `#a2d4ce`
Overrides the NJF studio-default warm khaki `#D4D2A2` for Flash2026 specifically. Source of truth is Figma file `PEO6LJaNpMMXs3EZqFVGYV`, node `613:2`. Darker variant `#67827f`.
*Reason:* User adjusted palette in Figma on 2026-04-18 after the initial sketch. Mint reads cleaner against the dark UI panels and gives Flash2026 visual identity within the NJF universe.
*Files:* `dev/authoring/src/index.css`, memory `project-flash2026-accent.md`.

### Icons: Feather (via `react-feather`)
Not GriddyIcons (those are for static HTML pages). Not emojis. Not custom SVGs. Individual icon imports for tree-shaking. Default size 16–20px, colour via `currentColor`.
*Reason:* User directed on 2026-04-18. Feather's React bindings are clean and match the studio's "no emoji" rule cleanly.
*File:* memory `feedback-griddy-icons.md` (renamed to "Icons by context").

### Native colour picker (`<input type="color">`)
Used everywhere a colour is edited — ToolsRail fill/stroke defaults, Inspector selected-shape fill/stroke, text fill. Invisible `<input>` underlays a styled swatch. Same OS-native picker Monaco uses for its colour decorations, so the code editor and stage tools feel consistent.
*Reason:* User directed on 2026-04-18. Avoids reinventing a picker; native input round-trips hex.
*File:* `dev/authoring/src/components/ColorSwatch.tsx`.

### Typography: Inter (sans) / JetBrains Mono (mono)
Inter via `https://rsms.me/inter/inter.css` for UI text. JetBrains Mono for script editor, frame counters, and any numeric readouts. Two CSS custom props: `--sans`, `--mono`.
*Reason:* NJF design language (memory `feedback-design-language.md`). JetBrains Mono for readability at small sizes.

### Pill buttons
Standard button shape is a 32px-tall pill with 9999px radius. Icon-only pills are 32×32. Primary pill uses accent fill. Defined as `.pill` / `.pill.primary` / `.pill.icon-only` utility classes in `index.css`.
*Reason:* Studio design language, consistent hit-targets, matches Figma sketch.

### No section-dividing outlines
UI regions (panels, sections inside panels, rows inside sections) are NOT separated by border lines. Structure comes from:
- Background-colour stratification: `--bg` (stage area, timeline ruler/toolbar), `--bg-panel` (side panels, Timeline body, Script panel), `--bg-panel-alt` (alternating timeline layer rows, nested subtle regions).
- Spacing (generous padding-top between Inspector sections).
- Typography (bold section titles against body text).

Individual element borders are fine — swatches, selection handles, shape glyphs in the timeline, the in-place text editor's active outline. The ban is specifically on 1px rules used *as structure*.
*Reason:* User directed 2026-04-18. Matches Figma's flat, uncluttered panel aesthetic. Any future "add a divider to clarify this section" impulse should be resolved with spacing or typography first.

---

## Application shell

### macOS-first Electron, fork of p5ai v2 shell
Electron 41 + hiddenInset titlebar + macOS PATH fix. React 19 + Vite 6 + Tailwind 4 + TypeScript. Not aligned to p5ai beyond the shell — palette, layout, components, and engine are purpose-built.
*Reason:* User permission on 2026-04-18 to only inherit what makes sense. The PATH fix is a real solved problem worth keeping; the rest was rebuilt fresh.
*Files:* `dev/authoring/electron/main.js`, `dev/authoring/package.json`.

### Preload is CommonJS (`preload.cjs`)
The project is `"type": "module"`, so `.js` in the Electron preload would be treated as ESM, but Electron's sandboxed preload does not support ESM. Using `.cjs` extension forces CommonJS regardless of the package-level type.
*Reason:* Bug caught 2026-04-18. Blank Electron window because of silent preload ESM failure.
*File:* `dev/authoring/electron/preload.cjs`.

### BrowserWindow shows immediately (`show: true`)
We do NOT wait for `ready-to-show` before showing the window. PixiJS + Monaco async init can delay `ready-to-show` long enough that the window never becomes visible. Showing immediately means the user sees the dark window while React mounts — acceptable, compared to no window.
*Reason:* Bug caught 2026-04-18 (window only opened after File → Open).
*File:* `dev/authoring/electron/main.js`.

---

## State & invariants

### Zustand store, whole-document-snapshot undo
One Zustand store holds the entire authoring state. Every mutation goes through a command that pushes a `{before, after}` snapshot of the document onto an undo stack. Script-source edits don't hit the undo stack (would pollute it on every keystroke) — only structural changes do.
*Reason:* research.md §8.2. Simple, correct, room to optimise to inverse-ops later if snapshots get too large.
*File:* `dev/authoring/src/engine/document/store.ts`.

### One render loop, driven by Zustand changes
React subscribes to the store for its UI; Stage.tsx subscribes for the PixiJS redraw. The playhead loop (`usePlayheadLoop`) advances `playhead` via `setPlayhead`, which triggers the redraw subscribers. No separate "dirty" flag, no tick-gated updates.
*Reason:* Keeps authoring preview and eventual runtime on the same single path. React 19's concurrent batching makes this performant enough for v0.x.

---

## Roadmap anchors (not "decisions" but references)

Referenced by multiple decisions above:
- research.md — architecture + feasibility study
- Brief.md — v1 scope commitments (≤200 KB runtime, no GSAP, etc.)
- open-questions.md — decisions parked for later with working assumptions
- Figma file `PEO6LJaNpMMXs3EZqFVGYV` node `613:2` — layout + palette source of truth

---

## How to extend this doc

When a new decision locks in:
1. Add it under the appropriate section.
2. Include the **reason** — what problem it solves or what alternative was rejected and why.
3. If it was prompted by a user conversation or a bug, date it so the lineage is traceable.
4. If the decision has an open alternative worth revisiting, note in open-questions.md instead (or in addition, with a cross-reference).

Never remove entries. If a decision is reversed, strike it through and add a new one below with the reason for the reversal. The history is part of the point.
