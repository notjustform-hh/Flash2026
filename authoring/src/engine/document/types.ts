// ─── Flash2026 document model ────────────────────────────────────
//
// A project ("movie") is a tree of symbols. The root is always a
// MovieClip symbol called "MainTimeline". Each symbol owns a set of
// layers; each layer owns a sparse list of frame-spans. Frame-spans
// hold the temporal payload — keyframe state, tweens, scripts, audio.

export type SymbolType = 'MovieClip' | 'Graphic' | 'Button' | 'P5Sketch' | 'Bitmap' | 'Font'

export type EaseId =
  | 'linear'
  | 'easeInQuad' | 'easeOutQuad' | 'easeInOutQuad'
  | 'easeInCubic' | 'easeOutCubic' | 'easeInOutCubic'
  | 'easeInQuart' | 'easeOutQuart' | 'easeInOutQuart'
  /** Custom cubic-bezier easing. Serialized as a 4-number tuple
      (x1, y1, x2, y2) packed into a pseudo-id string like
      "bezier(0.25,0.1,0.25,1)". The tween engine parses it back
      into control points when interpolating. Saves us adding a
      union-of-objects to every TweenSpan and keeps existing docs
      round-tripping. */
  | `bezier(${number},${number},${number},${number})`

// ─── Display objects (what lives on stage at a given keyframe) ──

/** Where on the stage a node pins to. `x`/`y` are stored as absolute
 *  stage-space coords sized at doc.stage.width/height; `anchor` picks
 *  which edge (or center) of the stage those coords are measured
 *  from. At resize time (authoring OR responsive-exported runtime)
 *  the effective on-screen position shifts so the node stays anchored.
 *  Undefined anchor = implicit `{ x: 'left', y: 'top' }` (current
 *  behaviour — node stays at absolute coords). */
export type AnchorX = 'left' | 'center' | 'right'
export type AnchorY = 'top'  | 'center' | 'bottom'
export interface Anchor {
  x: AnchorX
  y: AnchorY
}

export interface Transform {
  x: number
  y: number
  scaleX: number
  scaleY: number
  rotation: number   // radians
  /** Horizontal skew in radians. Default 0. */
  skewX?: number
  /** Vertical skew in radians. Default 0. */
  skewY?: number
  alpha: number      // 0..1
  visible: boolean
  /** Responsive anchor — see Anchor docs above. Set via the Inspector
     3×3 picker. At authoring time, resizing the stage shifts the
     node's `x`/`y` so the node stays anchored. Responsive exports
     re-apply the same shift on viewport resize. */
  anchor?: Anchor
}

export const IDENTITY_TRANSFORM: Transform = {
  x: 0, y: 0, scaleX: 1, scaleY: 1, rotation: 0, skewX: 0, skewY: 0, alpha: 1, visible: true,
}

/**
 * Local-space AABB, pre-transform. Cached on shape/text nodes so hit-
 * testing and the selection overlay don't need to walk the path data.
 * Update whenever `d` / `text` / `fontSize` changes.
 */
export interface Bounds {
  x: number
  y: number
  width: number
  height: number
}

// ─── Gradients ──────────────────────────────────────────────────
//
// Alternative fills (and strokes) for shapes. When a shape has
// `gradientFill` set, it overrides the plain `fill` color. Serialised
// straight into SVG <linearGradient> / <radialGradient> defs at render
// time so Pixi's SVG parser picks them up natively. Angular gradients
// aren't in SVG — skip for now; can emulate via a conic texture later.

export interface GradientStop {
  /** 0..1 along the gradient axis. */
  offset: number
  /** CSS color, 6- or 8-char hex. */
  color: string
}

export interface LinearGradient {
  kind: 'linear'
  /** Angle in degrees. 0° = left→right, 90° = top→bottom. */
  angle: number
  stops: GradientStop[]
}

export interface RadialGradient {
  kind: 'radial'
  /** Center in 0..1 of the shape's bounds (0.5, 0.5 = middle). */
  cx: number
  cy: number
  /** Radius as a fraction of min(bounds.w, bounds.h). Default 0.5. */
  r: number
  stops: GradientStop[]
}

export type Gradient = LinearGradient | RadialGradient

// ─── Effects ────────────────────────────────────────────────────
//
// Per-node visual effects. Rendered via Pixi filters at draw time.
// The applied list is `effects: Effect[]` on ShapeNode/TextNode/
// BitmapNode; nodes default to no effects. Order matters — effects
// stack in array order.

export interface ShadowEffect {
  kind: 'shadow'
  color: string       // CSS hex
  offsetX: number     // px
  offsetY: number
  blur: number        // px
  alpha: number       // 0..1
}
export interface BlurEffect {
  kind: 'blur'
  strength: number    // px (larger → softer)
  quality?: number    // blur passes (1..8), default 4
}
export interface GlowEffect {
  kind: 'glow'
  color: string
  strength: number    // outer distance in px
  alpha: number       // 0..1
}
export interface InnerShadowEffect {
  kind: 'innerShadow'
  color: string
  offsetX: number
  offsetY: number
  blur: number
  alpha: number
}

export type Effect = ShadowEffect | BlurEffect | GlowEffect | InnerShadowEffect

/** A drawn shape stored as a path. */
export interface ShapeNode {
  kind: 'shape'
  id: string
  instanceName?: string
  transform: Transform
  /** SVG-compatible path string. */
  d: string
  fill: string | null     // CSS color or null for no-fill
  stroke: string | null
  strokeWidth: number
  /** Local-space AABB of the path (before transform). */
  bounds: Bounds
  /** Primitive kind when known; lets us regenerate the path on edits
     (e.g. corner-radius changes) without reverse-engineering the d. */
  shapeKind?: 'rect' | 'ellipse' | 'polyline'
  /** Corner radius for rect shapes. Ignored by other kinds. */
  cornerRadius?: number
  /** Optional visual effects stack (shadow/blur/glow). */
  effects?: Effect[]
  /** Gradient fill — overrides plain `fill` when set. */
  gradientFill?: Gradient
  /** Gradient stroke — overrides plain `stroke` when set. */
  gradientStroke?: Gradient
}

/** Editable text placed on stage. */
export interface TextNode {
  kind: 'text'
  id: string
  instanceName?: string
  transform: Transform
  text: string
  fontSize: number
  fontFamily: string
  fill: string
  /** Local-space AABB (rough — text metrics at render time are authoritative). */
  bounds: Bounds
  /** CSS numeric weight (100..900). Defaults to 400. Kept as a number
     so variable fonts can interpolate it via font-weight. */
  fontWeight?: number
  fontStyle?: 'normal' | 'italic'
  textAlign?: 'left' | 'center' | 'right'
  /** Line height as a multiplier of fontSize (CSS convention). Defaults to 1.2. */
  lineHeight?: number
  /** Letter spacing in stage pixels at the current fontSize. Defaults to 0. */
  letterSpacing?: number
  textTransform?: 'none' | 'uppercase' | 'lowercase'
  /** Variable-font axis settings, e.g. { wght: 650, wdth: 110, slnt: -8 }.
     Rendered to `font-variation-settings` on the DOM editor overlay
     and in the published HTML runtime. Pixi's offscreen canvas Text
     only honors `wght` and `ital` via the standard properties; other
     axes render only in the overlay + published view. */
  fontVariationSettings?: Record<string, number>
  /** Optional visual effects stack (shadow/blur/glow). */
  effects?: Effect[]
}

/** An instance of a library symbol placed on stage. */
export interface SymbolInstance {
  kind: 'instance'
  id: string
  instanceName?: string
  transform: Transform
  symbolId: string
  /** Local-space AABB of the instance — a copy of the referenced
      symbol's stage dimensions at placement time. Enables hit-testing,
      the selection overlay, and scale math to work the same way as
      on other node kinds. Updated if the symbol's stage is resized. */
  bounds: Bounds
}

/** A bitmap image placed on stage. References an asset by id — the
    asset's base64 payload lives in `doc.assets` so it round-trips
    through `.nj` files and is embedded verbatim in published HTML. */
export interface BitmapNode {
  kind: 'bitmap'
  id: string
  instanceName?: string
  transform: Transform
  assetId: string
  /** Local-space AABB (before transform). Matches the image's natural
      pixel dimensions at creation; edits to transform.scale preserve
      bounds so scale-handles behave consistently. */
  bounds: Bounds
  /** Corner radius in local-space pixels. Rendered as a rounded-rect
      mask on the sprite. 0 = square, default 0. */
  cornerRadius?: number
  /** Optional crop rectangle in local-space pixels (relative to the
      source image, not bounds). When set, the visible region is the
      intersection; the node still occupies `bounds` so layout stays
      predictable. Defaults to the full image. */
  crop?: Bounds
  /** Optional visual effects stack (shadow/blur/glow). */
  effects?: Effect[]
}

/** A video placed on stage. Referenced asset must be kind='video' and
    carry a data URL (or any URL) in `data`. Looping + muting are the
    safe defaults so autoplay works in browsers. */
export interface VideoNode {
  kind: 'video'
  id: string
  instanceName?: string
  transform: Transform
  assetId: string
  bounds: Bounds
  /** Play repeatedly when the playhead is on stage. Default true. */
  loop?: boolean
  /** Start muted (required by most browsers for autoplay). Default true. */
  muted?: boolean
  /** 0..1 playback volume. Default 1. */
  volume?: number
  /** Optional corner radius (same pattern as BitmapNode). */
  cornerRadius?: number
  effects?: Effect[]
}

export type DisplayNode = ShapeNode | TextNode | SymbolInstance | BitmapNode | VideoNode

// ─── Frame spans ────────────────────────────────────────────────
//
// A layer's content is a sparse list of FrameSpans. Each span owns
// a contiguous range of frames [start, start+length). Spans never
// overlap within a layer.

export type FrameSpanType =
  | 'keyframe'        // stage state snapshot, optionally extended
  | 'tween'           // motion tween between two keyframes
  | 'script'          // code that fires when playhead crosses start
  | 'audio'           // scheduled audio clip
  | 'video'           // scheduled video clip

export interface KeyframeSpan {
  type: 'keyframe'
  id: string
  start: number
  length: number      // ≥ 1; the keyframe + any extending plain frames
  /** Display nodes present on this layer at this keyframe. */
  nodes: DisplayNode[]
  /** Optional label for goto by name. */
  label?: string
}

export interface TweenSpan {
  type: 'tween'
  id: string
  start: number
  length: number      // ≥ 2; covers from the start keyframe to the end
  /** id of the KeyframeSpan that defines the start state (must be at start). */
  fromKeyframeId: string
  /** id of the KeyframeSpan that defines the end state. */
  toKeyframeId: string
  ease: EaseId
}

export interface ScriptSpan {
  type: 'script'
  id: string
  start: number
  length: number      // 1
  source: string      // raw user code
}

export interface AudioSpan {
  type: 'audio'
  id: string
  start: number
  length: number
  /** id of an asset in the project's asset library. */
  assetId: string
  volume: number      // 0..1
  loop: boolean
}

export interface VideoSpan {
  type: 'video'
  id: string
  start: number
  length: number
  assetId: string
  volume: number
}

export type FrameSpan = KeyframeSpan | TweenSpan | ScriptSpan | AudioSpan | VideoSpan

// ─── Layers and Symbols ─────────────────────────────────────────

export type LayerKind = 'normal' | 'actions' | 'audio' | 'guide' | 'mask' | 'masked' | 'group'

export interface Layer {
  id: string
  name: string
  kind: LayerKind
  visible: boolean
  locked: boolean
  spans: FrameSpan[]
}

export interface Symbol {
  id: string
  name: string
  type: SymbolType
  /** Frames per second for this symbol's local timeline. */
  fps: number
  /** Total length of this symbol's timeline in frames. */
  totalFrames: number
  layers: Layer[]
  /** Per-symbol stage canvas. Authoring-time concept: while editing
      this symbol the Stage renders at these dimensions. When the
      symbol is placed as an instance on a parent stage, this governs
      the instance's bounds (and selection outline). Root symbol
      falls back to `doc.stage` — only non-root symbols carry their
      own. Default for new MovieClip symbols is 200×150. */
  stage?: { width: number; height: number; background?: string }
  /** P5Sketch only: the sketch source code. */
  sketchSource?: string
  /** Bitmap only: id of the asset. */
  assetId?: string
}

// ─── Stage / Document ───────────────────────────────────────────

export interface Stage {
  width: number
  height: number
  background: string
  fps: number
}

export interface Asset {
  id: string
  name: string
  kind: 'bitmap' | 'audio' | 'video' | 'font'
  mimeType: string
  /** base64-encoded payload at authoring time; written to /assets/ at publish. */
  data: string
}

export interface Document {
  /** Format version of the .nj file. */
  version: 1
  name: string
  stage: Stage
  symbols: Record<string, Symbol>
  assets: Record<string, Asset>
  /** id of the root symbol — always a MovieClip. */
  rootSymbolId: string
  /** Per-document settings. Includes export options and room for
      future features. The shape is loose so older docs loaded from
      .nj files don't fail schema checks. */
  settings: {
    /** Export configuration. `responsive: true` emits an HTML that
       fills the viewport (100vw × 100vh) and re-positions anchored
       nodes on window resize. `responsive: false` (default) exports
       the stage at its authored dims, letterboxed if the viewport
       differs. */
    export?: { responsive?: boolean }
    [k: string]: unknown
  }
  /** Ordered list of scenes. Each entry references a symbol id that
      serves as a top-level timeline. `rootSymbolId` is the scene the
      player loads first; additional scenes are navigable via scripts
      (`gotoScene('name')`) or the export-time intro. Omitted on old
      docs — a single-scene doc behaves exactly as before. */
  scenes?: Array<{ id: string; name: string; symbolId: string }>
}
