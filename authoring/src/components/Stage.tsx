import { useEffect, useMemo, useRef, useState } from 'react'
import { X } from 'react-feather'
import { useStore, locateNode } from '../engine/document/store'
import { createStage, type StageHandle } from '../engine/render/pixiStage'
import { resolveSymbol, resolveLayer } from '../engine/timeline/resolver'
import { rectPath, ellipsePath, polylinePath, svgPathBounds } from '../engine/render/shapes'
import { parseSvgToShapes } from '../engine/io/importSvg'
import { snapMoveDrag } from '../engine/snap'
import { IDENTITY_TRANSFORM } from '../engine/document/types'
import type { Transform, Bounds, DisplayNode } from '../engine/document/types'
import type { ScriptRuntime } from '../engine/scripting/runtime'

type Pt = { x: number; y: number }
type Corner = 'tl' | 'tr' | 'bl' | 'br'
/** Mid-edge handle on SelectionOverlay. Free Transform tool skews the
 *  shape from these handles: dragging the top or bottom edge produces
 *  skewX (horizontal shear); dragging the left or right edge produces
 *  skewY (vertical shear). */
type Edge = 'top' | 'bottom' | 'left' | 'right'

interface DraftRect    { kind: 'rect';    origin: Pt; a: Pt; b: Pt }
interface DraftEllipse { kind: 'ellipse'; origin: Pt; a: Pt; b: Pt }
interface DraftPencil  { kind: 'pencil';  points: Pt[] }
interface DraftPen     { kind: 'pen';     points: Pt[]; cursor: Pt }
/** Box-select marquee: drag a rectangle on empty canvas while the
 *  select tool is active to capture every node whose AABB touches it. */
interface DraftBox     { kind: 'box';     origin: Pt; cursor: Pt; additive: boolean }
/** Move drag:
 *   - `last` is the cursor position from the previous mousemove;
 *     used to compute incremental deltas.
 *   - `start` is the cursor position at mousedown.
 *   - `origin` captures the dragged selection's bbox at drag start.
 *   - `applied` is the cumulative delta we've already fed to
 *     moveSelectedBy, so snapping can commit (snap - applied) each tick. */
interface DraftMove {
  kind: 'move'
  last: Pt
  start: Pt
  origin: { x: number; y: number; width: number; height: number }
  applied: { dx: number; dy: number }
}
interface DraftScale {
  kind: 'scale'
  nodeId: string
  corner: Corner
  anchorScreen: Pt
  startTransform: Transform
  startBounds: Bounds
}
/** Free-Transform skew drag on a mid-edge handle. We capture the
 *  handle's world position at mousedown plus the shape's (unsheared)
 *  bounding-box dimensions in world units. The skew angle updates as
 *  (handle - start) projected onto the edge's tangent axis. */
interface DraftSkew {
  kind: 'skew'
  nodeId: string
  edge: Edge
  handleStart: Pt
  /** Shape width × scaleX — the denominator for skewY (left/right). */
  widthPx: number
  /** Shape height × scaleY — the denominator for skewX (top/bottom). */
  heightPx: number
  startTransform: Transform
}
/** Corner-radius drag on a selected rect. Handle rides along the top
 *  edge; dragging right grows the radius, dragging left shrinks it. */
interface DraftCornerRadius {
  kind: 'corner-radius'
  nodeId: string
  /** Top-left world position of the rect at drag start. */
  topLeft: Pt
  /** Local-space scale along X — so world drag converts to local radius. */
  scaleX: number
  /** Max allowable radius in local (unscaled) units. */
  maxR: number
}
type Draft =
  | DraftRect | DraftEllipse | DraftPencil | DraftPen
  | DraftMove | DraftScale | DraftSkew | DraftBox
  | DraftCornerRadius
  | null

export function Stage({ runtime }: { runtime?: ScriptRuntime } = {}) {
  const wrapRef  = useRef<HTMLDivElement>(null)
  const hostRef  = useRef<HTMLDivElement>(null)
  const stageRef = useRef<StageHandle | null>(null)
  const draftRef = useRef<Draft>(null)
  const [, forceTick] = useState(0)

  // Active stage = the non-root symbol's own canvas if set, otherwise
  // the document's. Lets a tiny button MovieClip have a 48×24 canvas
  // while the root timeline runs at 720×450.
  //
  // IMPORTANT: compute the composite OUTSIDE the Zustand selector via
  // useMemo. An earlier version returned a fresh object literal from
  // inside `useStore(s => {...})` on every call — Zustand's default
  // Object.is equality flagged each render as a change and React blew
  // the "Maximum update depth exceeded" guard when adding a symbol.
  const docSnap = useStore(s => s.doc)
  const selectedSymIdForStage = useStore(s => s.selectedSymbolId)
  const stageCfg = useMemo(() => {
    const activeSym = docSnap.symbols[selectedSymIdForStage]
    if (activeSym && selectedSymIdForStage !== docSnap.rootSymbolId && activeSym.stage) {
      return {
        width: activeSym.stage.width,
        height: activeSym.stage.height,
        background: activeSym.stage.background ?? docSnap.stage.background,
        fps: activeSym.fps ?? docSnap.stage.fps,
      }
    }
    return docSnap.stage
  }, [docSnap, selectedSymIdForStage])
  // Fall back to the root symbol if selection got out of sync with the doc
  const sym          = useStore(s =>
    s.doc.symbols[s.selectedSymbolId] ?? s.doc.symbols[s.doc.rootSymbolId]
  )
  const playhead     = useStore(s => s.playhead)
  const activeTool   = useStore(s => s.activeTool)
  const fillColor    = useStore(s => s.fillColor)
  const strokeColor  = useStore(s => s.strokeColor)
  const strokeWidth  = useStore(s => s.strokeWidth)
  const selectedLayerId = useStore(s => s.selectedLayerId)
  const selectedNodeIds = useStore(s => s.selectedNodeIds)
  const doc          = useStore(s => s.doc)
  const symbolId     = useStore(s => s.selectedSymbolId)
  const zoom         = useStore(s => s.stageZoom)
  const fit          = useStore(s => s.stageFit)
  const setZoom      = useStore(s => s.setStageZoom)
  const setFit       = useStore(s => s.setStageFit)
  const editingTextId = useStore(s => s.editingTextNodeId)

  const addShape       = useStore(s => s.addShape)
  const addText        = useStore(s => s.addText)
  const addAsset       = useStore(s => s.addAsset)
  const addBitmap      = useStore(s => s.addBitmap)
  const addVideo       = useStore(s => s.addVideo)
  const updateShapePath = useStore(s => s.updateShapePath)
  const updateShapeStyle = useStore(s => s.updateShapeStyle)
  const updateNodeTransform = useStore(s => s.updateNodeTransform)
  const moveSelectedBy = useStore(s => s.moveSelectedBy)
  const selectAtPoint  = useStore(s => s.selectAtPoint)
  const setSelectedNodes = useStore(s => s.setSelectedNodes)
  const setFillColor   = useStore(s => s.setFillColor)

  // ── Mount PixiJS once ─────────────────────────────────────────
  useEffect(() => {
    if (!hostRef.current || !wrapRef.current) return
    let alive = true
    let handle: StageHandle | null = null
    createStage(hostRef.current, stageCfg).then(h => {
      if (!alive) { h.destroy(); return }
      handle = h
      stageRef.current = h
      // Install event dispatcher inline — the separate useEffect can
      // fire before Pixi's async init resolves, leaving the dispatcher
      // uninstalled and scripts' listeners never firing.
      if (runtime) {
        h.setEventDispatcher((nodeId, event, data) =>
          runtime.dispatchNodeEvent(nodeId, event, data)
        )
        // Register the Pixi canvas on the runtime so the video-export
        // pipeline can reach it (canvas.captureStream → MediaRecorder).
        runtime.canvas = h.canvas
      }
      const layers = resolveSymbol(sym, playhead)
      h.draw(layers, useStore.getState().doc.assets)
    })
    return () => {
      alive = false
      stageRef.current = null
      if (runtime) runtime.canvas = null
      handle?.destroy()
      if (hostRef.current) hostRef.current.innerHTML = ''
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [stageCfg.width, stageCfg.height])

  // ── Apply zoom / fit to the canvas ────────────────────────────
  useEffect(() => {
    const host = hostRef.current
    const wrap = wrapRef.current
    if (!host || !wrap) return
    const canvas = host.querySelector('canvas') as HTMLCanvasElement | null
    if (!canvas) return

    const apply = () => {
      let z = zoom
      if (fit) {
        const maxW = wrap.clientWidth  - 64
        const maxH = wrap.clientHeight - 64  // leave room for the zoom pill at bottom
        z = Math.min(maxW / stageCfg.width, maxH / stageCfg.height, 1)
      }
      canvas.style.width  = `${stageCfg.width  * z}px`
      canvas.style.height = `${stageCfg.height * z}px`
    }
    apply()
    const ro = new ResizeObserver(apply)
    ro.observe(wrap)
    return () => ro.disconnect()
  }, [zoom, fit, stageCfg.width, stageCfg.height])

  // Force redraw when the runtime mutates overrides or listeners.
  const [runtimeTick, setRuntimeTick] = useState(0)
  useEffect(() => {
    if (!runtime) return
    runtime.onChange = () => setRuntimeTick(n => n + 1)
    return () => { if (runtime) runtime.onChange = null }
  }, [runtime])

  // (Event dispatcher is installed inline in the Pixi mount effect
  // above — see comment there.)

  // ── Re-draw on document/playhead/runtime changes ──────────────
  useEffect(() => {
    if (!stageRef.current) return
    stageRef.current.setBackground(stageCfg.background)
    const layers = resolveSymbol(sym, playhead)
    // Look up each layer's kind from the doc so the renderer can apply
    // masks. resolveSymbol returns layerId + nodes only.
    const kindById = new Map(sym.layers.map(l => [l.id, l.kind]))
    // Script-spawned clones (proxy.duplicate()) live outside the doc;
    // group them by layerId so they can be appended to their layer's
    // resolved nodes before drawing.
    const transientByLayer = new Map<string, typeof layers[number]['nodes']>()
    if (runtime) {
      for (const t of runtime.listTransientNodes()) {
        const arr = transientByLayer.get(t.layerId) ?? []
        arr.push(t.node)
        transientByLayer.set(t.layerId, arr)
      }
    }
    // Hide the text node currently being edited — the DOM textarea is
    // its visible representation. Otherwise we get a doubled "ghost"
    // of the Pixi-rendered text showing through the editor.
    // Also merge runtime overrides (transient script-driven transforms).
    const filtered = layers.map(l => ({
      layerId: l.layerId,
      kind: kindById.get(l.layerId),
      nodes: [
        ...l.nodes.filter(n => n.id !== editingTextId),
        ...(transientByLayer.get(l.layerId) ?? []),
      ].map(n => runtime ? runtime.applyOverride(n) : n),
    }))
    stageRef.current.draw(filtered, doc.assets, {
      symbols: doc.symbols,
      parentPlayhead: playhead,
      getInstancePlayhead: runtime ? (id) => runtime.getInstancePlayhead(id) : undefined,
      seedInstance:        runtime ? (id, symbolId) => runtime.seedInstance(id, symbolId) : undefined,
      setInstancePlayhead: runtime ? (id, f, p) => runtime.setInstancePlayhead(id, f, p) : undefined,
      getCacheAsBitmap:    runtime ? (id) => runtime.getCacheAsBitmap(id) : undefined,
      // Pass the full transient map (same source we already merged into
      // the root-level layers). drawSymbolInstance uses it to pick up
      // transients whose layerId sits inside a nested symbol.
      transientsByLayer: transientByLayer,
    })
  }, [sym, playhead, stageCfg.background, editingTextId, runtime, runtimeTick, doc.assets, doc.symbols])

  // Selection overlay now renders as SVG inside this component (below);
  // that way it's reactive to store changes and the handles can take
  // mouse events directly.

  // ── Coordinate helper: client→stage ───────────────────────────
  const toStageCoords = (clientX: number, clientY: number): Pt | null => {
    if (!hostRef.current) return null
    const canvas = hostRef.current.querySelector('canvas') as HTMLCanvasElement | null
    if (!canvas) return null
    const r = canvas.getBoundingClientRect()
    const sx = stageCfg.width  / r.width
    const sy = stageCfg.height / r.height
    return { x: (clientX - r.left) * sx, y: (clientY - r.top) * sy }
  }

  const isPlaying = useStore(s => s.isPlaying)

  // ── Drawing interactions ──────────────────────────────────────
  const onMouseDown = (e: React.MouseEvent) => {
    // During playback, authoring-mode tools stay dormant so selecting
    // / drawing doesn't race with the script runtime — Pixi handles
    // pointer events on interactive display objects directly. BUT if
    // the click lands on empty stage while something is selected, we
    // do clear the selection so the user can dismiss the overlay
    // without stopping playback (replaces the old "click to clear"
    // pill). Pixi's own event system still fires before our React
    // mousedown for hits on interactive children, so this only runs
    // when the click truly missed everything.
    if (isPlaying) {
      // selectAtPoint already does what we want: it sets the
      // selection to whatever was hit, or clears it on an empty
      // click. We only need to call it when something was selected
      // to begin with — avoids needlessly re-running hit-test on
      // every click during playback.
      if (selectedNodeIds.length > 0) {
        const p = toStageCoords(e.clientX, e.clientY)
        if (p) useStore.getState().selectAtPoint(p.x, p.y)
      }
      return
    }
    const p = toStageCoords(e.clientX, e.clientY)
    if (!p) return

    switch (activeTool) {
      case 'select':
      case 'transform': {
        const hit = selectAtPoint(p.x, p.y, e.shiftKey)
        if (hit) {
          // Alt/Option-drag: duplicate the hit-tested selection in
          // place, then drag the copies. Classic Figma/Illustrator.
          if (e.altKey) {
            useStore.getState().duplicateSelection()
          }
          // Capture origin bbox of the *currently selected* nodes at
          // drag start — snap math needs absolute positions.
          const ids = useStore.getState().selectedNodeIds
          const origin = computeSelectionBbox(doc, symbolId, playhead, ids)
          draftRef.current = { kind: 'move', last: p, start: p, origin, applied: { dx: 0, dy: 0 } }
        } else {
          // Empty click with the select tool → start a box-select
          // marquee. Shift = additive (merge into existing selection).
          draftRef.current = { kind: 'box', origin: p, cursor: p, additive: e.shiftKey }
          forceTick(n => n + 1)
        }
        return
      }
      case 'rect': {
        if (!selectedLayerId) return
        draftRef.current = { kind: 'rect', origin: p, a: p, b: p }
        forceTick(n => n + 1)
        return
      }
      case 'ellipse': {
        if (!selectedLayerId) return
        draftRef.current = { kind: 'ellipse', origin: p, a: p, b: p }
        forceTick(n => n + 1)
        return
      }
      case 'pencil': {
        if (!selectedLayerId) return
        draftRef.current = { kind: 'pencil', points: [p] }
        forceTick(n => n + 1)
        return
      }
      case 'pen': {
        if (!selectedLayerId) return
        const cur = draftRef.current
        if (cur && cur.kind === 'pen') {
          // Add point to existing pen draft
          cur.points.push(p)
          cur.cursor = p
        } else {
          draftRef.current = { kind: 'pen', points: [p], cursor: p }
        }
        forceTick(n => n + 1)
        return
      }
      case 'text': {
        if (!selectedLayerId) return
        const fontSize = 24
        const id = addText(selectedLayerId, {
          transform: { ...IDENTITY_TRANSFORM, x: p.x, y: p.y },
          text: '',
          fontSize,
          fontFamily: 'Inter',
          fill: fillColor,
          bounds: { x: 0, y: 0, width: 120, height: fontSize * 1.4 },
        })
        useStore.getState().setEditingText(id)
        return
      }
      case 'eyedrop': {
        const id = selectAtPoint(p.x, p.y)
        if (!id) return
        const found = locateNode(doc, symbolId, id)
        if (!found) return
        const n = found.node
        if (n.kind === 'shape' && n.fill) setFillColor(n.fill)
        if (n.kind === 'text') setFillColor(n.fill)
        return
      }
    }
  }

  const onMouseMove = (e: React.MouseEvent) => {
    const p = toStageCoords(e.clientX, e.clientY)
    if (!p) return
    const d = draftRef.current
    if (!d) return
    if (d.kind === 'rect' || d.kind === 'ellipse') {
      // Shift  → 1:1 aspect ratio (square / circle).
      // Alt    → draw from center (origin is center, shape extends both ways).
      // Alt+Shift → centered square / circle.
      const [a, b] = computeDragCorners(d.origin, p, e.shiftKey, e.altKey)
      d.a = a
      d.b = b
      forceTick(n => n + 1)
    } else if (d.kind === 'pencil') {
      const last = d.points[d.points.length - 1]
      if (Math.hypot(p.x - last.x, p.y - last.y) > 1.5) {
        d.points.push(p)
        forceTick(n => n + 1)
      }
    } else if (d.kind === 'pen') {
      d.cursor = p
      forceTick(n => n + 1)
    } else if (d.kind === 'move') {
      // Raw cumulative delta from drag start (pre-snap).
      const rawDx = p.x - d.start.x
      const rawDy = p.y - d.start.y
      // Compute snap against total intended position. Threshold
      // scales with stage zoom so snap "feel" stays constant.
      const storeState = useStore.getState()
      const thresholdStage = 6 / Math.max(0.1, storeState.stageFit ? 1 : storeState.stageZoom)
      const selIds = new Set(storeState.selectedNodeIds)
      const sym = storeState.doc.symbols[storeState.selectedSymbolId]
      const others = sym
        ? resolveSymbol(sym, storeState.playhead).flatMap(l => l.nodes).filter(n => !selIds.has(n.id))
        : []
      const snapped = storeState.snapEnabled && !e.shiftKey
        ? snapMoveDrag({
            origin: d.origin,
            delta: { dx: rawDx, dy: rawDy },
            stage: { width: stageCfg.width, height: stageCfg.height },
            otherNodes: others,
            threshold: thresholdStage,
            snapToGrid: storeState.showGrid,
            gridSize: storeState.gridSize,
          })
        : { delta: { dx: rawDx, dy: rawDy }, guides: [] }
      // moveSelectedBy is incremental — apply whatever delta we haven't
      // committed yet (snap total minus already-applied).
      const needDx = snapped.delta.dx - d.applied.dx
      const needDy = snapped.delta.dy - d.applied.dy
      if (needDx !== 0 || needDy !== 0) {
        moveSelectedBy(needDx, needDy)
        d.applied.dx += needDx
        d.applied.dy += needDy
      }
      d.last = p
      storeState.setActiveSnapGuides(snapped.guides)
    } else if (d.kind === 'scale') {
      const patch = computeScaleTransform(d, p, e.shiftKey)
      updateNodeTransform(d.nodeId, patch)
    } else if (d.kind === 'skew') {
      const patch = computeSkewTransform(d, p)
      updateNodeTransform(d.nodeId, patch)
    } else if (d.kind === 'corner-radius') {
      const localR = (p.x - d.topLeft.x) / d.scaleX
      const clamped = Math.max(0, Math.min(d.maxR, localR))
      updateShapeStyle(d.nodeId, { cornerRadius: clamped })
    } else if (d.kind === 'box') {
      d.cursor = p
      forceTick(n => n + 1)
    }
  }

  const onMouseUp = () => {
    const d = draftRef.current
    if (!d) return

    if (d.kind === 'rect') {
      finishRect(d)
    } else if (d.kind === 'ellipse') {
      finishEllipse(d)
    } else if (d.kind === 'pencil') {
      finishPencil(d)
    } else if (d.kind === 'move') {
      // Drop any lingering snap-guide rendering — the move is committed.
      useStore.getState().setActiveSnapGuides([])
    } else if (d.kind === 'box') {
      // Collect node ids whose AABB overlaps the marquee.
      const x1 = Math.min(d.origin.x, d.cursor.x)
      const y1 = Math.min(d.origin.y, d.cursor.y)
      const x2 = Math.max(d.origin.x, d.cursor.x)
      const y2 = Math.max(d.origin.y, d.cursor.y)
      const s = useStore.getState()
      const sym0 = s.doc.symbols[s.selectedSymbolId]
      const hit: string[] = []
      if (sym0) {
        for (const layer of sym0.layers) {
          if (!layer.visible || layer.locked) continue
          const resolved = resolveLayer(layer, s.playhead)
          for (const n of resolved) {
            if (n.kind === 'instance' && !n.bounds) continue
            if (!('bounds' in n)) continue
            const t = n.transform
            const bw = n.bounds.width  * Math.abs(t.scaleX || 1)
            const bh = n.bounds.height * Math.abs(t.scaleY || 1)
            if (t.x < x2 && t.x + bw > x1 && t.y < y2 && t.y + bh > y1) hit.push(n.id)
          }
        }
      }
      if (d.additive) {
        const merged = new Set([...s.selectedNodeIds, ...hit])
        s.setSelectedNodes(Array.from(merged))
      } else {
        s.setSelectedNodes(hit)
      }
    }
    // Pen waits for double-click; move/scale/skew just stop tracking.
    if (d.kind !== 'pen') draftRef.current = null
    forceTick(n => n + 1)
  }

  /** Begin a skew drag on a mid-edge handle (Free Transform tool). */
  const startSkew = (e: React.MouseEvent, edge: Edge, nodeId: string) => {
    e.stopPropagation()
    const sym0 = doc.symbols[symbolId]
    let n: DisplayNode | null = null
    if (sym0) {
      for (const layer of sym0.layers) {
        const resolved = resolveLayer(layer, playhead)
        const r = resolved.find(x => x.id === nodeId)
        if (r) { n = r; break }
      }
    }
    if (!n) {
      const found = locateNode(doc, symbolId, nodeId)
      if (!found) return
      n = found.node
    }
    if (n.kind === 'instance' && !n.bounds) return
    const t = n.transform
    const b = n.bounds ?? { x: 0, y: 0, width: 0, height: 0 }
    const left   = t.x + b.x * t.scaleX
    const top    = t.y + b.y * t.scaleY
    const right  = left + b.width  * t.scaleX
    const bottom = top  + b.height * t.scaleY
    // World-space position of the handle at mousedown. Cursor delta
    // from this point drives the skew angle; using it directly (rather
    // than the opposite-edge pivot) keeps the math stable as the shape
    // shears — the handle stays under the cursor from frame 1 because
    // the drag delta at t=0 is exactly zero.
    const handleStart: Pt = (() => {
      switch (edge) {
        case 'top':    return { x: (left + right) / 2, y: top    }
        case 'bottom': return { x: (left + right) / 2, y: bottom }
        case 'left':   return { x: left,               y: (top + bottom) / 2 }
        case 'right':  return { x: right,              y: (top + bottom) / 2 }
      }
    })()
    draftRef.current = {
      kind: 'skew',
      nodeId,
      edge,
      handleStart,
      widthPx:  Math.abs(b.width  * t.scaleX) || 1,
      heightPx: Math.abs(b.height * t.scaleY) || 1,
      startTransform: { ...t },
    }
    setSelectedNodes([nodeId])
    forceTick(n => n + 1)
  }

  /** Begin a corner-radius drag on a selected rect's edge handle. */
  const startCornerRadius = (e: React.MouseEvent, nodeId: string) => {
    e.stopPropagation()
    const sym0 = doc.symbols[symbolId]
    let n: DisplayNode | null = null
    if (sym0) {
      for (const layer of sym0.layers) {
        const resolved = resolveLayer(layer, playhead)
        const r = resolved.find(x => x.id === nodeId)
        if (r) { n = r; break }
      }
    }
    if (!n) {
      const found = locateNode(doc, symbolId, nodeId)
      if (!found) return
      n = found.node
    }
    if (n.kind !== 'shape' || n.shapeKind !== 'rect') return
    const t = n.transform
    const b = n.bounds
    draftRef.current = {
      kind: 'corner-radius',
      nodeId,
      topLeft: { x: t.x + b.x * t.scaleX, y: t.y + b.y * t.scaleY },
      scaleX: t.scaleX || 1,
      maxR: Math.min(b.width, b.height) / 2,
    }
    setSelectedNodes([nodeId])
    forceTick(n => n + 1)
  }

  /** Begin a scale drag on a corner handle. Called by SelectionOverlay. */
  const startScale = (e: React.MouseEvent, corner: Corner, nodeId: string) => {
    e.stopPropagation()
    // Resolve the node via the timeline resolver, same path the
    // SelectionOverlay uses to position its handles. If we fall back
    // to locateNode (first keyframe match), a shape cloned via F6
    // would snap to the OLDER keyframe's transform on the first drag.
    const sym0 = doc.symbols[symbolId]
    let n: DisplayNode | null = null
    if (sym0) {
      for (const layer of sym0.layers) {
        const resolved = resolveLayer(layer, playhead)
        const r = resolved.find(x => x.id === nodeId)
        if (r) { n = r; break }
      }
    }
    if (!n) {
      const found = locateNode(doc, symbolId, nodeId)
      if (!found) return
      n = found.node
    }
    if (n.kind === 'instance' && !n.bounds) return
    const t = n.transform
    const b = n.bounds ?? { x: 0, y: 0, width: 0, height: 0 }
    // Anchor = opposite corner in screen/stage space
    const left   = t.x + b.x * t.scaleX
    const top    = t.y + b.y * t.scaleY
    const right  = left + b.width  * t.scaleX
    const bottom = top  + b.height * t.scaleY
    const anchor: Pt = (() => {
      switch (corner) {
        case 'tl': return { x: right,  y: bottom }
        case 'tr': return { x: left,   y: bottom }
        case 'bl': return { x: right,  y: top    }
        case 'br': return { x: left,   y: top    }
      }
    })()
    draftRef.current = {
      kind: 'scale',
      nodeId,
      corner,
      anchorScreen: anchor,
      startTransform: { ...t },
      startBounds: { ...b },
    }
    setSelectedNodes([nodeId])
    forceTick(n => n + 1)
  }

  const onDoubleClick = (e: React.MouseEvent) => {
    // If the pen tool has a draft in progress, finish it.
    if (activeTool === 'pen') {
      const d = draftRef.current
      if (d && d.kind === 'pen') {
        finishPen(d, false)
        draftRef.current = null
        forceTick(n => n + 1)
        e.preventDefault()
        return
      }
    }
    // If a bitmap node is under the cursor, enter crop-edit mode.
    if (activeTool === 'select' || activeTool === 'transform') {
      const p = toStageCoords(e.clientX, e.clientY)
      if (!p) return
      const id = useStore.getState().selectAtPoint(p.x, p.y)
      if (!id) return
      const found = locateNode(doc, symbolId, id)
      if (found && found.node.kind === 'bitmap') {
        useStore.getState().setCropEditingBitmap(id)
        e.preventDefault()
      }
    }
  }

  function finishRect(d: DraftRect) {
    if (!selectedLayerId) return
    const x = Math.min(d.a.x, d.b.x)
    const y = Math.min(d.a.y, d.b.y)
    const w = Math.abs(d.b.x - d.a.x)
    const h = Math.abs(d.b.y - d.a.y)
    if (w < 2 || h < 2) return
    const path = rectPath(0, 0, w, h)
    addShape(selectedLayerId, {
      transform: { ...IDENTITY_TRANSFORM, x, y },
      d: path,
      fill: fillColor, stroke: strokeColor, strokeWidth,
      bounds: svgPathBounds(path),
      shapeKind: 'rect',
      cornerRadius: 0,
    })
  }

  function finishEllipse(d: DraftEllipse) {
    if (!selectedLayerId) return
    const x = Math.min(d.a.x, d.b.x)
    const y = Math.min(d.a.y, d.b.y)
    const w = Math.abs(d.b.x - d.a.x)
    const h = Math.abs(d.b.y - d.a.y)
    if (w < 2 || h < 2) return
    const path = ellipsePath(w / 2, h / 2, w / 2, h / 2)
    addShape(selectedLayerId, {
      transform: { ...IDENTITY_TRANSFORM, x, y },
      d: path,
      fill: fillColor, stroke: strokeColor, strokeWidth,
      bounds: { x: 0, y: 0, width: w, height: h },
      shapeKind: 'ellipse',
    })
  }

  function finishPencil(d: DraftPencil) {
    if (!selectedLayerId || d.points.length < 2) return
    const minX = Math.min(...d.points.map(p => p.x))
    const minY = Math.min(...d.points.map(p => p.y))
    const localPts = d.points.map(p => ({ x: p.x - minX, y: p.y - minY }))
    const path = polylinePath(localPts, false)
    const bounds = svgPathBounds(path)
    addShape(selectedLayerId, {
      transform: { ...IDENTITY_TRANSFORM, x: minX, y: minY },
      d: path,
      fill: null, stroke: strokeColor, strokeWidth: Math.max(1, strokeWidth),
      bounds,
      shapeKind: 'polyline',
    })
  }

  function finishPen(d: DraftPen, close: boolean) {
    if (!selectedLayerId || d.points.length < 2) return
    const minX = Math.min(...d.points.map(p => p.x))
    const minY = Math.min(...d.points.map(p => p.y))
    const localPts = d.points.map(p => ({ x: p.x - minX, y: p.y - minY }))
    const path = polylinePath(localPts, close)
    const bounds = svgPathBounds(path)
    addShape(selectedLayerId, {
      transform: { ...IDENTITY_TRANSFORM, x: minX, y: minY },
      d: path,
      fill: close ? fillColor : null, stroke: strokeColor, strokeWidth: Math.max(1, strokeWidth),
      bounds,
      shapeKind: 'polyline',
    })
  }

  // Esc cancels in-progress pen
  useEffect(() => {
    const handler = (e: KeyboardEvent) => {
      if (e.key === 'Escape' && draftRef.current?.kind === 'pen') {
        draftRef.current = null
        forceTick(n => n + 1)
      }
    }
    window.addEventListener('keydown', handler)
    return () => window.removeEventListener('keydown', handler)
  }, [])

  // Window-level mouse handlers for scale + skew drags — handles the
  // cursor leaving the canvas mid-drag.
  useEffect(() => {
    const move = (e: MouseEvent) => {
      const d = draftRef.current
      if (!d) return
      if (d.kind === 'scale') {
        const p = toStageCoords(e.clientX, e.clientY)
        if (!p) return
        updateNodeTransform(d.nodeId, computeScaleTransform(d, p, e.shiftKey))
      } else if (d.kind === 'skew') {
        const p = toStageCoords(e.clientX, e.clientY)
        if (!p) return
        updateNodeTransform(d.nodeId, computeSkewTransform(d, p))
      } else if (d.kind === 'corner-radius') {
        const p = toStageCoords(e.clientX, e.clientY)
        if (!p) return
        const localR = (p.x - d.topLeft.x) / d.scaleX
        updateShapeStyle(d.nodeId, { cornerRadius: Math.max(0, Math.min(d.maxR, localR)) })
      }
    }
    const up = () => {
      const k = draftRef.current?.kind
      if (k === 'scale' || k === 'skew' || k === 'corner-radius') {
        draftRef.current = null
        forceTick(n => n + 1)
      }
    }
    window.addEventListener('mousemove', move)
    window.addEventListener('mouseup', up)
    return () => {
      window.removeEventListener('mousemove', move)
      window.removeEventListener('mouseup', up)
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [stageCfg.width, stageCfg.height])

  // Cmd/Ctrl + wheel zooms on the stage. Without modifier, lets the
  // wrap div scroll normally when canvas > container.
  const onWheel = (e: React.WheelEvent) => {
    if (!(e.metaKey || e.ctrlKey)) return
    e.preventDefault()
    const current = fit ? computeFit(wrapRef.current, stageCfg) : zoom
    const next = clampZoom(current * (e.deltaY < 0 ? 1.1 : 1 / 1.1))
    setZoom(next)
  }

  // ── Drag-and-drop images onto the stage ──────────────────────────
  // Accepts image files dropped anywhere on the stage area. Drops
  // land at the cursor position; first image defines the drop point,
  // subsequent images stack with a 16px offset so they don't hide.
  const [isDragHover, setIsDragHover] = useState(false)
  const onDragOver = (e: React.DragEvent) => {
    // Accept both file drops and symbol drags from the Library panel.
    const types = e.dataTransfer?.types
    if (!types) return
    const accepts = types.includes('Files') || types.includes('application/x-flash2026-symbol')
    if (!accepts) return
    e.preventDefault()
    e.dataTransfer.dropEffect = 'copy'
    if (!isDragHover) setIsDragHover(true)
  }
  const onDragLeave = (e: React.DragEvent) => {
    // Only leave when the pointer actually exits the wrapper, not when
    // moving between child elements.
    if (e.currentTarget === e.target) setIsDragHover(false)
  }
  const onDrop = async (e: React.DragEvent) => {
    e.preventDefault()
    setIsDragHover(false)
    // Symbol drag from Library → place an instance at cursor.
    const symbolId = e.dataTransfer?.getData('application/x-flash2026-symbol')
    if (symbolId && selectedLayerId) {
      const drop = toStageCoords(e.clientX, e.clientY) ?? { x: stageCfg.width / 2, y: stageCfg.height / 2 }
      const s = useStore.getState()
      const target = s.doc.symbols[symbolId]
      if (target && symbolId !== s.selectedSymbolId) {
        // placeInstance lands at stage center; adjust to cursor.
        const id = s.placeInstance(symbolId)
        if (id) {
          const w = target.stage?.width  ?? s.doc.stage.width
          const h = target.stage?.height ?? s.doc.stage.height
          updateNodeTransform(id, { x: drop.x - w / 2, y: drop.y - h / 2 })
        }
      }
      return
    }
    const files = Array.from(e.dataTransfer?.files ?? [])
    if (files.length === 0 || !selectedLayerId) return
    const drop = toStageCoords(e.clientX, e.clientY) ?? { x: stageCfg.width / 2, y: stageCfg.height / 2 }
    let imageIndex = 0
    for (const file of files) {
      try {
        if (file.type.startsWith('image/')) {
          const assetId = await addAsset(file)
          const size = await readImageSize(file)
          const at = {
            x: drop.x - size.width / 2 + imageIndex * 16,
            y: drop.y - size.height / 2 + imageIndex * 16,
          }
          addBitmap(selectedLayerId, assetId, at, size)
          imageIndex++
        } else if (file.type === 'image/svg+xml' || /\.svg$/i.test(file.name)) {
          // SVG: parse into vector ShapeNodes so the user can recolour
          // and move individual paths. If no paths resolve, we fall
          // through to the image bitmap path as a preview.
          const text = await file.text()
          try {
            const imported = parseSvgToShapes(text)
            if (imported.shapes.length > 0) {
              const originX = drop.x - imported.bbox.width / 2 + imageIndex * 16
              const originY = drop.y - imported.bbox.height / 2 + imageIndex * 16
              for (const s of imported.shapes) {
                addShape(selectedLayerId, {
                  ...s,
                  transform: { ...s.transform, x: s.transform.x + originX, y: s.transform.y + originY },
                })
              }
              imageIndex++
              continue
            }
          } catch (err) {
            console.warn('[Flash2026] SVG parse failed, falling back to bitmap', err)
          }
          // Fallback: import as bitmap.
          const assetId = await addAsset(file)
          const size = await readImageSize(file)
          const at = {
            x: drop.x - size.width / 2 + imageIndex * 16,
            y: drop.y - size.height / 2 + imageIndex * 16,
          }
          addBitmap(selectedLayerId, assetId, at, size)
          imageIndex++
        } else if (file.type.startsWith('video/')) {
          const assetId = await addAsset(file)
          const size = await readVideoSize(file)
          const at = {
            x: drop.x - size.width / 2 + imageIndex * 16,
            y: drop.y - size.height / 2 + imageIndex * 16,
          }
          addVideo(selectedLayerId, assetId, at, size)
          imageIndex++
        } else if (file.type.startsWith('audio/')) {
          // Audio has no on-stage representation (yet) — lives in the
          // asset library, triggered via scripts: audio.play(assetId).
          const assetId = await addAsset(file)
          console.log(`[Flash2026] imported audio as asset "${assetId}" (${file.name})`)
        } else {
          console.warn('[Flash2026] unsupported drop type:', file.type, file.name)
        }
      } catch (err) {
        console.warn('[Flash2026] drop failed', file.name, err)
      }
    }
  }

  return (
    <div
      ref={wrapRef}
      onWheel={onWheel}
      onDragOver={onDragOver}
      onDragLeave={onDragLeave}
      onDrop={onDrop}
      className="flex-1 relative flex flex-col items-center justify-center overflow-auto"
      style={{
        background: 'var(--bg)',
        outline: isDragHover ? '2px dashed var(--accent)' : 'none',
        outlineOffset: '-16px',
      }}
    >
      <div
        ref={hostRef}
        onMouseDown={onMouseDown}
        onMouseMove={onMouseMove}
        onMouseUp={onMouseUp}
        onMouseLeave={() => {
          // Don't kill scale drags on leave — window-level handlers
          // continue tracking. Pen also stays active until double-click.
          const k = draftRef.current?.kind
          if (k !== 'pen' && k !== 'scale') draftRef.current = null
        }}
        onDoubleClick={onDoubleClick}
        style={{
          position: 'relative',
          boxShadow: '0 8px 32px rgba(0,0,0,0.5)',
          background: stageCfg.background,
          cursor: cursorFor(activeTool),
        }}
      >
        {/* Onion skin — renders past/future frames as ghosts. Lives
           ABOVE Pixi but BELOW grid / snap / draft overlays so the
           live frame stays visually dominant. */}
        <OnionSkinOverlay stageW={stageCfg.width} stageH={stageCfg.height} />

        {/* Grid overlay — subtle dot pattern when `showGrid` is on.
           Positioned in stage-space via absolute inset so it scales
           with the stage zoom. */}
        <GridOverlay stageW={stageCfg.width} stageH={stageCfg.height} />

        {/* Snap-guide lines — shown transiently while a move drag
           is snapping to a landmark. Cleared on mouseup. */}
        <SnapOverlay stageW={stageCfg.width} stageH={stageCfg.height} />

        {/* Draft overlay rendered above the canvas via SVG */}
        <DraftOverlay
          draft={draftRef.current}
          stageW={stageCfg.width}
          stageH={stageCfg.height}
          fillColor={fillColor}
          strokeColor={strokeColor}
        />

        {/* Selection overlay — outline + interactive corner handles.
           Hidden during playback so the handles don't intercept clicks
           meant for script listeners. */}
        {!isPlaying &&
          (activeTool === 'select' || activeTool === 'transform') &&
          selectedNodeIds.length === 1 && (
            <SelectionOverlayWrapper
              nodeId={selectedNodeIds[0]}
              doc={doc}
              symbolId={symbolId}
              playhead={playhead}
              stageW={stageCfg.width}
              stageH={stageCfg.height}
              onHandleDown={startScale}
              onEdgeDown={activeTool === 'transform' ? startSkew : undefined}
              onRadiusDown={startCornerRadius}
            />
          )}

        {/* In-place text editor — appears on stage at the text's
           position while editing. Replaces the old window.prompt flow. */}
        <TextEditorOverlay
          doc={doc}
          symbolId={symbolId}
          stageW={stageCfg.width}
          stageH={stageCfg.height}
        />

        {/* Bitmap crop/mask editor — appears on top of the selected
           image when cropEditingBitmapId is set. */}
        <BitmapCropOverlay
          doc={doc}
          symbolId={symbolId}
          stageW={stageCfg.width}
          stageH={stageCfg.height}
        />
      </div>

      {/* Zoom pill — single chip that shows the current zoom %. Click
         to toggle fit-to-window. ⌘+ / ⌘− shortcuts are still wired in
         useKeyboardShortcuts, so precise zooming lives on the keyboard
         (the old +/− buttons cluttered the corner). */}
      <div className="absolute right-4 bottom-4 flex items-center">
        <button
          className="pill mono"
          style={{ minWidth: 72 }}
          title="Click to toggle fit-to-window · ⌘+/⌘− to zoom"
          onClick={() => setFit(!fit)}
        >
          {fit ? 'Fit' : `${Math.round(zoom * 100)}%`}
        </button>
      </div>

      {/* Esc-to-cancel hint when pen is in progress */}
      {draftRef.current?.kind === 'pen' && (
        <div
          className="absolute pill mono"
          style={{
            top: 16, left: '50%', transform: 'translateX(-50%)',
            fontSize: 10, height: 26, cursor: 'default',
          }}
        >
          Pen — click to add points · double-click to finish · Esc to cancel
        </div>
      )}
    </div>
  )
}

/**
 * Compute the new transform when a corner handle is dragged.
 * Anchor (the opposite corner) stays fixed; the dragged corner
 * follows the mouse. Shift locks the aspect ratio of the original
 * shape (preserves startTransform.scaleX / startTransform.scaleY).
 *
 * Assumes bounds.x = bounds.y = 0 (true for shapes we currently
 * generate). Ignores rotation — handles are axis-aligned for v0.2.
 */
function computeScaleTransform(
  d: DraftScale,
  mouse: Pt,
  shift: boolean,
): Partial<Transform> {
  const { anchorScreen, startTransform, startBounds, corner } = d
  const bw = startBounds.width
  const bh = startBounds.height

  // Sign of expected drag direction for each axis:
  //   br: +x +y    tl: -x -y    tr: +x -y    bl: -x +y
  const sx = corner === 'tl' || corner === 'bl' ? -1 : 1
  const sy = corner === 'tl' || corner === 'tr' ? -1 : 1

  const dx = mouse.x - anchorScreen.x
  const dy = mouse.y - anchorScreen.y

  let newScaleX = (sx * dx) / bw
  let newScaleY = (sy * dy) / bh

  // Don't let the shape collapse to zero (or invert via accident);
  // user can still drag past zero deliberately to flip.
  const MIN = 0.01
  if (Math.abs(newScaleX) < MIN) newScaleX = Math.sign(newScaleX || 1) * MIN
  if (Math.abs(newScaleY) < MIN) newScaleY = Math.sign(newScaleY || 1) * MIN

  if (shift) {
    // Lock to original aspect ratio: scale uniformly relative to
    // startTransform's existing X/Y scales. Use whichever axis the
    // user is "leading" so the drag follows the cursor naturally.
    const fX = Math.abs(newScaleX) / Math.abs(startTransform.scaleX || MIN)
    const fY = Math.abs(newScaleY) / Math.abs(startTransform.scaleY || MIN)
    const f = Math.max(fX, fY)
    newScaleX = Math.sign(newScaleX) * Math.abs(startTransform.scaleX) * f
    newScaleY = Math.sign(newScaleY) * Math.abs(startTransform.scaleY) * f
  }

  // Position so the anchor corner stays put.
  // For each corner, x/y origin is on the OPPOSITE side from the anchor.
  let newX: number, newY: number
  switch (corner) {
    case 'br': newX = anchorScreen.x;                       newY = anchorScreen.y;                       break
    case 'tl': newX = anchorScreen.x - bw * newScaleX;      newY = anchorScreen.y - bh * newScaleY;      break
    case 'tr': newX = anchorScreen.x;                       newY = anchorScreen.y - bh * newScaleY;      break
    case 'bl': newX = anchorScreen.x - bw * newScaleX;      newY = anchorScreen.y;                       break
  }

  return { x: newX, y: newY, scaleX: newScaleX, scaleY: newScaleY }
}

/**
 * Compute a skew patch from a Free-Transform mid-edge drag.
 *
 * Model: the node has an axis-aligned bounding box with a free edge
 * (under the cursor) and a fixed edge (the opposite side). Dragging
 * the free edge parallel to its own axis shears the shape. The angle
 * is derived from the projected drag delta relative to the shape's
 * (pre-skew) width/height — dragging the top-edge handle sideways by
 * `dx` across a shape of height `h` corresponds to a skewX of
 * `atan2(dx, h)`.
 *
 * Sign per edge:
 *   bottom / right → drag + direction → skew grows
 *   top    / left  → drag + direction → skew shrinks (mirror handle)
 *
 * Position-compensation note: Pixi applies skew around the node's
 * origin (0, 0 in local space, i.e. the top-left corner in world
 * space). So shifting skewX alone translates the bottom edge
 * sideways — this matches Free Transform's natural feel when the
 * top-edge handle is dragged (top stays put, bottom shifts), but we
 * flip the sign for the bottom-edge handle so the bottom stays under
 * the cursor while the top shifts. Same idea for left/right.
 *
 * Translation is therefore only applied when the dragged edge is the
 * one that would otherwise move — top/bottom shift `x` by
 * `(tan(newSkew) − tan(oldSkew)) × h` so the dragged-edge midpoint
 * tracks the cursor, and similarly for left/right on `y`.
 */
function computeSkewTransform(d: DraftSkew, mouse: Pt): Partial<Transform> {
  const { handleStart, heightPx, widthPx, edge, startTransform: t } = d
  const dx = mouse.x - handleStart.x
  const dy = mouse.y - handleStart.y

  if (edge === 'top' || edge === 'bottom') {
    // Positive dx on the bottom edge shifts the bottom RIGHT relative
    // to the top → skewX.x increases. On the top edge, the top shifts
    // right relative to the bottom → same visual, but Pixi's skewX
    // anchors the top, so to keep the bottom visually put while the
    // user pulls the top right, skewX must DECREASE. Sign handles it.
    const sign = edge === 'bottom' ? 1 : -1
    const deltaSkewX = Math.atan2(sign * dx, heightPx)
    const newSkewX = t.skewX != null ? t.skewX + deltaSkewX : deltaSkewX
    // Compensate x only when dragging the top edge — Pixi skew pivots
    // around local (0,0), so by default the TOP stays put and the
    // bottom slides. That's the desired behaviour for the bottom
    // handle. For the top handle we want the bottom to stay put, so
    // translate x by the amount the bottom would have moved.
    if (edge === 'top') {
      const oldSkew = t.skewX ?? 0
      const drift = Math.sin(newSkewX) * heightPx - Math.sin(oldSkew) * heightPx
      return { skewX: newSkewX, x: t.x - drift }
    }
    return { skewX: newSkewX }
  } else {
    const sign = edge === 'right' ? 1 : -1
    const deltaSkewY = Math.atan2(sign * dy, widthPx)
    const newSkewY = t.skewY != null ? t.skewY + deltaSkewY : deltaSkewY
    if (edge === 'left') {
      const oldSkew = t.skewY ?? 0
      const drift = Math.sin(newSkewY) * widthPx - Math.sin(oldSkew) * widthPx
      return { skewY: newSkewY, y: t.y - drift }
    }
    return { skewY: newSkewY }
  }
}

/**
 * Compute the two effective corners of a rect/ellipse drag given the
 * original mousedown position (`origin`), current mouse position (`p`),
 * and modifier state.
 *
 *   no modifier:   corners are origin and p (standard drag)
 *   Shift:         square/circle anchored at origin, sized by max(|dx|, |dy|)
 *   Alt:           centered at origin; shape extends equally both ways
 *   Alt + Shift:   centered square/circle
 */
function computeDragCorners(origin: Pt, p: Pt, shift: boolean, alt: boolean): [Pt, Pt] {
  const dx = p.x - origin.x
  const dy = p.y - origin.y

  if (alt && shift) {
    const size = Math.max(Math.abs(dx), Math.abs(dy))
    return [
      { x: origin.x - size, y: origin.y - size },
      { x: origin.x + size, y: origin.y + size },
    ]
  }
  if (alt) {
    return [
      { x: origin.x - dx, y: origin.y - dy },
      { x: origin.x + dx, y: origin.y + dy },
    ]
  }
  if (shift) {
    const size = Math.max(Math.abs(dx), Math.abs(dy))
    const sx = dx === 0 ? 1 : Math.sign(dx)
    const sy = dy === 0 ? 1 : Math.sign(dy)
    return [origin, { x: origin.x + sx * size, y: origin.y + sy * size }]
  }
  return [origin, p]
}

function clampZoom(z: number): number {
  return Math.max(0.05, Math.min(16, z))
}

/**
 * Onion skin overlay — renders `onionBefore` past + `onionAfter` future
 * integer frames of the active symbol as SVG paths at falling-off
 * opacity. Only ShapeNodes are drawn for now (text / bitmap / video
 * skipped — they'd need different rendering and add noise).
 */
function OnionSkinOverlay({ stageW, stageH }: { stageW: number; stageH: number }) {
  const on = useStore(s => s.onionSkinOn)
  const before = useStore(s => s.onionBefore)
  const after = useStore(s => s.onionAfter)
  const playhead = useStore(s => s.playhead)
  const isPlaying = useStore(s => s.isPlaying)
  const sym = useStore(s => s.doc.symbols[s.selectedSymbolId] ?? s.doc.symbols[s.doc.rootSymbolId])
  // Hide during playback — onion skin is an authoring aid.
  if (!on || isPlaying || !sym || (before === 0 && after === 0)) return null

  const current = Math.floor(playhead)
  const frames: Array<{ f: number; side: 'back' | 'fwd'; offset: number }> = []
  for (let i = 1; i <= before; i++) {
    const f = current - i
    if (f >= 1) frames.push({ f, side: 'back', offset: i })
  }
  for (let i = 1; i <= after; i++) {
    const f = current + i
    if (f <= sym.totalFrames) frames.push({ f, side: 'fwd', offset: i })
  }

  return (
    <svg
      style={{
        position: 'absolute', inset: 0, width: '100%', height: '100%',
        pointerEvents: 'none',
      }}
      viewBox={`0 0 ${stageW} ${stageH}`}
      preserveAspectRatio="none"
    >
      {frames.map(({ f, side, offset }) => {
        // Alpha falloff: first ghost at 0.35, each step halves roughly.
        const alpha = 0.35 / offset
        // Back frames tinted blueish, forward frames reddish (classic
        // Flash convention so you can tell which way time is going).
        const tint = side === 'back' ? '#3a6ea8' : '#c26363'
        const layers = resolveSymbol(sym, f)
        return layers.flatMap(l => l.nodes.map(n => {
          if (n.kind !== 'shape') return null
          const t = n.transform
          if (!t.visible || t.alpha <= 0.02) return null
          return (
            <g
              key={`${f}:${l.layerId}:${n.id}`}
              transform={`translate(${t.x} ${t.y}) rotate(${t.rotation * 180 / Math.PI}) scale(${t.scaleX} ${t.scaleY})`}
              opacity={alpha}
            >
              <path d={n.d} fill={tint} stroke="none" />
            </g>
          )
        }))
      })}
    </svg>
  )
}

/** Subtle grid dots at every `gridSize` step, rendered in stage-space.
    Toggled by `showGrid` in the store. Muted colour + low opacity so
    it doesn't fight real content. */
function GridOverlay({ stageW, stageH }: { stageW: number; stageH: number }) {
  const show = useStore(s => s.showGrid)
  const gridSize = useStore(s => s.gridSize)
  if (!show) return null
  const dots: Array<{ x: number; y: number }> = []
  for (let x = 0; x <= stageW; x += gridSize) {
    for (let y = 0; y <= stageH; y += gridSize) {
      dots.push({ x, y })
    }
  }
  return (
    <svg
      style={{
        position: 'absolute', inset: 0, width: '100%', height: '100%',
        pointerEvents: 'none',
      }}
      viewBox={`0 0 ${stageW} ${stageH}`}
      preserveAspectRatio="none"
    >
      {dots.map((d, i) => (
        <circle key={i} cx={d.x} cy={d.y} r={0.6} fill="var(--text-lo)" opacity={0.35} />
      ))}
    </svg>
  )
}

/** Thin mint lines indicating live snap targets during a move drag. */
function SnapOverlay({ stageW, stageH }: { stageW: number; stageH: number }) {
  const guides = useStore(s => s.activeSnapGuides)
  if (guides.length === 0) return null
  return (
    <svg
      style={{
        position: 'absolute', inset: 0, width: '100%', height: '100%',
        pointerEvents: 'none',
        overflow: 'visible',
      }}
      viewBox={`0 0 ${stageW} ${stageH}`}
      preserveAspectRatio="none"
    >
      {guides.map((g, i) =>
        g.axis === 'x'
          ? <line key={i} x1={g.position} y1={0} x2={g.position} y2={stageH} stroke="var(--accent)" strokeWidth={0.5} vectorEffect="non-scaling-stroke" />
          : <line key={i} x1={0} y1={g.position} x2={stageW} y2={g.position} stroke="var(--accent)" strokeWidth={0.5} vectorEffect="non-scaling-stroke" />
      )}
    </svg>
  )
}

/** Union bounding box of the currently selected nodes, in stage-space.
    Used at the start of a move-drag so snap math can compare the whole
    selection's intended position to other landmarks. Returns an empty
    box if no nodes resolve (shouldn't happen if called from the select
    drag path, but graceful if it does). */
function computeSelectionBbox(
  doc: ReturnType<typeof useStore.getState>['doc'],
  symbolId: string,
  playhead: number,
  ids: string[],
): { x: number; y: number; width: number; height: number } {
  const sym = doc.symbols[symbolId]
  if (!sym || ids.length === 0) return { x: 0, y: 0, width: 0, height: 0 }
  const idSet = new Set(ids)
  let minX = Infinity, minY = Infinity, maxX = -Infinity, maxY = -Infinity
  for (const layer of sym.layers) {
    const resolved = resolveLayer(layer, playhead)
    for (const n of resolved) {
      if (!idSet.has(n.id) || n.kind === 'instance') continue
      const t = n.transform
      const bw = 'bounds' in n ? n.bounds.width  * Math.abs(t.scaleX || 1) : 0
      const bh = 'bounds' in n ? n.bounds.height * Math.abs(t.scaleY || 1) : 0
      if (t.x < minX) minX = t.x
      if (t.y < minY) minY = t.y
      if (t.x + bw > maxX) maxX = t.x + bw
      if (t.y + bh > maxY) maxY = t.y + bh
    }
  }
  if (!Number.isFinite(minX)) return { x: 0, y: 0, width: 0, height: 0 }
  return { x: minX, y: minY, width: maxX - minX, height: maxY - minY }
}

/** Read a video file's intrinsic dimensions via a throwaway <video>
    element. Used at drop time to size VideoNodes to the source. */
function readVideoSize(file: File): Promise<{ width: number; height: number }> {
  return new Promise((resolve, reject) => {
    const v = document.createElement('video')
    const url = URL.createObjectURL(file)
    v.preload = 'metadata'
    v.muted = true
    v.onloadedmetadata = () => {
      const w = v.videoWidth || 640
      const h = v.videoHeight || 360
      URL.revokeObjectURL(url)
      resolve({ width: w, height: h })
    }
    v.onerror = () => { URL.revokeObjectURL(url); reject(new Error('video decode failed')) }
    v.src = url
  })
}

/** Read an image file's natural dimensions by decoding it through an
    <img> element. Used by the stage drop handler to size BitmapNodes
    to the image's true pixel size on import. */
function readImageSize(file: File): Promise<{ width: number; height: number }> {
  return new Promise((resolve, reject) => {
    const img = new Image()
    const url = URL.createObjectURL(file)
    img.onload = () => {
      const w = img.naturalWidth || img.width
      const h = img.naturalHeight || img.height
      URL.revokeObjectURL(url)
      resolve({ width: w, height: h })
    }
    img.onerror = () => { URL.revokeObjectURL(url); reject(new Error('image decode failed')) }
    img.src = url
  })
}

function computeFit(wrap: HTMLDivElement | null, stage: { width: number; height: number }): number {
  // Keep this in sync with the inline fit calculation in the Stage
  // zoom effect (line ~105). Both reserve 64px for the zoom pill.
  if (!wrap) return 1
  const maxW = wrap.clientWidth  - 64
  const maxH = wrap.clientHeight - 64
  return Math.max(0.05, Math.min(maxW / stage.width, maxH / stage.height, 1))
}

function cursorFor(tool: string): string {
  switch (tool) {
    case 'rect':
    case 'ellipse':
    case 'pen':
    case 'pencil':
      return 'crosshair'
    case 'text':
      return 'text'
    case 'eyedrop':
      return 'copy'
    case 'transform':
      return 'move'
    default:
      return 'default'
  }
}

// ─── Draft overlay (in-progress drawing preview, SVG over canvas) ──

function DraftOverlay({
  draft, stageW, stageH, fillColor, strokeColor,
}: {
  draft: Draft
  stageW: number
  stageH: number
  fillColor: string
  strokeColor: string
}) {
  if (!draft) return null

  return (
    <svg
      style={{
        position: 'absolute', inset: 0,
        width: '100%', height: '100%',
        pointerEvents: 'none',
      }}
      viewBox={`0 0 ${stageW} ${stageH}`}
      preserveAspectRatio="none"
    >
      {draft.kind === 'rect' && (
        <rect
          x={Math.min(draft.a.x, draft.b.x)}
          y={Math.min(draft.a.y, draft.b.y)}
          width={Math.abs(draft.b.x - draft.a.x)}
          height={Math.abs(draft.b.y - draft.a.y)}
          fill={fillColor} fillOpacity={0.6}
          stroke={strokeColor} strokeDasharray="4 3"
        />
      )}
      {draft.kind === 'ellipse' && (
        <ellipse
          cx={(draft.a.x + draft.b.x) / 2}
          cy={(draft.a.y + draft.b.y) / 2}
          rx={Math.abs(draft.b.x - draft.a.x) / 2}
          ry={Math.abs(draft.b.y - draft.a.y) / 2}
          fill={fillColor} fillOpacity={0.6}
          stroke={strokeColor} strokeDasharray="4 3"
        />
      )}
      {draft.kind === 'pencil' && draft.points.length > 1 && (
        <polyline
          points={draft.points.map(p => `${p.x},${p.y}`).join(' ')}
          fill="none" stroke={strokeColor} strokeWidth={1.5}
        />
      )}
      {draft.kind === 'pen' && (
        <>
          <polyline
            points={[...draft.points, draft.cursor].map(p => `${p.x},${p.y}`).join(' ')}
            fill="none" stroke={strokeColor} strokeDasharray="4 3"
          />
          {draft.points.map((p, i) => (
            <rect key={i} x={p.x - 3} y={p.y - 3} width={6} height={6}
              style={{ fill: 'var(--bg)', stroke: 'var(--accent)' }}
              strokeWidth={1} />
          ))}
        </>
      )}
      {draft.kind === 'box' && (
        <rect
          x={Math.min(draft.origin.x, draft.cursor.x)}
          y={Math.min(draft.origin.y, draft.cursor.y)}
          width={Math.abs(draft.cursor.x - draft.origin.x)}
          height={Math.abs(draft.cursor.y - draft.origin.y)}
          style={{ fill: 'var(--accent-muted)', stroke: 'var(--accent)' }}
          strokeWidth={1}
          strokeDasharray="4 3"
          vectorEffect="non-scaling-stroke"
        />
      )}
    </svg>
  )
}

// ─── Selection overlay (outline + draggable corner handles) ────────

// ─── In-place text editor ─────────────────────────────────────────
//
// Positioned absolutely inside the host div (same coordinate space as
// the SVG draft/selection overlays). Rendered as a DOM textarea so
// real text input works natively. Font size / family / color mirror
// the TextNode so it looks like editing the shape in place.
// Autofocus on mount; commit on blur or Escape. Empty text on commit
// deletes the TextNode (so clicking-A-without-typing leaves no ghost).

function TextEditorOverlay({
  doc, symbolId, stageW, stageH,
}: {
  doc: ReturnType<typeof useStore.getState>['doc']
  symbolId: string
  stageW: number
  stageH: number
}) {
  const editingId = useStore(s => s.editingTextNodeId)
  const setEditing = useStore(s => s.setEditingText)
  const updateText = useStore(s => s.updateTextProps)
  const deleteSelection = useStore(s => s.deleteSelection)
  const setSelectedNodes = useStore(s => s.setSelectedNodes)
  const taRef = useRef<HTMLTextAreaElement | null>(null)
  // Ignore the very first blur — it fires if focus shifts during the
  // click-release that opened the editor. Without this guard, an empty
  // text node gets auto-deleted before the user can even start typing.
  const justMountedRef = useRef(false)

  // Find the text node in the document
  const node = useMemo(() => {
    if (!editingId) return null
    const sym = doc.symbols[symbolId]
    if (!sym) return null
    for (const layer of sym.layers) {
      for (const span of layer.spans) {
        if (span.type !== 'keyframe') continue
        const n = span.nodes.find(n => n.id === editingId)
        if (n && n.kind === 'text') return n
      }
    }
    return null
  }, [doc, symbolId, editingId])

  useEffect(() => {
    if (editingId && taRef.current) {
      justMountedRef.current = true
      taRef.current.focus()
      taRef.current.select()
      // Clear the flag shortly after mount so real blurs still commit.
      const t = setTimeout(() => { justMountedRef.current = false }, 250)
      return () => clearTimeout(t)
    }
  }, [editingId])

  if (!editingId || !node) return null

  const commit = () => {
    if (justMountedRef.current) {
      // Refocus — the early blur was spurious.
      taRef.current?.focus()
      return
    }
    // Only auto-delete if the user explicitly left the editor with
    // empty content. Keeps the user's intent as primary.
    if (node.text.trim() === '') {
      setSelectedNodes([editingId])
      deleteSelection()
    }
    setEditing(null)
  }

  const t = node.transform
  // Position in stage coords → percent of the host box (host's CSS size
  // equals the canvas's CSS size via the zoom effect).
  const xPct = (t.x / stageW) * 100
  const yPct = (t.y / stageH) * 100
  // Font size: stage pixels scaled by the shape's own Y scale. At 100%
  // zoom this matches the Pixi-rendered text. At non-1 zoom the editor
  // text is slightly off-scale — acceptable for v0.2; we'll wire it to
  // observe the actual canvas rect later.
  const fontSize = node.fontSize * Math.abs(t.scaleY || 1)
  // Pull the resolved style so the overlay mirrors Pixi. The `value` is
  // still the raw node.text — we don't want textTransform baked into
  // what the user is editing, only into what Pixi draws.
  const weight = node.fontWeight ?? 400
  const italic = (node.fontStyle ?? 'normal') === 'italic'
  const align  = node.textAlign ?? 'left'
  const lineH  = node.lineHeight ?? 1.2
  const letSp  = node.letterSpacing ?? 0
  // Emulate textTransform on the overlay via CSS — preserves the raw
  // underlying text in the textarea's value.
  const cssTransform =
    node.textTransform === 'uppercase' ? 'uppercase' :
    node.textTransform === 'lowercase' ? 'lowercase' :
    'none'
  // Variable-font axes → font-variation-settings string.
  const fvs = node.fontVariationSettings
  const fvsCss = fvs
    ? Object.entries(fvs).filter(([, v]) => Number.isFinite(v)).map(([k, v]) => `"${k}" ${v}`).join(', ')
    : ''

  return (
    <textarea
      ref={taRef}
      autoFocus
      value={node.text}
      onChange={(e) => updateText(editingId, { text: e.target.value })}
      onBlur={commit}
      onKeyDown={(e) => {
        if (e.key === 'Escape') { e.preventDefault(); justMountedRef.current = false; commit() }
        // Cmd/Ctrl+Enter commits; plain Enter inserts a newline.
        if ((e.metaKey || e.ctrlKey) && e.key === 'Enter') {
          e.preventDefault(); justMountedRef.current = false; commit()
        }
      }}
      className="no-drag"
      style={{
        position: 'absolute',
        left: `${xPct}%`,
        top:  `${yPct}%`,
        fontSize: `${fontSize}px`,
        fontFamily: node.fontFamily,
        fontWeight: weight,
        fontStyle: italic ? 'italic' : 'normal',
        textAlign: align,
        letterSpacing: `${letSp}px`,
        lineHeight: lineH,
        textTransform: cssTransform,
        fontVariationSettings: fvsCss || undefined,
        color: node.fill,
        background: 'transparent',
        border: '1px solid var(--accent)',
        outline: 'none',
        padding: '2px 4px',
        margin: 0,
        resize: 'none',
        overflow: 'hidden',
        minWidth: 60,
        minHeight: fontSize * lineH,
        whiteSpace: 'pre',
        boxShadow: '0 0 0 1px rgba(0,0,0,0.05)',
        zIndex: 10,
      }}
      rows={1}
      placeholder="Type…"
    />
  )
}

// ─── Bitmap crop / mask editor overlay ────────────────────────────
//
// Appears over a selected BitmapNode when cropEditingBitmapId is set
// in the store. Shows the image at its on-stage position, a draggable
// crop rectangle (initially = full image), and a corner-radius slider
// at the top. Commits via Enter / Escape / click-outside.

function BitmapCropOverlay({
  doc, symbolId, stageW, stageH,
}: {
  doc: ReturnType<typeof useStore.getState>['doc']
  symbolId: string
  stageW: number
  stageH: number
}) {
  const editingId = useStore(s => s.cropEditingBitmapId)
  const setEditing = useStore(s => s.setCropEditingBitmap)
  const updateBitmap = useStore(s => s.updateBitmapProps)

  const node = useMemo(() => {
    if (!editingId) return null
    const sym = doc.symbols[symbolId]
    if (!sym) return null
    for (const layer of sym.layers) {
      for (const span of layer.spans) {
        if (span.type !== 'keyframe') continue
        const n = span.nodes.find(n => n.id === editingId)
        if (n && n.kind === 'bitmap') return n
      }
    }
    return null
  }, [doc, symbolId, editingId])

  const asset = node ? doc.assets[node.assetId] : null

  // Local state for crop rect (in bounds-space px). Init from node.crop
  // or default to full image.
  const [draft, setDraft] = useState<{ x: number; y: number; w: number; h: number } | null>(null)
  useEffect(() => {
    if (!node) { setDraft(null); return }
    const c = node.crop
    setDraft(c
      ? { x: c.x, y: c.y, w: c.width, h: c.height }
      : { x: 0, y: 0, w: node.bounds.width, h: node.bounds.height })
  }, [node?.id, node?.crop?.x, node?.crop?.y, node?.crop?.width, node?.crop?.height, node?.bounds.width, node?.bounds.height])

  const dragRef = useRef<
    | { kind: 'move'; startX: number; startY: number; orig: { x: number; y: number; w: number; h: number } }
    | { kind: 'edge'; edge: 'l'|'r'|'t'|'b'; startX: number; startY: number; orig: { x: number; y: number; w: number; h: number } }
    | null
  >(null)

  useEffect(() => {
    if (!editingId) return
    const h = (e: KeyboardEvent) => {
      if (e.key === 'Escape') { e.preventDefault(); setEditing(null) }
      if (e.key === 'Enter')  {
        if (node && draft) {
          const isFull = draft.x === 0 && draft.y === 0 &&
            draft.w === node.bounds.width && draft.h === node.bounds.height
          updateBitmap(node.id, {
            crop: isFull ? undefined : { x: draft.x, y: draft.y, width: draft.w, height: draft.h },
          })
        }
        setEditing(null)
      }
    }
    window.addEventListener('keydown', h)
    return () => window.removeEventListener('keydown', h)
  }, [editingId, node, draft, setEditing, updateBitmap])

  useEffect(() => {
    if (!editingId) return
    const up = () => { dragRef.current = null }
    const move = (e: MouseEvent) => {
      const d = dragRef.current
      if (!d || !node || !draft) return
      // Convert screen delta to stage-space delta via the inverse of
      // how the bitmap is scaled on stage. 1px of screen at zoom 1 is
      // 1px in bounds-space (our crop units) / node.transform.scale.
      const sx = Math.abs(node.transform.scaleX) || 1
      const sy = Math.abs(node.transform.scaleY) || 1
      // Find the Pixi canvas via its distinctive position under #root.
      const canvas = document.querySelector('#root canvas') as HTMLCanvasElement | null
      if (!canvas) return
      const r = canvas.getBoundingClientRect()
      const stageToScreenX = r.width / stageW
      const stageToScreenY = r.height / stageH
      const screenDx = e.clientX - d.startX
      const screenDy = e.clientY - d.startY
      const dx = screenDx / stageToScreenX / sx
      const dy = screenDy / stageToScreenY / sy
      const b = node.bounds
      if (d.kind === 'move') {
        const nx = Math.max(0, Math.min(b.width  - d.orig.w, d.orig.x + dx))
        const ny = Math.max(0, Math.min(b.height - d.orig.h, d.orig.y + dy))
        setDraft({ x: nx, y: ny, w: d.orig.w, h: d.orig.h })
      } else if (d.kind === 'edge') {
        let { x, y, w, h } = d.orig
        if (d.edge === 'l') { const nx = Math.max(0, Math.min(x + w - 8, x + dx)); w = x + w - nx; x = nx }
        if (d.edge === 'r') { w = Math.max(8, Math.min(b.width  - x, d.orig.w + dx)) }
        if (d.edge === 't') { const ny = Math.max(0, Math.min(y + h - 8, y + dy)); h = y + h - ny; y = ny }
        if (d.edge === 'b') { h = Math.max(8, Math.min(b.height - y, d.orig.h + dy)) }
        setDraft({ x, y, w, h })
      }
    }
    window.addEventListener('mousemove', move)
    window.addEventListener('mouseup', up)
    return () => {
      window.removeEventListener('mousemove', move)
      window.removeEventListener('mouseup', up)
    }
  }, [editingId, node, draft, stageW, stageH])

  if (!editingId || !node || !asset || !draft) return null

  const t = node.transform
  // Screen-space rectangle of the node's bounds (percent of host).
  const onStageW = node.bounds.width  * Math.abs(t.scaleX)
  const onStageH = node.bounds.height * Math.abs(t.scaleY)
  const cropLeftPct   = ((t.x + draft.x * Math.abs(t.scaleX)) / stageW) * 100
  const cropTopPct    = ((t.y + draft.y * Math.abs(t.scaleY)) / stageH) * 100
  const cropWidthPct  = ((draft.w * Math.abs(t.scaleX)) / stageW) * 100
  const cropHeightPct = ((draft.h * Math.abs(t.scaleY)) / stageH) * 100
  const imgLeftPct    = (t.x / stageW) * 100
  const imgTopPct     = (t.y / stageH) * 100
  const imgWidthPct   = (onStageW / stageW) * 100
  const imgHeightPct  = (onStageH / stageH) * 100

  const startDrag = (kind: 'move' | 'edge', edge?: 'l'|'r'|'t'|'b') => (e: React.MouseEvent) => {
    e.preventDefault(); e.stopPropagation()
    dragRef.current = kind === 'move'
      ? { kind: 'move', startX: e.clientX, startY: e.clientY, orig: { ...draft } }
      : { kind: 'edge', edge: edge!, startX: e.clientX, startY: e.clientY, orig: { ...draft } }
  }

  const commit = () => {
    const isFull = draft.x === 0 && draft.y === 0 &&
      draft.w === node.bounds.width && draft.h === node.bounds.height
    updateBitmap(node.id, {
      crop: isFull ? undefined : { x: draft.x, y: draft.y, width: draft.w, height: draft.h },
    })
    setEditing(null)
  }

  return (
    <div style={{ position: 'absolute', inset: 0, zIndex: 20 }}>
      {/* Dim backdrop — click-outside to commit. */}
      <div
        onClick={commit}
        style={{
          position: 'absolute', inset: 0,
          background: 'rgba(0,0,0,0.45)',
        }}
      />
      {/* Unobstructed preview of the image at its on-stage position. */}
      <div
        style={{
          position: 'absolute',
          left: `${imgLeftPct}%`, top: `${imgTopPct}%`,
          width: `${imgWidthPct}%`, height: `${imgHeightPct}%`,
          background: `url(${asset.data}) no-repeat center / 100% 100%`,
          opacity: 0.35,
          transform: `rotate(${t.rotation}rad)`,
          transformOrigin: '0 0',
          pointerEvents: 'none',
        }}
      />
      {/* Crop rectangle — full-opacity image clipped to draft rect. */}
      <div
        onMouseDown={startDrag('move')}
        style={{
          position: 'absolute',
          left: `${cropLeftPct}%`, top: `${cropTopPct}%`,
          width: `${cropWidthPct}%`, height: `${cropHeightPct}%`,
          backgroundImage: `url(${asset.data})`,
          backgroundRepeat: 'no-repeat',
          backgroundSize: `${imgWidthPct / cropWidthPct * 100}% ${imgHeightPct / cropHeightPct * 100}%`,
          backgroundPosition: `${- (draft.x / Math.max(1, draft.w)) * 100}% ${- (draft.y / Math.max(1, draft.h)) * 100}%`,
          border: '2px solid var(--accent)',
          borderRadius: node.cornerRadius ? `${node.cornerRadius}px` : 0,
          cursor: 'move',
          transform: `rotate(${t.rotation}rad)`,
          transformOrigin: '0 0',
        }}
      >
        {(['l','r','t','b'] as const).map(edge => {
          const style: React.CSSProperties = { position: 'absolute', background: 'transparent' }
          if (edge === 'l') Object.assign(style, { left: -4, top: 0, width: 8, height: '100%', cursor: 'ew-resize' })
          if (edge === 'r') Object.assign(style, { right: -4, top: 0, width: 8, height: '100%', cursor: 'ew-resize' })
          if (edge === 't') Object.assign(style, { top: -4, left: 0, width: '100%', height: 8, cursor: 'ns-resize' })
          if (edge === 'b') Object.assign(style, { bottom: -4, left: 0, width: '100%', height: 8, cursor: 'ns-resize' })
          return <div key={edge} onMouseDown={startDrag('edge', edge)} style={style} />
        })}
      </div>
      {/* Floating toolbar: corner radius + commit. */}
      <div
        className="no-drag pill"
        style={{
          position: 'absolute',
          top: 12, left: '50%', transform: 'translateX(-50%)',
          height: 32, padding: '0 10px',
          display: 'flex', alignItems: 'center', gap: 10,
          zIndex: 21,
        }}
      >
        <span className="caps mono" style={{ fontSize: 10, color: 'var(--text-lo)', letterSpacing: '0.15em' }}>
          Radius
        </span>
        <input
          type="range" min={0} max={Math.floor(Math.min(draft.w, draft.h) / 2)} step={1}
          value={node.cornerRadius ?? 0}
          onChange={(e) => updateBitmap(node.id, { cornerRadius: Number(e.target.value) })}
          className="no-drag"
          style={{ width: 140, accentColor: 'var(--accent)' }}
        />
        <span className="mono" style={{ fontSize: 10, minWidth: 24, textAlign: 'right' }}>
          {Math.round(node.cornerRadius ?? 0)}
        </span>
        <button
          className="pill icon-only"
          style={{ height: 22, width: 22 }}
          title="Commit crop (Enter)"
          onClick={commit}
        >
          ✓
        </button>
        <button
          className="pill icon-only"
          style={{ height: 22, width: 22 }}
          title="Cancel (Esc)"
          onClick={() => setEditing(null)}
        >
          <X size={11} />
        </button>
      </div>
    </div>
  )
}

/**
 * Wrapper that resolves the currently-displayed node and memoises it,
 * then passes it down. Keeps the inner overlay component pure.
 */
function SelectionOverlayWrapper({
  nodeId, doc, symbolId, playhead, stageW, stageH,
  onHandleDown, onEdgeDown, onRadiusDown,
}: {
  nodeId: string
  doc: ReturnType<typeof useStore.getState>['doc']
  symbolId: string
  playhead: number
  stageW: number
  stageH: number
  onHandleDown: (e: React.MouseEvent, corner: Corner, nodeId: string) => void
  onEdgeDown?: (e: React.MouseEvent, edge: Edge, nodeId: string) => void
  onRadiusDown?: (e: React.MouseEvent, nodeId: string) => void
}) {
  const node = useMemo<DisplayNode | null>(() => {
    try {
      const sym = doc.symbols[symbolId]
      if (!sym) return null
      for (const layer of sym.layers) {
        const resolved = resolveLayer(layer, playhead)
        const n = resolved.find(r => r.id === nodeId)
        if (n) return n
      }
      return null
    } catch (err) {
      console.warn('[Flash2026] SelectionOverlay resolver failed', err)
      return null
    }
  }, [doc, symbolId, nodeId, playhead])

  if (!node) return null
  // Instances are allowed — they carry `bounds` from the referenced
  // symbol's stage and support the same scale/skew handles as shapes.
  // Pre-`bounds` instances (older docs) get skipped so the overlay
  // doesn't try to render a zero-size frame.
  if (node.kind === 'instance' && !node.bounds) return null

  return (
    <SelectionOverlay
      node={node}
      nodeId={nodeId}
      stageW={stageW}
      stageH={stageH}
      onHandleDown={onHandleDown}
      onEdgeDown={onEdgeDown}
      onRadiusDown={onRadiusDown}
    />
  )
}

function SelectionOverlay({
  node, nodeId, stageW, stageH, onHandleDown, onEdgeDown, onRadiusDown,
}: {
  node: DisplayNode
  nodeId: string
  stageW: number
  stageH: number
  onHandleDown: (e: React.MouseEvent, corner: Corner, nodeId: string) => void
  onEdgeDown?: (e: React.MouseEvent, edge: Edge, nodeId: string) => void
  onRadiusDown?: (e: React.MouseEvent, nodeId: string) => void
}) {
  // Instance nodes skipped the whole overlay before — now they share
  // the shape path. `bounds` defaults to zero if an older instance
  // somehow reaches here, which would render an invisible overlay
  // rather than crashing. Corner-radius handle is rect-only further
  // down, so it never renders for instances.
  if (node.kind === 'instance' && !node.bounds) return null

  const t = node.transform
  const b = node.kind === 'instance'
    ? (node.bounds ?? { x: 0, y: 0, width: 0, height: 0 })
    : node.bounds
  const x = t.x + b.x * t.scaleX
  const y = t.y + b.y * t.scaleY
  const w = b.width  * t.scaleX
  const h = b.height * t.scaleY
  const absW = Math.abs(w)
  const absH = Math.abs(h)
  const cx = x + w / 2
  const cy = y + h / 2

  // Handle positions (stage coords)
  const corners: Array<{ corner: Corner; x: number; y: number; cursor: string }> = [
    { corner: 'tl', x,        y,        cursor: 'nwse-resize' },
    { corner: 'tr', x: x + w, y,        cursor: 'nesw-resize' },
    { corner: 'bl', x,        y: y + h, cursor: 'nesw-resize' },
    { corner: 'br', x: x + w, y: y + h, cursor: 'nwse-resize' },
  ]

  // Selection chrome reads accent/bg from CSS variables so the whole
  // overlay tracks the theme without a re-render path through React.
  const ACCENT = 'var(--accent)'
  const handleSize = 8   // stage-space

  // Size label contents and position (centered below shape).
  const label = `${Math.round(absW)} × ${Math.round(absH)}`
  // Rough text metrics — SVG text is hard to measure without DOM.
  // Approximate: 6px per char at 10px font + 12px padding.
  const labelW = label.length * 5.6 + 14
  const labelH = 16
  const labelY = y + absH + 10

  return (
    <svg
      style={{
        position: 'absolute', inset: 0,
        width: '100%', height: '100%',
        pointerEvents: 'none',
        overflow: 'visible',
      }}
      viewBox={`0 0 ${stageW} ${stageH}`}
      preserveAspectRatio="none"
    >
      {/* Center alignment guides — dashed lines extending to stage edges
         from the shape's centre. Helps with positioning by eye. */}
      <line
        x1={0} y1={cy} x2={stageW} y2={cy}
        stroke={ACCENT} strokeWidth={0.5} strokeDasharray="4 3"
        opacity={0.55}
        vectorEffect="non-scaling-stroke"
      />
      <line
        x1={cx} y1={0} x2={cx} y2={stageH}
        stroke={ACCENT} strokeWidth={0.5} strokeDasharray="4 3"
        opacity={0.55}
        vectorEffect="non-scaling-stroke"
      />

      {/* Bounding outline */}
      <rect
        x={x} y={y} width={absW} height={absH}
        fill="none"
        stroke={ACCENT} strokeWidth={1.5}
        vectorEffect="non-scaling-stroke"
      />

      {/* Corner handles — bg fill (inverts with theme) + accent border. */}
      {corners.map(c => (
        <rect
          key={c.corner}
          x={c.x - handleSize / 2} y={c.y - handleSize / 2}
          width={handleSize} height={handleSize}
          style={{
            fill: 'var(--bg)',
            stroke: 'var(--accent)',
            pointerEvents: 'all',
            cursor: c.cursor,
          }}
          strokeWidth={1.5}
          vectorEffect="non-scaling-stroke"
          onMouseDown={(e) => onHandleDown(e, c.corner, nodeId)}
        />
      ))}

      {/* Corner-radius handle — only on rects. Rides along the top edge
         at x + cornerRadius * scaleX, so dragging it right grows the
         radius and dragging left shrinks it. Rendered as a small
         diamond so it's visually distinct from the scale / skew
         handles, and always visible (including while skewing) so you
         can fine-tune rounding without tool switching. */}
      {onRadiusDown && node.kind === 'shape' && node.shapeKind === 'rect' && (() => {
        const maxR = Math.min(b.width, b.height) / 2
        const r = Math.max(0, Math.min(maxR, node.cornerRadius ?? 0))
        // Inset a touch from the top-left corner so it doesn't overlap
        // the corner scale handle when the radius is zero.
        const rx = (x < x + w ? x : x + w) + r * Math.abs(t.scaleX)
        const ry = (y < y + h ? y : y + h)
        const d = handleSize
        return (
          <polygon
            points={`${rx},${ry - d / 2} ${rx + d / 2},${ry} ${rx},${ry + d / 2} ${rx - d / 2},${ry}`}
            style={{
              fill: 'var(--bg)',
              stroke: 'var(--accent)',
              pointerEvents: 'all',
              cursor: 'ew-resize',
            }}
            strokeWidth={1.5}
            vectorEffect="non-scaling-stroke"
            onMouseDown={(ev) => onRadiusDown(ev, nodeId)}
          />
        )
      })()}

      {/* Mid-edge handles — only rendered when Free Transform is active.
         Circles instead of squares so the user sees at a glance that
         this is a different kind of handle (skew, not scale). Cursors
         hint at the shear axis. */}
      {onEdgeDown && (() => {
        const edges: Array<{ edge: Edge; x: number; y: number; cursor: string }> = [
          { edge: 'top',    x: x + w / 2, y: y,      cursor: 'ew-resize' },
          { edge: 'bottom', x: x + w / 2, y: y + h,  cursor: 'ew-resize' },
          { edge: 'left',   x: x,         y: y + h / 2, cursor: 'ns-resize' },
          { edge: 'right',  x: x + w,     y: y + h / 2, cursor: 'ns-resize' },
        ]
        return edges.map(e => (
          <circle
            key={e.edge}
            cx={e.x} cy={e.y}
            r={handleSize / 2}
            style={{
              fill: 'var(--accent)',
              stroke: 'var(--bg)',
              pointerEvents: 'all',
              cursor: e.cursor,
            }}
            strokeWidth={1.5}
            vectorEffect="non-scaling-stroke"
            onMouseDown={(ev) => onEdgeDown(ev, e.edge, nodeId)}
          />
        ))
      })()}

      {/* Size pill — "W × H" below the shape, centered. Pill bg is the
         accent; label is the app bg color so it reads on both themes. */}
      <g transform={`translate(${cx - labelW / 2}, ${labelY})`}>
        <rect
          x={0} y={0} width={labelW} height={labelH}
          style={{ fill: 'var(--accent)' }}
          rx={3} ry={3}
        />
        <text
          x={labelW / 2} y={labelH / 2 + 1}
          textAnchor="middle"
          dominantBaseline="middle"
          fontFamily="var(--mono), monospace"
          fontSize={9.5}
          fontWeight={600}
          style={{ fill: 'var(--bg)' }}
        >
          {label}
        </text>
      </g>
    </svg>
  )
}
