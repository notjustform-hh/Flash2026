// Snapping helper for move-drag operations.
//
// Called by the Stage's onMouseMove while the user drags a selection.
// Given the intended delta (in stage pixels), returns the delta after
// snapping + a list of SnapGuide lines to render during the drag.
//
// Snap candidates, in priority order:
//   1. Stage center (x = stage.width/2, y = stage.height/2)
//   2. Stage edges (x = 0 / stage.width, y = 0 / stage.height)
//   3. Other non-selected nodes' left/center/right and top/middle/bottom
//   4. Grid lines (if snapToGrid enabled)
//
// Threshold is in screen pixels; callers pass the stage-space equivalent
// so the threshold scales inversely with zoom.

import type { DisplayNode, Symbol } from './document/types'
import type { SnapGuide } from './document/store'

export interface SnapArgs {
  /** Original x/y of the primary dragged node (at drag start). */
  origin: { x: number; y: number; width: number; height: number }
  /** Desired delta before snapping (from cursor movement). */
  delta: { dx: number; dy: number }
  /** Stage dimensions for stage-center + edge snaps. */
  stage: { width: number; height: number }
  /** All on-stage nodes (resolved to current playhead) so we can snap
      to their edges. Exclude the dragged ids from this list. */
  otherNodes: DisplayNode[]
  /** Threshold in stage-space px within which a snap fires. */
  threshold: number
  snapToGrid: boolean
  gridSize: number
}

export interface SnapResult {
  delta: { dx: number; dy: number }
  guides: SnapGuide[]
}

export function snapMoveDrag(args: SnapArgs): SnapResult {
  const { origin, delta, stage, otherNodes, threshold, snapToGrid, gridSize } = args

  // Key horizontal targets (x-axis positions that left / center / right
  // edges of the dragged bbox might land on).
  const xTargets: number[] = []
  const yTargets: number[] = []
  // Stage center + edges
  xTargets.push(0, stage.width / 2, stage.width)
  yTargets.push(0, stage.height / 2, stage.height)
  // Other nodes' edges + centers
  for (const n of otherNodes) {
    if (n.kind === 'instance') continue
    const nx = n.transform.x
    const ny = n.transform.y
    const nw = 'bounds' in n ? n.bounds.width  * Math.abs(n.transform.scaleX || 1) : 0
    const nh = 'bounds' in n ? n.bounds.height * Math.abs(n.transform.scaleY || 1) : 0
    xTargets.push(nx, nx + nw / 2, nx + nw)
    yTargets.push(ny, ny + nh / 2, ny + nh)
  }

  const desiredX = origin.x + delta.dx
  const desiredY = origin.y + delta.dy
  const dragLeft   = desiredX
  const dragCenter = desiredX + origin.width / 2
  const dragRight  = desiredX + origin.width
  const dragTop    = desiredY
  const dragMid    = desiredY + origin.height / 2
  const dragBot    = desiredY + origin.height

  // For each source (left/center/right of bbox) find closest target
  // within threshold; pick the single closest overall so we don't
  // rapidly flip between multiple equally-close candidates.
  const bestX = pickClosest(
    [
      { src: dragLeft,   from: 'left'   },
      { src: dragCenter, from: 'center' },
      { src: dragRight,  from: 'right'  },
    ],
    xTargets,
    threshold,
  )
  const bestY = pickClosest(
    [
      { src: dragTop, from: 'top'    },
      { src: dragMid, from: 'middle' },
      { src: dragBot, from: 'bottom' },
    ],
    yTargets,
    threshold,
  )

  let outDx = delta.dx
  let outDy = delta.dy
  const guides: SnapGuide[] = []

  if (bestX) {
    const sourceX = bestX.from === 'left' ? dragLeft : bestX.from === 'right' ? dragRight : dragCenter
    outDx = delta.dx + (bestX.target - sourceX)
    guides.push({ axis: 'x', position: bestX.target })
  } else if (snapToGrid) {
    const targetLeft = Math.round(dragLeft / gridSize) * gridSize
    outDx = delta.dx + (targetLeft - dragLeft)
  }

  if (bestY) {
    const sourceY = bestY.from === 'top' ? dragTop : bestY.from === 'bottom' ? dragBot : dragMid
    outDy = delta.dy + (bestY.target - sourceY)
    guides.push({ axis: 'y', position: bestY.target })
  } else if (snapToGrid) {
    const targetTop = Math.round(dragTop / gridSize) * gridSize
    outDy = delta.dy + (targetTop - dragTop)
  }

  return { delta: { dx: outDx, dy: outDy }, guides }
}

function pickClosest(
  sources: Array<{ src: number; from: string }>,
  targets: number[],
  threshold: number,
): { target: number; from: string } | null {
  let best: { target: number; from: string; dist: number } | null = null
  for (const s of sources) {
    for (const t of targets) {
      const d = Math.abs(t - s.src)
      if (d <= threshold && (!best || d < best.dist)) {
        best = { target: t, from: s.from, dist: d }
      }
    }
  }
  return best
}

/** Collect all nodes in the active symbol at the given frame, minus the
    ids to exclude (usually the dragged selection). */
export function collectSnapCandidates(
  sym: Symbol,
  frame: number,
  excludeIds: Set<string>,
  resolve: (sym: Symbol, frame: number) => Array<{ layerId: string; nodes: DisplayNode[] }>,
): DisplayNode[] {
  const out: DisplayNode[] = []
  const layers = resolve(sym, frame)
  for (const { nodes } of layers) {
    for (const n of nodes) {
      if (!excludeIds.has(n.id)) out.push(n)
    }
  }
  return out
}
