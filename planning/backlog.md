# Flash2026 — Backlog

Append-only dump of ideas, bugs, features, and rough notes. Write here any time something comes up — don't wait for an assistant to be around. A one-line entry is fine; a paragraph is fine.

I'll pull from this when we plan the next iteration. Items aren't deleted — they're struck through and moved to `done` when shipped, or to `dropped` with a short reason if we decide not to do them.

---

## How to add an entry

Copy one of these templates, drop a date, write your thing:

```
- [YYYY-MM-DD] [idea] one-line description
- [YYYY-MM-DD] [bug] what's broken + steps to reproduce
- [YYYY-MM-DD] [feature] what + why (rough, doesn't need to be polished)
- [YYYY-MM-DD] [q] open question you want me to think about
```

Tags: `idea`, `bug`, `feature`, `q`, `ux`, `perf`, `polish`, `content`. Make up new ones if useful.

---

## Inbox

<!-- Newest entries on top. Keep them lightweight. -->

- [2026-04-20] [bug] **Play button still requires multiple clicks** — two prior fixes (move onPlayStart into usePlayheadLoop, rAF-loop isPlaying guard) did not resolve symptoms. Playhead "wants to move but gets reset after a fraction of a frame". Rule the user stated: *only trigger scripts when the frame number has changed*. Needs a fresh, symptoms-driven repro next session.

## Triaged — in next batch

<!--
Roadmap as of 2026-04-20. Grouped by priority. "P0" = critical bug,
"P1" = core feature unlocking other work, "P2" = important polish,
"P3" = rich features (significant engineering), "P4" = nice-to-have.
Struck-through items are in the Done section below.
-->

### P0 — critical bug
- *(none open)*

### P1 — core features (unlock other work)
- *(all shipped — see Done)*

### P2 — essential editing polish
- [feature] **Rulers + user-pulled guides** (Phase 2 of grid/snap) — horizontal + vertical rulers around the stage, click-drag to pull a guide line onto the stage, guides persisted in the doc, snap targets add these.
- [feature] **Shift-click multi-layer in timeline** — stage box-select shipped; layer multi-selection in the timeline still open (needs `selectedLayerId` → `selectedLayerIds[]` refactor).
- [feature] **Layer folders / groups UI** — `group` LayerKind reserved in the type; timeline UI (expand/collapse, indentation, drag-into-group) not yet built.
- ~~[feature] **Corner radius visual handle on rect**~~ — shipped 2026-04-20 (see Done).

### P3 — rich visual features
<!-- shipped 2026-04-20: Button symbols (authoring + published runtime + Hit-frame custom hit-area) -->
- [feature] **Shape tweens** — morph between two keyframes' path `d` strings. Different interpolator than the existing motion tween. Needs per-point SVG path blending (flubber.js-style) or fallback to raw-string interp.
- ~~[feature] **Free Transform tool on stage**~~ — shipped 2026-04-20 (see Done).
- ~~[feature] **Custom ease editor**~~ — shipped 2026-04-20 (see Done). Final shape: `EaseId` keeps its string form (`bezier(x1,y1,x2,y2)` is already valid) — curve editor in the Inspector drives that string directly.
- [feature] **Scenes** — flat list of independent top-level timelines above the root symbol. `gotoAndPlay('sceneName', frame)`. Easier than deeply-nested symbols for long-form sequencing.
- [feature] **Break apart + convert to shape** — "Break apart" unwraps a SymbolInstance back to raw nodes on the parent stage; "break apart text" turns glyphs into editable paths. "Convert to Symbol" (F8) shipped 2026-04-20.
- [feature] **Rich text editor** — per-character styling, keyframable. Phase 3 of typography. Current system is node-level only (weight / italic / align / line-height / letter-spacing / variation-settings all per-TextNode).
- [feature] **Dynamic / Input text** — today all text is static. Dynamic is scripted text (already works via `.text` accessor). Input is a stage-rendered DOM `<input>` that feeds back into scripts.
- [feature] **Paragraph text styling** — tab stops, first-line indent, paragraph spacing. Sub-feature of rich text when it comes.
- [feature] **Apple Glass** effect — needs backdrop sampling; could approximate with a heavy blur + white overlay if a true backdrop filter is too heavy for Pixi. Other effects (shadow, blur, glow, inner shadow) are shipped.
- [feature] **Angular (conic) gradients** — SVG doesn't support these, so Pixi's SVG parser won't pick them up. Would need a canvas-2D or shader-based renderer path if we want to ship. Linear + radial are shipped.

### P4 — nice-to-have / later
- [feature] **Preloader frames in export** — a first-frame loading indicator that hides once Pixi + fonts + assets resolve. Stand-alone HTML polish.
- [feature] **Publish settings per project** — loop / controls / poster frame / background. Persisted on the doc.
- [feature] **Motion presets library** — save a tween's keyframes + ease as a reusable preset.
- [feature] **Line tool (dedicated)** — we only produce lines via Pen. A simple single-click-drag line tool.
- [feature] **Pattern / bitmap fills** — use a loaded bitmap as a paint.
- [feature] **Stroke styles** — dashed, dotted, patterned. Currently only solid.
- [feature] **Stroke cap / join** — round vs square vs bevel.
- [feature] **CSS / JSON token import** — read a token file, map values onto design tokens inside the document.
- [feature] **Movie Explorer** — tree view of the entire movie (all symbols, all layers, all spans, all scripts).

## Done

<!-- Shipped items move here with a one-line note. -->

- [2026-04-20] **Custom ease editor UI (P3)** — Clicking a tween span in the Timeline now selects it (mint fill), and the Inspector shows a Tween section: preset / custom toggle + either a preset `<select>` (all Penner presets from `EASING_IDS`) or a draggable bezier curve editor (176×176 px SVG, two control points in a unit square with tangent lines back to the anchors). Y axis allows overshoot for bounces / anticipation; X is clamped to [0, 1] per the CSS spec. Output serializes to the existing `bezier(x1,y1,x2,y2)` EaseId form — engine, exports, and interpolator already handle it. New store surface: `selectedTweenSpanId` / `setSelectedTweenSpan` / `setTweenEase`. Inspector's ease section takes precedence over node selection while open, with an ✕ to close.
- [2026-04-20] **Free Transform tool — mid-edge skew handles (P3)** — Switching to the Transform tool (T) now decorates the selection overlay with four circular mid-edge handles in addition to the corner scale handles. Dragging the top or bottom edge shears horizontally (skewX); dragging the left or right edge shears vertically (skewY). Cursor hints match the shear axis. The sign of the skew flips on the "mirror" edge so the opposite side visually stays put, and position is compensated on the top / left edges so the bottom / right acts as the anchor — classic Flash feel. Existing skewX / skewY on the node are additive — the math runs in delta space from the handle's world position at mousedown, so fine-tuning after a prior skew feels continuous rather than jumping.
- [2026-04-20] **Corner-radius visual handle on rect (P2)** — Selected ShapeNodes with `shapeKind === 'rect'` render a diamond-shaped handle inset on the top edge at `x + cornerRadius × scaleX`. Dragging it along the top edge updates `cornerRadius` in local units (divided out by scaleX), clamped to `[0, min(w,h) / 2]`. Renders regardless of the active tool so users can fine-tune rounding without leaving Free Transform. Feeds through `updateShapeStyle` so the rect path is regenerated and undo is captured per drag.
- [2026-04-20] **Button hit-area from Hit frame + published runtime Button wiring (P3 follow-up)** — (1) Pixi stage and the published HTML runtime now both derive a Button instance's pointer hit-area from the shapes on its 4th keyframe (the "Hit" frame). Implementation: resolve the symbol's layers at frame 4, union the transformed AABBs of every shape / text / bitmap node, and install a `{ contains(x, y) }` hit-area on the instance container. A signature hash keys the rebuild so it only runs when the Hit-frame content changes. Empty Hit frame falls back to the symbol stage rectangle — matches pre-existing behaviour. (2) The published runtime was missing Button pointer wiring entirely; it now mirrors authoring (pointerover → 2, pointerout → 1, pointerdown → 3, pointerup → 2, pointerupoutside → 1). Runtime grew from 51,698 → 54,853 chars; probe still parses.
- [2026-04-20] **Button symbols (P3)** — New "MousePointer" icon in the Library header creates a Button symbol with four labeled frames (Up / Over / Down / Hit). Runtime marks Button instances non-advancing; Pixi wires pointer events on the nested container (pointerover → 2, pointerout → 1, pointerdown → 3, pointerup → 2). Hit-area from the Hit frame's shapes was added the same day (see above).
- [2026-04-20] **Multi-select + Align / Distribute panel (P2)** — Shift-click on stage toggles a node in/out of the selection set (empty Shift-click doesn't clear). Inspector shows an Align panel when ≥ 2 nodes are selected: align left / center-X / right / top / middle-Y / bottom, distribute horizontally / vertically (needs ≥ 3). All operations land in one undo entry. Box-select drag + multi-layer timeline selection still open.
- [2026-04-20] **Drag symbols from Library + Library asset sections (P1)** — Library rows are now `draggable`; Stage.tsx accepts the custom `application/x-flash2026-symbol` MIME and places an instance at cursor (not stage-center). Library panel got Bitmaps / Audio / Video / Fonts sections so every imported asset is visible. Raw assets don't drag-to-stage yet (images/videos/audio come in via Finder drag) — that's a small follow-up if needed.
- [2026-04-20] **MovieClip Phase 2 (P1)** — each `SymbolInstance` now has its own per-instance playhead state in the runtime (`{ playhead, isPlaying, lastFiredFrame }`), advanced each tick by the parent's dt. Nested timelines' scripts fire on LOCAL frame crossings with `self` bound to an instance-specific MovieClipProxy; `self.stop()` / `self.play()` / `self.gotoAndPlay()` inside a nested clip control that instance only. The Stage seeds runtime state on first render of each instance; first-sighting also fires frame-1 scripts on the nested timeline. Same behaviour mirrored in the published runtime so exports preserve per-instance playback. Cross-clip navigation (`parent.exposed.child`) still open — Phase 2b.
- [2026-04-20] **Tween all numeric Inspector props (P2)** — tweens no longer only interpolate the Transform. `interpolateNode()` blends per-kind scalars: shape fill/stroke colors (rgba lerp), strokeWidth, cornerRadius; text fontSize, fontWeight, lineHeight, letterSpacing, and variable-font axes (`fontVariationSettings` per-axis); bitmap cornerRadius + crop; video cornerRadius + volume. Same helper ported into the published runtime so exports interpolate identically. Non-blendable props (path `d`, text content, effect arrays, gradients) fall through to the `from` keyframe until t ≥ 1 — a future pass can add path morph + gradient-stop lerp.
- [2026-04-20] **Fix "Maximum update depth" on Add Symbol (P0)** — the symbol-aware stage resolver in `Stage.tsx` returned a fresh object literal from inside `useStore(...)` on every render, which tripped Zustand's Object.is equality and React's re-entrancy guard. Fix: move the composite into a `useMemo` keyed on `doc` + `selectedSymbolId` — selector now returns stable primitives, useMemo re-derives only when they change.
- [2026-04-20] **Inline rename project in TopBar (polish)** — double-click the `name.nj` label to edit in place, Enter commits (pushes undo), Escape cancels, blur commits. The `.nj` suffix stays fixed so users can't accidentally rename the extension.
- [2026-04-20] **`proxy.remove()` for transient clones (P1)** — inverse of `duplicate()`: removes a runtime-created clone from the stage. Refuses (console warn) on authored nodes to avoid silent data-loss; hide those with `.visible = false`. Pixi cache prunes the sprite/text on next draw. Same API in the published runtime.
- [2026-04-20] **Symbol stages + instance select / inspect (P1)** — Every MovieClip symbol now has its own `stage: { width, height, background? }` (new symbols default to 200×150). Editing a non-root symbol makes the Stage use its dimensions. SymbolInstance gained a `bounds` field sourced from the referenced symbol's stage — so instances are selectable on the parent stage, hit-test normally, show the standard selection overlay, and have a real Inspector panel (Source with "Edit →" into the symbol, Name for `self.exposed.<name>`, Position/Size/Rotation/Skew, Opacity/Visible). Stage-size edits propagate to every instance's bounds across the doc.
- [2026-04-20] **Runtime `duplicate()` on proxies (P1)** — `self.exposed.foo.duplicate({ x: 100, text: 'hi' })` clones a node at runtime. Clone is transient — cleared on ⏮, stop(), gotoAndStop(). Supported on shapes, text, bitmap, video. Returns a proxy so you can chain — enables for-loop spawning in scripts. Same API in the published runtime. Patch auto-routes transform keys (x/y/scaleX/rotation/skew/alpha/visible) into `clone.transform` so `duplicate({ x: 100 })` actually repositions — earlier version dropped them on the wrong field.
- [2026-04-20] **Export regression fix (P0)** — published HTML was blank on any new export. Root cause: the `loadFont` URL-sniffing regex `/^url\(/` sat inside the template-literal-backed runtime template; template literals swallow the unknown `\(` escape, emitting `/^url(/` (invalid regex, unterminated group). SyntaxError aborted the entire inlined script tag, Pixi never booted. Fix: doubled the backslash in source so emit is `\(` literally. Also hardened the export probe to actually evaluate the template literal before parsing so this class of bug surfaces pre-ship.
- [2026-04-20] **Convert to Symbol (P3 partial)** — F8 wraps the current selection in a new MovieClip. Nodes are rebased so the selection's origin becomes `(0, 0)` inside the new symbol; a SymbolInstance takes their place on the parent stage at that origin so visuals don't shift.
- [2026-04-20] **Skew transform (P3 partial)** — `skewX` / `skewY` fields on Transform, Pixi container `.skew` wired, Inspector has a Skew row for shapes (bitmap / text / video use the same transform). Tween interpolator handles skew with shortest-arc lerp. Dedicated Free Transform tool with drag-skew handles is still open.
- [2026-04-20] **MovieClip Phase 1 (P1)** — `SymbolInstance` nodes render as nested Pixi sub-containers. Referenced symbol's layers are resolved at a local playhead locked to the parent's (`playhead mod nestedTotalFrames`). Library panel: `+` creates new MovieClip symbols, `LogIn` icon enters a symbol for editing, `Layers` icon places an instance on the current frame. Breadcrumb at the top climbs back to root. Published runtime mirrors the nested render. Phase 2 (independent playback + nested scripts) tracked separately.
- [2026-04-20] **Layer masks (P2)** — `mask`/`masked` LayerKinds now enforced at render time. Circle icon on each layer row toggles; mask layers fill solid, masked layers show hollow. Pixi pipeline redraws a per-layer mask Graphics from the mask layer's shapes each frame. Same behavior in the published runtime.
- [2026-04-20] **Onion skinning (P2)** — TopBar Layers button toggles. Renders past frames (blue) + future frames (red) as shape ghosts at falling-off opacity. Shapes only for now; text/bitmap/video skipped. Hidden during playback. Range persisted via localStorage (`onionBefore` / `onionAfter`).
- [2026-04-20] **Grid + snap Phase 1 (P2)** — toggleable grid overlay (⌘'), snap-to-grid + snap-to-other-objects (edges and centers) + snap-to-stage-center/edges during move drags, transient mint snap-guide lines while dragging, Shift disables snap temporarily. Rulers + user-pulled guides deferred to Phase 2.
- [2026-04-20] **Audio keyframe triggers (P2)** — `AudioSpan` is creatable from the Timeline's `+ Audio` button, draggable, renders as a mint ♪ pill. Fires via the runtime's `audio.play` on playhead crossing; same logic in the published runtime. New layers now insert below the Actions layer so art stays under scripts.
- [2026-04-20] **Effects panel** — drop shadow, blur, glow, inner shadow. Per-node `effects[]`, Pixi filters. (P3)
- [2026-04-20] **Gradient fills + strokes** — linear + radial, SVG-defs rendered. Inspector editor with stops + angle/center/radius. (P3)
- [2026-04-20] **SVG vector import** — drop .svg parses paths + gradients into ShapeNodes. (P3)
- [2026-04-20] **Video loops** — drop mp4/webm → VideoNode, `Texture.from(videoElement)` looped + muted. (P3)
- [2026-04-20] **Audio triggers** — `audio.play(srcOrAssetId, opts)` + `audio.stop`. Tracked for stop/reset cleanup. (P3)
- [2026-04-20] **Bitmap crop/mask on double-click** — overlay with draggable crop rectangle + corner-radius slider; BitmapNode.crop honored by Pixi mask. (P2 user-requested)
- [2026-04-20] **Timeline labels** — double-click a keyframe dot → name it; pill next to the dot; `gotoAndPlay('name')` resolves. (P4)
- [2026-04-20] **⏮ one-click re-run** — rewind + runtime reset + auto-play. (P4)
- [2026-04-20] **⌘X removes layers** — when nothing's node-selected. (P2)
- [2026-04-20] **Double-click layer to rename** (inbox polish)
- [2026-04-20] **Playhead glyph redesign** — small triangle + thin line, no longer full-header chunky shape.
- [2026-04-20] **Sidebar sized 20/80** — Library 20%, Inspector 80%.
- [2026-04-20] **Under-stage labels removed** — Stage frees the space for canvas.
- [2026-04-20] **Light-mode tween + Publish pill** — uses subtle tinted green (selected-tool look) instead of saturated dark green.
- [2026-04-20] **Published export hardening** — defensive defaults on text, try/catch around draw + tick, startup log, script-fire and stop/play traces.
- [2026-04-20] **Published runtime: enterFrame + z-order** — `self.on('enterFrame', …)` now fires in exports; layer stacking respected via per-layer containers + zIndex.
- [2026-04-20] **Text proxy in scripts** — `.text`, `.fontSize`, `.fontFamily`, `.fontWeight`, `.fill` read/write on `self.exposed.<name>`. Transient override layer, cleared on reset.
- [2026-04-20] **Script timer cleanup** — setInterval / setTimeout via runtime wrappers; cleared on stop + reset.
- [2026-04-20] **Texts referenced by instanceName** — Inspector exposes the Name field on text nodes too.
- [2026-04-20] **Copy/paste in Monaco** — lifted the cascaded `user-select:none` on `#root` for editable surfaces.
- [2026-04-20] **Code editor dark/light** — Monaco theme follows the app theme.
- [2026-04-20] **Typography Phase 2** — variable-font axes (wght/wdth/slnt/opsz + custom) + script-exposed `loadFont(family, url, descriptors?)`. Published runtime mirrors both. (P3 partial)
- [2026-04-20] **Typography Phase 1** — node-level font weight, italic, case, align, line-height, letter-spacing. (P3 partial)
- [2026-04-19] **Bitmap images (P1)** — drag-drop PNG/JPG/WEBP/GIF → BitmapNode with Pixi Sprite render, corner-radius mask, `doc.assets` storage.
- [2026-04-19] **Light/dark theme toggle (P1)** — localStorage + OS preference; Sun/Moon pill in TopBar; CSS vars per theme.
- [2026-04-19] **Export as single HTML (P1)** — Pixi CDN + embedded doc JSON + inlined runtime; `pixi-filters` CDN for effects; Google Fonts preloaded.
- [2026-04-19] **Save/load .nj (P1)** — zip with manifest + movie; browser fallback + Electron IPC.
- [2026-04-18] **Layers draggable in timeline** (inbox → P2).
- [2026-04-18] **Keyframes draggable on timeline** (inbox).
- [2026-04-18] **Alt-drag from center for shapes** (inbox).
- [2026-04-18] **Text written on stage (not overlay)** (inbox).
- [2026-04-18] **⌥-drag to duplicate a node** (P2).
- [2026-04-18] **Scripting runtime + Monaco panel** — MovieClip proxy, DisplayObject proxy, compile/run, listener tracking.
- [2026-04-18] **Tween creation between keyframes** (P3 partial — the easing engine).
- [2026-04-18] **Interactive scale handles** with size badge.
- [2026-04-18] **Working canvas zoom + fit** .
- [2026-04-18] **Clipboard (copy/cut/paste/duplicate/delete)** for nodes.
- [2026-04-18] **Corner radius on rects** via Inspector.
- [2026-04-18] **Stage size editing**.
- [2026-04-18] **Color swatch wired into ToolsRail + Inspector**.
- [2026-04-18] **Pencil / Pen / Text / Eyedropper tools**.

## Dropped

<!-- Items we decided not to do, with a one-line reason. -->

---

## Notes

- Cross-reference where useful: `research.md §X`, `decisions.md § <section>`, `open-questions.md`.
- If it's a big architectural question, consider putting it in `open-questions.md` instead — that's the right home for unresolved design decisions. This file is for "stuff that needs doing" and quick bug reports.
- If it's a decision you've already made, put it in `decisions.md` directly, not here.
- **Shipping discipline:** every shipped item moves to Done in the same turn. Triaged stays honest — only open items live there.
