import type {
  DisplayNode, FrameSpan, KeyframeSpan, Layer, Symbol, TweenSpan,
} from '../document/types'
import { interpolateNode } from '../tween/interpolate'

/**
 * Resolve the display state of a symbol's layer at a given floating-point frame.
 * Returns the set of DisplayNodes to render, with transforms possibly interpolated.
 *
 * Rules:
 *  - If a tween span covers `frame`, interpolate between fromKeyframe and toKeyframe.
 *  - Else find the "covering" keyframe (the latest keyframe whose span contains frame).
 *  - Else return empty.
 */
export function resolveLayer(layer: Layer, frame: number): DisplayNode[] {
  if (!layer.visible) return []

  const tween = findCoveringTween(layer.spans, frame)
  if (tween) {
    const from = findKeyframeById(layer.spans, tween.fromKeyframeId)
    const to = findKeyframeById(layer.spans, tween.toKeyframeId)
    if (from && to) return tweenKeyframes(from, to, tween, frame)
    // Fall through on missing keyframes
  }

  const kf = findCoveringKeyframe(layer.spans, frame)
  if (kf) return kf.nodes
  return []
}

/** Return the list of (layer → display nodes) for the whole symbol at `frame`. */
export function resolveSymbol(sym: Symbol, frame: number): Array<{ layerId: string; nodes: DisplayNode[] }> {
  return sym.layers.map(l => ({ layerId: l.id, nodes: resolveLayer(l, frame) }))
}

// ─── Helpers ─────────────────────────────────────────────────────

function findCoveringKeyframe(spans: FrameSpan[], frame: number): KeyframeSpan | null {
  let best: KeyframeSpan | null = null
  for (const s of spans) {
    if (s.type !== 'keyframe') continue
    if (frame >= s.start && frame < s.start + s.length) {
      if (!best || s.start > best.start) best = s
    }
  }
  return best
}

function findCoveringTween(spans: FrameSpan[], frame: number): TweenSpan | null {
  for (const s of spans) {
    if (s.type !== 'tween') continue
    if (frame >= s.start && frame < s.start + s.length) return s
  }
  return null
}

function findKeyframeById(spans: FrameSpan[], id: string): KeyframeSpan | null {
  const s = spans.find(sp => sp.id === id)
  return s && s.type === 'keyframe' ? s : null
}

/**
 * Interpolate nodes shared by the two keyframes between their transforms.
 * Nodes present only in `from` remain at from.transform; only in `to` at to.transform.
 * Matching is by node id, so keyframes created by "insert keyframe" (which clones)
 * naturally tween when you then edit the second one.
 */
function tweenKeyframes(from: KeyframeSpan, to: KeyframeSpan, tween: TweenSpan, frame: number): DisplayNode[] {
  const rawT = (frame - tween.start) / Math.max(1, tween.length - 1)
  const t = Math.max(0, Math.min(1, rawT))

  const byIdFrom = new Map(from.nodes.map(n => [n.id, n]))
  const byIdTo = new Map(to.nodes.map(n => [n.id, n]))
  const ids = new Set([...byIdFrom.keys(), ...byIdTo.keys()])

  const out: DisplayNode[] = []
  for (const id of ids) {
    const a = byIdFrom.get(id)
    const b = byIdTo.get(id)
    if (a && b) {
      out.push(interpolateNode(a, b, t, tween.ease))
    } else if (a) {
      out.push(a)
    } else if (b) {
      out.push(b)
    }
  }
  return out
}
