# Flash for 2026

*Feasibility study and prototype sketch for a browser-native Flash successor.*

Author: notjustform studio
Date: 2026-04-18
Status: Research — pre-scaffold

---

## 1. The idea in one paragraph

Rebuild the thing about Flash that still hasn't been replaced: a single tool where you draw vector graphics, arrange them on a timeline, tween transforms, wire audio and video into the same timing model, and — this is the part nobody shipped properly after 2020 — attach real scripts to individual frames, so that code and animation share one temporal surface. Output is not SWF. Output is a static bundle of JavaScript, HTML, and assets that runs in any modern browser, with no plugin, no emulator, and no runtime licence. The authoring tool itself is an Electron app built on the same stack we already use for p5ai v2 (React 19 + Vite + Monaco + Tailwind), so most of the shell already exists.

## 2. Why this is the right moment

Three things line up.

First, the ergonomic gap is still open. Adobe Animate exists and exports HTML5, but it's a legacy tool retrofitted for Canvas output via [CreateJS](https://createjs.com/tools) — the authoring model is still the Flash IDE, and the output is a large bundle of EaselJS + TweenJS + SoundJS + PreloadJS that hasn't changed materially since 2015. [Wick Editor](https://www.wickeditor.com/) is the closest philosophical successor — browser-native, JS-scripted, Flash-inspired — but it's aimed at education and small projects, its timeline is coarse, and the codebase hasn't moved much since 2022. [Rive](https://rive.app) is beautiful but it replaces timeline with state machines, which is a different abstraction — great for UI micro-interactions, wrong for narrative animation. [Theatre.js](https://www.theatrejs.com/) has the best code-first timeline in the ecosystem but it is not a drawing tool and not an authoring environment — it is a library you add to an existing scene. Nobody has the Flash-complete quadrant: draw + timeline + code-on-frame + audio/video + publish.

Second, the runtime primitives we'd have had to build from scratch in 2012 now ship with the browser. WebAudio for audio timing and mixing. WebCodecs and HTMLMediaElement for video that can actually sync to a timeline. Canvas 2D and WebGL for the display list, with mature libraries on top ([PixiJS](https://pixijs.com), [Konva](https://konvajs.org), [Paper.js](http://paperjs.org)) that give us most of Flash's display list and compositing for free. WebAssembly for embedded scripting sandboxes ([QuickJS via quickjs-emscripten](https://github.com/justjake/quickjs-emscripten)). ES modules and Vite for a publish pipeline that in 2012 would have needed a full SWC-equivalent toolchain.

Third, GSAP went [fully free, including all club plugins](https://css-tricks.com/gsap-is-now-completely-free-even-for-commercial-use/) — except for one material restriction we need to account for. The licence prohibits use inside "tools that allow users to build visual animations without code" that would compete with Webflow's visual animation builder. That is exactly the kind of tool we are considering. We should plan the tweening engine as if GSAP is off-limits and keep the engine pluggable — either build our own on top of CSS easing + rAF, which is three hundred lines and well-understood, or use a library we can actually ship inside a visual-animation-builder (Popmotion, Motion One, or a small custom implementation). This is a real constraint, not a theoretical one — decide up front.

## 3. What Flash actually was, in the terms that matter

To rebuild something correctly, you have to be precise about what it was. Flash shipped five distinct things that together felt like one thing.

**A vector drawing tool.** Pencil, brush, shape tools, the merge-on-overlap stage behaviour, colour mixer, gradient editor. The authoring surface was pixel-accurate at design time but exported as scalable vector shapes. Not remarkable individually — remarkable because it was in the same window as everything else.

**A timeline with layers and keyframes.** Frames were 12 or 24 or 30fps slots. Each layer could hold a tween, a shape, a symbol instance, a script, an audio clip, or a video. Layers stacked to form the visual hierarchy. Keyframes were the only frames that could change state; between keyframes, the tweening engine interpolated transforms and shapes. A frame could be a plain frame (extends the previous keyframe's state), a keyframe (new state), or a blank keyframe (nothing).

**A symbol/library model.** Anything placed on stage could be turned into a symbol. Symbols lived in a library panel and could be reused across the movie with transform overrides. A symbol could itself have a timeline (MovieClip), a static graphic (Graphic), or a four-frame button state (Button). Nested timelines were the mechanism for reuse and for breaking a complex scene into parts. This is the thing that modern tools usually get wrong — they treat animations as flat.

**An [ActionScript](https://en.wikipedia.org/wiki/ActionScript) VM with code on the timeline.** Scripts lived in two places: on a keyframe (a "frame script" that runs when playback reaches that frame) or attached to a MovieClip as a class. Frame scripts ran in the MovieClip's scope, so `this.stop()` or `gotoAndPlay("loop")` worked without any wiring. The pattern was to reserve a dedicated Actions layer on the top of the stack and put code there; Flash would auto-find the nearest keyframe backwards if you put a script on a regular frame. This is the thing the user specifically named — and it's the thing every current tool has either dropped or crippled.

**A publish pipeline.** Compile FLA to SWF, with compression, asset packing, and a runtime loader. The FLA itself had moved by CS5 to a [zipped XML format (XFL)](https://docs.fileformat.com/misc/fla/) — one XML describing the movie, one per library symbol, assets as files. That structure is still a good template for our save format.

The insight worth preserving, in one sentence: *time is a first-class axis that animation, audio, video, and code all share — and the authoring tool lets you point at a moment on that axis and attach anything.*

## 4. Feasibility verdict

Yes, feasible. Not easy, but every subsystem has a clear modern equivalent, the authoring shell is already mostly built as p5ai v2, and the output format is now trivially distributable (static ES modules). A realistic scope for a first shippable version is six to nine months of focused work by one or two engineers; an alpha that demonstrates the core model (draw, place on timeline, tween, frame script, publish) is a four-to-six-week prototype.

The three things that will eat time are: (1) the vector drawing tool's UX — every shortcut, every selection behaviour, every constraint, is a decision that compounds; (2) the scripting model's isolation — frame scripts need a scope, a lifecycle, and hot reload without corrupting the display list; (3) symbol nesting with timeline-local playheads — the recursion is straightforward, the UI for editing a nested timeline in-place is not.

The things that are genuinely easy now: tweening, audio/video sync, rendering, serialisation, and publish. Flash had to invent most of these. We inherit them.

## 5. The landscape — what exists and what's missing

A concise map of the territory, so we know what we're actually differentiating against.

| Project | What it is | What it's missing for our purposes |
|---|---|---|
| [Adobe Animate](https://helpx.adobe.com/animate/using/creating-publishing-html5-canvas-document.html) | Flash's official successor, HTML5 Canvas export via CreateJS | Legacy UX, no modern JS story, Adobe pricing, CreateJS runtime is heavy and stagnant |
| [Wick Editor](https://www.wickeditor.com/) | Browser-native Flash-inspired tool, JS scripting on timeline | Low fidelity vector tools, browser-only, not positioned for professional output |
| [Ruffle](https://ruffle.rs/) | Rust/WASM Flash *emulator* for old SWF content | Not an authoring tool; preservation project, not a successor |
| [Rive](https://rive.app) | State-machine based vector animation runtime, GPU-accelerated | State machines replace timeline; not a timeline tool; closed runtime |
| [Theatre.js](https://www.theatrejs.com/) | Code-first animation editor with visual timeline | Not a drawing tool; augments existing scenes, doesn't author them |
| [Tumult Hype](https://tumult.com/hype/) | Mac HTML5 animation app with keyframe timeline | Closed source, no scripting model on par with frame scripts, Mac-only |
| [Lottie / Bodymovin](https://airbnb.io/lottie/) | JSON-based animation runtime, After Effects export | One-way (AE only), no interactivity, no code |
| [GSAP](https://gsap.com) / [Popmotion](https://popmotion.io) / [Motion One](https://motion.dev) | Tweening libraries | Library, not tool; GSAP licence blocks this use case |
| [PixiJS](https://pixijs.com) / [Konva](https://konvajs.org) | Display list runtimes with scene graphs | Runtime only, no authoring |
| [Paper.js](http://paperjs.org) | Vector graphics scripting with boolean ops | Library, not a drawing tool; 2D only |

The gap is a composite product. Each of the pieces we need exists as a library or a closed tool; none of them compose into "Flash for 2026."

## 6. Subsystem mapping

For each Flash subsystem, the concrete 2026 choice. This is the stack we'd build against.

### 6.1 Vector drawing

Canvas 2D as render target, Paper.js as the geometric model, custom tool layer on top. Paper.js gives us paths, beziers, boolean path operations (union, intersect, subtract, exclude — the Flash merge-on-overlap behaviour is essentially boolean ops), groups, compound paths, and symbols. It runs on Canvas and has an MIT licence. The thing we build on top is the UX: pencil, pen, shape tools, selection, transform handles, snapping, alignment, colour, stroke, fill, the eyedropper, shortcuts. That's the work.

Alternative we should consider: an SVG-based editor (like [SVG.js](https://svgjs.dev) or rolling our own). SVG gives us accessibility and CSS styling for free but is slower at scale and makes custom rendering behaviour harder. Stick with Canvas + Paper.js for the drawing surface, but the *project file* should serialise to SVG-compatible path data so we can round-trip.

### 6.2 Display list / stage runtime

At publish time, the runtime renders the stage. Two options:

- **PixiJS (WebGL).** Fast, hardware-accelerated, gets us sixty frames per second with thousands of display objects. The [benchmark data](https://benchmarks.slaylines.io/) shows PixiJS an order of magnitude ahead of Canvas-2D libraries on object-heavy scenes. Trade-off: WebGL has startup cost, less graceful degradation, and filters/blend modes that don't perfectly match Canvas 2D.
- **Konva (Canvas 2D).** Cleaner API for our use case — node-based scene graph, built-in drag/events, simpler mental model. Slower at scale but we rarely need that scale.

Recommendation: PixiJS as the runtime, because Flash content routinely had hundreds of moving objects and we want headroom for particle effects and complex stages. Konva is the fallback if PixiJS's text rendering or blend mode edge cases bite us. Authoring-tool preview can run on the same PixiJS renderer the published output uses — single code path.

### 6.3 Timeline model

Not a library question — this is our domain model. The timeline is a tree. The root is the movie's main timeline. Each layer is an ordered list of frame-spans. A frame-span has a start frame, a length, a type (empty / keyframe-state / tween / script / audio / video), and type-specific payload.

Keyframes hold absolute state snapshots. Tweens hold start-frame, end-frame, easing, and which properties to interpolate; they reference the keyframes on either end. Scripts hold a text blob and attach to a specific keyframe.

Playhead is a floating-point frame number. At each rAF tick, we advance by `dt * fps`, run all tweens whose range contains the new frame, apply transforms, fire any frame scripts that were crossed, step nested MovieClip timelines recursively, resolve audio/video sync.

This is the heart of the project. It's maybe 2,000 lines of TypeScript.

### 6.4 Tweening

Own it. The tweener is small, and the GSAP licence restriction means we can't lean on the best library. Write a thin `interpolate(a, b, t, easing)` plus a set of easing functions (standard Robert Penner set — all public domain). Flash's tween types map cleanly: classic motion tween is property interpolation; shape tween is path morphing (harder — use [flubber](https://github.com/veltman/flubber) or write our own, similar to Paper.js's `simplify` behaviour). Motion tween with path is interpolation along a Paper.js path.

If we want richer springs later, [Motion One](https://motion.dev) is MIT-licensed, small, and has no visual-builder restriction. Use it for UI interactions in the authoring tool itself, not in the published output, so we don't balloon bundle size.

### 6.5 Scripting

This is the single most important architectural decision. Three models, in increasing order of integration:

- **Plain JS, no sandbox.** Frame scripts are pieces of JavaScript that get compiled into the published bundle. Each script becomes a function with `this` bound to the host MovieClip, a `globals` bag, and imports of the runtime API. Fast, simple, ships the user's code verbatim. Risk: at authoring time, broken scripts can crash the editor.
- **Plain JS, Web Worker sandbox at author time.** Runtime at publish time is plain JS; preview during authoring runs in a Web Worker so script errors don't take down the editor. Sync back to main thread via structured-clone messaging. Realistic overhead.
- **QuickJS (WASM) sandbox.** [quickjs-emscripten](https://github.com/justjake/quickjs-emscripten) gives us a full JS runtime inside WASM, isolated from the host. Good for running untrusted scripts (e.g., if users share projects). Bad because the published output would need the QuickJS runtime too, bloating the bundle.

Recommendation: **Plain JS for published output, Web Worker for authoring-time preview.** This matches Flash's model (scripts *are* ActionScript, not something fancier) and keeps the published output lean. If we later add a "marketplace" where users share projects, we can gate imported scripts behind QuickJS at that point.

API shape for a frame script — what the user types into the script panel:

```js
// on frame 1, layer "Actions"
this.stop();
this.button.on("click", () => {
  this.gotoAndPlay("idle");
});
```

`this` is the MovieClip the frame belongs to. `this.button` is auto-exposed from instance names on the stage. `on`, `stop`, `gotoAndPlay`, `gotoAndStop` come from the runtime. No build step — the editor parses and compiles as you type.

### 6.6 Audio

WebAudio via [Tone.js](https://tonejs.github.io) or hand-rolled. Each audio clip on the timeline becomes a scheduled `AudioBufferSourceNode` aligned to the playhead. Scrub during authoring re-schedules. WebAudio's `AudioContext.currentTime` is the source of truth for audio timing; the visual playhead derives from it during playback to prevent drift.

For the authoring tool we need waveform display on the timeline — [wavesurfer.js](https://wavesurfer-js.org) is MIT and does this out of the box.

### 6.7 Video

Two modes. For short video clips that play on the timeline, decode to frames at import time using WebCodecs (`VideoDecoder`) and treat them as image sequences — keeps seeking instant. For longer video, a pooled `<video>` element positioned via CSS/transform on a DOM layer above the Canvas, with `currentTime` driven by the playhead. WebCodecs is Chromium-first but now shipped in Safari 16.4+ and Firefox 130+; the HTMLMediaElement fallback covers the rest.

### 6.8 File format

Follow the XFL model: a zipped directory containing one `movie.json` describing layers, frames, timeline structure and symbol references, plus one `symbol-<id>.json` per library symbol, plus `assets/` with bitmaps and audio. JSON rather than XML — less ceremony, better tooling. Zip with [fflate](https://github.com/101arrowz/fflate) or JSZip (already in p5ai v2's deps). Human-readable when unzipped, diffable in git, fast to load.

Extension: `.nj` (or whatever we land on). MIME type registered on the studio site.

### 6.9 Publish

Vite-style bundling, but much simpler. The published output is:

```
index.html
stage.js        // runtime + compiled timeline data
assets/         // bitmaps, audio, video
```

`stage.js` is the runtime (PixiJS, our timeline engine, our tween engine, audio/video orchestration — around 150–250 KB gzipped) plus the project's compiled data (symbols, frames, scripts — sized with the project). User scripts are included as ES modules inside the bundle, not loaded at runtime, so there's no eval and no CSP concerns.

Optional export targets: standalone HTML (single file with data URLs), NPM package, WordPress plugin, Webflow embed.

### 6.10 Symbol types — including P5Sketch

Flash had four symbol types: MovieClip, Graphic, Button, and the fourth-class citizen Font. Ours should be five: **MovieClip**, **Graphic**, **Button**, **P5Sketch**, and **Font**. The first three are direct equivalents of Flash's. The fourth is the interesting one.

A **P5Sketch** is a symbol whose interior is a [p5.js](https://p5js.org) sketch. When placed on stage, it renders to its own offscreen canvas each frame; that canvas is then composited into the Pixi display list as a texture with the usual transform, alpha, and blend-mode support. From the timeline's perspective it behaves like any other symbol — it can be keyframed, tweened, given an instance name, scripted from frame scripts, and nested inside MovieClips. From the p5 side, the sketch has its own `setup()` and `draw()` running at the stage's fps.

This gives us something no current tool has: a timeline-authored narrative structure with generative immediate-mode drawing composited in as first-class scene elements. Particles, shaders, procedural patterns, reactive visuals driven by inputs or audio — all the things p5 is actually good at — become composable timeline elements. The creator animates the *arrangement* of generative pieces, rather than choosing between generative and authored.

The scripting API from §7.5 extends slightly for P5Sketch instances:

```js
// on frame 1
this.particles.sketch.setBackground('#000');      // access the p5 instance directly
this.particles.on("enterFrame", () => {
  this.particles.sketch.emit(Math.random() * 10);  // call into the sketch
});
```

And the sketch can read messages from the host:

```js
// inside the P5Sketch's sketch.js
let emissionRate = 1;
export function setup(p) { /* ... */ }
export function draw(p) { /* ... */ }
export function emit(rate) { emissionRate = rate; }
```

**Licence scoping via the symbol boundary.** Because p5.js only lives inside P5Sketch symbols, the LGPL surface area is contained to one clearly-bounded module. Projects that don't use P5Sketch symbols don't ship p5.js in their output; projects that do include a `p5-sketch-runtime.js` chunk loaded on demand. The LGPL obligations (attribution, modifications-published, user-replaceable module) are all easier to honour when the boundary is this clean.

**Strategic consequence.** P5Sketch is the formal bridge to the p5ai project. p5ai becomes "the P5Sketch authoring experience as a standalone tool" — same file format for the sketch layer, shared code-editing and AI-assist infrastructure. Flash2026 projects can import a p5ai sketch directly as a P5Sketch symbol. p5ai can read a Flash2026 project's P5Sketch symbols for editing. Over time, the two tools share engine, editor plumbing, and AI services — with Flash2026 being the "composition and narrative" view and p5ai being the "pure generative code" view.

## 7. Runtime model

The part that makes this Flash and not Theatre.js or Lottie: code on the timeline. Worth writing out concretely.

### 7.1 The MovieClip abstraction

A MovieClip is a symbol with its own timeline, display list, and playhead. The movie's root stage is itself a MovieClip. When a MovieClip is placed on stage, it becomes an instance — identical symbols share data but have independent playheads and per-instance state.

Pseudo-type:

```ts
type MovieClip = {
  symbolId: string;       // which library symbol this is an instance of
  instanceName?: string;  // optional, auto-exposed to parent frame scripts
  playhead: number;       // float, in frames
  isPlaying: boolean;
  children: DisplayObject[];  // rebuilt each frame from the symbol's timeline
  scope: Record<string, unknown>;  // persists across frames, per-instance
}
```

### 7.2 The tick

Each rAF:

1. For every playing MovieClip (including nested), advance `playhead += dt * fps`.
2. For each layer, resolve which frame-span is active at the new playhead.
3. If a new keyframe was crossed, update the display list from that keyframe's state and fire any frame script attached to it.
4. For each active tween, compute `t = (playhead - tween.start) / (tween.end - tween.start)`, apply easing, interpolate, write transforms into the PixiJS display object.
5. For nested MovieClips, recurse.
6. Resolve audio scheduling deltas.
7. Pixi renders.

### 7.3 Frame scripts: scope and lifecycle

A frame script is wrapped by the compiler at publish time:

```js
// user wrote:
//   this.stop();
//   this.button.on("click", () => this.gotoAndPlay("idle"));

// compiler emits:
symbols["MainTimeline"].frameScripts[3] = function(self) {
  const { stop, gotoAndPlay, gotoAndStop } = self;
  const { button } = self.exposed;
  stop();
  button.on("click", () => gotoAndPlay("idle"));
};
```

Key property: frame scripts fire *once* when the playhead crosses the keyframe, not every tick. The MovieClip tracks `lastFiredFrame` and only fires when the crossed frame has a script and wasn't the last one fired.

Event handlers registered inside a frame script are bound to the MovieClip's lifecycle — when the MovieClip is removed from stage, handlers are automatically detached. This is what Flash did, and it's the subtle thing people forget: in Flash you could write `this.btn.on("click", ...)` on frame 1 and not worry about cleanup, because the MovieClip owned the handler graph.

### 7.4 Authoring hot reload

During authoring, we want the editor's preview to update as you edit a frame script. Approach: preview runs in a Web Worker. Each time the script text changes (debounced 200ms), the worker reloads just that MovieClip's compiled frame scripts and resets its playhead to the current authoring-playhead position. Other MovieClips keep running. No full reload, no state loss, scripts that threw errors show an inline marker on the frame in the timeline.

### 7.5 The scripting surface (minimal)

Enough for a useful v1:

| API | Purpose |
|---|---|
| `this.stop()`, `this.play()` | Timeline control |
| `this.gotoAndPlay(frame|label)`, `this.gotoAndStop(...)` | Jump |
| `this.currentFrame`, `this.currentLabel` | Introspection |
| `this.exposed.<instanceName>` | Stage-placed children |
| `this.on(event, fn)` | MovieClip-scoped events (enterFrame, added, removed) |
| `this.button.on("click", fn)` | Display-object events |
| `this.x`, `this.y`, `this.scaleX`, `this.rotation`, ... | Transform |
| `this.visible`, `this.alpha` | Appearance |
| `this.scope.*` | Persistent per-instance state |
| `globals.*` | Movie-wide state bag |
| `audio.play("clipId")`, `audio.stop(...)` | Audio control outside timeline |
| `video.seekAndPlay(...)` | Video control |
| `import` / `fetch` | Standard JS |

That's it. Everything else is the user's own code.

## 8. Authoring tool architecture

The authoring tool is an Electron app that shares the foundation of p5ai v2: React 19, Vite, Monaco editor, Tailwind, Electron 41. What changes is the interior.

### 8.1 Layout

Three primary regions. Stage in the centre — PixiJS canvas showing the current frame, with tool overlays. Timeline at the bottom — layers × frames grid, with symbol library tab and properties tab. Right panel — tool-specific (colour, stroke, easing, script editor). This is the Flash layout, and it's right; people spent twenty years in it.

Tools on the left: selection, free transform, pen, pencil, brush, shape tools, eyedropper, text, bone (later). Top bar: play/stop/loop, frame counter, onion skin, publish button, save.

### 8.2 State management

Document state is the tree from §6.3. Operations mutate the document through a command bus — every action is a command object with `do`/`undo`, enabling real undo stack and eventual collaboration. Zustand or a custom small store; Redux is overkill.

Render loop is independent — the authoring canvas plays at fps just like the runtime does, off `requestAnimationFrame`. When the user scrubs the playhead, we pause the loop and jump. When they edit, changes immediately affect the next frame render.

### 8.3 Script editor

[Monaco](https://microsoft.github.io/monaco-editor/) is already in p5ai v2. Drop it into a panel that appears when a script frame is focused. TypeScript definitions for the scripting API (§7.5) load with the editor so users get autocomplete and type checks. Syntax errors surface inline and mark the frame in red on the timeline.

### 8.4 Reusing p5ai components

From p5ai v2 we can reuse almost directly: the Electron shell (`electron/main.js`), the Vite config, the Tailwind setup, the Monaco wrapper, the Claude service (for AI-assisted scripting), the project save/load plumbing, the export pipeline. The bits we replace are the PreviewPanel (now a PixiJS stage with tools), the CodeEditor (now a frame-script panel), and we add a Timeline, a Symbol Library, and a vector drawing surface.

Starting from p5ai v2 rather than scratch saves roughly two weeks.

## 9. Prototype sketch

### 9.1 Folder structure

Proposed, inside `projects/flash-2026/`:

```
flash-2026/
  README.md
  research.md                 (this doc)
  Brief.md                    (once scaffolded via /newproject)
  planning/
    roadmap.md
    open-questions.md
  dev/
    authoring/                (Electron + React app)
      electron/
      src/
        components/
          Stage/              PixiJS surface + drawing tools
          Timeline/           layers, frames, playhead
          ScriptPanel/        Monaco wrapper with frame-script bindings
          Library/            symbols
          Inspector/          properties
        engine/               ← shared with runtime/
          document/           document tree, commands, undo
          timeline/           playhead, frame-span resolution
          tween/              interpolation
          audio/              WebAudio orchestration
          video/              WebCodecs + media element
          publish/            bundler entry
        services/
          claude.ts           AI assistance (reused from p5ai v2)
          project.ts          save/load (.nj format)
        main.tsx
    runtime/                  (what gets published with user projects)
      stage.ts                runtime entrypoint
      engine/                 ← symlink to authoring/src/engine
      dist/                   built for distribution
    format/                   (.nj file format spec + example files)
    test-projects/            sample .nj files for dev iteration
```

The `engine/` folder is shared between the authoring tool and the runtime — single source of truth for timeline, tween, and display logic. Authoring imports from it with dev-only UI wrappers; runtime imports from it bare.

### 9.2 First four weeks (realistic)

**Week 1 — Skeleton.** Fork p5ai v2 into `flash-2026/dev/authoring`. Rip out the p5.js-specific bits. Replace PreviewPanel with a blank PixiJS stage. Build the document tree type, undo stack, and a trivial "add rectangle" command. Get the rectangle rendering on stage and persisting to a JSON save file.

**Week 2 — Timeline.** Build the timeline UI: layers × frames grid, playhead, playhead scrubbing, add/remove layer, insert keyframe, convert-to-tween. Engine side: frame-span resolution, tween interpolation for x/y/scale/rotation. Play button that advances the playhead and animates the rectangle.

**Week 3 — Drawing and symbols.** Integrate Paper.js as the geometric model. Add pencil, rectangle, ellipse tools. Add the symbol library — convert a stage selection into a symbol, place instances. Support one level of nested MovieClip timelines.

**Week 4 — Frame scripts and publish.** Monaco script panel bound to keyframes. Scripting API from §7.5 implemented, minimum viable subset (`stop`, `play`, `gotoAndPlay`, `this.*`). Publish pipeline that bundles the engine + project data into a static HTML+JS output. Demo: a two-scene interactive project (click button, goto scene 2, play audio) exported and runnable in any browser.

That gets us to a demo-able proof of concept. Everything after — better drawing tools, audio on the timeline, video, better tweens, shape tweens, richer event model, collaboration, asset library, cloud save — is elaboration on this core.

### 9.3 Open questions for pre-week-1

Three decisions that want to be made before code is written, not after.

First: what's the product name. "Flash-2026" is a working title. Something that signals successor-without-cargo-cult. Candidates: Stagework, Reel, Frame, Timeline, Onion, Stitch, Moments. Defer to the user.

Second: who is this for. The user's prompt suggests it's an extension of p5ai's spirit — for designers who want to animate and script. Agency designers making micro-interactions? Educators replacing Flash in classrooms? Indie game devs? The first release should pick one persona and cut features for the others.

Third: is this part of the NJF universe as a standalone project alongside p5ai, or does it eventually absorb p5ai's timeline work? They have enough overlap that the long-term answer is probably "these are the same tool" — one with a frame-by-frame timeline mode, one with a code-first p5 mode. Worth considering from day one so we don't build parallel timelines twice.

## 10. Risks

**GSAP licence.** Using GSAP inside a no-code visual animation builder is explicitly prohibited. Plan tweening without it. (Done: see §6.4.)

**Vector drawing tool UX.** This is a rabbit hole. The Figma/Illustrator/Flash surface took years to perfect. Our v1 must be a drawing tool people tolerate, not one they love — we compete on *everything else*. Accept lower-fidelity drawing tools in v1; invest once the timeline model is proven.

**Symbol nesting UI.** Editing a MovieClip in-place (double-click to drill in, breadcrumb back out) is cognitively demanding to design and build. Reserve a week in v2 for this, don't try to nail it in v1.

**Audio/video sync.** Every timeline tool gets this wrong eventually. WebAudio `currentTime` is the source of truth. Visual playhead derives. Never the reverse. Non-negotiable.

**Bundle size of published output.** If `stage.js` is 500 KB, nobody embeds this in a banner ad or email. Target: ≤150 KB gzipped for the runtime without the project. Measured on PixiJS's tree-shaken core + our engine, this is achievable.

**Scripting surface creep.** Every API we add we owe documentation, types, compatibility, and support. Keep §7.5 minimal. "Can users call `fetch`?" Yes, it's plain JS. "Do we need a built-in HTTP abstraction?" No. Let the browser be the browser.

**Competing with Animate directly.** Adobe will not notice us. But if we position this as "Flash replacement" in the trade press, we'll attract comparison. Better positioning: "animation authoring for the web, with code." Flash is the reference, not the target.

**LGPL scoping.** p5.js is LGPL 2.1+. Using it inside P5Sketch symbols (§6.10) keeps the LGPL surface area contained to one opt-in module — projects that don't use P5Sketch don't ship p5 at all. Obligations (attribution, publish modifications to p5 itself, keep the module user-replaceable) are all satisfiable. Document the boundary clearly in the build config so the containment doesn't drift over time.

## 11. Recommendation

Scaffold the project. Start with week 1 above. The technical risk is low, the scope is known, and the foundation exists as p5ai v2. The authoring and product risks are real but managed by keeping v1 tightly scoped to the core demonstrable model — draw, timeline, tween, frame script, publish — and resisting feature creep.

P5Sketch (§6.10) is the strategic lever that makes this more than just a Flash rebuild. It's the formal convergence point with p5ai, it's a feature no competitor has (Rive, Animate, Theatre.js, Tumult Hype — none), and it turns the awkward "do we absorb p5ai" question into "p5ai *is* the P5Sketch editor, Flash2026 is where P5Sketches live on a timeline." Plan for it from week 1 — even if P5Sketch symbol rendering ships in v1.1, reserve the type in the symbol model and the file format from day one.

The most useful next action is a week-one spike to confirm the PixiJS + engine + p5ai-shell combination works as expected, and a simple P5Sketch-as-texture proof-of-concept to validate the composition model.

---

## Appendix A — Research sources

Flash itself:
- [ActionScript — Wikipedia](https://en.wikipedia.org/wiki/ActionScript)
- [MovieClip API reference (AIR / AS3)](https://airsdk.dev/reference/actionscript/3.0/flash/display/MovieClip.html)
- [Basics of MovieClips](https://airsdk.dev/docs/development/display/working-with-movie-clips/basics-of-movie-clips)
- [Timelines and ActionScript in Animate](https://helpx.adobe.com/animate/using/timelines-actionscript.html)
- [FLA / XFL file format](https://docs.fileformat.com/misc/fla/)
- [Essential ActionScript 3 — ActionScript and the Flash Authoring Tool](https://www.oreilly.com/library/view/essential-actionscript-3-0/0596526946/ch29.html)
- [Frame events / frame actions pattern](https://www.peachpit.com/articles/article.aspx?p=20964&seqNum=4)

Successors and adjacent projects:
- [Adobe Animate HTML5 Canvas documents](https://helpx.adobe.com/animate/using/creating-publishing-html5-canvas-document.html)
- [CreateJS suite](https://createjs.com/tools)
- [Wick Editor](https://www.wickeditor.com/)
- [Wick origins — Zach Rispoli on Medium](https://medium.com/@zachrispoli/wick-bringing-the-spirit-of-flash-to-the-modern-web-aad9ba3ce978)
- [Ruffle](https://ruffle.rs/) / [Ruffle on GitHub](https://github.com/ruffle-rs/ruffle)
- [Rive](https://rive.app) / [Rive State Machines](https://help.rive.app/editor/state-machine)
- [Theatre.js](https://www.theatrejs.com/) / [Theatre on GitHub](https://github.com/theatre-js/theatre)
- [Tumult Hype](https://tumult.com/hype/)

Libraries considered:
- [PixiJS](https://pixijs.com) — WebGL display list
- [Konva](https://konvajs.org) — Canvas 2D scene graph
- [Paper.js](http://paperjs.org) — vector scripting with boolean ops
- [GSAP pricing / licence](https://gsap.com/pricing/) — free with the Webflow-competitor clause
- [GSAP is now 100% free — CSS-Tricks](https://css-tricks.com/gsap-is-now-completely-free-even-for-commercial-use/)
- [Motion One](https://motion.dev) — MIT tweening alternative
- [Monaco Editor](https://microsoft.github.io/monaco-editor/) — code editor (already in p5ai v2)
- [quickjs-emscripten](https://github.com/justjake/quickjs-emscripten) — sandboxed JS via WASM
- [wavesurfer.js](https://wavesurfer-js.org) — audio waveform display
- [fflate](https://github.com/101arrowz/fflate) — zip for the save format
- [p5.js](https://p5js.org) — LGPL 2.1+, foundation for P5Sketch symbols (§6.10)
- [GNU LGPL 2.1 — summary and obligations](https://www.gnu.org/licenses/lgpl-2.1.en.html)

Benchmarks:
- [Canvas engines comparison — slaylines](https://benchmarks.slaylines.io/)
