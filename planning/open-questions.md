# Flash2026 — Open Questions

A parking lot for decisions that aren't urgent but shouldn't be forgotten. Each question has a default working assumption so nothing blocks — the point is to revisit before shipping v1 rather than to resolve everything up front.

Last updated: 2026-04-18

---

## Product & positioning

### Product name
**Working:** Flash2026.
**Resolve before:** First public-facing asset (landing page, first article, first demo shared outside the studio).
**Candidates considered:** Stagework, Reel, Onion, Stitch, Frame, Moments. Flash2026 is a code name — functional but too retrospective for the long term.

### Target persona for v1
**Working:** Undecided — the research lists three plausible personas (agency designers making micro-interactions, educators replacing Flash in classrooms, indie game devs).
**Resolve before:** Week 4. Picking a persona shapes which features ship in the first demo-able cut and what the first sample project is.
**Note:** Studio's own work (NJF client projects, AI Design Team articles) is a useful fourth persona — we'd be user zero.

### Commercial model
**Working:** Undecided. Options: commercial product with trial, open-source core with paid pro tier, single-purchase desktop app, subscription.
**Resolve before:** Public beta. p5ai is also unresolved on this front and the answer probably wants to be coherent across both.

### p5ai convergence — how deep?
**Partially resolved:** P5Sketch symbol type (research §6.10) is the formal bridge at the product level.
**Still open:** Do the two codebases eventually merge (one repo, two modes), share an engine monorepo, or stay fully separate with a common file format? Easiest at week 1 to treat them as separate projects that share a published engine package; harder questions arrive at month three.
**Resolve before:** We ship P5Sketch symbol rendering. That forces the interop decision.

---

## Technical

### Tweener: Motion One vs custom
**Working:** Start with Motion One (MIT, small). Fall back to custom rAF+Penner easings if bundle size or edge-case control demands it.
**Resolve before:** Week 2 (when we actually wire tweens into the timeline).

### Display runtime: PixiJS v8 confirmed?
**Working:** PixiJS v8. Bench-check text rendering and blend modes early.
**Fallback:** Konva (Canvas 2D) if PixiJS text quality or mobile Safari behaviour bites.
**Resolve before:** End of week 1 — this is the spike.

### Drawing surface: Canvas+Paper.js vs SVG editor
**Working:** Canvas 2D + Paper.js as the geometric model, with project files serialising path data in SVG-compatible form so round-trip is possible.
**Note:** An SVG-first approach would give us accessibility and CSS styling for free but makes custom rendering behaviour harder. Revisit if a11y becomes a stated requirement.

### Authoring-time scripting sandbox
**Working:** Plain JS in a Web Worker for preview; plain JS inline in the published output.
**Escalate to QuickJS (WASM) when:** we add a project marketplace or any feature where users share projects with embedded scripts.

### Authoring target: macOS-first or cross-platform from day one?
**Working:** macOS-first via Electron (matches p5ai v2 exactly).
**Resolve before:** Public beta. Windows and Linux Electron builds are cheap to add but each adds a support surface.

### Runtime bundle size budget
**Committed in Brief.md:** ≤200 KB gzipped before project data.
**Watch items:** PixiJS tree-shaking, Paper.js footprint (it's bigger than it looks — may need to ship a stripped geometry-only build), our own engine.

### File extension & MIME type
**Working:** `.nj` for project files. Need to register MIME on the studio site and in Electron file associations.
**Resolve before:** First shareable artefact. Easy to change early, sticky later.

---

## P5Sketch specifics

### P5Sketch compositing mode
**Working:** Offscreen canvas captured as texture each frame, composited into the PixiJS display list.
**Concern:** Per-frame texture upload cost on WebGL. Acceptable for a handful of P5Sketch instances; may need a shared canvas strategy for dense scenes.
**Resolve before:** P5Sketch ships (v1.1 per recommendation §11).

### Host-to-sketch API surface
**Working:** Sketches expose `setup`, `draw`, and any number of named export functions the host can call (see research §6.10 example).
**Open:** How rich does the two-way API get? Can a sketch request values back from the host? Defer until we have two real sketches in hand.

### LGPL containment enforcement
**Committed:** p5.js only ships in bundles that include at least one P5Sketch symbol. Document this invariant in the publish pipeline.
**TODO:** Add a lint / build check that asserts the invariant holds.

---

## Cut from v1

Listed explicitly so they're not revisited accidentally. All are valid long-term features.

- Collaboration / multi-user editing
- Cloud save
- Asset marketplace
- Bone / IK system (Flash's "Bone Tool")
- 3D stage
- Shape tweens with complex morph (v1 ships shape tween with simple path morph; multi-path morphs come later)
- Mobile authoring (we target desktop for authoring; published output runs anywhere)
- Plugin ecosystem for the authoring tool

---

## Resolution log

_Record decisions as they're made so the history is recoverable. Newest first._

- **2026-04-18** — Scaffold created at `projects/Flash2026/` with Brief.md, README.md, research.md.
- **2026-04-18** — P5Sketch symbol type added as 5th symbol (research §6.10). Formal p5ai convergence point.
- **2026-04-18** — GSAP ruled out (licence prohibits use inside visual-animation builders competing with Webflow). Tweener will be Motion One or custom.
- **2026-04-18** — Runtime foundation: PixiJS for retained-mode display list. p5.js rejected as the base runtime on paradigm grounds (immediate vs retained mode); retained as embedded P5Sketch module instead.
