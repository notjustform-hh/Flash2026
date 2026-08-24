import { create } from 'zustand'
import { subscribeWithSelector } from 'zustand/middleware'
import type {
  Document, Symbol, Layer, FrameSpan, KeyframeSpan, TweenSpan, ScriptSpan, AudioSpan,
  DisplayNode, ShapeNode, TextNode, BitmapNode, VideoNode, Asset, Effect, Transform, Bounds, EaseId, Anchor,
} from './types'
import { IDENTITY_TRANSFORM } from './types'
import { newDocument, newId } from './factory'
import { resolveLayer } from '../timeline/resolver'
import { rectPath } from '../render/shapes'
import { measureText, measureTextNode } from '../render/textMetrics'

// ─── Command bus for undo/redo ───────────────────────────────────
//
// Every mutation of the document goes through this bus so undo
// history is authoritative. For the first cut we snapshot the
// document on each mutation; later we'll move to inverse ops.

export interface Command {
  name: string
  before: Document
  after: Document
}

export type ThemeMode = 'light' | 'dark'

/** Transient snap target shown on stage while a node is being dragged —
    one horizontal or vertical alignment line + optional label (the pixel
    offset or matched landmark). Rendered by DraftOverlay. */
export interface SnapGuide {
  axis: 'x' | 'y'
  position: number           // stage-space coordinate of the guide line
}

export type ConsoleLevel = 'log' | 'warn' | 'error' | 'info'
export interface ConsoleEntry {
  id: string                 // monotonic; used as React key
  time: number               // ms since epoch
  level: ConsoleLevel
  text: string
}
/** Rolling buffer size. Once exceeded, oldest entries are dropped. */
const CONSOLE_LOG_CAP = 500
let consoleIdCounter = 0

interface AppState {
  // UI prefs (persisted to localStorage — outside the doc, not per-project)
  theme: ThemeMode
  setTheme: (t: ThemeMode) => void
  toggleTheme: () => void

  // Grid + snapping prefs. None of these affect the document, so they
  // live alongside theme in localStorage.
  showGrid: boolean
  toggleGrid: () => void
  gridSize: number           // px on the stage, e.g. 10
  setGridSize: (n: number) => void
  snapEnabled: boolean
  toggleSnap: () => void
  // Onion skinning: render nearby frames as ghosts around the live
  // playhead frame. `onionBefore/After` are the *number of integer
  // frames* rendered on each side. 0 = off for that side.
  onionSkinOn: boolean
  toggleOnionSkin: () => void
  onionBefore: number
  onionAfter:  number
  setOnionRange: (before: number, after: number) => void
  /** Guides to render while the user is dragging a node. Transient —
      cleared on mouseup via setActiveSnapGuides([]). */
  activeSnapGuides: SnapGuide[]
  setActiveSnapGuides: (g: SnapGuide[]) => void

  // Console — script output capture. Toggled via the TopBar. The
  // log is a rolling buffer; oldest entries drop once we cross
  // CONSOLE_LOG_CAP to keep memory bounded.
  consoleOpen: boolean
  toggleConsole: () => void
  setConsoleOpen: (on: boolean) => void
  consoleLog: ConsoleEntry[]
  appendConsoleLog: (level: ConsoleLevel, text: string) => void
  clearConsole: () => void

  // Document
  doc: Document
  filePath: string | null
  dirty: boolean

  // Selection
  selectedSymbolId: string
  selectedLayerId: string | null
  selectedFrame: number          // 1-based; the "edit playhead"
  selectedNodeIds: string[]
  selectedScriptSpanId: string | null   // open in script panel when set
  /** When a tween span is selected in the Timeline, its id is stored
      here so the Inspector can surface a Tween panel (ease preset +
      bezier curve editor). */
  selectedTweenSpanId: string | null
  editingTextNodeId: string | null      // when set, a TextEditor overlay is shown on stage
  /** When set, a crop/mask editor overlay is shown on stage for the
      referenced BitmapNode. Cleared on commit / cancel / stage click. */
  cropEditingBitmapId: string | null

  // Tools
  activeTool: 'select' | 'transform' | 'pen' | 'pencil' | 'rect' | 'ellipse' | 'text' | 'eyedrop'
  fillColor: string
  strokeColor: string
  strokeWidth: number

  // Playback
  isPlaying: boolean
  playhead: number               // float, in frames (1-based)

  // View
  stageZoom: number              // 1.0 = 100%; applied as CSS scale
  stageFit:  boolean             // when true, override stageZoom to fit the container

  // Clipboard (in-memory, lost on app restart)
  clipboard: DisplayNode[]

  // Undo stack
  undoStack: Command[]
  redoStack: Command[]

  // Doc actions
  loadDocument: (doc: Document, filePath?: string | null) => void
  newProject: () => void

  // Tool / state
  setActiveTool: (t: AppState['activeTool']) => void
  setFillColor: (c: string) => void
  setStrokeColor: (c: string) => void
  setSelectedLayer: (id: string | null) => void
  setSelectedFrame: (f: number) => void
  setSelectedNodes: (ids: string[]) => void
  setSelectedScriptSpan: (id: string | null) => void
  setSelectedTweenSpan: (id: string | null) => void
  /** Update the ease id on a tween span. Accepts any `EaseId`
      (preset name or `bezier(x1,y1,x2,y2)` form). Pushes undo. */
  setTweenEase: (spanId: string, ease: EaseId) => void
  setEditingText: (id: string | null) => void
  setCropEditingBitmap: (id: string | null) => void
  setPlayhead: (f: number) => void
  setPlaying: (p: boolean) => void
  togglePlaying: () => void

  setStageZoom: (z: number) => void
  setStageFit:  (fit: boolean) => void
  updateStage:  (patch: Partial<{ width: number; height: number; background: string; fps: number }>) => void
  /** Rename the document. Shown in the TopBar and used as the default
      filename on Save / Publish. Empty / whitespace-only names are
      refused. */
  renameDocument: (name: string) => void

  /** Create a new empty MovieClip symbol and return its id. Symbol
      starts with one layer + one keyframe matching the stage fps. */
  addSymbol: (name?: string) => string
  /** Create a new Button symbol — 4 labeled keyframes (Up/Over/Down/Hit).
      Pointer events on an instance drive which frame renders. */
  addButtonSymbol: (name?: string) => string
  /** Set the selected symbol (i.e. which symbol the Stage is editing).
      Clears node selection and editing overlays. */
  enterSymbol: (symbolId: string) => void
  /** Place a SymbolInstance of the given symbol on the current layer +
      frame. Lands at the stage center. */
  placeInstance: (symbolId: string) => string | null
  /** Patch a symbol's own stage (width / height / background).
      Passing `null` for a field removes it, falling back to the doc
      stage for that property. Only MovieClip-type symbols have a
      separate stage. */
  updateSymbolStage: (symbolId: string, patch: Partial<{ width: number; height: number; background: string }>) => void
  /** Set (or clear) the responsive anchor on a node. Pass null to
      clear — the node reverts to implicit top-left behaviour. */
  setNodeAnchor: (nodeId: string, anchor: Anchor | null) => void
  /** Toggle the responsive-export flag on doc.settings.export. */
  setExportResponsive: (on: boolean) => void
  /** Change a symbol's `totalFrames`. Trims span lengths that would
      overhang the new end; shortens keyframe/tween spans whose `start`
      still fits but whose end exceeds. Empty layers after trimming
      keep at least the first keyframe. */
  setSymbolTotalFrames: (symbolId: string, totalFrames: number) => void
  /** Flash's "Convert to Symbol": wrap the current selection in a new
      MovieClip. Nodes are moved into the new symbol's frame 1; the
      current layer gets a SymbolInstance at the selection's origin in
      their place. Returns the new symbol id. */
  convertToSymbol: (name?: string) => string | null
  /** Inverse of convertToSymbol: unpacks each selected SymbolInstance
      back into raw nodes on the current layer + keyframe. Nodes from
      the symbol's frame 1 are hoisted, with transforms offset by the
      instance's position. The Symbol itself stays in the library
      (other instances continue working). */
  breakApartInstances: () => number

  // Mutations (push to undo stack)
  addShape: (layerId: string, shape: Omit<ShapeNode, 'kind' | 'id'>) => string
  addText:  (layerId: string, text:  Omit<TextNode,  'kind' | 'id'>) => string
  /** Import an image file as a bitmap asset. Reads the file as a base64
      data URL, creates an Asset entry in the doc, and returns its id. */
  addAsset: (file: File) => Promise<string>
  /** Place a bitmap instance on the given layer/frame. `at` is the
      stage-space point where the top-left corner lands. Bounds default
      to the image's natural dimensions (passed in `size`). */
  addBitmap: (layerId: string, assetId: string, at: { x: number; y: number }, size: { width: number; height: number }) => string
  /** Place a video instance on the given layer/frame. Same shape as
      addBitmap. Videos default to looping and muted for autoplay. */
  addVideo: (layerId: string, assetId: string, at: { x: number; y: number }, size: { width: number; height: number }) => string
  updateNodeTransform: (nodeId: string, patch: Partial<Transform>) => void
  updateShapePath:  (nodeId: string, d: string, bounds: Bounds) => void
  updateShapeStyle: (nodeId: string, patch: Partial<Pick<ShapeNode, 'fill' | 'stroke' | 'strokeWidth' | 'cornerRadius' | 'gradientFill' | 'gradientStroke'>>) => void
  updateTextProps:  (nodeId: string, patch: Partial<Pick<TextNode,
    'text' | 'fontSize' | 'fontFamily' | 'fill' |
    'fontWeight' | 'fontStyle' | 'textAlign' | 'lineHeight' | 'letterSpacing' | 'textTransform' |
    'fontVariationSettings'
  >>) => void
  /** Update bitmap-specific props (cornerRadius, crop, replace asset). */
  updateBitmapProps: (nodeId: string, patch: Partial<Pick<BitmapNode, 'cornerRadius' | 'crop' | 'assetId'>>) => void
  /** Replace a node's effects stack (shape/text/bitmap). */
  setNodeEffects: (nodeId: string, effects: Effect[]) => void
  /** Set the instanceName of a node so scripts can reach it via `self.exposed.<name>`. */
  setInstanceName:  (nodeId: string, name: string) => void
  moveSelectedBy: (dx: number, dy: number) => void
  selectAtPoint: (x: number, y: number, additive?: boolean) => string | null
  /** Align/distribute operations over the current selection. Each
      action snaps transforms of the selected nodes; multi-node-only
      actions (distribute*) no-op when fewer than 3 are selected. */
  alignSelection: (op:
    | 'left' | 'center-x' | 'right'
    | 'top' | 'middle-y' | 'bottom'
    | 'distribute-x' | 'distribute-y'
  ) => void

  addLayer: (name?: string) => void
  deleteLayer: (layerId: string) => void
  renameLayer: (layerId: string, name: string) => void
  /** Rename a symbol (MovieClip or Button). Empty names are ignored. */
  renameSymbol: (symbolId: string, name: string) => void
  reorderLayer: (layerId: string, toIndex: number) => void
  /** Toggle a layer between mask / normal. When turning a layer into a
      mask, the layer directly below is auto-set to 'masked' (and any
      contiguous run below that stays 'masked'). When un-masking, the
      run of 'masked' layers below reverts to 'normal'. */
  toggleLayerMask: (layerId: string) => void
  insertKeyframe: (layerId: string, frame: number) => void
  insertBlankKeyframe: (layerId: string, frame: number) => void
  extendFrame: (layerId: string, frame: number) => void

  createTweenFromHere: (layerId: string, frame: number, ease?: EaseId) => boolean
  /** Inverse of createTweenFromHere: remove the tween covering `frame`
      on `layerId` and restore the from-keyframe's original length.
      Returns true if a tween was removed. */
  removeTweenAt: (layerId: string, frame: number) => boolean
  /** Toggle: create if no tween, remove if a tween exists. Handles
      testing.md item 6. */
  toggleTweenAt: (layerId: string, frame: number, ease?: EaseId) => boolean

  addScriptSpan: (layerId: string, frame: number, source?: string) => string | null
  updateScriptSource: (spanId: string, source: string) => void
  /** Create an audio span at the given frame that plays `assetId` when
      the playhead crosses it. Default volume=1, loop=false. */
  addAudioSpan: (layerId: string, frame: number, assetId: string) => string | null
  /** Tweak an audio span in-place (volume / loop / replace asset). */
  updateAudioSpan: (spanId: string, patch: Partial<{ assetId: string; volume: number; loop: boolean }>) => void
  removeSpan: (spanId: string) => void
  /** Attach or clear a label on a keyframe span — enables
      `gotoAndPlay('intro')` from scripts. Pass an empty string to remove. */
  setKeyframeLabel: (spanId: string, label: string) => void

  /**
   * Live-move a span's `start` during a drag WITHOUT pushing to the
   * undo stack. Call once on mousedown to capture the "before" doc,
   * repeatedly on mousemove, and finalise with pushUndoEntry() on
   * mouseup so the whole drag becomes one undo entry.
   */
  moveSpanTo: (layerId: string, spanId: string, newStart: number) => void
  /** Push a single undo entry with the given before/after documents. */
  pushUndoEntry: (name: string, before: Document, after: Document) => void

  // Clipboard / delete / duplicate
  copySelection:      () => void
  cutSelection:       () => void
  pasteClipboard:     () => void
  deleteSelection:    () => void
  duplicateSelection: () => string[]

  undo: () => void
  redo: () => void
}

// ─── Public selectors ────────────────────────────────────────────

export function getActiveSymbol(doc: Document, selectedSymbolId: string): Symbol {
  return doc.symbols[selectedSymbolId] ?? doc.symbols[doc.rootSymbolId]
}

export function findLayer(symbol: Symbol, layerId: string): Layer | undefined {
  return symbol.layers.find(l => l.id === layerId)
}

export function activeKeyframe(layer: Layer, f: number): KeyframeSpan | undefined {
  for (const span of layer.spans) {
    if (span.type !== 'keyframe') continue
    if (f >= span.start && f < span.start + span.length) return span
  }
  return undefined
}

/**
 * Resolve which keyframe an Inspector edit at frame `f` should write to.
 *
 * - If `f` sits on a keyframe span, that's the edit target.
 * - If `f` sits inside a tween span, route edits to the tween's `from`
 *   keyframe. This matches what the Inspector shows (authored state for
 *   that segment) and keeps read + write symmetric so number inputs
 *   don't display one thing and mutate another.
 */
export function editKeyframe(layer: Layer, f: number): KeyframeSpan | undefined {
  const covering = activeKeyframe(layer, f)
  if (covering) return covering
  for (const span of layer.spans) {
    if (span.type !== 'tween') continue
    if (f >= span.start && f < span.start + span.length) {
      const from = layer.spans.find(sp => sp.id === span.fromKeyframeId)
      return from && from.type === 'keyframe' ? from : undefined
    }
  }
  return undefined
}

/**
 * Walk the doc to find which (symbol/layer/keyframe) holds `nodeId`.
 *
 * PREFER `locateNodeAt` when rendering or editing at a specific frame —
 * this function returns the FIRST keyframe that contains the node,
 * which is fine for structural questions ("what layer is this on?")
 * but NOT for value display. Reading with `locateNode` + writing with
 * `editKeyframe(selectedFrame)` was the root cause of the "rotation /
 * cornerRadius / opacity / letter-spacing only work on first frame"
 * class of bugs — the input showed keyframe 1's value while writes
 * landed on the active keyframe, so edits appeared to do nothing.
 */
export function locateNode(doc: Document, symbolId: string, nodeId: string) {
  const sym = doc.symbols[symbolId]
  if (!sym) return null
  for (const layer of sym.layers) {
    for (const span of layer.spans) {
      if (span.type !== 'keyframe') continue
      for (const node of span.nodes) {
        if (node.id === nodeId) return { sym, layer, span, node }
      }
    }
  }
  return null
}

/**
 * Like `locateNode`, but returns the node as it appears on the keyframe
 * covering `frame` (or the `from` keyframe of a covering tween).
 * This is the correct lookup for Inspector display — the number inputs
 * should show the values being authored at the current frame, not the
 * first-keyframe fallback.
 *
 * Returns `null` if the node only exists on keyframes that don't cover
 * (or lead into) the given frame — the caller should render nothing.
 */
export function locateNodeAt(doc: Document, symbolId: string, nodeId: string, frame: number) {
  const sym = doc.symbols[symbolId]
  if (!sym) return null
  for (const layer of sym.layers) {
    const kf = editKeyframe(layer, frame)
    if (!kf) continue
    const node = kf.nodes.find(n => n.id === nodeId)
    if (node) return { sym, layer, span: kf, node }
  }
  return null
}

/** AABB hit-test for a transformed display node. Ignores rotation for v0.2.
    Instances are hit-tested by their `bounds` same as other node kinds;
    older instances created before this field existed are skipped. */
export function nodeContainsPoint(node: DisplayNode, x: number, y: number): boolean {
  if (!node.transform.visible || node.transform.alpha <= 0.02) return false
  if (node.kind === 'instance' && !node.bounds) return false
  const t = node.transform
  const b = node.bounds
  const lx = (x - t.x) / (t.scaleX || 1)
  const ly = (y - t.y) / (t.scaleY || 1)
  return lx >= b.x && lx <= b.x + b.width && ly >= b.y && ly <= b.y + b.height
}

// ─── Internal helpers ────────────────────────────────────────────

function withSymbol(doc: Document, symbolId: string, fn: (s: Symbol) => Symbol): Document {
  const sym = doc.symbols[symbolId]
  if (!sym) return doc
  return { ...doc, symbols: { ...doc.symbols, [symbolId]: fn(sym) } }
}

function withLayer(sym: Symbol, layerId: string, fn: (l: Layer) => Layer): Symbol {
  return { ...sym, layers: sym.layers.map(l => (l.id === layerId ? fn(l) : l)) }
}

function sortSpans(spans: FrameSpan[]): FrameSpan[] {
  return [...spans].sort((a, b) => a.start - b.start)
}

function pushUndo(get: () => AppState, set: (p: Partial<AppState>) => void, name: string, before: Document, after: Document) {
  set({
    doc: after, dirty: true,
    undoStack: [...get().undoStack, { name, before, after }],
    redoStack: [],
  })
}

// ─── Store ───────────────────────────────────────────────────────

const seed = newDocument('Untitled')

function initialTheme(): ThemeMode {
  if (typeof window === 'undefined') return 'dark'
  try {
    const saved = window.localStorage.getItem('flash2026.theme')
    if (saved === 'light' || saved === 'dark') return saved
  } catch { /* localStorage unavailable */ }
  return window.matchMedia?.('(prefers-color-scheme: light)').matches ? 'light' : 'dark'
}

function persistTheme(t: ThemeMode): void {
  try { window.localStorage.setItem('flash2026.theme', t) } catch { /* ignore */ }
}

function loadBoolPref(key: string, fallback: boolean): boolean {
  if (typeof window === 'undefined') return fallback
  try {
    const v = window.localStorage.getItem(key)
    if (v === '1') return true
    if (v === '0') return false
  } catch { /* ignore */ }
  return fallback
}
function persistBoolPref(key: string, v: boolean): void {
  try { window.localStorage.setItem(key, v ? '1' : '0') } catch { /* ignore */ }
}
function loadNumPref(key: string, fallback: number): number {
  if (typeof window === 'undefined') return fallback
  try {
    const v = window.localStorage.getItem(key)
    const n = Number(v)
    if (Number.isFinite(n) && n > 0) return n
  } catch { /* ignore */ }
  return fallback
}
function persistNumPref(key: string, v: number): void {
  try { window.localStorage.setItem(key, String(v)) } catch { /* ignore */ }
}

export const useStore = create<AppState>()(
  subscribeWithSelector((set, get) => ({
    theme: initialTheme(),
    setTheme: (t) => { persistTheme(t); set({ theme: t }) },
    toggleTheme: () => {
      const t: ThemeMode = get().theme === 'light' ? 'dark' : 'light'
      persistTheme(t); set({ theme: t })
    },

    showGrid:    loadBoolPref('flash2026.showGrid',    false),
    toggleGrid:  () => { const next = !get().showGrid;   persistBoolPref('flash2026.showGrid', next);   set({ showGrid: next }) },
    gridSize:    loadNumPref('flash2026.gridSize',     10),
    setGridSize: (n) => { const v = Math.max(2, Math.round(n)); persistNumPref('flash2026.gridSize', v); set({ gridSize: v }) },
    snapEnabled: loadBoolPref('flash2026.snapEnabled', true),
    toggleSnap:  () => { const next = !get().snapEnabled; persistBoolPref('flash2026.snapEnabled', next); set({ snapEnabled: next }) },
    activeSnapGuides: [],
    setActiveSnapGuides: (g) => set({ activeSnapGuides: g }),

    // Console — volatile; not persisted. Appends run through a
    // rolling-buffer cap so a runaway script doesn't leak memory.
    consoleOpen: false,
    toggleConsole:   () => set(s => ({ consoleOpen: !s.consoleOpen })),
    setConsoleOpen:  (on) => set({ consoleOpen: on }),
    consoleLog: [],
    appendConsoleLog: (level, text) => set(s => {
      const entry: ConsoleEntry = {
        id: `c${++consoleIdCounter}`,
        time: Date.now(),
        level,
        text,
      }
      const next = s.consoleLog.length >= CONSOLE_LOG_CAP
        ? [...s.consoleLog.slice(-CONSOLE_LOG_CAP + 1), entry]
        : [...s.consoleLog, entry]
      return { consoleLog: next }
    }),
    clearConsole: () => set({ consoleLog: [] }),

    onionSkinOn:     loadBoolPref('flash2026.onionSkinOn', false),
    toggleOnionSkin: () => { const next = !get().onionSkinOn; persistBoolPref('flash2026.onionSkinOn', next); set({ onionSkinOn: next }) },
    onionBefore:     loadNumPref('flash2026.onionBefore', 2),
    onionAfter:      loadNumPref('flash2026.onionAfter', 0),
    setOnionRange:   (before, after) => {
      const b = Math.max(0, Math.min(10, Math.round(before)))
      const a = Math.max(0, Math.min(10, Math.round(after)))
      persistNumPref('flash2026.onionBefore', b)
      persistNumPref('flash2026.onionAfter', a)
      set({ onionBefore: b, onionAfter: a })
    },

    doc: seed,
    filePath: null,
    dirty: false,

    selectedSymbolId: seed.rootSymbolId,
    selectedLayerId: seed.symbols[seed.rootSymbolId].layers[1]?.id ?? null,
    selectedFrame: 1,
    selectedNodeIds: [],
    selectedScriptSpanId: null,
    selectedTweenSpanId:  null,
    editingTextNodeId:    null,
    cropEditingBitmapId:  null,

    activeTool: 'select',
    fillColor: '#2E9BFA',
    strokeColor: '#0e0e0e',
    strokeWidth: 1,

    isPlaying: false,
    playhead: 1,

    stageZoom: 1,
    stageFit:  true,

    clipboard: [],

    undoStack: [],
    redoStack: [],

    loadDocument: (doc, filePath = null) =>
      set({
        doc, filePath, dirty: false,
        selectedSymbolId: doc.rootSymbolId,
        selectedLayerId: doc.symbols[doc.rootSymbolId]?.layers[1]?.id ?? null,
        selectedFrame: 1,
        selectedNodeIds: [],
        selectedScriptSpanId: null,
        selectedTweenSpanId:  null,
        editingTextNodeId: null,
        cropEditingBitmapId: null,
        playhead: 1, isPlaying: false,
        undoStack: [], redoStack: [],
      }),

    newProject: () => get().loadDocument(newDocument('Untitled')),

    setActiveTool:    (t) => set({ activeTool: t }),
    setFillColor:     (c) => set({ fillColor: c }),
    setStrokeColor:   (c) => set({ strokeColor: c }),
    setSelectedLayer: (id) => set({ selectedLayerId: id }),
    setSelectedFrame: (f) => set({ selectedFrame: Math.max(1, Math.floor(f)), playhead: Math.max(1, Math.floor(f)) }),
    setSelectedNodes: (ids) => set({ selectedNodeIds: ids }),
    setSelectedScriptSpan: (id) => set({ selectedScriptSpanId: id }),
    setSelectedTweenSpan:  (id) => set({ selectedTweenSpanId: id }),
    setTweenEase: (spanId, ease) => {
      const before = get().doc
      const after = withSymbol(before, get().selectedSymbolId, (s) => ({
        ...s,
        layers: s.layers.map(l => ({
          ...l,
          spans: l.spans.map(sp =>
            sp.id === spanId && sp.type === 'tween' ? { ...sp, ease } : sp
          ),
        })),
      }))
      pushUndo(get, set, 'setTweenEase', before, after)
    },
    setEditingText:        (id) => set({ editingTextNodeId: id }),
    setCropEditingBitmap:  (id) => set({ cropEditingBitmapId: id }),
    setPlayhead:  (f) => set({ playhead: Math.max(1, f) }),
    setPlaying:   (p) => set({ isPlaying: p }),
    togglePlaying:( ) => set((s) => ({ isPlaying: !s.isPlaying })),

    setStageZoom: (z) => set({ stageZoom: Math.max(0.05, Math.min(16, z)), stageFit: false }),
    setStageFit:  (fit) => set({ stageFit: fit }),
    updateStage:  (patch) => {
      const before = get().doc
      let after = { ...before, stage: { ...before.stage, ...patch } }
      // The root symbol carries its own `fps` field (same as nested
      // MovieClips), and the Playhead getter prefers the symbol's fps
      // over `doc.stage.fps` — so updating only the stage would leave
      // the root symbol stuck on its initial 24fps. Sync the two
      // whenever fps changes so the Inspector's number input
      // actually takes effect. Testing.md bug 8.
      if (patch.fps != null) {
        const root = after.symbols[after.rootSymbolId]
        if (root) {
          after = {
            ...after,
            symbols: {
              ...after.symbols,
              [after.rootSymbolId]: { ...root, fps: patch.fps },
            },
          }
        }
      }
      // Responsive anchors — when the stage dims change, shift every
      // anchored node's x/y so it stays pinned to its anchor edge or
      // centre. Runs across the ROOT symbol only (nested MovieClips
      // have their own stages + their own resize path). Nodes with
      // no anchor keep their coords — implicit { left, top }.
      const dw = (patch.width  != null ? patch.width  : before.stage.width)  - before.stage.width
      const dh = (patch.height != null ? patch.height : before.stage.height) - before.stage.height
      if (dw !== 0 || dh !== 0) {
        const shiftX = (a?: Anchor) => {
          if (!a) return 0
          if (a.x === 'right')  return dw
          if (a.x === 'center') return dw / 2
          return 0
        }
        const shiftY = (a?: Anchor) => {
          if (!a) return 0
          if (a.y === 'bottom') return dh
          if (a.y === 'center') return dh / 2
          return 0
        }
        const rootId = after.rootSymbolId
        const root = after.symbols[rootId]
        if (root) {
          const newRoot = {
            ...root,
            layers: root.layers.map(l => ({
              ...l,
              spans: l.spans.map(sp => {
                if (sp.type !== 'keyframe') return sp
                return {
                  ...sp,
                  nodes: sp.nodes.map(n => {
                    const a = n.transform.anchor
                    if (!a) return n
                    const sx = shiftX(a), sy = shiftY(a)
                    if (sx === 0 && sy === 0) return n
                    return {
                      ...n,
                      transform: { ...n.transform, x: n.transform.x + sx, y: n.transform.y + sy },
                    }
                  }),
                }
              }),
            })),
          }
          after = { ...after, symbols: { ...after.symbols, [rootId]: newRoot } }
        }
      }
      pushUndo(get, set, 'updateStage', before, after)
    },

    renameDocument: (name) => {
      const trimmed = name.trim()
      if (!trimmed) return
      const before = get().doc
      if (before.name === trimmed) return
      const after = { ...before, name: trimmed }
      pushUndo(get, set, 'renameDocument', before, after)
    },

    // ─── Symbols / MovieClips ──────────────────────────────────

    addSymbol: (name) => {
      const before = get().doc
      const id = newId()
      const fps = before.stage.fps || 24
      const sym: Symbol = {
        id,
        name: name || `Symbol ${Object.keys(before.symbols).length}`,
        type: 'MovieClip',
        fps,
        totalFrames: 60,
        // Default component size — buttons / small widgets shouldn't
        // get a full document-sized canvas. User can edit via the
        // Inspector when editing this symbol.
        stage: { width: 200, height: 150 },
        layers: [{
          id: newId(),
          name: 'Layer 1',
          kind: 'normal',
          visible: true, locked: false,
          spans: [{ type: 'keyframe', id: newId(), start: 1, length: 60, nodes: [] }],
        }],
      }
      const after = { ...before, symbols: { ...before.symbols, [id]: sym } }
      pushUndo(get, set, 'addSymbol', before, after)
      return id
    },

    setNodeAnchor: (nodeId, anchor) => {
      const before = get().doc
      const frame = get().selectedFrame
      const after = withSymbol(before, get().selectedSymbolId, (sym) => ({
        ...sym,
        layers: sym.layers.map((layer) => {
          const kf = editKeyframe(layer, frame)
          if (!kf || !kf.nodes.some(n => n.id === nodeId)) return layer
          return {
            ...layer,
            spans: layer.spans.map((span) =>
              span.id === kf.id && span.type === 'keyframe'
                ? { ...span, nodes: span.nodes.map(n => {
                    if (n.id !== nodeId) return n
                    const nextTransform: Transform = anchor
                      ? { ...n.transform, anchor }
                      : (() => { const t = { ...n.transform }; delete (t as Partial<Transform>).anchor; return t })()
                    return { ...n, transform: nextTransform }
                  }) }
                : span
            ),
          }
        }),
      }))
      pushUndo(get, set, 'setNodeAnchor', before, after)
    },

    setExportResponsive: (on) => {
      const before = get().doc
      const prev = before.settings?.export ?? {}
      if (!!prev.responsive === !!on) return
      const after: Document = {
        ...before,
        settings: { ...before.settings, export: { ...prev, responsive: !!on } },
      }
      pushUndo(get, set, 'setExportResponsive', before, after)
    },

    updateSymbolStage: (symbolId, patch) => {
      const before = get().doc
      const sym = before.symbols[symbolId]
      if (!sym) return
      const cur = sym.stage ?? { width: before.stage.width, height: before.stage.height }
      const next = { ...cur, ...patch }
      const newSym: Symbol = { ...sym, stage: next }
      // When a symbol's stage resizes, re-sync the bounds on every
      // instance referencing it across the whole document. Instance
      // bounds drive hit-testing + the selection overlay.
      const after: Document = {
        ...before,
        symbols: Object.fromEntries(
          Object.entries(before.symbols).map(([id, s]) => {
            if (id === symbolId) return [id, newSym]
            const layers = s.layers.map(l => ({
              ...l,
              spans: l.spans.map(sp => {
                if (sp.type !== 'keyframe') return sp
                return {
                  ...sp,
                  nodes: sp.nodes.map(n => {
                    if (n.kind !== 'instance' || n.symbolId !== symbolId) return n
                    return { ...n, bounds: { x: 0, y: 0, width: next.width, height: next.height } }
                  }),
                }
              }),
            }))
            return [id, { ...s, layers }]
          })
        ),
      }
      pushUndo(get, set, 'updateSymbolStage', before, after)
    },

    setSymbolTotalFrames: (symbolId, totalFrames) => {
      const n = Math.max(1, Math.floor(totalFrames))
      const before = get().doc
      const sym = before.symbols[symbolId]
      if (!sym || sym.totalFrames === n) return
      // Trim every span that overhangs the new end. Keyframes get
      // their length clipped; tweens whose range extends past the end
      // are shortened. Spans whose `start` >= n are dropped entirely.
      const newSym: Symbol = {
        ...sym,
        totalFrames: n,
        layers: sym.layers.map(layer => {
          const keptSpans = layer.spans
            .filter(sp => sp.start <= n)
            .map(sp => {
              const end = sp.start + sp.length
              if (end <= n + 1) return sp
              return { ...sp, length: Math.max(1, n - sp.start + 1) }
            })
          // Guarantee at least one keyframe per layer so the layer is
          // still editable after shrinking below all of its keyframes.
          const hasKf = keptSpans.some(s => s.type === 'keyframe')
          return { ...layer, spans: hasKf
            ? keptSpans
            : [{ type: 'keyframe', id: newId(), start: 1, length: 1, nodes: [] }, ...keptSpans]
          }
        }),
      }
      const after = { ...before, symbols: { ...before.symbols, [symbolId]: newSym } }
      // If the playhead was past the new end, clamp it.
      if (symbolId === get().selectedSymbolId) {
        const ph = get().playhead
        if (ph > n) set({ playhead: n, selectedFrame: n })
      }
      pushUndo(get, set, 'setSymbolTotalFrames', before, after)
    },

    addButtonSymbol: (name) => {
      const before = get().doc
      const id = newId()
      const fps = before.stage.fps || 24
      const mkKf = (start: number, label: string): KeyframeSpan => ({
        type: 'keyframe', id: newId(),
        start, length: 1, nodes: [], label,
      })
      const sym: Symbol = {
        id,
        name: name || `Button ${Object.keys(before.symbols).length}`,
        type: 'Button',
        fps,
        totalFrames: 4,
        stage: { width: 120, height: 40 },
        layers: [{
          id: newId(),
          name: 'Button',
          kind: 'normal',
          visible: true, locked: false,
          spans: [
            mkKf(1, 'Up'),
            mkKf(2, 'Over'),
            mkKf(3, 'Down'),
            mkKf(4, 'Hit'),
          ],
        }],
      }
      const after = { ...before, symbols: { ...before.symbols, [id]: sym } }
      pushUndo(get, set, 'addButtonSymbol', before, after)
      return id
    },

    enterSymbol: (symbolId) => {
      const sym = get().doc.symbols[symbolId]
      if (!sym) return
      set({
        selectedSymbolId: symbolId,
        selectedLayerId: sym.layers[0]?.id ?? null,
        selectedFrame: 1,
        playhead: 1,
        isPlaying: false,
        selectedNodeIds: [],
        editingTextNodeId: null,
        cropEditingBitmapId: null,
        selectedScriptSpanId: null,
      })
    },

    placeInstance: (symbolId) => {
      const s = get()
      if (!s.selectedLayerId) return null
      const target = s.doc.symbols[symbolId]
      if (!target) return null
      // Prevent dropping a symbol into itself — instant infinite render.
      if (symbolId === s.selectedSymbolId) return null
      const id = newId()
      // Pick a sensible bbox for the instance: the referenced symbol's
      // stage size if it set one, otherwise the doc stage. Instance
      // sits centered at the parent stage's midpoint.
      const w = target.stage?.width  ?? s.doc.stage.width
      const h = target.stage?.height ?? s.doc.stage.height
      const node = {
        kind: 'instance' as const,
        id,
        symbolId,
        transform: {
          ...IDENTITY_TRANSFORM,
          x: s.doc.stage.width  / 2 - w / 2,
          y: s.doc.stage.height / 2 - h / 2,
        },
        bounds: { x: 0, y: 0, width: w, height: h },
      }
      const before = s.doc
      const after = withSymbol(before, s.selectedSymbolId, (sym) =>
        withLayer(sym, s.selectedLayerId!, (layer) => {
          const kf = activeKeyframe(layer, s.selectedFrame)
          if (!kf) {
            const newKf: KeyframeSpan = {
              type: 'keyframe', id: newId(),
              start: s.selectedFrame, length: 1, nodes: [node],
            }
            return { ...layer, spans: sortSpans([...layer.spans, newKf]) }
          }
          return { ...layer, spans: layer.spans.map(sp => sp.id === kf.id ? { ...kf, nodes: [...kf.nodes, node] } : sp) }
        })
      )
      pushUndo(get, set, 'placeInstance', before, after)
      set({ selectedNodeIds: [id] })
      return id
    },

    convertToSymbol: (name) => {
      const s = get()
      if (s.selectedNodeIds.length === 0) return null
      const sym = s.doc.symbols[s.selectedSymbolId]
      if (!sym) return null
      const layer = sym.layers.find(l => l.id === s.selectedLayerId)
      if (!layer) return null
      const kf = activeKeyframe(layer, s.selectedFrame)
      if (!kf) return null
      const ids = new Set(s.selectedNodeIds)
      const nodesToMove = kf.nodes.filter(n => ids.has(n.id))
      if (nodesToMove.length === 0) return null
      // Compute the selection origin — the new symbol's content is
      // rebased so that origin becomes (0, 0) inside the symbol. The
      // instance then sits at that origin on the parent stage, so
      // visuals don't jump.
      const minX = Math.min(...nodesToMove.map(n => n.transform.x))
      const minY = Math.min(...nodesToMove.map(n => n.transform.y))
      // Fit the new symbol's stage to the selection bbox so the
      // symbol canvas matches what's inside. AABB is approximate —
      // we don't account for rotation yet.
      let maxX = -Infinity, maxY = -Infinity
      for (const n of nodesToMove) {
        if (n.kind === 'instance') continue
        const w = 'bounds' in n ? n.bounds.width  * Math.abs(n.transform.scaleX || 1) : 0
        const hh = 'bounds' in n ? n.bounds.height * Math.abs(n.transform.scaleY || 1) : 0
        if (n.transform.x + w > maxX) maxX = n.transform.x + w
        if (n.transform.y + hh > maxY) maxY = n.transform.y + hh
      }
      const innerW = Math.max(1, Number.isFinite(maxX) ? maxX - minX : 200)
      const innerH = Math.max(1, Number.isFinite(maxY) ? maxY - minY : 150)
      const innerNodes = nodesToMove.map(n => ({
        ...n,
        transform: { ...n.transform, x: n.transform.x - minX, y: n.transform.y - minY },
      }))
      const newSymId = newId()
      const newSym: Symbol = {
        id: newSymId,
        name: name || `Symbol ${Object.keys(s.doc.symbols).length}`,
        type: 'MovieClip',
        fps: sym.fps,
        totalFrames: 60,
        stage: { width: innerW, height: innerH },
        layers: [{
          id: newId(),
          name: 'Layer 1',
          kind: 'normal',
          visible: true, locked: false,
          spans: [{
            type: 'keyframe', id: newId(),
            start: 1, length: 60, nodes: innerNodes,
          }],
        }],
      }
      const instanceId = newId()
      const instance: DisplayNode = {
        kind: 'instance',
        id: instanceId,
        symbolId: newSymId,
        transform: { ...IDENTITY_TRANSFORM, x: minX, y: minY },
        bounds: { x: 0, y: 0, width: innerW, height: innerH },
      }
      const before = s.doc
      const after: Document = {
        ...before,
        symbols: {
          ...before.symbols,
          [newSymId]: newSym,
          [s.selectedSymbolId]: {
            ...sym,
            layers: sym.layers.map(l => l.id !== layer.id ? l : ({
              ...l,
              spans: l.spans.map(sp =>
                (sp.id === kf.id && sp.type === 'keyframe')
                  ? { ...sp, nodes: [...sp.nodes.filter(n => !ids.has(n.id)), instance] }
                  : sp
              ),
            })),
          },
        },
      }
      pushUndo(get, set, 'convertToSymbol', before, after)
      set({ selectedNodeIds: [instanceId] })
      return newSymId
    },

    breakApartInstances: () => {
      const s = get()
      const ids = new Set(s.selectedNodeIds)
      if (ids.size === 0) return 0
      const sym = s.doc.symbols[s.selectedSymbolId]
      if (!sym) return 0
      const layer = sym.layers.find(l => l.id === s.selectedLayerId)
      if (!layer) return 0
      const kf = activeKeyframe(layer, s.selectedFrame)
      if (!kf) return 0
      // For each selected SymbolInstance, build the set of replacement
      // nodes (from the referenced symbol's frame-1 keyframe, rebased
      // by the instance's x/y).
      let broken = 0
      const before = s.doc
      const newSelection: string[] = []
      const after = withSymbol(before, s.selectedSymbolId, (sx) => ({
        ...sx,
        layers: sx.layers.map(l => {
          if (l.id !== layer.id) return l
          return {
            ...l,
            spans: l.spans.map(span => {
              if (span.id !== kf.id || span.type !== 'keyframe') return span
              const newNodes: DisplayNode[] = []
              for (const n of span.nodes) {
                if (!(ids.has(n.id) && n.kind === 'instance')) {
                  newNodes.push(n)
                  continue
                }
                const target = before.symbols[n.symbolId]
                if (!target) { newNodes.push(n); continue }
                // Pull frame-1 content from every layer inside the symbol.
                let replaced = 0
                for (const innerLayer of target.layers) {
                  const innerKf = innerLayer.spans.find(ip => ip.type === 'keyframe') as KeyframeSpan | undefined
                  if (!innerKf) continue
                  for (const innerNode of innerKf.nodes) {
                    const copy: DisplayNode = { ...innerNode, id: newId() } as DisplayNode
                    // Offset by the instance's position so visuals
                    // stay where they were on stage.
                    const dx = n.transform.x
                    const dy = n.transform.y
                    copy.transform = {
                      ...innerNode.transform,
                      x: innerNode.transform.x + dx,
                      y: innerNode.transform.y + dy,
                      // Scale / rotation compose naively — good enough
                      // when the instance has identity transform aside
                      // from position. Rotated / scaled instances fall
                      // back to the original transform.
                      scaleX: innerNode.transform.scaleX * n.transform.scaleX,
                      scaleY: innerNode.transform.scaleY * n.transform.scaleY,
                    }
                    // Preserve instanceName via copied node's — unless it
                    // would collide with a sibling, in which case drop it.
                    if (copy.instanceName && span.nodes.some(x => x.instanceName === copy.instanceName)) {
                      copy.instanceName = undefined
                    }
                    newNodes.push(copy)
                    newSelection.push(copy.id)
                    replaced++
                  }
                }
                if (replaced > 0) broken++
              }
              return { ...span, nodes: newNodes }
            }),
          }
        }),
      }))
      if (broken === 0) return 0
      pushUndo(get, set, 'breakApartInstances', before, after)
      set({ selectedNodeIds: newSelection })
      return broken
    },

    // ─── Shapes & text ─────────────────────────────────────────

    addShape: (layerId, shapeInput) => {
      const before = get().doc
      const id = newId()
      const shape: ShapeNode = { ...shapeInput, kind: 'shape', id }
      const after = withSymbol(before, get().selectedSymbolId, (sym) =>
        withLayer(sym, layerId, (layer) => {
          const kf = activeKeyframe(layer, get().selectedFrame)
          if (!kf) {
            const newKf: KeyframeSpan = {
              type: 'keyframe', id: newId(),
              start: get().selectedFrame, length: 1, nodes: [shape],
            }
            return { ...layer, spans: sortSpans([...layer.spans, newKf]) }
          }
          return { ...layer, spans: layer.spans.map(s => s.id === kf.id ? { ...kf, nodes: [...kf.nodes, shape] } : s) }
        })
      )
      pushUndo(get, set, 'addShape', before, after)
      set({ selectedNodeIds: [id] })
      return id
    },

    addAsset: async (file) => {
      // Read as base64 data URL so the bytes travel inside the doc JSON
      // without a separate file sidecar. This is fine up to a few MB;
      // larger assets will want a separate attachments store later.
      const dataUrl = await fileToDataUrl(file)
      const id = newId()
      // Infer asset kind from mime so audio / video / image all flow
      // through a single importer.
      const mime = file.type || ''
      const kind: Asset['kind'] =
        mime.startsWith('audio/') ? 'audio' :
        mime.startsWith('video/') ? 'video' :
        mime.startsWith('font/')  ? 'font'  :
        'bitmap'
      const asset: Asset = {
        id,
        name: file.name || 'asset',
        kind,
        mimeType: mime || 'application/octet-stream',
        data: dataUrl,
      }
      const before = get().doc
      const after = { ...before, assets: { ...before.assets, [id]: asset } }
      // Assets aren't on the undo stack for now — they're a cache, not
      // a creative act on their own. The bitmap NODE is what the user
      // drags around; that mutation pushes undo.
      set({ doc: after, dirty: true })
      return id
    },

    addBitmap: (layerId, assetId, at, size) => {
      const before = get().doc
      const id = newId()
      const node: BitmapNode = {
        kind: 'bitmap',
        id,
        assetId,
        transform: { ...IDENTITY_TRANSFORM, x: at.x, y: at.y },
        bounds: { x: 0, y: 0, width: size.width, height: size.height },
      }
      const after = withSymbol(before, get().selectedSymbolId, (sym) =>
        withLayer(sym, layerId, (layer) => {
          const kf = activeKeyframe(layer, get().selectedFrame)
          if (!kf) {
            const newKf: KeyframeSpan = {
              type: 'keyframe', id: newId(),
              start: get().selectedFrame, length: 1, nodes: [node],
            }
            return { ...layer, spans: sortSpans([...layer.spans, newKf]) }
          }
          return { ...layer, spans: layer.spans.map(s => s.id === kf.id ? { ...kf, nodes: [...kf.nodes, node] } : s) }
        })
      )
      pushUndo(get, set, 'addBitmap', before, after)
      set({ selectedNodeIds: [id] })
      return id
    },

    addVideo: (layerId, assetId, at, size) => {
      const before = get().doc
      const id = newId()
      const node: VideoNode = {
        kind: 'video',
        id,
        assetId,
        transform: { ...IDENTITY_TRANSFORM, x: at.x, y: at.y },
        bounds: { x: 0, y: 0, width: size.width, height: size.height },
        loop: true,
        muted: true,
        volume: 1,
      }
      const after = withSymbol(before, get().selectedSymbolId, (sym) =>
        withLayer(sym, layerId, (layer) => {
          const kf = activeKeyframe(layer, get().selectedFrame)
          if (!kf) {
            const newKf: KeyframeSpan = {
              type: 'keyframe', id: newId(),
              start: get().selectedFrame, length: 1, nodes: [node],
            }
            return { ...layer, spans: sortSpans([...layer.spans, newKf]) }
          }
          return { ...layer, spans: layer.spans.map(s => s.id === kf.id ? { ...kf, nodes: [...kf.nodes, node] } : s) }
        })
      )
      pushUndo(get, set, 'addVideo', before, after)
      set({ selectedNodeIds: [id] })
      return id
    },

    addText: (layerId, textInput) => {
      const before = get().doc
      const id = newId()
      // Always seed bounds from the measured text so selection handles
      // wrap the glyphs immediately — don't trust the caller's bounds.
      // Measure against the full style bundle (weight/italic/spacing)
      // so nodes created with non-default styles fit on creation.
      const probe: TextNode = { ...textInput, kind: 'text', id, bounds: { x: 0, y: 0, width: 0, height: 0 } }
      const node: TextNode = { ...probe, bounds: measureTextNode(probe) }
      const after = withSymbol(before, get().selectedSymbolId, (sym) =>
        withLayer(sym, layerId, (layer) => {
          const kf = activeKeyframe(layer, get().selectedFrame)
          if (!kf) {
            const newKf: KeyframeSpan = {
              type: 'keyframe', id: newId(),
              start: get().selectedFrame, length: 1, nodes: [node],
            }
            return { ...layer, spans: sortSpans([...layer.spans, newKf]) }
          }
          return { ...layer, spans: layer.spans.map(s => s.id === kf.id ? { ...kf, nodes: [...kf.nodes, node] } : s) }
        })
      )
      pushUndo(get, set, 'addText', before, after)
      set({ selectedNodeIds: [id] })
      return id
    },

    updateNodeTransform: (nodeId, patch) => {
      const before = get().doc
      const frame = get().selectedFrame
      const after = withSymbol(before, get().selectedSymbolId, (sym) => ({
        ...sym,
        layers: sym.layers.map((layer) => {
          // editKeyframe routes mid-tween writes to the from-keyframe
          // so the Inspector's display and the write target stay in
          // lockstep — fixes "rotation / opacity / letter-spacing only
          // work on the first keyframe" from testing.md.
          const kf = editKeyframe(layer, frame)
          if (!kf) return layer
          if (!kf.nodes.some(n => n.id === nodeId)) return layer
          return {
            ...layer,
            spans: layer.spans.map((span) =>
              span.id === kf.id && span.type === 'keyframe'
                ? { ...span, nodes: span.nodes.map(n =>
                    n.id === nodeId ? { ...n, transform: { ...n.transform, ...patch } } : n
                  ) }
                : span
            ),
          }
        }),
      }))
      pushUndo(get, set, 'updateNodeTransform', before, after)
    },

    updateShapePath: (nodeId, d, bounds) => {
      const before = get().doc
      const frame = get().selectedFrame
      const after = withSymbol(before, get().selectedSymbolId, (sym) => ({
        ...sym,
        layers: sym.layers.map((layer) => {
          const kf = editKeyframe(layer, frame)
          if (!kf || !kf.nodes.some(n => n.id === nodeId)) return layer
          return {
            ...layer,
            spans: layer.spans.map((span) =>
              span.id === kf.id && span.type === 'keyframe'
                ? { ...span, nodes: span.nodes.map(n =>
                    n.id === nodeId && n.kind === 'shape' ? { ...n, d, bounds } : n
                  ) }
                : span
            ),
          }
        }),
      }))
      pushUndo(get, set, 'updateShapePath', before, after)
    },

    updateShapeStyle: (nodeId, patch) => {
      const before = get().doc
      const frame = get().selectedFrame
      const after = withSymbol(before, get().selectedSymbolId, (sym) => ({
        ...sym,
        layers: sym.layers.map((layer) => {
          const kf = editKeyframe(layer, frame)
          if (!kf || !kf.nodes.some(n => n.id === nodeId)) return layer
          return {
            ...layer,
            spans: layer.spans.map((span) => {
              if (span.id !== kf.id || span.type !== 'keyframe') return span
              return {
                ...span,
                nodes: span.nodes.map(n => {
                  if (n.id !== nodeId || n.kind !== 'shape') return n
                  const updated: ShapeNode = { ...n, ...patch }
                  // Rect corner radius requires regenerating the path.
                  if (
                    patch.cornerRadius !== undefined &&
                    updated.shapeKind === 'rect'
                  ) {
                    const w = updated.bounds.width
                    const h = updated.bounds.height
                    const r = Math.max(0, Math.min(Math.min(w, h) / 2, patch.cornerRadius ?? 0))
                    updated.d = rectPath(0, 0, w, h, r)
                    updated.cornerRadius = r
                  }
                  return updated
                }),
              }
            }),
          }
        }),
      }))
      pushUndo(get, set, 'updateShapeStyle', before, after)
    },

    updateBitmapProps: (nodeId, patch) => {
      const before = get().doc
      const frame = get().selectedFrame
      const after = withSymbol(before, get().selectedSymbolId, (sym) => ({
        ...sym,
        layers: sym.layers.map((layer) => {
          const kf = editKeyframe(layer, frame)
          if (!kf || !kf.nodes.some(n => n.id === nodeId)) return layer
          return {
            ...layer,
            spans: layer.spans.map(span => {
              if (span.id !== kf.id || span.type !== 'keyframe') return span
              return {
                ...span,
                nodes: span.nodes.map(n =>
                  (n.id === nodeId && n.kind === 'bitmap') ? { ...n, ...patch } : n
                ),
              }
            }),
          }
        }),
      }))
      pushUndo(get, set, 'updateBitmapProps', before, after)
    },

    setNodeEffects: (nodeId, effects) => {
      const before = get().doc
      const frame = get().selectedFrame
      const normalised = effects.length === 0 ? undefined : effects
      const after = withSymbol(before, get().selectedSymbolId, (sym) => ({
        ...sym,
        layers: sym.layers.map((layer) => {
          const kf = editKeyframe(layer, frame)
          if (!kf || !kf.nodes.some(n => n.id === nodeId)) return layer
          return {
            ...layer,
            spans: layer.spans.map(span => {
              if (span.id !== kf.id || span.type !== 'keyframe') return span
              return {
                ...span,
                nodes: span.nodes.map(n => {
                  if (n.id !== nodeId) return n
                  if (n.kind === 'shape' || n.kind === 'text' || n.kind === 'bitmap') {
                    return { ...n, effects: normalised }
                  }
                  return n
                }),
              }
            }),
          }
        }),
      }))
      pushUndo(get, set, 'setNodeEffects', before, after)
    },

    setInstanceName: (nodeId, name) => {
      const before = get().doc
      const trimmed = name.trim()
      const after = withSymbol(before, get().selectedSymbolId, (sym) => ({
        ...sym,
        layers: sym.layers.map((layer) => ({
          ...layer,
          spans: layer.spans.map(span => {
            if (span.type !== 'keyframe') return span
            if (!span.nodes.some(n => n.id === nodeId)) return span
            return {
              ...span,
              nodes: span.nodes.map(n =>
                n.id === nodeId ? { ...n, instanceName: trimmed || undefined } : n
              ),
            }
          }),
        })),
      }))
      pushUndo(get, set, 'setInstanceName', before, after)
    },

    updateTextProps: (nodeId, patch) => {
      const before = get().doc
      const frame = get().selectedFrame
      // Any prop that changes glyph advance or wrapping forces a re-
      // measure. That's everything except `fill` — color doesn't move
      // glyphs around.
      const affectsMetrics =
        patch.text                  !== undefined ||
        patch.fontSize              !== undefined ||
        patch.fontFamily            !== undefined ||
        patch.fontWeight            !== undefined ||
        patch.fontStyle             !== undefined ||
        patch.lineHeight            !== undefined ||
        patch.letterSpacing         !== undefined ||
        patch.textTransform         !== undefined ||
        patch.fontVariationSettings !== undefined
      const after = withSymbol(before, get().selectedSymbolId, (sym) => ({
        ...sym,
        layers: sym.layers.map((layer) => {
          const kf = editKeyframe(layer, frame)
          if (!kf || !kf.nodes.some(n => n.id === nodeId)) return layer
          return {
            ...layer,
            spans: layer.spans.map((span) =>
              span.id === kf.id && span.type === 'keyframe'
                ? { ...span, nodes: span.nodes.map(n => {
                    if (n.id !== nodeId || n.kind !== 'text') return n
                    const merged: TextNode = { ...n, ...patch }
                    if (affectsMetrics) {
                      merged.bounds = measureTextNode(merged)
                    }
                    return merged
                  }) }
                : span
            ),
          }
        }),
      }))
      // Text edits happen on every keystroke; a per-keystroke undo entry
      // would flood the history. Only push undo when something besides
      // text changes (style tweaks from the Inspector).
      const onlyText =
        patch.text !== undefined &&
        patch.fontSize              === undefined &&
        patch.fontFamily            === undefined &&
        patch.fill                  === undefined &&
        patch.fontWeight            === undefined &&
        patch.fontStyle             === undefined &&
        patch.textAlign             === undefined &&
        patch.lineHeight            === undefined &&
        patch.letterSpacing         === undefined &&
        patch.textTransform         === undefined &&
        patch.fontVariationSettings === undefined
      if (onlyText) {
        set({ doc: after, dirty: true })
      } else {
        pushUndo(get, set, 'updateTextProps', before, after)
      }
    },

    alignSelection: (op) => {
      const s = get()
      if (s.selectedNodeIds.length < 2) return
      const ids = new Set(s.selectedNodeIds)
      const sym = s.doc.symbols[s.selectedSymbolId]
      if (!sym) return
      // Collect { id, box } for each selected node using its resolved
      // transform + bounds at the current frame. We read from the
      // active keyframe so edits land on the doc (same pattern as
      // updateNodeTransform).
      type Box = { id: string; x: number; y: number; w: number; h: number; cx: number; cy: number }
      const boxes: Box[] = []
      for (const layer of sym.layers) {
        const kf = editKeyframe(layer, s.selectedFrame)
        if (!kf) continue
        for (const n of kf.nodes) {
          if (!ids.has(n.id) || n.kind === 'instance' && !n.bounds) continue
          if (!('bounds' in n)) continue
          const t = n.transform
          const w = n.bounds.width * Math.abs(t.scaleX || 1)
          const h = n.bounds.height * Math.abs(t.scaleY || 1)
          boxes.push({ id: n.id, x: t.x, y: t.y, w, h, cx: t.x + w / 2, cy: t.y + h / 2 })
        }
      }
      if (boxes.length < 2) return
      if (op === 'distribute-x' && boxes.length < 3) return
      if (op === 'distribute-y' && boxes.length < 3) return

      // Compute the target x/y per node depending on op.
      const patches = new Map<string, { x?: number; y?: number }>()
      if (op === 'left') {
        const edge = Math.min(...boxes.map(b => b.x))
        for (const b of boxes) patches.set(b.id, { x: edge })
      } else if (op === 'right') {
        const edge = Math.max(...boxes.map(b => b.x + b.w))
        for (const b of boxes) patches.set(b.id, { x: edge - b.w })
      } else if (op === 'center-x') {
        const minCx = Math.min(...boxes.map(b => b.cx))
        const maxCx = Math.max(...boxes.map(b => b.cx))
        const target = (minCx + maxCx) / 2
        for (const b of boxes) patches.set(b.id, { x: target - b.w / 2 })
      } else if (op === 'top') {
        const edge = Math.min(...boxes.map(b => b.y))
        for (const b of boxes) patches.set(b.id, { y: edge })
      } else if (op === 'bottom') {
        const edge = Math.max(...boxes.map(b => b.y + b.h))
        for (const b of boxes) patches.set(b.id, { y: edge - b.h })
      } else if (op === 'middle-y') {
        const minCy = Math.min(...boxes.map(b => b.cy))
        const maxCy = Math.max(...boxes.map(b => b.cy))
        const target = (minCy + maxCy) / 2
        for (const b of boxes) patches.set(b.id, { y: target - b.h / 2 })
      } else if (op === 'distribute-x') {
        const sorted = [...boxes].sort((a, b) => a.cx - b.cx)
        const first = sorted[0]; const last = sorted[sorted.length - 1]
        const step = (last.cx - first.cx) / (sorted.length - 1)
        for (let i = 0; i < sorted.length; i++) {
          const target = first.cx + i * step
          patches.set(sorted[i].id, { x: target - sorted[i].w / 2 })
        }
      } else if (op === 'distribute-y') {
        const sorted = [...boxes].sort((a, b) => a.cy - b.cy)
        const first = sorted[0]; const last = sorted[sorted.length - 1]
        const step = (last.cy - first.cy) / (sorted.length - 1)
        for (let i = 0; i < sorted.length; i++) {
          const target = first.cy + i * step
          patches.set(sorted[i].id, { y: target - sorted[i].h / 2 })
        }
      }
      // Write all transforms in a single undo entry.
      const before = s.doc
      const after = withSymbol(before, s.selectedSymbolId, (sx) => ({
        ...sx,
        layers: sx.layers.map(layer => {
          const kf = editKeyframe(layer, s.selectedFrame)
          if (!kf || !kf.nodes.some(n => patches.has(n.id))) return layer
          return {
            ...layer,
            spans: layer.spans.map(span =>
              span.id === kf.id && span.type === 'keyframe'
                ? { ...span, nodes: span.nodes.map(n => {
                    const p = patches.get(n.id)
                    if (!p) return n
                    return { ...n, transform: { ...n.transform, ...p } }
                  }) }
                : span
            ),
          }
        }),
      }))
      pushUndo(get, set, 'alignSelection', before, after)
    },

    moveSelectedBy: (dx, dy) => {
      const ids = new Set(get().selectedNodeIds)
      if (ids.size === 0) return
      const before = get().doc
      const frame = get().selectedFrame
      const after = withSymbol(before, get().selectedSymbolId, (sym) => ({
        ...sym,
        layers: sym.layers.map((layer) => {
          const kf = editKeyframe(layer, frame)
          if (!kf || !kf.nodes.some(n => ids.has(n.id))) return layer
          return {
            ...layer,
            spans: layer.spans.map((span) =>
              span.id === kf.id && span.type === 'keyframe'
                ? { ...span, nodes: span.nodes.map(n =>
                    ids.has(n.id)
                      ? { ...n, transform: { ...n.transform, x: n.transform.x + dx, y: n.transform.y + dy } }
                      : n
                  ) }
                : span
            ),
          }
        }),
      }))
      pushUndo(get, set, 'moveSelectedBy', before, after)
    },

    selectAtPoint: (x, y, additive) => {
      const s = get()
      const sym = getActiveSymbol(s.doc, s.selectedSymbolId)
      const f = s.playhead
      // Walk layers TOP→BOTTOM (sym.layers is rendered in array order; topmost = first)
      for (const layer of sym.layers) {
        if (!layer.visible || layer.locked) continue
        const nodes = resolveLayer(layer, f)
        for (let i = nodes.length - 1; i >= 0; i--) {
          const n = nodes[i]
          if (nodeContainsPoint(n, x, y)) {
            if (additive) {
              // Shift-click: toggle this node in the selection set.
              const cur = new Set(s.selectedNodeIds)
              if (cur.has(n.id)) cur.delete(n.id)
              else cur.add(n.id)
              set({ selectedNodeIds: Array.from(cur), selectedLayerId: layer.id })
            } else {
              set({ selectedNodeIds: [n.id], selectedLayerId: layer.id })
            }
            return n.id
          }
        }
      }
      // Empty click: only clear in non-additive mode so Shift-click on
      // empty canvas doesn't nuke the current selection.
      if (!additive) set({ selectedNodeIds: [] })
      return null
    },

    // ─── Layers ────────────────────────────────────────────────

    addLayer: (name) => {
      const before = get().doc
      const after = withSymbol(before, get().selectedSymbolId, (sym) => {
        const layer: Layer = {
          id: newId(),
          name: name || `Layer ${sym.layers.length + 1}`,
          kind: 'normal', visible: true, locked: false,
          spans: [{
            type: 'keyframe', id: newId(),
            start: 1, length: sym.totalFrames, nodes: [],
          }],
        }
        // Flash convention: Actions stays pinned at the top of the
        // stack. New layers slot in RIGHT BELOW it so art doesn't
        // accidentally cover scripts. If there's no Actions layer,
        // new layers still go to the top as before.
        const layers = [...sym.layers]
        const insertAt = layers[0]?.kind === 'actions' ? 1 : 0
        layers.splice(insertAt, 0, layer)
        return { ...sym, layers }
      })
      pushUndo(get, set, 'addLayer', before, after)
    },

    toggleLayerMask: (layerId) => {
      const before = get().doc
      const after = withSymbol(before, get().selectedSymbolId, (sym) => {
        const idx = sym.layers.findIndex(l => l.id === layerId)
        if (idx === -1) return sym
        const target = sym.layers[idx]
        const layers = [...sym.layers]
        if (target.kind === 'mask') {
          // Revert: this layer → normal, and any consecutive 'masked'
          // layers directly below revert to normal too.
          layers[idx] = { ...target, kind: 'normal' }
          for (let j = idx + 1; j < layers.length; j++) {
            if (layers[j].kind !== 'masked') break
            layers[j] = { ...layers[j], kind: 'normal' }
          }
        } else {
          // Promote: this layer → mask, layer immediately below → masked.
          layers[idx] = { ...target, kind: 'mask' }
          if (idx + 1 < layers.length && layers[idx + 1].kind === 'normal') {
            layers[idx + 1] = { ...layers[idx + 1], kind: 'masked' }
          }
        }
        return { ...sym, layers }
      })
      pushUndo(get, set, 'toggleLayerMask', before, after)
    },

    renameLayer: (layerId, name) => {
      const trimmed = name.trim()
      if (!trimmed) return
      const before = get().doc
      const after = withSymbol(before, get().selectedSymbolId, (sym) => ({
        ...sym,
        layers: sym.layers.map(l => l.id === layerId ? { ...l, name: trimmed } : l),
      }))
      pushUndo(get, set, 'renameLayer', before, after)
    },

    renameSymbol: (symbolId, name) => {
      const trimmed = name.trim()
      if (!trimmed) return
      const before = get().doc
      const sym = before.symbols[symbolId]
      if (!sym || sym.name === trimmed) return
      const after = {
        ...before,
        symbols: { ...before.symbols, [symbolId]: { ...sym, name: trimmed } },
      }
      pushUndo(get, set, 'renameSymbol', before, after)
    },

    deleteLayer: (layerId) => {
      const before = get().doc
      const after = withSymbol(before, get().selectedSymbolId, (sym) => ({
        ...sym, layers: sym.layers.filter(l => l.id !== layerId),
      }))
      pushUndo(get, set, 'deleteLayer', before, after)
      if (get().selectedLayerId === layerId) set({ selectedLayerId: null })
    },

    reorderLayer: (layerId, toIndex) => {
      const before = get().doc
      const after = withSymbol(before, get().selectedSymbolId, (sym) => {
        const fromIndex = sym.layers.findIndex(l => l.id === layerId)
        if (fromIndex === -1) return sym
        const clamped = Math.max(0, Math.min(sym.layers.length - 1, toIndex))
        if (clamped === fromIndex) return sym
        const layers = [...sym.layers]
        const [moved] = layers.splice(fromIndex, 1)
        layers.splice(clamped, 0, moved)
        return { ...sym, layers }
      })
      pushUndo(get, set, 'reorderLayer', before, after)
    },

    // ─── Frame mutations ───────────────────────────────────────

    insertKeyframe: (layerId, frame) => {
      const before = get().doc
      const after = withSymbol(before, get().selectedSymbolId, (sym) =>
        withLayer(sym, layerId, (layer) => {
          const existing = activeKeyframe(layer, frame)
          // Copy nodes from the previous keyframe but PRESERVE ids — so
          // when the user later edits this keyframe and creates a tween,
          // the resolver matches start↔end nodes by id.
          const nodes = existing
            ? existing.nodes.map(n => copyNodePreservingId(n))
            : []
          return {
            ...layer,
            spans: splitAndInsertKeyframe(layer.spans, frame, nodes),
          }
        })
      )
      pushUndo(get, set, 'insertKeyframe', before, after)
    },

    insertBlankKeyframe: (layerId, frame) => {
      const before = get().doc
      const after = withSymbol(before, get().selectedSymbolId, (sym) =>
        withLayer(sym, layerId, (layer) => ({
          ...layer,
          spans: splitAndInsertKeyframe(layer.spans, frame, []),
        }))
      )
      pushUndo(get, set, 'insertBlankKeyframe', before, after)
    },

    extendFrame: (layerId, frame) => {
      const before = get().doc
      const after = withSymbol(before, get().selectedSymbolId, (sym) =>
        withLayer(sym, layerId, (layer) => {
          const spans = [...layer.spans]
          let latest: KeyframeSpan | null = null
          for (const s of spans) {
            if (s.type === 'keyframe' && s.start <= frame) {
              if (!latest || s.start > latest.start) latest = s
            }
          }
          if (!latest) return layer
          const newLen = frame - latest.start + 1
          if (newLen <= latest.length) return layer
          return {
            ...layer,
            spans: spans.map(s => (s === latest ? { ...latest, length: newLen } : s)),
          }
        })
      )
      pushUndo(get, set, 'extendFrame', before, after)
    },

    // ─── Tween creation ────────────────────────────────────────

    createTweenFromHere: (layerId, frame, ease = 'easeInOutCubic') => {
      const before = get().doc
      const sym = getActiveSymbol(before, get().selectedSymbolId)
      const layer = findLayer(sym, layerId)
      if (!layer) return false

      // Find the keyframe at-or-before `frame`, and the next keyframe after it.
      const kfs = layer.spans.filter((s): s is KeyframeSpan => s.type === 'keyframe').sort((a, b) => a.start - b.start)
      let from: KeyframeSpan | null = null
      let to:   KeyframeSpan | null = null
      for (let i = 0; i < kfs.length; i++) {
        if (kfs[i].start <= frame) from = kfs[i]
        else { to = kfs[i]; break }
      }
      if (!from || !to) return false

      // Already a tween covering this range? Skip.
      const overlap = layer.spans.find(s => s.type === 'tween' && s.fromKeyframeId === from!.id && s.toKeyframeId === to!.id)
      if (overlap) return false

      // Tween covers [from.start+1, to.start-1] inclusive — between the two keyframes.
      const tweenStart = from.start
      const tweenLen = to.start - from.start + 1     // include both endpoints
      const tween: TweenSpan = {
        type: 'tween', id: newId(),
        start: tweenStart, length: tweenLen,
        fromKeyframeId: from.id, toKeyframeId: to.id, ease,
      }
      // Shorten the `from` keyframe back to length 1 so it doesn't hide the tween glyph.
      const after = withSymbol(before, get().selectedSymbolId, (s) =>
        withLayer(s, layerId, (l) => ({
          ...l,
          spans: sortSpans([
            ...l.spans.map(sp => sp.id === from!.id && sp.type === 'keyframe' ? { ...sp, length: 1 } : sp),
            tween,
          ]),
        }))
      )
      pushUndo(get, set, 'createTween', before, after)
      return true
    },

    removeTweenAt: (layerId, frame) => {
      const before = get().doc
      const sym = getActiveSymbol(before, get().selectedSymbolId)
      const layer = findLayer(sym, layerId)
      if (!layer) return false
      const tween = layer.spans.find(sp =>
        sp.type === 'tween' &&
        frame >= sp.start &&
        frame < sp.start + sp.length
      ) as TweenSpan | undefined
      if (!tween) return false
      // Restore the from-keyframe's length so it visually spans the
      // gap the tween previously covered, matching pre-tween state.
      const restoredLen = tween.length
      const fromId = tween.fromKeyframeId
      const after = withSymbol(before, get().selectedSymbolId, (s) =>
        withLayer(s, layerId, (l) => ({
          ...l,
          spans: sortSpans(
            l.spans
              .filter(sp => sp.id !== tween.id)
              .map(sp => sp.id === fromId && sp.type === 'keyframe'
                ? { ...sp, length: restoredLen }
                : sp),
          ),
        })),
      )
      // If the Inspector is showing this tween, clear the selection.
      if (get().selectedTweenSpanId === tween.id) {
        set({ selectedTweenSpanId: null })
      }
      pushUndo(get, set, 'removeTween', before, after)
      return true
    },

    toggleTweenAt: (layerId, frame, ease) => {
      const state = get()
      const sym = state.doc.symbols[state.selectedSymbolId]
      const layer = sym?.layers.find(l => l.id === layerId)
      const existing = layer?.spans.find(sp =>
        sp.type === 'tween' &&
        frame >= sp.start &&
        frame < sp.start + sp.length
      )
      if (existing) return get().removeTweenAt(layerId, frame)
      return get().createTweenFromHere(layerId, frame, ease)
    },

    // ─── Script spans ──────────────────────────────────────────

    addScriptSpan: (layerId, frame, source = '// frame script\n') => {
      const before = get().doc
      const sym = getActiveSymbol(before, get().selectedSymbolId)
      const layer = findLayer(sym, layerId)
      if (!layer) return null
      // Don't double-up: if there's already a script span at this frame, return its id.
      const existing = layer.spans.find(s => s.type === 'script' && s.start === frame)
      if (existing) return existing.id

      const span: ScriptSpan = {
        type: 'script', id: newId(),
        start: frame, length: 1, source,
      }
      const after = withSymbol(before, get().selectedSymbolId, (s) =>
        withLayer(s, layerId, (l) => ({ ...l, spans: sortSpans([...l.spans, span]) }))
      )
      pushUndo(get, set, 'addScriptSpan', before, after)
      set({ selectedScriptSpanId: span.id })
      return span.id
    },

    updateScriptSource: (spanId, source) => {
      const before = get().doc
      const after = withSymbol(before, get().selectedSymbolId, (sym) => ({
        ...sym,
        layers: sym.layers.map(l => ({
          ...l,
          spans: l.spans.map(sp => sp.id === spanId && sp.type === 'script' ? { ...sp, source } : sp),
        })),
      }))
      // Don't push every keystroke onto the undo stack; mark dirty only.
      set({ doc: after, dirty: true })
    },

    setKeyframeLabel: (spanId, label) => {
      const before = get().doc
      const trimmed = label.trim()
      const after = withSymbol(before, get().selectedSymbolId, (sym) => ({
        ...sym,
        layers: sym.layers.map(l => ({
          ...l,
          spans: l.spans.map(sp =>
            (sp.id === spanId && sp.type === 'keyframe')
              ? { ...sp, label: trimmed || undefined }
              : sp
          ),
        })),
      }))
      pushUndo(get, set, 'setKeyframeLabel', before, after)
    },

    addAudioSpan: (layerId, frame, assetId) => {
      const before = get().doc
      const sym = getActiveSymbol(before, get().selectedSymbolId)
      const layer = findLayer(sym, layerId)
      if (!layer) return null
      // Don't stack two audio spans on the same frame — replace in place.
      const existing = layer.spans.find(s => s.type === 'audio' && s.start === frame)
      if (existing) {
        const id = existing.id
        get().updateAudioSpan(id, { assetId })
        return id
      }
      const span: AudioSpan = {
        type: 'audio', id: newId(),
        start: frame, length: 1,
        assetId, volume: 1, loop: false,
      }
      const after = withSymbol(before, get().selectedSymbolId, (s) =>
        withLayer(s, layerId, (l) => ({ ...l, spans: sortSpans([...l.spans, span]) }))
      )
      pushUndo(get, set, 'addAudioSpan', before, after)
      return span.id
    },

    updateAudioSpan: (spanId, patch) => {
      const before = get().doc
      const after = withSymbol(before, get().selectedSymbolId, (sym) => ({
        ...sym,
        layers: sym.layers.map(l => ({
          ...l,
          spans: l.spans.map(sp =>
            (sp.id === spanId && sp.type === 'audio') ? { ...sp, ...patch } : sp
          ),
        })),
      }))
      pushUndo(get, set, 'updateAudioSpan', before, after)
    },

    removeSpan: (spanId) => {
      const before = get().doc
      const after = withSymbol(before, get().selectedSymbolId, (sym) => ({
        ...sym,
        layers: sym.layers.map(l => ({ ...l, spans: l.spans.filter(s => s.id !== spanId) })),
      }))
      pushUndo(get, set, 'removeSpan', before, after)
      if (get().selectedScriptSpanId === spanId) set({ selectedScriptSpanId: null })
    },

    // ─── Span move (drag) ──────────────────────────────────────

    moveSpanTo: (layerId, spanId, newStart) => {
      const before = get().doc
      const sym = getActiveSymbol(before, get().selectedSymbolId)
      const layer = findLayer(sym, layerId)
      if (!layer) return
      const span = layer.spans.find(s => s.id === spanId)
      if (!span) return
      if (span.type === 'tween') return   // tweens follow their endpoints, not draggable directly

      // The last keyframe of each layer was hitting the `totalFrames`
      // clamp and couldn't move rightward (testing.md item 4). When a
      // KEYFRAME drag would overhang the current timeline, grow the
      // symbol's total frames to make room. Other span types (script,
      // audio) still clamp — dragging an audio span past the end is
      // more likely a slip than intent.
      const totalFramesBefore = sym.totalFrames
      const rounded = Math.max(1, Math.round(newStart))
      let targetTotalFrames = totalFramesBefore
      let clampedStart: number
      if (span.type === 'keyframe' && rounded + span.length - 1 > totalFramesBefore) {
        targetTotalFrames = rounded + span.length - 1
        clampedStart = rounded
      } else {
        clampedStart = Math.min(totalFramesBefore - span.length + 1, rounded)
      }
      const conflict = layer.spans.some(s =>
        s.id !== spanId &&
        s.type === span.type &&
        s.start === clampedStart
      )
      if (conflict) return
      if (clampedStart === span.start && targetTotalFrames === totalFramesBefore) return

      const after = withSymbol(before, get().selectedSymbolId, (s) => ({
        ...s,
        totalFrames: targetTotalFrames,
        layers: s.layers.map(l => {
          if (l.id !== layerId) return l
          return {
            ...l,
            spans: sortSpans(l.spans.map(sp => {
              if (sp.id === spanId) {
                return { ...sp, start: clampedStart }
              }
              // Tween endpoints follow their attached keyframes.
              if (span.type === 'keyframe' && sp.type === 'tween') {
                if (sp.fromKeyframeId === span.id) {
                  const end = sp.start + sp.length - 1
                  return { ...sp, start: clampedStart, length: Math.max(2, end - clampedStart + 1) }
                }
                if (sp.toKeyframeId === span.id) {
                  return { ...sp, length: Math.max(2, clampedStart - sp.start + 1) }
                }
              }
              return sp
            })),
          }
        }),
      }))
      set({ doc: after, dirty: true })
    },

    pushUndoEntry: (name, before, after) => {
      if (before === after) return
      set((s) => ({
        undoStack: [...s.undoStack, { name, before, after }],
        redoStack: [],
      }))
    },

    // ─── Clipboard / delete ─────────────────────────────────────

    copySelection: () => {
      const s = get()
      const clipboard: DisplayNode[] = []
      for (const id of s.selectedNodeIds) {
        const found = locateNode(s.doc, s.selectedSymbolId, id)
        if (found) clipboard.push(cloneForClipboard(found.node))
      }
      if (clipboard.length > 0) set({ clipboard })
    },

    deleteSelection: () => {
      const s = get()
      if (s.selectedNodeIds.length === 0) return
      const ids = new Set(s.selectedNodeIds)
      const before = s.doc
      const frame = s.selectedFrame
      const after = withSymbol(before, s.selectedSymbolId, (sym) => ({
        ...sym,
        layers: sym.layers.map((layer) => {
          const kf = activeKeyframe(layer, frame)
          if (!kf || !kf.nodes.some(n => ids.has(n.id))) return layer
          return {
            ...layer,
            spans: layer.spans.map(span =>
              span.id === kf.id && span.type === 'keyframe'
                ? { ...span, nodes: span.nodes.filter(n => !ids.has(n.id)) }
                : span
            ),
          }
        }),
      }))
      pushUndo(get, set, 'deleteSelection', before, after)
      set({ selectedNodeIds: [] })
    },

    cutSelection: () => {
      const s = get()
      // If nodes are selected, standard cut. Otherwise fall through
      // to layer deletion — ⌘X in the timeline shouldn't feel dead.
      if (s.selectedNodeIds.length > 0) {
        get().copySelection()
        get().deleteSelection()
        return
      }
      if (s.selectedLayerId) {
        const sym = s.doc.symbols[s.selectedSymbolId]
        if (sym && sym.layers.length > 1) {
          get().deleteLayer(s.selectedLayerId)
        }
      }
    },

    duplicateSelection: () => {
      const s = get()
      if (s.selectedNodeIds.length === 0) return []
      const before = s.doc
      const frame = s.selectedFrame
      const selSet = new Set(s.selectedNodeIds)
      const newIds: string[] = []
      const after = withSymbol(before, s.selectedSymbolId, (sym) => ({
        ...sym,
        layers: sym.layers.map((layer) => {
          const kf = activeKeyframe(layer, frame)
          if (!kf) return layer
          const copies: DisplayNode[] = []
          for (const n of kf.nodes) {
            if (!selSet.has(n.id)) continue
            const id = newId()
            newIds.push(id)
            const copy: DisplayNode = n.kind === 'instance'
              ? { ...n, id, transform: { ...n.transform } }
              : { ...n, id, transform: { ...n.transform }, bounds: { ...n.bounds } }
            copies.push(copy)
          }
          if (copies.length === 0) return layer
          return {
            ...layer,
            spans: layer.spans.map(sp =>
              sp.id === kf.id && sp.type === 'keyframe'
                ? { ...sp, nodes: [...sp.nodes, ...copies] }
                : sp
            ),
          }
        }),
      }))
      pushUndo(get, set, 'duplicateSelection', before, after)
      set({ selectedNodeIds: newIds })
      return newIds
    },

    pasteClipboard: () => {
      const s = get()
      if (s.clipboard.length === 0 || !s.selectedLayerId) return
      const before = s.doc
      const OFFSET = 10
      const newIds: string[] = []
      const after = withSymbol(before, s.selectedSymbolId, (sym) =>
        withLayer(sym, s.selectedLayerId!, (layer) => {
          const kf = activeKeyframe(layer, s.selectedFrame)
          const newNodes: DisplayNode[] = s.clipboard.map(n => {
            const id = newId()
            newIds.push(id)
            return {
              ...n,
              id,
              transform: { ...n.transform, x: n.transform.x + OFFSET, y: n.transform.y + OFFSET },
            } as DisplayNode
          })
          if (!kf) {
            return {
              ...layer,
              spans: sortSpans([...layer.spans, {
                type: 'keyframe', id: newId(),
                start: s.selectedFrame, length: 1, nodes: newNodes,
              }]),
            }
          }
          return {
            ...layer,
            spans: layer.spans.map(sp =>
              sp.id === kf.id && sp.type === 'keyframe'
                ? { ...sp, nodes: [...sp.nodes, ...newNodes] }
                : sp
            ),
          }
        })
      )
      pushUndo(get, set, 'pasteClipboard', before, after)
      set({ selectedNodeIds: newIds })
    },

    undo: () => {
      const stack = get().undoStack
      if (stack.length === 0) return
      const last = stack[stack.length - 1]
      set({
        doc: last.before, dirty: true,
        undoStack: stack.slice(0, -1),
        redoStack: [...get().redoStack, last],
      })
    },

    redo: () => {
      const stack = get().redoStack
      if (stack.length === 0) return
      const next = stack[stack.length - 1]
      set({
        doc: next.after, dirty: true,
        undoStack: [...get().undoStack, next],
        redoStack: stack.slice(0, -1),
      })
    },
  }))
)

// ─── Internal: clone, split, insert ──────────────────────────────

/**
 * Copy a node into a new keyframe but PRESERVE the id, so a later
 * tween can match start↔end nodes. Transform/bounds are deep-copied
 * so independent edits to the two keyframes don't alias.
 */
function copyNodePreservingId<T extends DisplayNode>(n: T): T {
  if (n.kind === 'instance') {
    return { ...n, transform: { ...n.transform } }
  }
  return { ...n, transform: { ...n.transform }, bounds: { ...n.bounds } } as T
}

/**
 * Clone a node for the clipboard. Keeps the id (for reference) — the
 * paste step regenerates fresh ids for the inserted nodes.
 */
function cloneForClipboard(n: DisplayNode): DisplayNode {
  if (n.kind === 'instance') {
    return { ...n, transform: { ...n.transform } }
  }
  return { ...n, transform: { ...n.transform }, bounds: { ...n.bounds } }
}

/** Read a File (usually an image) as a base64 data URL. Resolves with
    the full `data:image/...;base64,...` string ready to hand to an
    <img> src or to PIXI.Assets.load(). */
function fileToDataUrl(file: File): Promise<string> {
  return new Promise((resolve, reject) => {
    const r = new FileReader()
    r.onerror = () => reject(r.error ?? new Error('read failed'))
    r.onload = () => resolve(String(r.result ?? ''))
    r.readAsDataURL(file)
  })
}

function splitAndInsertKeyframe(
  spans: FrameSpan[],
  frame: number,
  nodes: DisplayNode[]
): FrameSpan[] {
  const result: FrameSpan[] = []
  let inserted = false
  for (const span of spans) {
    if (span.type !== 'keyframe') { result.push(span); continue }
    const end = span.start + span.length - 1
    if (frame < span.start || frame > end) {
      result.push(span)
      continue
    }
    if (frame === span.start) {
      result.push({ ...span, nodes })
      inserted = true
    } else {
      const shortened: KeyframeSpan = { ...span, length: frame - span.start }
      const newKf: KeyframeSpan = {
        type: 'keyframe', id: newId(),
        start: frame, length: end - frame + 1, nodes,
      }
      result.push(shortened, newKf)
      inserted = true
    }
  }
  if (!inserted) {
    result.push({
      type: 'keyframe', id: newId(),
      start: frame, length: 1, nodes,
    })
  }
  return sortSpans(result)
}
