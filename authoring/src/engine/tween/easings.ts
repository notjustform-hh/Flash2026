// Robert Penner's easing functions — public domain.
// Input t is 0..1, output is 0..1.

import type { EaseId } from '../document/types'

const EASINGS: Record<string, (t: number) => number> = {
  linear: (t) => t,
  easeInQuad:    (t) => t * t,
  easeOutQuad:   (t) => t * (2 - t),
  easeInOutQuad: (t) => (t < 0.5 ? 2 * t * t : -1 + (4 - 2 * t) * t),
  easeInCubic:   (t) => t * t * t,
  easeOutCubic:  (t) => (--t) * t * t + 1,
  easeInOutCubic:(t) => (t < 0.5 ? 4 * t * t * t : (t - 1) * (2 * t - 2) * (2 * t - 2) + 1),
  easeInQuart:   (t) => t * t * t * t,
  easeOutQuart:  (t) => 1 - (--t) * t * t * t,
  easeInOutQuart:(t) => (t < 0.5 ? 8 * t * t * t * t : 1 - 8 * (--t) * t * t * t),
}

/**
 * Cubic-bezier (x1, y1, x2, y2) sampler — same formulation CSS uses
 * for `cubic-bezier(...)`. We Newton-iterate to invert x(t) for a
 * given input, then read y(t). Cached per control-point signature so
 * we don't rebuild the approximation on every frame.
 */
const bezierCache = new Map<string, (t: number) => number>()
function makeBezier(x1: number, y1: number, x2: number, y2: number): (t: number) => number {
  const key = `${x1},${y1},${x2},${y2}`
  const cached = bezierCache.get(key)
  if (cached) return cached
  const A = (a: number, b: number) => 1 - 3 * b + 3 * a
  const B = (a: number, b: number) => 3 * b - 6 * a
  const C = (a: number) => 3 * a
  const calc = (t: number, a: number, b: number) => ((A(a, b) * t + B(a, b)) * t + C(a)) * t
  const slope = (t: number, a: number, b: number) => 3 * A(a, b) * t * t + 2 * B(a, b) * t + C(a)
  const solveX = (x: number) => {
    let t = x
    for (let i = 0; i < 8; i++) {
      const currentSlope = slope(t, x1, x2)
      if (currentSlope === 0) return t
      const currentX = calc(t, x1, x2) - x
      t -= currentX / currentSlope
    }
    return t
  }
  const fn = (t: number) => {
    if (t <= 0) return 0
    if (t >= 1) return 1
    return calc(solveX(t), y1, y2)
  }
  bezierCache.set(key, fn)
  return fn
}

function parseBezier(id: string): [number, number, number, number] | null {
  const m = /^bezier\(\s*([^,]+)\s*,\s*([^,]+)\s*,\s*([^,]+)\s*,\s*([^)]+)\s*\)$/.exec(id)
  if (!m) return null
  const n = m.slice(1, 5).map(Number)
  if (n.some(x => !Number.isFinite(x))) return null
  return [n[0], n[1], n[2], n[3]]
}

export function ease(id: EaseId, t: number): number {
  const clamped = Math.max(0, Math.min(1, t))
  const preset = EASINGS[id as string]
  if (preset) return preset(clamped)
  const bez = parseBezier(id as string)
  if (bez) return makeBezier(...bez)(clamped)
  return clamped
}

export const EASING_IDS: EaseId[] = [
  'linear',
  'easeInQuad','easeOutQuad','easeInOutQuad',
  'easeInCubic','easeOutCubic','easeInOutCubic',
  'easeInQuart','easeOutQuart','easeInOutQuart',
]
