// Build a full SVG document string for a ShapeNode, including any
// linear/radial gradient defs referenced by the fill/stroke. Pixi 8's
// `g.svg()` parser honours `<defs>` with `<linearGradient>` and
// `<radialGradient>` inside, which is how we ship gradient fills
// without reaching into Pixi's internal graphics API.
//
// Shared by authoring pixiStage.ts and mirrored inline in the
// published runtime template (runtimeTemplate.ts).

import type { ShapeNode, Gradient } from '../document/types'

/** Normalise a paint (hex with optional alpha) into a color + opacity pair. */
export function splitHex(paint: string | null): { color: string; opacity: number } {
  if (!paint) return { color: 'none', opacity: 0 }
  if (paint.startsWith('#') && paint.length === 9) {
    const a = parseInt(paint.slice(7, 9), 16)
    return { color: paint.slice(0, 7), opacity: Number.isFinite(a) ? a / 255 : 1 }
  }
  return { color: paint, opacity: 1 }
}

/** Produce a random-ish but deterministic id suffix for gradient defs so
    multiple shapes in one doc don't collide in the Pixi parser cache. */
function gradId(shapeId: string, role: 'f' | 's'): string {
  return `g_${role}_${shapeId}`
}

function stopsToSvg(stops: Array<{ offset: number; color: string }>): string {
  return stops.map(s => {
    const { color, opacity } = splitHex(s.color)
    return `<stop offset="${Math.max(0, Math.min(1, s.offset))}" stop-color="${color}" stop-opacity="${opacity}"/>`
  }).join('')
}

function linearCoords(angleDeg: number): { x1: number; y1: number; x2: number; y2: number } {
  // SVG coords on objectBoundingBox (0..1). 0° = left→right, 90° = top→bottom.
  const a = (angleDeg % 360) * Math.PI / 180
  // Center at 0.5, 0.5; endpoint on unit bbox.
  const dx = Math.cos(a) * 0.5
  const dy = Math.sin(a) * 0.5
  return { x1: 0.5 - dx, y1: 0.5 - dy, x2: 0.5 + dx, y2: 0.5 + dy }
}

function gradientToDef(id: string, grad: Gradient): string {
  if (grad.kind === 'linear') {
    const { x1, y1, x2, y2 } = linearCoords(grad.angle ?? 0)
    return `<linearGradient id="${id}" gradientUnits="objectBoundingBox" x1="${x1}" y1="${y1}" x2="${x2}" y2="${y2}">${stopsToSvg(grad.stops)}</linearGradient>`
  }
  // radial
  const cx = Math.max(0, Math.min(1, grad.cx ?? 0.5))
  const cy = Math.max(0, Math.min(1, grad.cy ?? 0.5))
  const r  = Math.max(0, Math.min(1.5, grad.r ?? 0.5))
  return `<radialGradient id="${id}" gradientUnits="objectBoundingBox" cx="${cx}" cy="${cy}" r="${r}" fx="${cx}" fy="${cy}">${stopsToSvg(grad.stops)}</radialGradient>`
}

export function buildShapeSvg(shape: ShapeNode): string {
  // Fill + stroke resolution: gradient trumps plain color when set.
  const fillIsGrad   = !!shape.gradientFill
  const strokeIsGrad = !!shape.gradientStroke
  const fillPlain    = splitHex(shape.fill)
  const strokePlain  = splitHex(shape.stroke)

  const fillId   = fillIsGrad   ? gradId(shape.id, 'f') : null
  const strokeId = strokeIsGrad ? gradId(shape.id, 's') : null

  const defs = [
    fillIsGrad   && fillId   ? gradientToDef(fillId,   shape.gradientFill!)   : '',
    strokeIsGrad && strokeId ? gradientToDef(strokeId, shape.gradientStroke!) : '',
  ].join('')

  const fillAttr = fillIsGrad
    ? `fill="url(#${fillId})"`
    : `fill="${fillPlain.color}" fill-opacity="${fillPlain.opacity}"`
  const strokeAttr = strokeIsGrad
    ? `stroke="url(#${strokeId})"`
    : `stroke="${strokePlain.color}" stroke-opacity="${strokePlain.opacity}"`

  return `<svg xmlns="http://www.w3.org/2000/svg">` +
         (defs ? `<defs>${defs}</defs>` : '') +
         `<path d="${shape.d}" ${fillAttr} ${strokeAttr} stroke-width="${shape.strokeWidth}"/>` +
         `</svg>`
}
