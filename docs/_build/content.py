"""Flash2026 docs content — one big dict. Lede + body per page.
Body is raw HTML (so we can mix callouts, code, tables) but prose is
kept in Python for easy grep / edit.
"""

PAGES: dict[str, tuple[str, str]] = {}

# ─── Getting Started ────────────────────────────────────────────

PAGES['workspace'] = (
    "Stage, tools, library, inspector, timeline, code editor, console — where they live and how they fit together.",
    """
<p>When you open Flash2026 the window splits into five floating panels over a single workspace surface. Everything is draggable, every panel can be toggled. No floating windows, no modal dialogs — the whole tool is one screen.</p>

<h2>The five panels</h2>
<ol>
  <li><strong>Top bar</strong> — transport (back-to-start, play, frame counter, loop, onion skin, console toggle) on the left, file actions (open, save, theme, publish) on the right. The project name sits beside the traffic-light gap; double-click to rename.</li>
  <li><strong>Tools rail</strong> — vertical strip on the left edge. Drawing + selection tools plus two colour swatches (fill / stroke) for paint defaults.</li>
  <li><strong>Stage</strong> — the canvas itself, with a subtle drop shadow. Zoom pill bottom-right; click to toggle fit-to-window. <kbd>⌘</kbd><kbd>+</kbd> / <kbd>⌘</kbd><kbd>−</kbd> for precise zoom.</li>
  <li><strong>Right column</strong> — Library on top, Inspector below. When a script span is selected, the column swaps to the code editor; opening the console shrinks it to make room.</li>
  <li><strong>Timeline</strong> — bottom. Frame ruler at the top, layer rows in the middle, action pills (Keyframe / Blank / Tween / + Script / + Audio) at the bottom.</li>
</ol>

<h2>Three things worth knowing</h2>
<p><strong>Selection is one unified state.</strong> Whatever you click — a shape on stage, a layer in the timeline, a symbol in the Library — the Inspector on the right updates to show its properties. There's no separate "selection panel."</p>
<p><strong>Symbols have their own stage.</strong> Double-click a MovieClip in the Library (or hit the ↵ icon) and the stage background changes size — you're inside the symbol now. A breadcrumb at the top of the Library lets you climb back.</p>
<p><strong>The Console is script output.</strong> Click the terminal icon in the top bar; a 240px panel slides in below whatever's in the right column. Every <code>console.log()</code> from a frame script lands here in real time.</p>

<div class="tip"><strong>Theme:</strong> toggle light / dark with the sun / moon icon in the top bar. The accent colour (<span style="color: var(--accent)">●</span> <code>#2E9BFA</code>) stays the same; only surfaces and contrast adjust.</div>
"""
)

PAGES['first-animation'] = (
    "Draw, keyframe, tween, play. Six steps to your first moving thing.",
    """
<p>This is the whole core loop. If you've used Flash or Animate before it'll feel immediately familiar. If you haven't, think of the timeline as the paper-by-paper stack of a flipbook — each keyframe is a drawn page.</p>

<h2>Step 1 — draw something</h2>
<p>Press <kbd>R</kbd> to select the Rect tool, then drag a rectangle on stage. Any size. Notice the selection overlay that appears around it — four corner handles plus a width/height pill underneath.</p>

<h2>Step 2 — place the playhead</h2>
<p>In the timeline, click frame 20 on your layer. The playhead jumps there; you'll see the rectangle is still showing (it's inside a one-keyframe span that extends across the timeline by default).</p>

<h2>Step 3 — insert a keyframe</h2>
<p>Press <kbd>F6</kbd>. A second keyframe appears at frame 20, with a duplicate of your rect. The timeline shows two dots connected by a thin line.</p>

<h2>Step 4 — move the rect</h2>
<p>With the playhead still at frame 20, drag the rectangle to a new position. Only this keyframe changes — frame 1 is still where you started.</p>

<h2>Step 5 — tween between them</h2>
<p>Click the new keyframe span in the timeline (so it's selected), then hit the <strong>Tween →</strong> button in the bottom action bar. The mid-span goes mint green; you've told Flash2026 to interpolate between keyframe 1 and keyframe 20.</p>

<h2>Step 6 — play</h2>
<p>Press <kbd>Space</kbd>. The rectangle glides from its start position to its end. Press <kbd>Space</kbd> again to stop.</p>

<div class="note"><strong>What just happened:</strong> you authored two keyframes, the engine interpolated the transform between them using an easing curve (default: <code>easeInOutCubic</code>), and the playhead marched from frame 1 to 60 at the document's fps. That's essentially every animation in Flash2026 — this same loop, richer content.</div>

<h2>Where to go next</h2>
<ul>
  <li>Select the tween span — the Inspector now shows an <em>Ease</em> editor. Switch to <em>Custom</em> and drag the bezier curve. Watch the motion change.</li>
  <li>Add a second layer (<kbd>+</kbd> in the timeline header), draw another shape, repeat. Layers play in parallel.</li>
  <li>On frame 1 of any layer, drop an <em>Actions</em> script with <code>stop();</code> and the timeline pauses there — forever, until something calls <code>play()</code>.</li>
</ul>
"""
)

PAGES['symbols-timeline'] = (
    "How the timeline, layers, keyframes, tweens, symbols, and scripts all fit together.",
    """
<p>Flash2026 has one organizing principle: <strong>a symbol is a timeline</strong>. The main stage is a symbol called <code>MainTimeline</code>. Every MovieClip you create is also a timeline. A Button is a timeline with exactly four frames (Up / Over / Down / Hit). Nothing else.</p>

<h2>Layers</h2>
<p>Each timeline has one or more layers, stacked top-to-bottom in the panel. Top of the stack = in front on stage. Each layer holds its own sequence of spans. Layers can be:</p>
<ul>
  <li><strong>Normal</strong> — the default. Draw stuff, keyframe stuff.</li>
  <li><strong>Actions</strong> — the top layer created automatically for every new symbol. Convention: put your frame scripts here so they're easy to find.</li>
  <li><strong>Mask / Masked</strong> — a mask layer's shapes clip everything on the immediately-adjacent masked layers beneath it.</li>
</ul>

<h2>Spans</h2>
<p>A layer's content is a sequence of <em>spans</em>. Four kinds:</p>
<ul>
  <li><strong>Keyframe</strong> — a frozen pose at a specific frame. The nodes displayed at this frame.</li>
  <li><strong>Tween</strong> — interpolation between two adjacent keyframes. Owns its own easing.</li>
  <li><strong>Script</strong> — a JavaScript block that fires when the playhead crosses its frame.</li>
  <li><strong>Audio</strong> — a sample that plays once when the playhead crosses its frame.</li>
</ul>

<h2>Symbols</h2>
<p>A symbol is a reusable timeline you can drop onto other timelines as an <em>instance</em>. Editing the symbol updates every instance. Three types exist today:</p>
<ul>
  <li><strong>MovieClip</strong> — a normal timeline that plays independently of its parent.</li>
  <li><strong>Button</strong> — exactly four keyframes labeled Up, Over, Down, Hit. Pointer events on the instance jump the playhead.</li>
  <li><strong>P5Sketch</strong> (experimental) — a symbol whose content is a p5.js canvas.</li>
</ul>

<h2>How it all plays</h2>
<p>When you press play, the document's playhead advances at the stage's fps. On each integer-frame crossing the engine:</p>
<ol>
  <li>Fires any script spans at that frame (on any layer of the current symbol).</li>
  <li>Fires <code>enterFrame</code> listeners registered via <code>_this.on('enterFrame', …)</code>.</li>
  <li>Advances each <em>nested</em> MovieClip instance's local playhead by the same delta (so nested clips run in sync with their parent).</li>
  <li>Re-renders: for each layer, resolves what's visible (covering keyframe or interpolated tween), applies any script-written overrides, and hands the result to PixiJS.</li>
</ol>

<div class="tip"><strong>Mental model:</strong> each symbol instance is a tiny sub-movie. The root timeline's frame 5 is <em>not</em> the nested clip's frame 5 — each instance tracks its own playhead.</div>
"""
)

PAGES['publishing'] = (
    "One-click export to a single self-contained HTML file. Fixed-size or responsive.",
    """
<p>Flash2026's whole reason for existing is that it produces <strong>one HTML file you can double-click</strong>. No build step, no server, no framework. Pixi loads from a CDN, your document JSON is inlined, and a ~70 KB runtime plays it.</p>

<h2>Publish</h2>
<p>Top-right corner of the top bar, there's a <strong>Publish</strong> pill. Click it. A file-save dialog appears; choose a destination. Done.</p>
<p>Open the resulting <code>.html</code> in any modern browser and your movie plays. Upload it anywhere that serves static files (Netlify, GitHub Pages, S3, your hard drive) and it plays there too.</p>

<h2>Fixed vs responsive</h2>
<p>In the Inspector's <em>Canvas</em> section (with nothing selected on stage) there's an <strong>Export</strong> toggle.</p>
<ul>
  <li><strong>Fixed</strong> (default) — the output stage is exactly <code>doc.stage.width × doc.stage.height</code>. Centred in the viewport, letterboxed. Predictable.</li>
  <li><strong>Responsive</strong> — canvas fills <code>100vw × 100vh</code>. On resize, anchored elements reposition to their declared edges / centres. Unanchored elements stay at their authored coords (implicit top-left).</li>
</ul>
<p>See <a href="inspector-anchors.html">Anchors</a> for how the per-node anchor system works. Responsive export is strictly additive — existing docs with no anchors set keep behaving the same way.</p>

<h2>What's in the HTML</h2>
<ul>
  <li><code>&lt;link&gt;</code> tags to Google Fonts for any text family you used.</li>
  <li><code>&lt;script&gt;</code> tag loading PixiJS 8 + pixi-filters from jsDelivr.</li>
  <li>Your <code>.nj</code> document serialised as JSON into <code>window.__FLASH2026_DOC__</code>.</li>
  <li>A ~70 KB runtime script that loads the doc and drives playback + events.</li>
</ul>

<h2>Offline / self-hosted</h2>
<p>If you want the CDN dependencies inlined, that's a future publish setting — for now, editing the HTML by hand and pasting the <code>pixi.min.js</code> contents is the quickest path. Nothing's obfuscated; the runtime is plain JS.</p>

<div class="warn"><strong>Assets:</strong> bitmaps and audio you dropped onto the stage are inlined as base64 data URIs. A 2 MB image becomes a 2.7 MB HTML file. For bigger projects, future work will move assets out to a sidecar <code>/assets/</code> folder — for now, keep an eye on file size.</div>
"""
)

# ─── UI Guide ────────────────────────────────────────────────────

PAGES['stage'] = (
    "The canvas. Draw here, select here, drop files here.",
    """
<p>The stage is the main canvas — everything you draw, select, or preview lives inside it. It has the stage background colour (white by default) and sits over the workspace's floating surface with a soft drop shadow so it reads as a discrete surface.</p>

<h2>Interaction modes</h2>
<p>What the stage does when you click depends on the active tool:</p>
<table>
<thead><tr><th>Tool</th><th>Click does</th></tr></thead>
<tbody>
<tr><td>Select</td><td>Hit-test a node and select it. Drag empty space for a box-select marquee.</td></tr>
<tr><td>Transform</td><td>Same as Select, plus mid-edge skew handles on the selection overlay.</td></tr>
<tr><td>Rect / Ellipse</td><td>Drag to create.</td></tr>
<tr><td>Pen</td><td>Click to place points. Double-click to finish.</td></tr>
<tr><td>Pencil</td><td>Free-drag to draw a polyline.</td></tr>
<tr><td>Text</td><td>Click to place a text node; type immediately.</td></tr>
<tr><td>Eyedropper</td><td>Click to sample a fill/stroke colour from a shape.</td></tr>
</tbody>
</table>

<h2>Zoom &amp; fit</h2>
<p>The pill in the bottom-right corner shows the current zoom. Click to toggle <em>fit-to-window</em>. For precise zoom use <kbd>⌘</kbd><kbd>+</kbd> / <kbd>⌘</kbd><kbd>−</kbd>, or <kbd>⌘</kbd><kbd>0</kbd> to reset. Scroll-wheel with <kbd>⌘</kbd> held also zooms.</p>

<h2>Drop targets</h2>
<p>Drag a file onto the stage:</p>
<ul>
  <li>PNG / JPG / WEBP / GIF → bitmap node at drop point.</li>
  <li>SVG → parsed into vector shapes (paths + fills + gradients in <code>&lt;defs&gt;</code>).</li>
  <li>MP4 / WEBM → video node, auto-play, looped, muted.</li>
  <li>MP3 / WAV / OGG → asset added to the Library; use <code>audio.play(assetId)</code> from a script to trigger.</li>
  <li>A symbol dragged from the Library panel → places an instance at the cursor.</li>
</ul>

<h2>During playback</h2>
<p>The selection overlay stays on while a shape is selected. Clicking empty stage clears the selection; clicking an interactive node both selects it and fires any script <code>click</code> listener registered on it.</p>
"""
)

PAGES['tools-overview'] = (
    "The vertical strip on the left edge. Eight tools and two colour swatches.",
    """
<p>Each tool has a single-letter shortcut you can press any time focus isn't in a text field or the code editor.</p>

<table>
<thead><tr><th>Key</th><th>Tool</th><th>Role</th></tr></thead>
<tbody>
<tr><td><kbd>V</kbd></td><td>Select</td><td>Hit-test and drag. Alt-drag duplicates.</td></tr>
<tr><td><kbd>T</kbd></td><td>Free Transform</td><td>Adds mid-edge skew handles on top of Select's behaviour.</td></tr>
<tr><td><kbd>R</kbd></td><td>Rect</td><td>Drag to draw.</td></tr>
<tr><td><kbd>O</kbd></td><td>Ellipse</td><td>Drag to draw. Hold <kbd>⇧</kbd> for a circle.</td></tr>
<tr><td><kbd>P</kbd></td><td>Pen</td><td>Click points, double-click to finish.</td></tr>
<tr><td><kbd>B</kbd></td><td>Pencil</td><td>Free-drag polyline.</td></tr>
<tr><td><kbd>A</kbd></td><td>Text</td><td>Click to place, type to edit.</td></tr>
<tr><td><kbd>I</kbd></td><td>Eyedropper</td><td>Click a shape to sample its fill into the paint defaults.</td></tr>
</tbody>
</table>

<h2>Paint defaults</h2>
<p>The two squares at the bottom of the rail are <strong>fill</strong> (filled square) and <strong>stroke</strong> (outlined square). They set the colour for the <em>next</em> shape you draw, not for the currently-selected shape. To change the colour of a selection, use the Fill / Stroke rows in the Inspector.</p>
<p>Click a swatch to open a colour picker. Drag from the picker to any other swatch (or to the Inspector's colour rows) to copy a colour across.</p>

<div class="tip"><strong>Tool modifiers</strong> (hold during drag):
<ul>
  <li><kbd>⇧</kbd> — rect / ellipse: constrain to square / circle. Pen: 45° snap.</li>
  <li><kbd>⌥</kbd> — rect / ellipse: draw from centre out. Select: duplicate-drag.</li>
  <li><kbd>⇧</kbd><kbd>⌥</kbd> — combines both.</li>
</ul>
</div>
"""
)

PAGES['tool-select'] = (
    "Hit-test, drag, duplicate, box-select, multi-select.",
    """
<p>The workhorse tool. Shortcut: <kbd>V</kbd>. Most other tools fall back to Select when you release their shortcut key — Flash2026 doesn't punish you for staying in drawing mode.</p>

<h2>Clicking</h2>
<ul>
  <li><strong>Click a shape</strong> → selects it, clears previous selection.</li>
  <li><strong>Shift-click a shape</strong> → toggles it in the selection set. Empty shift-clicks don't clear the current selection.</li>
  <li><strong>Click empty stage</strong> → clears selection.</li>
  <li><strong>Drag empty stage</strong> → box-select marquee. Everything whose AABB intersects the box gets selected. Hold <kbd>⇧</kbd> to add to current selection instead of replacing.</li>
</ul>

<h2>Dragging a selection</h2>
<p>Click-and-drag a selected node to move it. Multiple selected? They move together. Hold:</p>
<ul>
  <li><kbd>⇧</kbd> — disables snap temporarily (for pixel-precise placement).</li>
  <li><kbd>⌥</kbd> — duplicates the selection in place, then drags the copies.</li>
</ul>

<h2>Scale handles</h2>
<p>The four corner squares on the selection overlay scale the node from the opposite corner. Drag any corner to resize. Hold <kbd>⇧</kbd> to preserve aspect ratio.</p>

<h2>Selected during playback</h2>
<p>The selection overlay stays on while a shape is selected even during playback — there's no modal "edit vs play" state like in classic Flash. Clicking empty stage while playing clears the selection (the only interaction the editor intercepts; all other clicks fall through to Pixi's event system so your scripts' <code>click</code> listeners still fire).</p>
"""
)

PAGES['tool-transform'] = (
    "Free Transform with mid-edge skew handles.",
    """
<p>Shortcut: <kbd>T</kbd>. Free Transform is Select-plus-skew. Everything Select does it also does; additionally, each side of the selection overlay sprouts a circular mid-edge handle.</p>

<h2>Skewing</h2>
<ul>
  <li>Drag the <strong>top</strong> or <strong>bottom</strong> edge sideways to skew horizontally (<code>skewX</code>).</li>
  <li>Drag the <strong>left</strong> or <strong>right</strong> edge vertically to skew vertically (<code>skewY</code>).</li>
  <li>Drag parallel to the edge only — perpendicular drag is ignored.</li>
  <li>Skews are additive: each drag adjusts on top of the node's existing skew.</li>
</ul>
<p>The anchor edge (the one you're <em>not</em> dragging) stays put visually; the dragged edge shifts with the cursor. Classic Flash behaviour.</p>

<h2>What Free Transform doesn't do yet</h2>
<p>A rotation drag affordance is planned but not shipped — for now use the <em>Rotation</em> row in the Inspector (or hold <kbd>⌘</kbd> while dragging a corner scale handle, once that gesture ships). Everything else — scale, skew, translate — already lives on the overlay.</p>

<div class="tip"><strong>Precision:</strong> every transform has a numeric input in the Inspector. Drag gestures are for feel; the Inspector is for exact values. Skew is stored in <em>radians</em> internally but displayed in degrees.</div>
"""
)

PAGES['tool-shapes'] = (
    "Rectangle and ellipse — two drag-to-create primitives.",
    """
<p>Shortcuts: <kbd>R</kbd> for Rect, <kbd>O</kbd> for Ellipse. Both are drag-to-create tools that use the current <em>fill</em> and <em>stroke</em> defaults from the tools rail.</p>

<h2>Drawing</h2>
<p>Click-drag to size. Modifiers during drag:</p>
<ul>
  <li><kbd>⇧</kbd> — constrains to a <em>square</em> (rect) or <em>circle</em> (ellipse).</li>
  <li><kbd>⌥</kbd> — draws from the centre outward instead of corner-to-corner.</li>
  <li><kbd>⇧</kbd><kbd>⌥</kbd> — centred square / circle.</li>
</ul>
<p>Release to commit. The new shape becomes selected, so you can immediately move, scale, or tweak it in the Inspector.</p>

<h2>Corner radius (rect only)</h2>
<p>Selected rects grow a small diamond handle on the top edge. Drag it inward to add rounded corners; drag to the far edge to reach the maximum (<code>min(w, h) / 2</code>). The same value is also in the Inspector's <em>Appearance</em> section as the <em>Corner radius</em> number.</p>

<h2>Fill &amp; stroke</h2>
<p>Click the fill swatch (solid square) in the tools rail to set the next shape's fill colour. Same for stroke. To change a <em>selected</em> shape's colours, use the Inspector's <em>Fill</em> and <em>Stroke</em> rows — the tools-rail swatches don't affect existing nodes.</p>
<p>Stroke width lives on each shape (Inspector → Stroke). Set to 0 for fill-only. Both fill and stroke can be null (no paint) or gradient (see <a href="inspector-effects.html">Effects &amp; gradients</a>).</p>
"""
)

PAGES['tool-pen'] = (
    "Click-to-place-points polyline tool.",
    """
<p>Shortcut: <kbd>P</kbd>. The Pen builds an open or closed polyline one click at a time.</p>

<h2>Drawing</h2>
<ol>
  <li>Click to place the first anchor.</li>
  <li>Click again for each subsequent point. A preview line follows your cursor.</li>
  <li><strong>Double-click</strong> to finish with an open path.</li>
  <li>Or click the starting anchor to finish with a <strong>closed</strong> path (filled).</li>
</ol>
<p><kbd>Esc</kbd> cancels any in-progress path without committing.</p>

<h2>Open vs closed</h2>
<p>Open paths use <em>stroke only</em> — fill is ignored. Closed paths use both fill and stroke. Flash2026 doesn't yet support curved bezier anchors in the Pen tool; every segment is a straight line. For curves, use the Pencil (free-drag) or import an SVG with <code>&lt;path&gt;</code>s defined.</p>

<div class="note"><strong>Coming later:</strong> bezier control handles, smooth-corner toggles, and editable anchors after commit. For now, anchors are locked once the path is committed — to tweak, delete and redraw, or edit the raw path <code>d</code> string via a future Inspector field.</div>

<h2>When to use Pen vs Pencil</h2>
<ul>
  <li><strong>Pen</strong> — you know the exact points: icons, arrows, precise diagrams.</li>
  <li><strong>Pencil</strong> — you want the shape of the gesture: signatures, sketches, organic outlines.</li>
</ul>
"""
)

PAGES['tool-pencil'] = (
    "Free-drag polyline tool — capture the whole gesture.",
    """
<p>Shortcut: <kbd>B</kbd>. Click, drag, release — Flash2026 samples your cursor path and commits a polyline with one segment per sampled point.</p>

<h2>Drawing</h2>
<p>There are no modifiers or multi-step interactions. Press the mouse, move, release, and the shape is done. Use the current <em>stroke</em> colour and width from the tools rail; pencil paths have no fill.</p>

<h2>Density</h2>
<p>The sample rate depends on your pointer device. Tablet / stylus users get smoother paths than trackpad users at the same draw speed. After commit, all segments are straight lines (no smoothing pass yet) — at reasonable zoom levels they read as a continuous curve.</p>

<h2>Editing after commit</h2>
<p>Just like the Pen, there's no anchor-level editing. To revise a pencil stroke, delete and redraw. To adjust transform (position / scale / rotation), use the selection overlay or Inspector.</p>

<div class="tip"><strong>Hand-drawn feel:</strong> keep zoom at 100 % while drawing so the raw segment count looks natural. Drawing zoomed in and then viewing at 100 % produces blocky paths where each segment shows.</div>
"""
)

PAGES['tool-text'] = (
    "Click-to-place-and-type text nodes.",
    """
<p>Shortcut: <kbd>A</kbd>. Click anywhere on stage to place a text node at that point and immediately enter edit mode — type, the text appears.</p>

<h2>Editing</h2>
<ul>
  <li>Click a different stage location, or hit <kbd>Esc</kbd>, to commit the text and exit edit mode.</li>
  <li>Double-click an existing text node (with Select or Transform active) to re-enter edit mode.</li>
  <li>Empty strings auto-delete on commit.</li>
</ul>

<h2>Styling (via the Inspector)</h2>
<p>With a text node selected, the Inspector shows the <em>Text</em> section:</p>
<ul>
  <li><strong>Content</strong> — multiline text area. Newlines allowed.</li>
  <li><strong>Font</strong> — family and size. The font loads from Google Fonts at publish time if it's available there; otherwise it falls back to the system stack.</li>
  <li><strong>Style</strong> — Regular / Italic. Weight is a separate number input (100-900).</li>
  <li><strong>Case</strong> — none / UPPER / lowercase (via CSS <code>text-transform</code>).</li>
  <li><strong>Align</strong> — left / centre / right.</li>
  <li><strong>Spacing</strong> — line height (multiplier) + letter spacing (px).</li>
</ul>

<h2>Variable fonts</h2>
<p>If the family supports variable axes (Inter, Recursive, Source Sans Variable, …), the Inspector shows an <em>Axes</em> subsection with sliders for <code>wght</code>, <code>wdth</code>, <code>slnt</code>, <code>opsz</code>, and any custom axes. These are keyframable — drop two keyframes at different axis values, tween between them, and the text morphs.</p>

<div class="note"><strong>Scripting:</strong> <code>_this.exposed.myLabel.text = 'hello'</code> updates text content at runtime. <code>fontSize</code>, <code>fontWeight</code>, <code>fill</code> are also writable. Text nodes need an <em>instance name</em> set in the Inspector to be reachable by scripts.</div>
"""
)

PAGES['tool-eyedropper'] = (
    "Sample colours off existing shapes into the paint defaults.",
    """
<p>Shortcut: <kbd>I</kbd>. Click any shape on stage to copy its fill colour into the tools-rail fill swatch (and its stroke colour into the stroke swatch). After sampling the tool switches back to Select automatically — it's a one-shot.</p>

<h2>What it samples</h2>
<ul>
  <li>Solid colours — copied as-is (hex).</li>
  <li>Gradients — the first stop's colour is copied (other stops are discarded; you're picking a single paint).</li>
  <li><code>null</code> (no paint) — swatch is cleared.</li>
</ul>

<h2>Next-shape-only</h2>
<p>The sampled colours become the defaults for the <em>next</em> shape you draw. They don't modify the shape you just clicked — for that, use the Inspector's Fill / Stroke rows (those show a colour picker inline).</p>
"""
)

PAGES['inspector-overview'] = (
    "The right-hand panel. Shows properties of whatever is selected.",
    """
<p>The Inspector occupies the bottom of the right column. What it shows depends on the selection:</p>

<table>
<thead><tr><th>Selected</th><th>Inspector shows</th></tr></thead>
<tbody>
<tr><td>Nothing</td><td>Canvas properties — dimensions, fps, duration, background, export mode, presets.</td></tr>
<tr><td>One shape</td><td>Transform, Fill / Stroke, Corner radius (if rect), Appearance, Effects.</td></tr>
<tr><td>One text node</td><td>Text (content, font, style, case, align, spacing), Transform, Appearance, Effects.</td></tr>
<tr><td>One bitmap</td><td>Source asset, Transform, Corner radius, Crop, Appearance, Effects.</td></tr>
<tr><td>One symbol instance</td><td>Source symbol (with Edit → button), Transform, Appearance.</td></tr>
<tr><td>Multiple nodes</td><td>Align &amp; Distribute panel (8 operations).</td></tr>
<tr><td>A tween span in the timeline</td><td>Ease editor — preset dropdown or custom bezier curve editor.</td></tr>
</tbody>
</table>

<h2>Field conventions</h2>
<ul>
  <li>Number inputs accept arrow-key nudging (hold <kbd>⇧</kbd> for ×10).</li>
  <li>All values are keyframable — set two different values at two keyframes and the engine tweens them.</li>
  <li>Rotation displayed in degrees; internally stored as radians.</li>
  <li>Colours stored as <code>#rrggbb</code> or <code>#rrggbbaa</code>. The picker accepts either.</li>
</ul>

<h2>Typography</h2>
<p>Every label in the right panel uses the same size (12 px). Hierarchy is weight-only: <strong>section titles</strong> are 600 / dark, <strong>sub-labels</strong> are 400 / muted. No caps, no letter-spacing — the whole panel reads as one consistent system.</p>
"""
)

PAGES['inspector-transform'] = (
    "Position, size, rotation, skew, anchor — the transform block every node carries.",
    """
<p>Every shape, text, bitmap, and instance has the same transform surface. Position (x, y) + scale (sx, sy) + rotation + skew + alpha + visibility.</p>

<h2>Position &amp; size</h2>
<p><strong>X</strong> and <strong>Y</strong> are stage-space coordinates — the top-left of the node's bounding box at the document's authored stage size. Changing the stage dimensions moves anchored nodes (see <a href="inspector-anchors.html">Anchors</a>); unanchored nodes stay put.</p>
<p><strong>W</strong> and <strong>H</strong> derive from <code>bounds × scale</code>. Setting a new W / H changes the scale factor — the node's bounds themselves are immutable (they were set at creation time). Flip horizontally / vertically via the small buttons next to Rotation — they negate scaleX / scaleY.</p>

<h2>Rotation</h2>
<p>Degrees in the UI. Pivots around the bounding box centre (not the top-left) so rotation feels natural. Negative values rotate counter-clockwise. For programmatic rotation, write radians directly: <code>_this.exposed.box.rotation = Math.PI / 4</code>.</p>

<h2>Skew</h2>
<p>Horizontal (<strong>sx</strong>) and vertical (<strong>sy</strong>) in degrees. Free Transform's mid-edge handles drive these visually; the Inspector takes numeric input.</p>

<h2>Anchor</h2>
<p>A 3×3 grid — tap a cell to pin the node to an edge or centre. See <a href="inspector-anchors.html">Anchors</a> for the full story.</p>

<h2>Appearance</h2>
<ul>
  <li><strong>Opacity</strong> — displayed as 0-100, stored as 0-1 in <code>alpha</code>.</li>
  <li><strong>Visibility</strong> — eye icon. Invisible nodes skip rendering but still occupy hit-test volume (scripts can toggle visibility but not hit-area).</li>
</ul>
"""
)

PAGES['inspector-anchors'] = (
    "The 3×3 anchor picker that makes elements reposition when the stage resizes.",
    """
<p>Every transform gets an optional anchor: a pair of enums <em>horizontal × vertical</em> that says which edge or centre the node should stay pinned to when the stage resizes. Undefined anchor = implicit top-left (current behaviour — stays at absolute coords).</p>

<h2>The 3×3 grid</h2>
<p>Nine cells: <code>top-left</code>, <code>top-center</code>, <code>top-right</code>, <code>middle-left</code>, <code>middle-center</code>, <code>middle-right</code>, <code>bottom-left</code>, <code>bottom-center</code>, <code>bottom-right</code>. Click the cell you want the node to track.</p>
<p>The × button next to the grid clears the anchor, reverting to free-floating (implicit top-left).</p>

<h2>What it does</h2>
<p>At authoring time, changing the stage dimensions shifts every anchored node's <code>x</code> / <code>y</code> so the anchored edge (or centre) stays at the same distance from the stage edge.</p>
<p>At export time, if you enabled <em>responsive</em> export (Canvas Inspector → Export → Responsive), the runtime applies the same shift on every viewport resize. The canvas fills <code>100vw × 100vh</code>; anchored elements track their edges as the window reshapes.</p>

<h2>Common recipes</h2>
<ul>
  <li><strong>Centred brand logo</strong> — anchor <code>middle-center</code>. Scales with the stage centre.</li>
  <li><strong>Bottom-right "back to top" button</strong> — anchor <code>bottom-right</code>. Stays 24 px from both edges.</li>
  <li><strong>Top banner</strong> — anchor <code>top-center</code>. Slides horizontally with the viewport centre while the top edge holds.</li>
  <li><strong>Full-bleed background</strong> — anchor <code>top-left</code> (implicit) + authored at stage size. Stays anchored to top-left; won't scale with viewport — for a scaling bg, use a symbol instance with its own anchor + size.</li>
</ul>

<div class="tip"><strong>Symbols</strong> can anchor too — the instance's own position anchors to the parent stage. Nested-clip children anchor to the viewport (not to their nested stage) in v1. Per-symbol responsive behaviour is a future feature.</div>
"""
)

PAGES['inspector-effects'] = (
    "Drop shadows, inner shadows, blur, glow, and gradient fills / strokes.",
    """
<p>Two distinct surfaces here: the per-node <em>Effects</em> stack (shadows, blur, glow) and the per-paint <em>Gradient</em> editor (linear / radial). Both live in the Inspector when a shape / text / bitmap is selected.</p>

<h2>Effects stack</h2>
<p>At the bottom of the Inspector, an <strong>Effects</strong> section lists the effects on the current node. Click <strong>+</strong> to add one:</p>
<ul>
  <li><strong>Shadow</strong> — offset X / Y, blur, spread, colour, opacity.</li>
  <li><strong>Inner shadow</strong> — same params, inset.</li>
  <li><strong>Blur</strong> — single blur amount in px.</li>
  <li><strong>Glow</strong> — colour + size.</li>
</ul>
<p>Effects stack in list order. Each one is keyframable and tweens between keyframes.</p>

<h2>Gradients</h2>
<p>Click the fill (or stroke) colour row in the Inspector, then switch the type from <em>Solid</em> to <em>Linear</em> or <em>Radial</em>. A gradient editor appears:</p>
<ul>
  <li>Drag stops along the track to change their offset.</li>
  <li>Double-click a stop to change its colour.</li>
  <li>Click the track between stops to add a new one.</li>
  <li>Right-click a stop to delete.</li>
  <li><strong>Linear</strong>: drag the angle dial. <strong>Radial</strong>: drag the centre + radius handles on stage.</li>
</ul>
<p>Gradients serialise into the document as SVG-style <code>&lt;linearGradient&gt;</code> / <code>&lt;radialGradient&gt;</code> defs; they render via PixiJS's built-in SVG support.</p>

<div class="warn"><strong>Apple Glass / conic</strong> are NOT yet supported. Linear and radial are the full set today.</div>
"""
)

PAGES['inspector-text'] = (
    "Text node properties: content, font, style, spacing, variable axes.",
    """
<p>Select a text node and the Inspector swaps in the full text-styling surface. Everything here is keyframable, so you can animate colour, weight, letter-spacing, or variable-font axes between keyframes.</p>

<h2>Content</h2>
<p>Multiline textarea. Newlines produce line breaks. For scripted content updates, use <code>_this.exposed.label.text = '...'</code> — writes go through an override layer and don't mutate the document.</p>

<h2>Font</h2>
<ul>
  <li><strong>Family</strong> — any Google Fonts family name. The Export step auto-inserts a preload link for every family used.</li>
  <li><strong>Size</strong> — in px.</li>
  <li><strong>Weight</strong> — 100-900. Variable fonts smoothly interpolate; static fonts snap to the nearest available weight.</li>
</ul>

<h2>Style, Case, Align</h2>
<p>Three segmented toggles. <em>Style</em>: Regular / Italic. <em>Case</em>: Aa / AA / aa. <em>Align</em>: left / centre / right.</p>

<h2>Spacing</h2>
<p>Line height (multiplier — <code>1.2</code> means 120 % of font size) and letter spacing (px, can be negative).</p>

<h2>Variable axes</h2>
<p>If the loaded font exposes variable axes, a panel appears with a slider per axis. Standard: <code>wght</code>, <code>wdth</code>, <code>slnt</code>, <code>opsz</code>. Custom axes are discovered automatically. Each axis is independently keyframable.</p>

<div class="tip"><strong>Loading a custom font:</strong> <code>loadFont('My Font', 'url/to/file.woff2', { weight: '100 900' })</code> from a frame script. Then set the family name in the Inspector and you're done.</div>
"""
)

PAGES['library'] = (
    "The symbol + asset panel in the top-right.",
    """
<p>The Library panel lives at the top of the right column and lists every symbol and asset in the document. A new document starts with one symbol — <code>MainTimeline</code> — and no assets.</p>

<h2>Symbols</h2>
<p>Each symbol row has an icon (kind-specific) + name + two action buttons:</p>
<ul>
  <li><strong>Enter (↵)</strong> — opens the symbol for editing. The stage swaps to the symbol's canvas; a breadcrumb appears so you can get back.</li>
  <li><strong>Place (layers icon)</strong> — drops an instance of the symbol on the current layer / frame of the current stage.</li>
</ul>
<p>Drag a symbol row onto the stage as an alternative to the Place button. Double-click a symbol's name to rename.</p>

<p>Two <strong>+</strong> buttons in the Library header:</p>
<ul>
  <li>MousePointer icon — creates a new <strong>Button</strong> symbol (four labeled frames: Up / Over / Down / Hit).</li>
  <li>Plus icon — creates a new <strong>MovieClip</strong> symbol.</li>
</ul>

<h2>Assets</h2>
<p>Grouped by kind: Bitmaps, Audio, Video, Fonts. Each row shows a thumbnail / icon + filename. Drag an asset onto the stage to place it (bitmaps &amp; videos become nodes; audio goes into the asset library only — trigger via <code>audio.play(assetId)</code>).</p>

<h2>Asset imports</h2>
<ul>
  <li>Drop files on the stage. The Library updates immediately.</li>
  <li>Images (PNG / JPG / WEBP / GIF) → bitmap asset.</li>
  <li>SVG → imported as vector shapes (not an asset).</li>
  <li>Videos (MP4 / WEBM) → video asset.</li>
  <li>Audio (MP3 / WAV / OGG) → audio asset.</li>
  <li>Fonts (WOFF / WOFF2 / TTF) — not yet drag-imported; use <code>loadFont()</code> from a script.</li>
</ul>
"""
)

PAGES['timeline'] = (
    "The timeline panel. Layers, keyframes, tweens, scripts, audio.",
    """
<p>The timeline occupies the bottom strip. The header is the frame ruler; the body is the layer rows; the action bar at the very bottom has insert controls.</p>

<h2>Layer rows</h2>
<p>Each row represents one layer of the current symbol. Icons per row (left to right):</p>
<ul>
  <li>Eye — visibility (doesn't affect export, only authoring).</li>
  <li>Lock — prevents selection / drag; shapes can't be modified while locked.</li>
  <li>Mask toggle — hollow circle for masked, filled for mask.</li>
  <li>Name — double-click to rename.</li>
</ul>
<p>Drag a layer row vertically to reorder. Top row renders on top. The currently-selected layer has a mint accent left bar.</p>

<h2>Spans on a row</h2>
<p>Each frame cell holds at most one span:</p>
<ul>
  <li><strong>●</strong> — filled dot: keyframe with nodes.</li>
  <li><strong>○</strong> — hollow dot: blank keyframe.</li>
  <li><strong>←→</strong> — tween span: mint-tinted bar between two keyframes.</li>
  <li><strong>&lt;/&gt;</strong> — script span. Double-click to open the code editor.</li>
  <li><strong>♪</strong> — audio span.</li>
</ul>

<h2>Action bar</h2>
<p>Buttons at the bottom, left-to-right:</p>
<ol>
  <li>+ / trash — add a new layer / delete the current one.</li>
  <li>Keyframe — insert a keyframe at the current frame (copies nodes from the previous keyframe).</li>
  <li>Blank — insert a blank keyframe (no nodes).</li>
  <li>Tween → — toggle a tween between the current and next keyframe.</li>
  <li>+ Script — drop a script span on the current layer + frame.</li>
  <li>+ Audio — drop an audio span.</li>
</ol>

<h2>Keyboard</h2>
<ul>
  <li><kbd>F5</kbd> — extend the current keyframe by one frame.</li>
  <li><kbd>F6</kbd> — insert a keyframe (clone).</li>
  <li><kbd>F7</kbd> — insert a blank keyframe.</li>
  <li><kbd>F8</kbd> — convert selection to a new symbol.</li>
  <li><kbd>F9</kbd> — toggle a script span on the current frame.</li>
  <li><kbd>Space</kbd> — play / stop.</li>
</ul>
"""
)

PAGES['grid-snap-onion'] = (
    "Grid, snapping, and onion skinning.",
    """
<p>Three authoring aids that make drawing precise, tidy, and context-aware. All toggleable; none affect the exported result.</p>

<h2>Grid</h2>
<p>Toggle with <kbd>⌘</kbd><kbd>'</kbd> or the grid icon in the top bar. A subtle dot pattern overlays the stage at the current grid size (default 10 px). Set a custom size in the Canvas Inspector (once nothing is selected). The grid is authoring-only; it never exports.</p>

<h2>Snap</h2>
<p>Toggle with <kbd>⌘</kbd><kbd>;</kbd>. When on, dragging a node during move snaps to:</p>
<ul>
  <li>Grid points (if the grid is visible).</li>
  <li>Other nodes' edges and centres.</li>
  <li>Stage centre and edges.</li>
</ul>
<p>Snap points show as mint guide lines while you drag. Hold <kbd>⇧</kbd> during a drag to disable snap temporarily for pixel-precise placement.</p>

<h2>Onion skinning</h2>
<p>Toggle with the Layers icon in the top bar. Renders a few frames before and after the live playhead as translucent ghosts:</p>
<ul>
  <li>Before-frames tint <strong>blue</strong>.</li>
  <li>After-frames tint <strong>red</strong>.</li>
  <li>Opacity falls off linearly with frame distance.</li>
</ul>
<p>Range (how many frames each way) persists in localStorage — set it once and onion-skin uses it every project. Onion skinning auto-hides during playback; it's only useful when scrubbing.</p>

<div class="note"><strong>Shapes only.</strong> Onion currently ghosts shape nodes only. Text, bitmap, video, and instance ghosts are a future pass.</div>
"""
)

# ─── Scripting ──────────────────────────────────────────────────

PAGES['scripting-overview'] = (
    "Frame scripts, events, the runtime proxies. The whole mental model in one page.",
    """
<p>Flash2026's scripting model is deliberately Flash-like. You attach JavaScript blocks to specific frames on specific layers; when the playhead crosses that frame, the code runs. You name the nodes you want to affect; scripts reach them by name via <code>_this.exposed.&lt;name&gt;</code>. Events are fired through <code>.on('event', fn)</code>.</p>

<h2>Where scripts live</h2>
<p>Scripts live on the timeline, not in a separate file tree. Each script belongs to a layer + frame on a specific symbol. To add one:</p>
<ol>
  <li>Click a frame on the <em>Actions</em> layer (or any layer).</li>
  <li>Press <kbd>F9</kbd> (or the <em>+ Script</em> button).</li>
  <li>The code editor slides in from the right. Type JavaScript.</li>
</ol>
<p>Scripts fire once per playhead crossing of their frame. If the playhead loops back, they fire again.</p>

<h2>What the runtime gives you</h2>
<p>Every script runs with these names already bound:</p>
<ul>
  <li><code>_this</code> — the current MovieClip (see <a href="this-and-root.html">_this &amp; _root</a>).</li>
  <li><code>_root</code> — the main timeline, always.</li>
  <li><code>globals</code> — a shared bag for this symbol's scripts.</li>
  <li><code>stop</code>, <code>play</code>, <code>gotoAndPlay</code>, <code>gotoAndStop</code> — shorthand for the <code>_this.*</code> versions.</li>
  <li><code>audio</code>, <code>video</code> — asset playback helpers.</li>
  <li><code>setInterval</code>, <code>setTimeout</code>, <code>clearInterval</code>, <code>clearTimeout</code> — runtime-tracked timer wrappers (cleared on stop).</li>
  <li><code>loadFont(family, url)</code> — register a web font at runtime.</li>
</ul>

<h2>Two core idioms</h2>
<pre><code>// 1. Loop with the timeline — keep the playhead at a frame.
stop();

// 2. React to an event.
_this.exposed.button.on('click', function () {
  _root.gotoAndPlay('next');
});</code></pre>

<h2>Where to go next</h2>
<ul>
  <li>Fluent in JS already? Skip to <a href="this-and-root.html"><code>_this</code> &amp; <code>_root</code></a>.</li>
  <li>Newer to JS? Walk through <a href="js-variables.html">variables</a>, <a href="js-loops.html">loops</a>, <a href="js-functions.html">functions</a> in that order.</li>
  <li>Looking for a specific function? Jump to the <a href="api-movieclip-timeline.html">API reference</a>.</li>
</ul>
"""
)

PAGES['js-variables'] = (
    "A short primer on JavaScript variables and value types — just enough to write confident frame scripts.",
    """
<p>If you've written any JavaScript you can skip this. If not: ten minutes here saves hours of confusion later.</p>

<h2>Declaring variables</h2>
<p>Three keywords: <code>var</code>, <code>let</code>, <code>const</code>. In frame scripts, <code>var</code> works reliably; <code>let</code> and <code>const</code> also work. For consistency with our examples, we use <code>var</code>.</p>
<pre><code>var speed = 5;          // number
var name  = 'hero';     // string
var ready = true;       // boolean
var parts = [1, 2, 3];  // array
var data  = { x: 10, y: 20 };  // object
var nothing = null;     // null
// undefined is the "not assigned" value</code></pre>

<h2>Types you'll use most</h2>
<ul>
  <li><strong>Number</strong> — integers and floats. <code>3.14</code>, <code>-10</code>, <code>Math.PI</code>.</li>
  <li><strong>String</strong> — text in single or double quotes. <code>'hello'</code>, <code>"world"</code>.</li>
  <li><strong>Boolean</strong> — <code>true</code> or <code>false</code>.</li>
  <li><strong>Array</strong> — ordered list. Access with <code>arr[0]</code>.</li>
  <li><strong>Object</strong> — key-value bag. Access with <code>obj.key</code> or <code>obj['key']</code>.</li>
</ul>

<h2>Math operators</h2>
<pre><code>var a = 10 + 5;    // 15
var b = 10 / 3;    // 3.333…
var c = 10 % 3;    // 1 (remainder)
var d = 2 ** 8;    // 256 (exponent)
var e = Math.floor(b);  // 3
var f = Math.max(10, 20);  // 20
var g = Math.random();  // 0.0..1.0</code></pre>

<h2>Comparison</h2>
<p>Use triple-equals (<code>===</code> and <code>!==</code>) — avoids type-coercion surprises.</p>
<pre><code>5 === 5       // true
5 === '5'     // false (number vs string)
5 !== 6       // true
5 &gt; 3         // true</code></pre>

<h2>String concatenation</h2>
<pre><code>var greeting = 'Hello, ' + name + '!';
// or template literals:
var greeting2 = `Hello, ${name}!`;</code></pre>

<div class="tip"><strong>Console.log</strong> anything to see its value. Output shows in the in-app Console panel — open it with the terminal icon in the top bar.</div>
"""
)

PAGES['js-loops'] = (
    "For loops, while loops, forEach, if / else — the control flow you'll need every day.",
    """

<h2>The classic for loop</h2>
<p>The workhorse. Runs a counter from a start value to an end value.</p>
<pre><code>for (var i = 0; i &lt; 10; i++) {
  console.log(i);   // 0, 1, 2, … 9
}</code></pre>

<h2>Nested loops</h2>
<p>For 2D grids:</p>
<pre><code>for (var r = 0; r &lt; 10; r++) {
  for (var c = 0; c &lt; 10; c++) {
    // 100 iterations total
    _this.createRect({ x: c * 20, y: r * 20, width: 18, height: 18 });
  }
}</code></pre>

<h2>forEach on arrays</h2>
<pre><code>var items = ['home', 'about', 'work'];
items.forEach(function (item, i) {
  console.log(i, item);
});</code></pre>

<h2>If / else</h2>
<pre><code>if (x &gt; 100) {
  console.log('big');
} else if (x &gt; 50) {
  console.log('medium');
} else {
  console.log('small');
}</code></pre>

<h2>Boolean operators</h2>
<ul>
  <li><code>&amp;&amp;</code> — AND. Both must be true.</li>
  <li><code>||</code> — OR. Either one is enough.</li>
  <li><code>!</code> — NOT. Flips true/false.</li>
</ul>
<pre><code>if (x &gt; 0 &amp;&amp; x &lt; 100) { /* in range */ }
if (!ready) { /* not ready yet */ }
var label = name || 'Untitled';  // default when null/undefined/empty</code></pre>

<h2>The ternary shortcut</h2>
<pre><code>var status = (score &gt;= 50) ? 'pass' : 'fail';</code></pre>

<div class="warn"><strong>Infinite loops lock the browser.</strong> <code>while (true) { … }</code> without a break will freeze the tab. In frame scripts, use <code>setInterval</code> or <code>enterFrame</code> for repeating work — they give control back to the engine.</div>
"""
)

PAGES['js-functions'] = (
    "Functions, arguments, closures — the mechanics of storing and reusing behaviour.",
    """

<h2>Declaring a function</h2>
<pre><code>function greet(name) {
  return 'Hello, ' + name + '!';
}

console.log(greet('world'));  // 'Hello, world!'</code></pre>

<h2>Function expressions</h2>
<p>Same thing, assigned to a variable. Useful when you're passing a function as an argument (to an event listener, setInterval, etc.).</p>
<pre><code>var greet = function (name) {
  return 'Hello, ' + name + '!';
};</code></pre>

<h2>Arrow functions</h2>
<p>Modern compact syntax. One difference worth knowing: arrow functions don't rebind <code>this</code>, which in frame scripts is usually what you want anyway.</p>
<pre><code>var square = function (x) { return x * x; };
var square2 = (x) =&gt; x * x;       // equivalent
var add     = (a, b) =&gt; a + b;</code></pre>

<h2>Closures — the superpower</h2>
<p>A function "remembers" variables from where it was created. This is what lets each click handler know its own item id in a loop:</p>
<pre><code>for (var i = 0; i &lt; 5; i++) {
  // IIFE captures i by value → each handler has its own copy.
  (function (index) {
    setTimeout(function () { console.log(index); }, 100);
  })(i);
}
// Logs: 0, 1, 2, 3, 4</code></pre>
<p>Without the IIFE, all five handlers would log <code>5</code> — JavaScript's <code>var</code> is function-scoped, not block-scoped.</p>

<h2>Default arguments</h2>
<pre><code>function spawn(x, y, size) {
  if (size === undefined) size = 20;
  _this.createRect({ x: x, y: y, width: size, height: size });
}

spawn(100, 100);      // uses default size = 20
spawn(200, 200, 40);  // explicit size</code></pre>

<div class="tip"><strong>On this and _this:</strong> always use <code>_this</code> (the Flash-style global) inside frame scripts — plain <code>this</code> is either <code>undefined</code> or the global object, never what you want.</div>
"""
)

PAGES['frame-scripts'] = (
    "Writing, editing, and organising code in the script editor.",
    """
<p>Every script span on the timeline corresponds to a block of JavaScript that fires when the playhead crosses it. You author them in the code editor panel on the right.</p>

<h2>Opening the editor</h2>
<ul>
  <li>Select a frame, press <kbd>F9</kbd>.</li>
  <li>Or click <strong>+ Script</strong> in the timeline's action bar.</li>
  <li>Or double-click an existing script span (&lt;/&gt; icon).</li>
</ul>
<p>The editor replaces the Library/Inspector panel in the right column. Close it with the × or <kbd>Esc</kbd> — the Library/Inspector comes back.</p>

<h2>What the editor gives you</h2>
<ul>
  <li><strong>Autocomplete</strong> for every Flash2026 API via ambient TypeScript types.</li>
  <li><strong>Syntax highlighting</strong> for JavaScript.</li>
  <li><strong>Snippet generator</strong> — the <strong>+</strong> button in the header inserts ready-to-edit templates (grid cloner, radial, particle emitter, wiggle, rotate, …).</li>
  <li><strong>Console</strong> — toggle with the terminal icon; captures <code>console.log</code> / <code>warn</code> / <code>error</code>.</li>
</ul>

<h2>When scripts fire</h2>
<p>A script runs when the playhead <em>crosses</em> its frame. "Cross" means the integer frame changes from something else to the script's frame. If the playhead loops back (through <code>gotoAndPlay</code> or a timeline loop), the script fires again.</p>
<p>Side-effects accumulate unless you clean them up. Event listeners registered via <code>_this.on('enterFrame', …)</code> persist across playback until <code>stop()</code> + reset (⏮) tears them down.</p>

<h2>Patterns</h2>
<pre><code>// Fire once per loop
stop();
_this.scope.counter = (_this.scope.counter || 0) + 1;
console.log('loop', _this.scope.counter);

// Fire every frame
_this.on('enterFrame', function () {
  _this.exposed.ball.x += 2;
});

// Fire on click
_this.exposed.button.on('click', function () {
  _root.gotoAndPlay('next');
});</code></pre>

<div class="note"><strong>Scope bag:</strong> <code>_this.scope</code> is a plain object that persists across scripts on the same MovieClip. Use it for state you need to carry between frames (counters, arrays of clones, cached references). Unlike <code>globals</code> which is per-symbol shared, <code>_this.scope</code> is per-instance.</div>
"""
)

PAGES['this-and-root'] = (
    "The Flash-style script globals. Which is which and when to use either.",
    """
<p>Every frame script runs with two MovieClip proxies in scope: <code>_this</code> (the current clip) and <code>_root</code> (the main timeline). They differ in nested contexts.</p>

<h2>On the root</h2>
<p>Scripts on <code>MainTimeline</code> are the simplest case: <code>_this === _root</code>. Both refer to the main timeline.</p>
<pre><code>// Actions frame 1 of MainTimeline
stop();
_this.scope.setNav = function (id) { /* ... */ };
// Same as:
_root.scope.setNav = function (id) { /* ... */ };</code></pre>

<h2>Inside a nested MovieClip</h2>
<p>Scripts on a nested clip's own timeline get <code>_this</code> bound to that instance. <code>_root</code> still points to the main timeline — so nested clips can reach the root.</p>
<pre><code>// Inside a nested "nav" MovieClip's frame-1 script
_this.on('enterFrame', function () {
  // _this = the nav clip. Local state, local timeline.
  _this.exposed.cursor.x += 2;
});

_this.exposed.button.on('click', function () {
  // _root = main timeline. Cross-timeline call.
  _root.scope.setNav('home');
});</code></pre>

<h2>Summary table</h2>
<table>
<thead><tr><th>Script location</th><th><code>_this</code></th><th><code>_root</code></th></tr></thead>
<tbody>
<tr><td>MainTimeline frame</td><td>MainTimeline</td><td>MainTimeline (same object)</td></tr>
<tr><td>Nested clip frame</td><td>that instance</td><td>MainTimeline</td></tr>
<tr><td>Nested-nested clip frame</td><td>that instance</td><td>MainTimeline</td></tr>
</tbody>
</table>

<h2>Aliases</h2>
<p>Bare <code>self</code> and <code>root</code> are silent aliases — older scripts using AS3-era names keep working. Prefer <code>_this</code> / <code>_root</code> in new code; Flash muscle memory is what this naming is for.</p>

<h2>Top-level shortcuts</h2>
<p>Four methods are injected as plain names so Flash-style scripts read naturally:</p>
<pre><code>stop();                // same as _this.stop()
play();                // same as _this.play()
gotoAndPlay(10);       // same as _this.gotoAndPlay(10)
gotoAndStop('intro');  // same as _this.gotoAndStop('intro')</code></pre>
"""
)

PAGES['events'] = (
    "Pointer events on nodes, lifecycle events on clips.",
    """
<p>Events come in two flavours: <strong>pointer events</strong> on display objects (clicks on a shape), and <strong>lifecycle events</strong> on MovieClips (every-frame / added-to-stage / removed).</p>

<h2>Pointer events on nodes</h2>
<p>Any named node: shape, text, bitmap, instance. Use the <code>.on(event, fn)</code> method:</p>
<pre><code>_this.exposed.button.on('click',       function () { /* ... */ });
_this.exposed.button.on('pointerdown', function () { /* ... */ });
_this.exposed.button.on('pointerup',   function () { /* ... */ });
_this.exposed.button.on('pointerover', function () { /* ... */ });
_this.exposed.button.on('pointerout',  function () { /* ... */ });</code></pre>
<p><code>click</code> is a press-then-release within the same target. <code>pointerdown</code> / <code>pointerup</code> fire on the individual half-events. <code>pointerover</code> / <code>pointerout</code> are enter/leave.</p>

<h2>Removing listeners</h2>
<p><code>.off(event, fn)</code> removes a specific listener. If you don't keep a reference to the function you registered, you can't remove it individually — but a timeline reset (⏮) clears all listeners, so it's rarely needed.</p>

<h2>MovieClip lifecycle events</h2>
<pre><code>_this.on('enterFrame', function () {
  // Fires once per integer-frame advance.
});

_this.on('added', function () {
  // Fires the first time the instance renders.
});

_this.on('removed', function () {
  // Fires when the instance is no longer on stage.
});</code></pre>

<h2>Order of firing</h2>
<p>Within a single integer-frame advance, the engine fires in this order:</p>
<ol>
  <li><code>enterFrame</code> listeners on every instance (parents before children).</li>
  <li>Script spans at the new frame (on each layer).</li>
  <li>Nested-instance playheads advance; their scripts fire inside that step.</li>
  <li>Render.</li>
</ol>

<div class="tip"><strong>Button symbols auto-wire</strong> pointerover / pointerout / pointerdown / pointerup to their four labeled frames (Up / Over / Down / Hit). You don't write those listeners yourself — just drop content on the four frames.</div>
"""
)

PAGES['animation-loops'] = (
    "enterFrame vs setInterval. When each one fits.",
    """
<p>Two ways to run something repeatedly: <code>enterFrame</code> (fires at the movie's fps) and <code>setInterval</code> (fires at your chosen interval, usually close to display rate).</p>

<h2>enterFrame</h2>
<p>Fires once per integer-frame advance of the hosting MovieClip. For a 24 fps movie that's 24 calls/sec.</p>
<pre><code>_this.on('enterFrame', function () {
  _this.exposed.wheel.rotation += 0.1;  // 0.1 rad/frame → ~150°/sec at 24 fps
});</code></pre>
<p>Good for: timeline-coupled motion, per-beat logic, counters that advance with the timeline.</p>

<h2>setInterval</h2>
<p>Fires every <em>N</em> ms regardless of fps.</p>
<pre><code>var id = setInterval(function () {
  _this.exposed.ball.x += 2;  // ~60 fps at 16 ms
}, 16);</code></pre>
<p>Good for: smooth physics / simulation independent of the movie's fps, timers like countdowns.</p>

<h2>Which to pick</h2>
<table>
<thead><tr><th>You need</th><th>Use</th></tr></thead>
<tbody>
<tr><td>Something that happens <em>per frame of the movie</em></td><td><code>enterFrame</code></td></tr>
<tr><td>Silky-smooth 60fps motion even though the movie is 24fps</td><td><code>setInterval(fn, 16)</code></td></tr>
<tr><td>A "once per second" heartbeat</td><td><code>setInterval(fn, 1000)</code></td></tr>
<tr><td>A one-shot delayed action</td><td><code>setTimeout</code></td></tr>
</tbody>
</table>

<h2>Cleanup</h2>
<p>Both are cleaned up automatically when the timeline hits <code>stop()</code> or the user presses ⏮. If you need to stop earlier, keep the id and call <code>clearInterval(id)</code>.</p>

<div class="note"><strong>Don't use <code>window.setInterval</code></strong> — use the bare <code>setInterval</code> injected into the script scope. It's a wrapper that tracks your timers so they actually halt on stop.</div>
"""
)

PAGES['patterns'] = (
    "Recipes for the things people want to do: spawn, follow, respond, randomise.",
    """

<h2>Spawn a grid</h2>
<pre><code>for (var r = 0; r &lt; 20; r++) {
  for (var c = 0; c &lt; 20; c++) {
    _this.createRect({
      x: c * 20, y: r * 20, width: 18, height: 18,
      fill: '#2E9BFA', cornerRadius: 2,
    });
  }
}
_this.cacheAsBitmap(true);  // freeze — see Performance
stop();</code></pre>

<h2>Spawn in a circle</h2>
<pre><code>var count = 30;
var cx = 360, cy = 225, r = 120;
for (var i = 0; i &lt; count; i++) {
  var a = (i / count) * Math.PI * 2;
  _this.createRect({
    x: cx + Math.cos(a) * r,
    y: cy + Math.sin(a) * r,
    width: 12, height: 12,
    fill: '#2E9BFA',
    rotation: a,
  });
}
stop();</code></pre>

<h2>Follow a moving target</h2>
<pre><code>_this.on('enterFrame', function () {
  _this.exposed.shadow.x = _this.exposed.ball.x + 4;
  _this.exposed.shadow.y = _this.exposed.ball.y + 4;
});</code></pre>

<h2>Fire-and-forget particle</h2>
<pre><code>_this.exposed.button.on('click', function () {
  var p = _this.createRect({ x: 100, y: 100, width: 8, height: 8, fill: '#2E9BFA' });
  if (!p) return;
  var vy = -4;
  var id = setInterval(function () {
    p.y += vy;
    vy += 0.2;  // gravity
    p.alpha -= 0.02;
    if (p.alpha &lt;= 0) { clearInterval(id); p.remove(); }
  }, 16);
});</code></pre>

<h2>Text that types itself out</h2>
<pre><code>var full = 'Hello, world.';
var i = 0;
var id = setInterval(function () {
  _this.exposed.label.text = full.slice(0, ++i);
  if (i &gt;= full.length) clearInterval(id);
}, 60);</code></pre>

<h2>Menu from data</h2>
<pre><code>var items = [
  { id: 'home',   label: 'Home' },
  { id: 'about',  label: 'About' },
  { id: 'contact',label: 'Contact' },
];

items.forEach(function (item, i) {
  var bg = _this.createRect({
    x: 0, y: i * 40, width: 160, height: 32,
    fill: '#2E9BFA', cornerRadius: 4,
  });
  _this.createText({ x: 12, y: i * 40 + 8, text: item.label, fontSize: 14 });
  (function (id) {
    bg.on('click', function () { _root.scope.setNav &amp;&amp; _root.scope.setNav(id); });
  })(item.id);
});</code></pre>
"""
)

PAGES['performance'] = (
    "Where frame scripts get slow, and how to make them fast again.",
    """
<p>Flash2026 is fast until you create thousands of things. Here's how to keep it smooth.</p>

<h2>The big one — cacheAsBitmap</h2>
<p>If your clip's contents don't change per frame, freeze them into a texture:</p>
<pre><code>// After spawning 1600 clones...
_this.cacheAsBitmap(true);
stop();</code></pre>
<p>Pixi renders the subtree once into a RenderTexture at 2× resolution (retina-crisp) and reuses it on every subsequent frame. Our authoring loop also short-circuits — we skip re-processing 1600 Graphics per tick.</p>
<p>If you later mutate a child: <code>_this.redraw();</code> to invalidate the cache. <code>_this.cacheAsBitmap(false);</code> to disable entirely.</p>

<h2>Don't SVG-clear shapes you don't need to update</h2>
<p>Changing a shape's <code>x</code> / <code>y</code> / <code>rotation</code> is cheap. Changing its <code>d</code> (path string) or <code>cornerRadius</code> is expensive — the engine re-parses the SVG. If you need both, prefer transform tweaks.</p>

<h2>setInterval is not free</h2>
<p>A <code>setInterval(fn, 16)</code> with heavy work inside will drop your frame rate. Measure: drop a <code>console.time('tick')</code> / <code>console.timeEnd('tick')</code> around the work. If it's > 4 ms, split it or do less per tick.</p>

<h2>Off-stage rendering</h2>
<p>Pixi does cull off-stage children for you, but your <em>script work</em> still runs. If you're iterating 1000 clones per frame to update one subset, track which subset needs an update separately.</p>

<h2>When in doubt, profile</h2>
<p>Open Chrome DevTools → Performance → Record. Run your movie for 3 seconds. Stop. The flame chart shows exactly which functions ate the frame budget. Our engine functions are named legibly (<code>drawSymbolInstance</code>, <code>resolveLayer</code>, etc.).</p>

<div class="tip"><strong>Sanity ranges:</strong> a simple scene with &lt; 100 shapes should hit 60 fps effortlessly. 1000 shapes without cacheAsBitmap is borderline on a M1 laptop. 10 000 is the cacheAsBitmap territory.</div>
"""
)

# ─── API Reference — identical template per page ────────────────

def api_page(sig: str, desc: str, params: list, returns: str, example: str, also: list = None) -> str:
    also_html = ''
    if also:
        items = ''.join(f'<li><a href="{slug}.html">{label}</a></li>' for slug, label in also)
        also_html = f'<h2>See also</h2><ul>{items}</ul>'
    param_html = ''
    if params:
        items = ''.join(
            f'<li><span class="param-name">{p[0]}</span> <span class="param-type">{p[1]}</span><span class="param-desc">{p[2]}</span></li>'
            for p in params
        )
        param_html = f'<h2>Parameters</h2><ul class="param-list">{items}</ul>'
    ret_html = f'<h2>Returns</h2><p>{returns}</p>' if returns else ''
    return f"""<p>{desc}</p>
<h2>Signature</h2>
<div class="sig">{sig}</div>
{param_html}
{ret_html}
<h2>Example</h2>
<pre><code>{example}</code></pre>
{also_html}
"""

PAGES['api-movieclip-timeline'] = (
    "Controlling the current clip's playhead — stop, play, gotoAndPlay, gotoAndStop.",
    api_page(
        '<span class="sig-name">_this.stop</span>(): void<br>'
        '<span class="sig-name">_this.play</span>(): void<br>'
        '<span class="sig-name">_this.gotoAndPlay</span>(frame: <span class="sig-type">number | string</span>): void<br>'
        '<span class="sig-name">_this.gotoAndStop</span>(frame: <span class="sig-type">number | string</span>): void',
        'Timeline transport for the current MovieClip. On root scripts these control the main playhead; on nested-clip scripts they control the local playhead (the nested instance\'s own frame state).',
        [
            ('frame', 'number | string', 'Frame to jump to. Numbers are 1-based frame indices; strings resolve against keyframe labels defined on the timeline.'),
        ],
        'Nothing.',
        """// Stop the main timeline at the current frame.
stop();

// Jump to a labeled frame and resume playing.
gotoAndPlay('intro');

// Jump to frame 24 and stop there.
_this.gotoAndStop(24);

// From a nested clip — control the root, not the local clip:
_root.gotoAndPlay('chapter-2');""",
        [('this-and-root', '_this vs _root'), ('api-movieclip-intro', 'currentFrame + currentLabel'), ('api-movieclip-events', 'enterFrame / added / removed')],
    )
)

PAGES['api-movieclip-intro'] = (
    "Read-only timeline state — currentFrame, currentLabel.",
    api_page(
        '<span class="sig-name">_this.currentFrame</span>: <span class="sig-type">number</span> (readonly)<br>'
        '<span class="sig-name">_this.currentLabel</span>: <span class="sig-type">string | null</span> (readonly)',
        'Where the playhead currently is. <code>currentFrame</code> is the 1-based integer frame; <code>currentLabel</code> is the label of the last keyframe-with-a-label the playhead passed (or null if none).',
        [],
        '<code>currentFrame</code> is a number ≥ 1. <code>currentLabel</code> is a string or null.',
        """_this.on('enterFrame', function () {
  if (_this.currentFrame === 60) {
    console.log('reached end, looping');
    _this.gotoAndPlay(1);
  }
});

// Label-based dispatch
if (_root.currentLabel === 'final') {
  // user is on the last scene
}""",
        [('api-movieclip-timeline', 'Timeline control'), ('api-movieclip-events', 'Events')],
    )
)

PAGES['api-movieclip-events'] = (
    "Subscribe to MovieClip lifecycle — enterFrame, added, removed.",
    api_page(
        '<span class="sig-name">_this.on</span>(event: <span class="sig-type">"enterFrame" | "added" | "removed"</span>, fn: <span class="sig-type">() =&gt; void</span>): void<br>'
        '<span class="sig-name">_this.off</span>(event: <span class="sig-type">string</span>, fn: <span class="sig-type">() =&gt; void</span>): void',
        'Lifecycle events for a MovieClip. Register with <code>on</code>; if you need to remove a specific listener later, call <code>off</code> with the same function reference.',
        [
            ('event', '"enterFrame" | "added" | "removed"', '"enterFrame" fires once per integer-frame advance. "added" fires the first time the instance renders. "removed" fires when the instance leaves the stage (e.g. on loop back to before its first keyframe).'),
            ('fn', '() => void', 'Listener function. Receives no arguments.'),
        ],
        'Nothing.',
        """_this.on('enterFrame', function () {
  _this.exposed.wheel.rotation += 0.05;
});

// Keep a reference if you plan to off() it later.
var onClick = function () { console.log('added'); };
_this.on('added', onClick);
_this.off('added', onClick);""",
        [('animation-loops', 'enterFrame vs setInterval'), ('api-display-events', 'Pointer events on nodes')],
    )
)

PAGES['api-movieclip-scope'] = (
    "Persistent state bags — scope and globals.",
    api_page(
        '<span class="sig-name">_this.scope</span>: <span class="sig-type">object</span><br>'
        '<span class="sig-name">globals</span>: <span class="sig-type">object</span>',
        '<strong>scope</strong> is a plain object attached to a MovieClip proxy; survives across all frame scripts on that clip. <strong>globals</strong> is shared across every script in the same symbol.',
        [],
        'Both are plain mutable objects; assign any keys you like.',
        """// Frame 1 — seed state.
_this.scope.count  = 0;
_this.scope.active = true;

// Frame 5 — read + mutate.
_this.scope.count += 1;
console.log('now at', _this.scope.count);

// Cross-script sharing via globals:
globals.theme = 'dark';

// Cross-clip (nested -&gt; root) sharing via _root.scope:
_root.scope.setNav = function (id) { /* ... */ };""",
        [('patterns', 'Common patterns'), ('this-and-root', '_this vs _root')],
    )
)

PAGES['api-movieclip-create'] = (
    "Spawn shapes from script — createRect, createEllipse, createLine, createPath, createText.",
    api_page(
        '<span class="sig-name">_this.createRect</span>(opts): <span class="sig-type">DisplayObject</span><br>'
        '<span class="sig-name">_this.createEllipse</span>(opts): <span class="sig-type">DisplayObject</span><br>'
        '<span class="sig-name">_this.createLine</span>(opts): <span class="sig-type">DisplayObject</span><br>'
        '<span class="sig-name">_this.createPath</span>(opts): <span class="sig-type">DisplayObject</span><br>'
        '<span class="sig-name">_this.createText</span>(opts): <span class="sig-type">DisplayObject</span>',
        'Five primitive creators that mirror the toolbar drawing tools. Each spawns a <strong>transient</strong> node — lives until <code>stop()</code>, <code>gotoAndStop()</code>, or ⏮ clears it — and returns a DisplayObject proxy so you can wire events or tweak its transform.',
        [
            ('opts', 'object', 'Options differ per shape — see examples. Common fields: x, y, width/height (rect/ellipse), stroke / strokeWidth / fill / cornerRadius.'),
        ],
        'A DisplayObject proxy bound to the new node. Returns <code>undefined</code> if the owning symbol can\'t be resolved.',
        """// Rect
var btn = _this.createRect({
  x: 10, y: 10, width: 120, height: 32,
  fill: '#2E9BFA', cornerRadius: 4,
});
btn.on('click', function () { _root.gotoAndPlay('about'); });

// Ellipse
_this.createEllipse({ x: 50, y: 50, width: 80, height: 80, fill: '#ff5f58' });

// Line (stroke only, no fill)
_this.createLine({ x1: 0, y1: 0, x2: 200, y2: 100, stroke: '#000', strokeWidth: 2 });

// Arbitrary path
_this.createPath({ d: 'M0,0 L50,50 L0,100 Z', fill: '#2E9BFA' });

// Text
_this.createText({ x: 20, y: 20, text: 'Hi', fontSize: 24, fontWeight: 600 });""",
        [('api-display-duplicate', 'Alternative: duplicate an authored node'), ('api-movieclip-cache', 'Freeze the result with cacheAsBitmap'), ('patterns', 'Common patterns')],
    )
)

PAGES['api-movieclip-cache'] = (
    "Freeze a MovieClip's render into a RenderTexture for performance.",
    api_page(
        '<span class="sig-name">_this.cacheAsBitmap</span>(on: <span class="sig-type">boolean</span>, opts?: <span class="sig-type">{ resolution?: number; antialias?: boolean }</span>): void<br>'
        '<span class="sig-name">_this.redraw</span>(): void',
        'Tell Pixi to render this clip\'s subtree into a RenderTexture once and reuse the texture every subsequent frame. For scenes with hundreds of clones, this turns a per-tick cost proportional to clone count into a single sprite blit.',
        [
            ('on', 'boolean', 'true to enable, false to disable.'),
            ('opts.resolution', 'number', 'DPR scaling factor for the cached texture. Default 2 (retina-crisp). Clamped to [1, 4].'),
            ('opts.antialias', 'boolean', 'Default true.'),
        ],
        'Nothing.',
        """// After spawning 1600 clones...
for (var r = 0; r &lt; 40; r++) for (var c = 0; c &lt; 40; c++) {
  _this.createRect({ x: c * 20, y: r * 20, width: 18, height: 18, fill: '#2E9BFA' });
}
_this.cacheAsBitmap(true);
stop();

// Later — you changed something in the cached subtree:
_this.redraw();   // forces a refresh of the cached texture

// Back to live vector rendering:
_this.cacheAsBitmap(false);""",
        [('performance', 'Performance patterns'), ('api-movieclip-create', 'createRect / createEllipse')],
    )
)

PAGES['api-display-transform'] = (
    "Transform properties on every node proxy — x, y, scale, rotation, alpha, visible.",
    api_page(
        '<span class="sig-name">x, y</span>: <span class="sig-type">number</span><br>'
        '<span class="sig-name">scaleX, scaleY</span>: <span class="sig-type">number</span><br>'
        '<span class="sig-name">rotation</span>: <span class="sig-type">number</span> (<em>radians</em>)<br>'
        '<span class="sig-name">alpha</span>: <span class="sig-type">number</span> (0..1)<br>'
        '<span class="sig-name">visible</span>: <span class="sig-type">boolean</span>',
        'Read and write any of these on <code>_this.exposed.&lt;name&gt;</code> to move, scale, rotate, fade, or hide a node. Reads return the tween-interpolated value at the current frame. Writes go through an override layer (cleared on reset).',
        [],
        'Getters return numbers / boolean; setters accept numbers / boolean.',
        """var box = _this.exposed.box;

// Reads — interpolated through tweens if one is running.
console.log(box.x, box.y, box.rotation);

// Writes — take effect on the next render.
box.x = 100;
box.rotation = Math.PI / 4;   // 45° — remember, radians
box.alpha = 0.5;
box.scaleX = 2;
box.visible = false;

// Degrees helpers, if it helps:
var rad = function (deg) { return deg * Math.PI / 180; };
box.rotation = rad(45);""",
        [('api-display-duplicate', 'Cloning nodes'), ('inspector-transform', 'UI — Inspector transform panel')],
    )
)

PAGES['api-display-text'] = (
    "Text-specific writable properties — text, fontSize, fontFamily, fontWeight, fill.",
    api_page(
        '<span class="sig-name">text</span>: <span class="sig-type">string</span><br>'
        '<span class="sig-name">fontSize</span>: <span class="sig-type">number</span><br>'
        '<span class="sig-name">fontFamily</span>: <span class="sig-type">string</span><br>'
        '<span class="sig-name">fontWeight</span>: <span class="sig-type">number</span> (100..900)<br>'
        '<span class="sig-name">fill</span>: <span class="sig-type">string</span> (hex colour)',
        'Text-node properties. Writing to these on a non-text node is a silent no-op; safe to try. Writes go through an override layer — your script\'s values apply at render time but never mutate the saved document.',
        [],
        'Getters return values; setters accept the relevant type.',
        """var label = _this.exposed.label;

label.text = 'Updated!';
label.fontSize = 32;
label.fontWeight = 700;
label.fill = '#2E9BFA';

// Typewriter effect:
var msg = 'Hello, world.';
var i = 0;
var id = setInterval(function () {
  label.text = msg.slice(0, ++i);
  if (i &gt;= msg.length) clearInterval(id);
}, 60);""",
        [('api-loadfont', 'Loading web fonts'), ('inspector-text', 'UI — Text properties')],
    )
)

PAGES['api-display-duplicate'] = (
    "Clone an authored node at runtime — duplicate, remove.",
    api_page(
        '<span class="sig-name">node.duplicate</span>(patch?: <span class="sig-type">object</span>): <span class="sig-type">DisplayObject | undefined</span><br>'
        '<span class="sig-name">node.remove</span>(): <span class="sig-type">boolean</span>',
        'Clone an existing node. The clone is <strong>transient</strong> — it exists during playback only, cleared on reset (⏮), stop(), or gotoAndStop(). To permanently add a node to the document, draw it in the authoring tool.',
        [
            ('patch', 'object', 'Optional shallow patch of properties to seed on the clone. Transform keys (x/y/scale/rotation/alpha/visible) auto-route into clone.transform; other keys land on the node directly (e.g. text, fill).'),
        ],
        '<code>duplicate</code> returns a DisplayObject proxy bound to the new clone, or undefined if the source can\'t be located. <code>remove</code> returns true if something was removed, false on authored nodes (use <code>visible = false</code> to hide those).',
        """var row = _this.exposed.label;

for (var i = 1; i &lt;= 10; i++) {
  var copy = row.duplicate({
    x: i * 120,
    y: 20,
    text: 'Item ' + i,
  });
  copy.on('click', (function (n) {
    return function () { console.log('clicked', n); };
  })(i));
}

// Hide the original so only the clones show:
row.visible = false;

// Later — remove a specific clone:
// copy.remove();""",
        [('api-movieclip-create', 'Alternative: createRect etc. when no source exists'), ('patterns', 'Common patterns')],
    )
)

PAGES['api-display-events'] = (
    "Pointer events on nodes — on, off.",
    api_page(
        '<span class="sig-name">node.on</span>(event: <span class="sig-type">"click" | "pointerdown" | "pointerup" | "pointerover" | "pointerout"</span>, fn): void<br>'
        '<span class="sig-name">node.off</span>(event: <span class="sig-type">string</span>, fn): void',
        'Subscribe to pointer events on a specific node. Works on any named node: shape, text, bitmap, instance. The listener fires when the browser-level pointer event occurs over the node\'s hit area.',
        [
            ('event', 'string', 'One of: "click", "pointerdown", "pointerup", "pointerover", "pointerout".'),
            ('fn', '(data?: unknown) => void', 'Listener. Receives the raw Pixi event object as its argument (optional; most handlers ignore it).'),
        ],
        'Nothing.',
        """// Simple click:
_this.exposed.button.on('click', function () {
  _root.gotoAndPlay('next');
});

// Hover state using pointerover / pointerout:
_this.exposed.item.on('pointerover', function () { _this.exposed.item.alpha = 0.8; });
_this.exposed.item.on('pointerout',  function () { _this.exposed.item.alpha = 1.0; });

// Removing a listener:
var handler = function () { /* ... */ };
_this.exposed.x.on('click', handler);
_this.exposed.x.off('click', handler);""",
        [('api-movieclip-events', 'Clip-level events (enterFrame, etc.)'), ('patterns', 'Common patterns')],
    )
)

PAGES['api-audio'] = (
    "Trigger audio assets from script — audio.play, audio.stop.",
    api_page(
        '<span class="sig-name">audio.play</span>(clipId: <span class="sig-type">string</span>, opts?: <span class="sig-type">{ loop?: boolean; volume?: number }</span>): void<br>'
        '<span class="sig-name">audio.stop</span>(clipId: <span class="sig-type">string</span>): void',
        'Play (or stop) an audio asset from the Library by its id. Call from any frame script or event handler.',
        [
            ('clipId', 'string', 'Asset id — the name shown in the Library\'s Audio section, e.g. "blip.mp3".'),
            ('opts.loop', 'boolean', 'Loop continuously. Default false.'),
            ('opts.volume', 'number', '0..1. Default 1.'),
        ],
        'Nothing.',
        """// Fire a one-shot on button click.
_this.exposed.button.on('click', function () {
  audio.play('blip.mp3');
});

// Background music that loops at half volume.
audio.play('bgm.mp3', { loop: true, volume: 0.5 });

// Stop it later.
audio.stop('bgm.mp3');""",
        [('api-video', 'video'), ('timeline', 'Timeline — audio spans')],
    )
)

PAGES['api-video'] = (
    "Control video assets from script — video.seekAndPlay, video.stop.",
    api_page(
        '<span class="sig-name">video.seekAndPlay</span>(clipId: <span class="sig-type">string</span>, timeSec: <span class="sig-type">number</span>): void<br>'
        '<span class="sig-name">video.stop</span>(clipId: <span class="sig-type">string</span>): void',
        'For a video node placed on stage, jump to a specific time (in seconds) and resume playback, or stop it.',
        [
            ('clipId', 'string', 'Asset id — the file name shown in the Library\'s Video section.'),
            ('timeSec', 'number', 'Target playback position in seconds.'),
        ],
        'Nothing.',
        """// Replay from the start on click.
_this.exposed.playBtn.on('click', function () {
  video.seekAndPlay('intro.mp4', 0);
});

// Stop when leaving the scene.
_this.exposed.exitBtn.on('click', function () {
  video.stop('intro.mp4');
  _root.gotoAndPlay('menu');
});""",
        [('api-audio', 'audio'), ('stage', 'Stage — dropping a video file')],
    )
)

PAGES['api-timers'] = (
    "Runtime-tracked setInterval / setTimeout / clearInterval / clearTimeout.",
    api_page(
        '<span class="sig-name">setInterval</span>(fn: <span class="sig-type">() =&gt; void</span>, ms: <span class="sig-type">number</span>): <span class="sig-type">number</span><br>'
        '<span class="sig-name">clearInterval</span>(id: <span class="sig-type">number</span>): void<br>'
        '<span class="sig-name">setTimeout</span>(fn: <span class="sig-type">() =&gt; void</span>, ms: <span class="sig-type">number</span>): <span class="sig-type">number</span><br>'
        '<span class="sig-name">clearTimeout</span>(id: <span class="sig-type">number</span>): void',
        'Same semantics as <code>window.setInterval</code> / <code>setTimeout</code> but tracked by the Flash2026 runtime. Every timer you open is automatically <em>cleared on stop()</em> and on ⏮ reset. This prevents zombie timers from piling up across playback loops.',
        [
            ('fn', '() => void', 'Function to call each tick (setInterval) or once after delay (setTimeout).'),
            ('ms', 'number', 'Delay / interval in milliseconds.'),
            ('id', 'number', 'The id returned from the set* function.'),
        ],
        'set* returns a timer id; clear* returns nothing.',
        """// Smooth 60fps follow — independent of movie fps.
var id = setInterval(function () {
  _this.exposed.cursor.x = _this.exposed.target.x;
  _this.exposed.cursor.y = _this.exposed.target.y;
}, 16);

// Timed reveal.
setTimeout(function () {
  _this.exposed.hint.visible = true;
}, 2000);""",
        [('animation-loops', 'When to use setInterval vs enterFrame')],
    )
)

PAGES['api-loadfont'] = (
    "Register a web font at runtime — loadFont.",
    api_page(
        '<span class="sig-name">loadFont</span>(family: <span class="sig-type">string</span>, url: <span class="sig-type">string</span>, descriptors?: <span class="sig-type">object</span>): <span class="sig-type">Promise&lt;FontFace&gt;</span>',
        'Load a font file at runtime via the CSS Font Loading API. Once it resolves, any text node with a matching <code>fontFamily</code> will re-render with the loaded font.',
        [
            ('family', 'string', 'The CSS family name the font will register as. Must match the fontFamily set on your text nodes.'),
            ('url', 'string', 'URL of the font file (woff2 / woff / ttf). Can be a full URL or a data: URI.'),
            ('descriptors.weight', 'string', 'CSS font-face weight descriptor. Use a range like "100 900" for variable fonts.'),
            ('descriptors.style', 'string', '"normal" | "italic".'),
            ('descriptors.stretch', 'string', 'CSS font-stretch descriptor. Range like "75% 125%" for variable width axes.'),
            ('descriptors.display', 'string', 'CSS font-display value.'),
        ],
        'A Promise that resolves with the FontFace once the font is ready to paint.',
        """// Frame 1 script — load Inter Variable.
loadFont(
  'Inter',
  'https://rsms.me/inter/font-files/InterVariable.woff2',
  { weight: '100 900' }
).then(function () {
  console.log('Inter loaded — text will re-render.');
});""",
        [('api-display-text', 'Text props'), ('inspector-text', 'UI — text properties')],
    )
)

PAGES['api-responsive'] = (
    "Make exported HTML fill the viewport and reposition anchored elements on resize.",
    api_page(
        '<strong>Document.settings.export.responsive</strong>: boolean<br>'
        '<strong>Transform.anchor</strong>: { x: "left" | "center" | "right"; y: "top" | "center" | "bottom" }',
        'Opt-in responsive export. When enabled, the published HTML sizes its canvas to <code>100vw × 100vh</code> and, on every window resize, repositions any node that has an anchor set so the anchored edge (or centre) tracks the viewport.',
        [
            ('anchor.x', '"left" | "center" | "right"', 'Horizontal edge the node pins to. "left" = stays X px from left (current behaviour). "right" = stays X px from right. "center" = stays at an offset from stage centre.'),
            ('anchor.y', '"top" | "center" | "bottom"', 'Vertical counterpart. Same semantics.'),
        ],
        'Neither — these are document / node properties, set via the Inspector.',
        """// Nothing to write in a script — set via the Inspector:
//   • Canvas panel → Export → toggle to Responsive.
//   • Select a node → Transform → Anchor → pick an edge or corner.

// Typical recipes:
//   brand centre        → anchor middle-center
//   close button        → anchor top-right
//   footer bar          → anchor bottom-center
//   full-width banner   → anchor top-left (implicit — stays absolute)""",
        [('inspector-anchors', 'Inspector — anchor picker'), ('publishing', 'Publishing')],
    )
)

# ─── Reference ──────────────────────────────────────────────────

PAGES['shortcuts'] = (
    "The full keyboard cheat-sheet.",
    """
<h2>Tools</h2>
<table><thead><tr><th>Key</th><th>Tool</th></tr></thead><tbody>
<tr><td><kbd>V</kbd></td><td>Select</td></tr>
<tr><td><kbd>T</kbd></td><td>Free Transform</td></tr>
<tr><td><kbd>R</kbd></td><td>Rect</td></tr>
<tr><td><kbd>O</kbd></td><td>Ellipse</td></tr>
<tr><td><kbd>P</kbd></td><td>Pen</td></tr>
<tr><td><kbd>B</kbd></td><td>Pencil</td></tr>
<tr><td><kbd>A</kbd></td><td>Text</td></tr>
<tr><td><kbd>I</kbd></td><td>Eyedropper</td></tr>
</tbody></table>

<h2>Timeline</h2>
<table><thead><tr><th>Key</th><th>Action</th></tr></thead><tbody>
<tr><td><kbd>Space</kbd></td><td>Play / stop</td></tr>
<tr><td><kbd>F5</kbd></td><td>Extend current keyframe by one frame</td></tr>
<tr><td><kbd>F6</kbd></td><td>Insert keyframe (clone nodes from previous)</td></tr>
<tr><td><kbd>F7</kbd></td><td>Insert blank keyframe</td></tr>
<tr><td><kbd>F8</kbd></td><td>Convert selection to symbol</td></tr>
<tr><td><kbd>F9</kbd></td><td>Toggle script on current frame</td></tr>
</tbody></table>

<h2>Selection &amp; clipboard</h2>
<table><thead><tr><th>Key</th><th>Action</th></tr></thead><tbody>
<tr><td><kbd>⌘</kbd><kbd>C</kbd> / <kbd>⌘</kbd><kbd>X</kbd> / <kbd>⌘</kbd><kbd>V</kbd></td><td>Copy / cut / paste selected nodes</td></tr>
<tr><td><kbd>⌘</kbd><kbd>D</kbd></td><td>Duplicate</td></tr>
<tr><td><kbd>Delete</kbd> / <kbd>Backspace</kbd></td><td>Delete selected nodes</td></tr>
<tr><td><kbd>Esc</kbd></td><td>Clear selection (or cancel pen draft)</td></tr>
<tr><td><kbd>⌘</kbd><kbd>B</kbd></td><td>Break apart (instances → raw nodes)</td></tr>
</tbody></table>

<h2>View &amp; edit</h2>
<table><thead><tr><th>Key</th><th>Action</th></tr></thead><tbody>
<tr><td><kbd>⌘</kbd><kbd>+</kbd> / <kbd>⌘</kbd><kbd>−</kbd></td><td>Zoom in / out</td></tr>
<tr><td><kbd>⌘</kbd><kbd>0</kbd></td><td>Reset to 100% (fit-to-window)</td></tr>
<tr><td><kbd>⌘</kbd><kbd>'</kbd></td><td>Toggle grid</td></tr>
<tr><td><kbd>⌘</kbd><kbd>;</kbd></td><td>Toggle snap</td></tr>
<tr><td><kbd>⌘</kbd><kbd>Z</kbd></td><td>Undo</td></tr>
<tr><td><kbd>⌘</kbd><kbd>⇧</kbd><kbd>Z</kbd></td><td>Redo</td></tr>
</tbody></table>

<h2>Drawing modifiers (hold while drawing)</h2>
<table><thead><tr><th>Key</th><th>Effect</th></tr></thead><tbody>
<tr><td><kbd>⇧</kbd></td><td>Rect/Ellipse: square/circle. Pen: 45° snap. Drag: disable snap.</td></tr>
<tr><td><kbd>⌥</kbd></td><td>Rect/Ellipse: from centre. Select-drag: duplicate.</td></tr>
<tr><td><kbd>⇧</kbd><kbd>⌥</kbd></td><td>Centre-drawn constrained shape.</td></tr>
</tbody></table>

<p>On Windows / Linux, substitute <kbd>Ctrl</kbd> for <kbd>⌘</kbd>.</p>
"""
)

PAGES['snippets'] = (
    "The built-in code-editor snippet generators and what they produce.",
    """
<p>The code editor has a <strong>+</strong> button in its header that opens a list of snippet generators. Each produces a ready-to-edit code block with Monaco snippet tab stops — press <kbd>Tab</kbd> after insertion to jump through the numeric parameters and fill them in.</p>

<h2>Available snippets</h2>
<table>
<thead><tr><th>Generator</th><th>Produces</th></tr></thead>
<tbody>
<tr><td><strong>Grid cloner</strong></td><td>Nested <code>for</code> loops that <code>duplicate()</code> a named shape into a rows × cols grid.</td></tr>
<tr><td><strong>Radial cloner</strong></td><td>Evenly-spaced clones around a centre point at a given radius.</td></tr>
<tr><td><strong>Line cloner</strong></td><td>Clones along a straight line from start to end.</td></tr>
<tr><td><strong>Random scatter</strong></td><td>Clones at random positions within a bounding rect.</td></tr>
<tr><td><strong>Wiggle on tick</strong></td><td>enterFrame handler that jitters a named shape's x/y via noise.</td></tr>
<tr><td><strong>Continuous rotate</strong></td><td>enterFrame handler that spins the target at N degrees per frame.</td></tr>
<tr><td><strong>Particle emitter</strong></td><td>setInterval that spawns short-lived clones with velocity + fade, then removes them.</td></tr>
</tbody></table>

<h2>How to use</h2>
<ol>
  <li>Open the script editor on any frame.</li>
  <li>Position your cursor where you want the snippet.</li>
  <li>Click <strong>+</strong> in the header, pick a snippet.</li>
  <li>The code drops in; the cursor lands on the first tab stop (usually the target name).</li>
  <li>Tab through the numeric fields — press <kbd>Esc</kbd> when done.</li>
</ol>

<h2>Naming requirement</h2>
<p>All snippets assume you've named the target shape via the Inspector (the <em>Name</em> field on the Transform section). If <code>self.exposed.&lt;yourName&gt;</code> doesn't resolve, the snippet's <code>duplicate()</code> call is a no-op with a console warning.</p>

<div class="note"><strong>After insertion it's your code.</strong> There's no round-trip — editing the generated snippet doesn't re-open any dialog. Tweak the numbers freely.</div>
"""
)

PAGES['file-format'] = (
    "The .nj file format — what's inside.",
    """
<p>Flash2026's native format is <code>.nj</code>. It's a zip archive with two files:</p>

<table>
<thead><tr><th>Path</th><th>Contents</th></tr></thead>
<tbody>
<tr><td><code>manifest.json</code></td><td>Format version + creator + saved-at timestamp.</td></tr>
<tr><td><code>movie.json</code></td><td>The full document: stage, symbols, layers, spans, nodes, assets, settings.</td></tr>
</tbody>
</table>

<h2>Why JSON-in-zip</h2>
<ul>
  <li>Human-readable — <code>unzip foo.nj</code> and you can read the whole document in a text editor.</li>
  <li>Diffable — git diffs work cleanly if you commit the unzipped form (some users do this).</li>
  <li>Small — assets (base64 bitmap data) compress well in zip.</li>
  <li>Future-proof — splitting per-symbol into separate files inside the archive is easy, backwards-compatible with a one-symbol-per-file layout.</li>
</ul>

<h2>Document shape</h2>
<pre><code>{
  "version": 1,
  "name": "my-project",
  "stage": { "width": 720, "height": 450, "background": "#ffffff", "fps": 24 },
  "symbols": {
    "rootSymId": {
      "id": "rootSymId",
      "name": "MainTimeline",
      "type": "MovieClip",
      "fps": 24,
      "totalFrames": 60,
      "layers": [ { "id": "...", "name": "Actions", "kind": "actions", "spans": [...] } ]
    }
  },
  "assets": { "assetId": { "kind": "bitmap", "name": "photo.jpg", "data": "data:image/jpeg;base64,…" } },
  "rootSymbolId": "rootSymId",
  "settings": { "export": { "responsive": false } }
}</code></pre>

<h2>Span kinds</h2>
<p>Each layer contains a <code>spans</code> array. Each span has a <code>type</code> and the shape follows:</p>
<ul>
  <li><code>keyframe</code> — <code>{ id, start, length, nodes, label? }</code></li>
  <li><code>tween</code> — <code>{ id, start, length, fromKeyframeId, toKeyframeId, ease }</code></li>
  <li><code>script</code> — <code>{ id, start, length, source }</code></li>
  <li><code>audio</code> — <code>{ id, start, length, assetId }</code></li>
</ul>

<div class="tip"><strong>Programmatic authoring:</strong> you can emit a <code>.nj</code> file from any language that can produce zipped JSON. The <code>test-fixtures/build-nav-example.mjs</code> in the repo is a minimal reference — ~200 lines of Node that builds a full document.</div>
"""
)

PAGES['troubleshooting'] = (
    "Common problems and how to unstick yourself.",
    """

<h2>Play button requires multiple clicks</h2>
<p>Known issue. The playhead "wants to move but gets reset after a fraction of a frame" — symptom of a race between the rAF loop and our script-frame-crossing trigger. If you hit it, try: refresh the page, then press Play exactly once. Reported as an <em>Inbox</em> item in the backlog.</p>

<h2>My symbol is on the stage but nothing renders</h2>
<p>Most common cause: the symbol's first keyframe has no nodes, and you're looking at the instance on its frame 1. Enter the symbol (Library → Enter ↵) and draw something on frame 1. Come back to the parent timeline; the instance should render.</p>

<h2>Scripts never fire</h2>
<ul>
  <li>Is the playhead actually crossing the script's frame? Check with <code>console.log('fired', _this.currentFrame)</code>.</li>
  <li>Is the script on the active layer? Scripts on invisible layers still fire; locked layers don't.</li>
  <li>Are you using <code>_this.onEnterFrame = fn</code>? That's AS2. Use <code>_this.on('enterFrame', fn)</code>.</li>
</ul>

<h2>"X is not defined" in a script</h2>
<p>You probably wrote <code>self.foo</code> or <code>this.foo</code> where you meant <code>_this.foo</code>. Inside <code>function () { ... }</code>, plain <code>this</code> is either undefined or the global object, never the MovieClip.</p>

<h2>cacheAsBitmap(true) makes things disappear</h2>
<p>You probably cached a clip that was empty at call time, or cached before children had loaded (bitmap textures load asynchronously). Fix: wait a few frames, or call <code>_this.redraw()</code> after the content settles.</p>

<h2>Font doesn't show up</h2>
<ul>
  <li>Google Fonts families: make sure the name exactly matches Google's (e.g. "Space Grotesk", not "SpaceGrotesk").</li>
  <li>Custom URLs: use <code>loadFont(family, url, descriptors?)</code> on frame 1 before any text that uses it renders. Then set the <code>fontFamily</code> Inspector field to the same name.</li>
  <li>Variable fonts need a range descriptor: <code>{ weight: '100 900' }</code>.</li>
</ul>

<h2>Published file is huge</h2>
<p>Bitmap and audio assets are inlined as base64, which inflates size ~33%. A 2 MB PNG becomes 2.7 MB of HTML. For a 50 MB project, expect 65 MB out. Future work will move assets to a sidecar folder; for now, shrink your source images (a 500 KB JPG that looks identical to a 2 MB PNG will save you 3 MB of output).</p>

<h2>Still stuck</h2>
<p>File an issue with: a minimal <code>.nj</code> that reproduces the bug, a one-line description, and what you expected. The DevTools console panel should have runtime logs prefixed with <code>[flash2026]</code>.</p>
"""
)
