import type { Transform, EaseId, DisplayNode, Bounds } from '../document/types'
import { ease } from './easings'

/** Interpolate a Transform between a and b at progress t∈[0,1]. */
export function interpolateTransform(a: Transform, b: Transform, t: number, easeId: EaseId = 'linear'): Transform {
  const k = ease(easeId, t)
  return {
    x: lerp(a.x, b.x, k),
    y: lerp(a.y, b.y, k),
    scaleX: lerp(a.scaleX, b.scaleX, k),
    scaleY: lerp(a.scaleY, b.scaleY, k),
    rotation: lerpAngle(a.rotation, b.rotation, k),
    skewX: lerpAngle(a.skewX ?? 0, b.skewX ?? 0, k),
    skewY: lerpAngle(a.skewY ?? 0, b.skewY ?? 0, k),
    alpha: lerp(a.alpha, b.alpha, k),
    visible: k < 1 ? a.visible : b.visible,
  }
}

export function lerp(a: number, b: number, t: number): number {
  return a + (b - a) * t
}

/** Angle lerp that takes the shorter arc. */
export function lerpAngle(a: number, b: number, t: number): number {
  const TAU = Math.PI * 2
  let diff = ((b - a) % TAU + TAU) % TAU
  if (diff > Math.PI) diff -= TAU
  return a + diff * t
}

// ─── Color + structural lerps ─────────────────────────────────

/** Parse a 3/6/8-char hex color into rgba components (0..255 each). */
function parseHex(s: string): { r: number; g: number; b: number; a: number } | null {
  if (!s || s[0] !== '#') return null
  let hex = s.slice(1)
  if (hex.length === 3) hex = hex.split('').map(c => c + c).join('')
  if (hex.length === 6) hex += 'ff'
  if (hex.length !== 8) return null
  const n = (i: number) => parseInt(hex.slice(i, i + 2), 16)
  const r = n(0), g = n(2), b = n(4), a = n(6)
  if ([r, g, b, a].some(v => Number.isNaN(v))) return null
  return { r, g, b, a }
}
function hex2(n: number): string { return Math.max(0, Math.min(255, Math.round(n))).toString(16).padStart(2, '0') }

/** Color lerp in straight-rgba space. Returns `#rrggbb` when alpha is
    255 after blend, otherwise `#rrggbbaa`. Falls back to a discrete
    switch at t<0.5 if either side isn't a valid hex. */
export function lerpColor(a: string | null | undefined, b: string | null | undefined, t: number): string | null {
  const aa = a ?? null, bb = b ?? null
  if (aa === null && bb === null) return null
  if (aa === null || bb === null) return t < 0.5 ? aa : bb
  const pa = parseHex(aa); const pb = parseHex(bb)
  if (!pa || !pb) return t < 0.5 ? aa : bb
  const r = lerp(pa.r, pb.r, t)
  const g = lerp(pa.g, pb.g, t)
  const bl = lerp(pa.b, pb.b, t)
  const al = lerp(pa.a, pb.a, t)
  const hex = '#' + hex2(r) + hex2(g) + hex2(bl)
  return al >= 254.5 ? hex : hex + hex2(al)
}

/** Optional-number lerp: undefined on both sides → undefined; one side
    missing → lerp from the present value against itself (i.e., stays
    constant). Used for props like `cornerRadius` that default to 0. */
function lerpMaybe(a: number | undefined, b: number | undefined, t: number, fallback = 0): number | undefined {
  if (a === undefined && b === undefined) return undefined
  return lerp(a ?? fallback, b ?? fallback, t)
}

/** Interpolate a { key: number } record where the key set may differ. */
function lerpAxisMap(a: Record<string, number> | undefined, b: Record<string, number> | undefined, t: number): Record<string, number> | undefined {
  if (!a && !b) return undefined
  const keys = new Set<string>([...(a ? Object.keys(a) : []), ...(b ? Object.keys(b) : [])])
  const out: Record<string, number> = {}
  for (const k of keys) {
    const av = a?.[k]; const bv = b?.[k]
    if (av !== undefined && bv !== undefined) out[k] = lerp(av, bv, t)
    else if (av !== undefined) out[k] = av
    else if (bv !== undefined) out[k] = bv
  }
  return out
}

function lerpBounds(a: Bounds | undefined, b: Bounds | undefined, t: number): Bounds | undefined {
  if (!a && !b) return undefined
  if (!a || !b) return a ?? b
  return {
    x: lerp(a.x, b.x, t),
    y: lerp(a.y, b.y, t),
    width: lerp(a.width, b.width, t),
    height: lerp(a.height, b.height, t),
  }
}

/**
 * Interpolate two DisplayNodes of matching id (same kind, by contract).
 * Blends every numeric Inspector property — position/scale/rotation/skew
 * via Transform, plus kind-specific scalars (stroke width, corner radius,
 * font metrics, variation axes, video volume) and colors (fill/stroke).
 * Structural props that don't blend cleanly (effect stacks, gradient
 * stops, crop on/off, path `d`) fall back to the `from` side and snap
 * to the `to` side at t ≥ 1.
 */
export function interpolateNode(a: DisplayNode, b: DisplayNode, t: number, easeId: EaseId = 'linear'): DisplayNode {
  const k = ease(easeId, t)
  const tr = interpolateTransform(a.transform, b.transform, t, easeId)
  // Only blend between same-kind nodes; the resolver ensures this.
  if (a.kind !== b.kind) return t < 1 ? a : b

  if (a.kind === 'shape' && b.kind === 'shape') {
    return {
      ...a,
      transform: tr,
      fill:   lerpColor(a.fill, b.fill, k),
      stroke: lerpColor(a.stroke, b.stroke, k),
      strokeWidth: lerp(a.strokeWidth ?? 0, b.strokeWidth ?? 0, k),
      cornerRadius: lerpMaybe(a.cornerRadius, b.cornerRadius, k),
    }
  }
  if (a.kind === 'text' && b.kind === 'text') {
    const lerpedFill = lerpColor(a.fill, b.fill, k)
    return {
      ...a,
      transform: tr,
      text: k < 1 ? a.text : b.text,  // text content doesn't blend
      fill: lerpedFill ?? a.fill,
      fontSize:      lerp(a.fontSize,      b.fontSize,      k),
      fontWeight:    lerpMaybe(a.fontWeight,    b.fontWeight,    k, 400),
      lineHeight:    lerpMaybe(a.lineHeight,    b.lineHeight,    k, 1.2),
      letterSpacing: lerpMaybe(a.letterSpacing, b.letterSpacing, k, 0),
      fontVariationSettings: lerpAxisMap(a.fontVariationSettings, b.fontVariationSettings, k),
    }
  }
  if (a.kind === 'bitmap' && b.kind === 'bitmap') {
    return {
      ...a,
      transform: tr,
      cornerRadius: lerpMaybe(a.cornerRadius, b.cornerRadius, k),
      crop: lerpBounds(a.crop, b.crop, k),
    }
  }
  if (a.kind === 'video' && b.kind === 'video') {
    return {
      ...a,
      transform: tr,
      cornerRadius: lerpMaybe(a.cornerRadius, b.cornerRadius, k),
      volume: lerpMaybe(a.volume, b.volume, k, 1),
    }
  }
  // SymbolInstance (and any future kinds): transform-only is fine.
  return { ...a, transform: tr } as DisplayNode
}
