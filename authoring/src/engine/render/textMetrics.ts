// Canvas-based text measurement + style resolution.
//
// Central source of truth for how a TextNode's style props turn into
// actual rendering parameters. Used by:
//   - measureText()      for the node's `bounds` (selection + hit-test)
//   - pixiStage.drawText for PixiJS rendering
//   - TextEditorOverlay  for the in-place DOM textarea
// Keeping all three in lockstep through one helper prevents drift where
// the editor shows one thing and Pixi draws another.

import type { Bounds, TextNode } from '../document/types'

export const DEFAULT_LINE_HEIGHT = 1.2
export const DEFAULT_FONT_WEIGHT = 400

export interface ResolvedTextStyle {
  text: string                    // after textTransform applied
  fontSize: number
  fontFamily: string
  fontWeight: number
  fontStyle: 'normal' | 'italic'
  textAlign: 'left' | 'center' | 'right'
  lineHeight: number              // multiplier (not px)
  letterSpacing: number           // px
  fill: string
  /** CSS `font-variation-settings` string, or "" if none. */
  fontVariationSettings: string
}

/**
 * Turn a { wght: 650, wdth: 110 } record into the CSS string
 * `"wght" 650, "wdth" 110`. Returns "" if the record is empty or null.
 * Axis tags are lowercased and wrapped in quotes per the spec.
 */
export function buildVariationSettings(rec: Record<string, number> | undefined | null): string {
  if (!rec) return ''
  const entries = Object.entries(rec).filter(([, v]) => Number.isFinite(v))
  if (entries.length === 0) return ''
  return entries.map(([axis, v]) => `"${axis}" ${v}`).join(', ')
}

export function resolveTextStyle(node: TextNode): ResolvedTextStyle {
  const raw = node.text
  const xform = node.textTransform ?? 'none'
  const text =
    xform === 'uppercase' ? raw.toUpperCase() :
    xform === 'lowercase' ? raw.toLowerCase() :
    raw
  return {
    text,
    fontSize:      node.fontSize,
    fontFamily:    node.fontFamily,
    fontWeight:    node.fontWeight   ?? DEFAULT_FONT_WEIGHT,
    fontStyle:     node.fontStyle    ?? 'normal',
    textAlign:     node.textAlign    ?? 'left',
    lineHeight:    node.lineHeight   ?? DEFAULT_LINE_HEIGHT,
    letterSpacing: node.letterSpacing ?? 0,
    fill:          node.fill,
    fontVariationSettings: buildVariationSettings(node.fontVariationSettings),
  }
}

let sharedCanvas: HTMLCanvasElement | null = null
let sharedCtx: CanvasRenderingContext2D | null = null

function getCtx(): CanvasRenderingContext2D | null {
  if (typeof document === 'undefined') return null
  if (!sharedCtx) {
    sharedCanvas = document.createElement('canvas')
    sharedCtx = sharedCanvas.getContext('2d')
  }
  return sharedCtx
}

/**
 * Measure the AABB that a given TextNode will occupy on stage. Accepts
 * a full TextNode so the measurement respects weight/italic/spacing —
 * those all change glyph advance and therefore the selection box.
 */
export function measureTextNode(node: TextNode): Bounds {
  const s = resolveTextStyle(node)
  return measureWith(s.text, s.fontSize, s.fontFamily, s.fontWeight, s.fontStyle, s.lineHeight, s.letterSpacing)
}

/**
 * Lower-level measurement by individual parameters. Preferred over the
 * node variant when callers are synthesising a preview node.
 */
export function measureWith(
  text: string,
  fontSize: number,
  fontFamily: string,
  fontWeight: number = DEFAULT_FONT_WEIGHT,
  fontStyle: 'normal' | 'italic' = 'normal',
  lineHeightFactor: number = DEFAULT_LINE_HEIGHT,
  letterSpacing: number = 0,
): Bounds {
  const lines = (text.length > 0 ? text : ' ').split('\n')
  const lineHeightPx = Math.max(1, fontSize) * Math.max(0.6, lineHeightFactor)
  const ctx = getCtx()

  let width = 0
  if (ctx) {
    // font shorthand: style weight size family
    ctx.font = `${fontStyle} ${fontWeight} ${fontSize}px ${fontFamily}`
    for (const line of lines) {
      const s = line.length > 0 ? line : ' '
      const m = ctx.measureText(s)
      // measureText doesn't account for letter-spacing; add it manually.
      const extra = letterSpacing * Math.max(0, s.length - 1)
      if (m.width + extra > width) width = m.width + extra
    }
  } else {
    // SSR / no-DOM fallback: approximate at 0.6em average glyph advance.
    for (const line of lines) {
      const n = line.length > 0 ? line.length : 1
      const w = n * fontSize * 0.6 + letterSpacing * Math.max(0, n - 1)
      if (w > width) width = w
    }
  }

  const MIN_W = Math.max(8, fontSize * 0.6)
  return {
    x: 0,
    y: 0,
    width: Math.max(MIN_W, Math.ceil(width)),
    height: Math.ceil(lines.length * lineHeightPx),
  }
}

/**
 * Back-compat shim for code paths that still call the old 3-arg API
 * (just text/size/family). Internally resolves to the default style.
 */
export function measureText(
  text: string,
  fontSize: number,
  fontFamily: string,
): Bounds {
  return measureWith(text, fontSize, fontFamily)
}
