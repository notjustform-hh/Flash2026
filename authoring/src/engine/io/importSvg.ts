// Import SVG files as vector ShapeNodes.
//
// Supports the basic shape primitives authoring can already manipulate:
//   <path>, <rect>, <circle>, <ellipse>, <polygon>, <polyline>, <line>
// Each becomes a ShapeNode with a compatible path `d` string. Attributes
// honoured:
//   fill, stroke, stroke-width, fill-opacity, stroke-opacity, opacity
// Gradients in <defs> are parsed and set as the node's `gradientFill`
// or `gradientStroke` when the element references them via url(#id).
//
// What's NOT supported (fall-through to ignored):
//   <image> (use bitmap drop for that), <text>, filters, clip-paths,
//   <use> / <symbol>, transforms beyond a single translate+scale on
//   individual elements. Nested <g> transforms are flattened by
//   multiplying the cascade.

import type { ShapeNode, Gradient } from '../document/types'
import { rectPath, ellipsePath, polylinePath, linePath } from '../render/shapes'

export interface ImportedShapes {
  shapes: Array<Omit<ShapeNode, 'kind' | 'id'>>
  bbox: { width: number; height: number }
}

/** Parse SVG source text and return a list of shape creation payloads. */
export function parseSvgToShapes(source: string): ImportedShapes {
  if (typeof DOMParser === 'undefined') {
    throw new Error('SVG import requires a DOM')
  }
  const doc = new DOMParser().parseFromString(source, 'image/svg+xml')
  const root = doc.documentElement
  if (!root || root.nodeName.toLowerCase() !== 'svg') {
    throw new Error('not an SVG document')
  }

  // Work out the intended size of the SVG so the caller can position it.
  const viewBox = root.getAttribute('viewBox')?.trim().split(/[\s,]+/).map(Number)
  const w = viewBox && viewBox.length === 4 ? viewBox[2] : Number(root.getAttribute('width') ?? 100)
  const h = viewBox && viewBox.length === 4 ? viewBox[3] : Number(root.getAttribute('height') ?? 100)

  // Collect gradients from <defs> so we can resolve url(#id) references.
  const gradients = collectGradients(root)
  const shapes: Array<Omit<ShapeNode, 'kind' | 'id'>> = []
  visit(root, identity(), shapes, gradients)
  return { shapes, bbox: { width: w, height: h } }
}

// ─── Internal ──────────────────────────────────────────────────────

interface Mat { a: number; b: number; c: number; d: number; e: number; f: number }
const identity = (): Mat => ({ a: 1, b: 0, c: 0, d: 1, e: 0, f: 0 })
function multiply(a: Mat, b: Mat): Mat {
  return {
    a: a.a * b.a + a.c * b.b,
    b: a.b * b.a + a.d * b.b,
    c: a.a * b.c + a.c * b.d,
    d: a.b * b.c + a.d * b.d,
    e: a.a * b.e + a.c * b.f + a.e,
    f: a.b * b.e + a.d * b.f + a.f,
  }
}
function parseTransform(str: string): Mat {
  let m = identity()
  const re = /(matrix|translate|scale|rotate)\(([^)]+)\)/g
  let match: RegExpExecArray | null
  while ((match = re.exec(str))) {
    const args = match[2].trim().split(/[\s,]+/).map(Number)
    if (match[1] === 'matrix' && args.length === 6) {
      m = multiply(m, { a: args[0], b: args[1], c: args[2], d: args[3], e: args[4], f: args[5] })
    } else if (match[1] === 'translate') {
      m = multiply(m, { a: 1, b: 0, c: 0, d: 1, e: args[0] ?? 0, f: args[1] ?? 0 })
    } else if (match[1] === 'scale') {
      m = multiply(m, { a: args[0] ?? 1, b: 0, c: 0, d: args[1] ?? args[0] ?? 1, e: 0, f: 0 })
    } else if (match[1] === 'rotate') {
      const a = (args[0] ?? 0) * Math.PI / 180
      m = multiply(m, { a: Math.cos(a), b: Math.sin(a), c: -Math.sin(a), d: Math.cos(a), e: 0, f: 0 })
    }
  }
  return m
}

function visit(
  el: Element,
  parentTransform: Mat,
  out: Array<Omit<ShapeNode, 'kind' | 'id'>>,
  gradients: Map<string, Gradient>,
  inheritedStyle: Record<string, string> = {},
): void {
  const localTransformStr = el.getAttribute('transform')
  const transform = localTransformStr ? multiply(parentTransform, parseTransform(localTransformStr)) : parentTransform
  const style = { ...inheritedStyle, ...collectStyle(el) }

  const tag = el.nodeName.toLowerCase()
  if (tag === 'g' || tag === 'svg') {
    for (const child of Array.from(el.children)) visit(child, transform, out, gradients, style)
    return
  }

  // Build the path `d` string for each supported primitive.
  let d: string | null = null
  if (tag === 'path') {
    d = el.getAttribute('d')
  } else if (tag === 'rect') {
    const x = Number(el.getAttribute('x') ?? 0)
    const y = Number(el.getAttribute('y') ?? 0)
    const w = Number(el.getAttribute('width') ?? 0)
    const h = Number(el.getAttribute('height') ?? 0)
    const r = Number(el.getAttribute('rx') ?? el.getAttribute('ry') ?? 0)
    d = rectPath(x, y, w, h, r)
  } else if (tag === 'circle') {
    const cx = Number(el.getAttribute('cx') ?? 0)
    const cy = Number(el.getAttribute('cy') ?? 0)
    const r  = Number(el.getAttribute('r')  ?? 0)
    d = ellipsePath(cx, cy, r, r)
  } else if (tag === 'ellipse') {
    const cx = Number(el.getAttribute('cx') ?? 0)
    const cy = Number(el.getAttribute('cy') ?? 0)
    const rx = Number(el.getAttribute('rx') ?? 0)
    const ry = Number(el.getAttribute('ry') ?? 0)
    d = ellipsePath(cx, cy, rx, ry)
  } else if (tag === 'line') {
    const x1 = Number(el.getAttribute('x1') ?? 0)
    const y1 = Number(el.getAttribute('y1') ?? 0)
    const x2 = Number(el.getAttribute('x2') ?? 0)
    const y2 = Number(el.getAttribute('y2') ?? 0)
    d = linePath(x1, y1, x2, y2)
  } else if (tag === 'polyline' || tag === 'polygon') {
    const pts = (el.getAttribute('points') ?? '').trim().split(/[\s,]+/).map(Number)
    const points: Array<{ x: number; y: number }> = []
    for (let i = 0; i + 1 < pts.length; i += 2) points.push({ x: pts[i], y: pts[i + 1] })
    if (points.length > 0) d = polylinePath(points, tag === 'polygon')
  }
  if (!d) return

  // Resolve fill/stroke — gradient reference, plain color, or none.
  const fillAttr   = style.fill   ?? el.getAttribute('fill')   ?? '#000000'
  const strokeAttr = style.stroke ?? el.getAttribute('stroke') ?? 'none'
  const strokeWidth = Number(style['stroke-width'] ?? el.getAttribute('stroke-width') ?? 1)
  const gradFill   = resolveGradientRef(fillAttr,   gradients)
  const gradStroke = resolveGradientRef(strokeAttr, gradients)
  const fill   = gradFill   ? null : normaliseColor(fillAttr,   style['fill-opacity'])
  const stroke = gradStroke ? null : normaliseColor(strokeAttr, style['stroke-opacity'])

  // We're ignoring per-element rotation/scale cascades for the first
  // cut — authoring will place the SVG at its top-left origin and the
  // user can drag/scale as one group. Same intent as Illustrator's
  // "paste as shapes" behavior.
  out.push({
    transform: { x: transform.e, y: transform.f, scaleX: transform.a, scaleY: transform.d, rotation: 0, alpha: 1, visible: true },
    d,
    fill,
    stroke,
    strokeWidth,
    bounds: pathBboxApprox(d),
    shapeKind: 'polyline',
    gradientFill: gradFill ?? undefined,
    gradientStroke: gradStroke ?? undefined,
  })
}

function collectStyle(el: Element): Record<string, string> {
  const out: Record<string, string> = {}
  const inline = el.getAttribute('style')
  if (inline) {
    for (const decl of inline.split(';')) {
      const i = decl.indexOf(':')
      if (i === -1) continue
      out[decl.slice(0, i).trim()] = decl.slice(i + 1).trim()
    }
  }
  for (const attr of ['fill', 'stroke', 'stroke-width', 'fill-opacity', 'stroke-opacity', 'opacity']) {
    const v = el.getAttribute(attr)
    if (v != null && !(attr in out)) out[attr] = v
  }
  return out
}

function normaliseColor(value: string, opacity?: string): string | null {
  if (!value || value === 'none') return null
  // Strip opacity if provided; otherwise assume full alpha.
  const a = opacity != null ? Math.max(0, Math.min(1, Number(opacity))) : 1
  if (a >= 1) return value
  // Combine into rrggbbaa if it's a hex input; otherwise trust CSS.
  if (/^#[0-9a-f]{6}$/i.test(value)) {
    const ah = Math.round(a * 255).toString(16).padStart(2, '0')
    return value + ah
  }
  return value
}

function collectGradients(root: Element): Map<string, Gradient> {
  const out = new Map<string, Gradient>()
  for (const g of Array.from(root.querySelectorAll('linearGradient,radialGradient'))) {
    const id = g.getAttribute('id')
    if (!id) continue
    const stops = Array.from(g.querySelectorAll('stop')).map(s => {
      const offsetStr = s.getAttribute('offset') ?? '0'
      const offset = offsetStr.endsWith('%') ? Number(offsetStr.slice(0, -1)) / 100 : Number(offsetStr)
      const color = s.getAttribute('stop-color') ?? s.style.stopColor ?? '#000000'
      return { offset, color }
    })
    if (stops.length < 2) continue
    if (g.nodeName === 'linearGradient') {
      const x1 = Number(g.getAttribute('x1') ?? 0)
      const y1 = Number(g.getAttribute('y1') ?? 0)
      const x2 = Number(g.getAttribute('x2') ?? 1)
      const y2 = Number(g.getAttribute('y2') ?? 0)
      const angle = Math.atan2(y2 - y1, x2 - x1) * 180 / Math.PI
      out.set(id, { kind: 'linear', angle, stops })
    } else {
      const cx = Number(g.getAttribute('cx') ?? 0.5)
      const cy = Number(g.getAttribute('cy') ?? 0.5)
      const r  = Number(g.getAttribute('r')  ?? 0.5)
      out.set(id, { kind: 'radial', cx, cy, r, stops })
    }
  }
  return out
}

function resolveGradientRef(value: string, gradients: Map<string, Gradient>): Gradient | null {
  const m = /^url\(#([^)]+)\)$/.exec(value.trim())
  if (!m) return null
  return gradients.get(m[1]) ?? null
}

/** Rough bbox estimate by scanning numeric pairs in the path — good
    enough for a selection outline on import. Real metrics come from
    user interaction later. */
function pathBboxApprox(d: string): { x: number; y: number; width: number; height: number } {
  const nums = d.match(/-?\d+(?:\.\d+)?/g)?.map(Number) ?? []
  if (nums.length < 2) return { x: 0, y: 0, width: 1, height: 1 }
  let minX = Infinity, minY = Infinity, maxX = -Infinity, maxY = -Infinity
  for (let i = 0; i + 1 < nums.length; i += 2) {
    const x = nums[i], y = nums[i + 1]
    if (x < minX) minX = x; if (x > maxX) maxX = x
    if (y < minY) minY = y; if (y > maxY) maxY = y
  }
  return { x: minX, y: minY, width: Math.max(1, maxX - minX), height: Math.max(1, maxY - minY) }
}
