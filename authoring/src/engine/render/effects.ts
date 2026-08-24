// Map our document-level Effect objects onto PixiJS Filter instances.
//
// Shared by authoring Stage and published runtime (the published
// runtime uses its own inline mirror, since it can't import — see
// runtimeTemplate.ts). Anything new added here should be mirrored
// there.

import { BlurFilter } from 'pixi.js'
import type { Filter } from 'pixi.js'
import { DropShadowFilter, GlowFilter } from 'pixi-filters'
import type { Effect } from '../document/types'

/** Parse a CSS hex color (#RGB / #RRGGBB / #RRGGBBAA) into 0xRRGGBB. */
function parseColor(css: string): number {
  if (!css) return 0x000000
  let s = css.trim().replace(/^#/, '')
  if (s.length === 3) s = s.split('').map(c => c + c).join('')
  if (s.length === 8) s = s.slice(0, 6)     // strip alpha
  const n = parseInt(s, 16)
  return Number.isFinite(n) ? n : 0x000000
}

/**
 * Build a Pixi Filter[] array from the node's effects list.
 * Returns `null` when there are no effects — assign `target.filters = null`
 * to clear any previous stack without paying for an empty array each frame.
 */
export function buildFilters(effects: Effect[] | undefined): Filter[] | null {
  if (!effects || effects.length === 0) return null
  const filters: Filter[] = []
  for (const fx of effects) {
    try {
      const f = buildOne(fx)
      if (f) filters.push(f)
    } catch (err) {
      console.warn('[Flash2026] skipping malformed effect', fx, err)
    }
  }
  return filters.length === 0 ? null : filters
}

function buildOne(fx: Effect): Filter | null {
  switch (fx.kind) {
    case 'blur': {
      const f = new BlurFilter({
        strength: Math.max(0, fx.strength),
        quality: Math.max(1, Math.min(8, fx.quality ?? 4)),
      })
      return f
    }
    case 'shadow': {
      return new DropShadowFilter({
        color: parseColor(fx.color),
        offset: { x: fx.offsetX, y: fx.offsetY },
        blur: Math.max(0, fx.blur),
        alpha: Math.max(0, Math.min(1, fx.alpha)),
      })
    }
    case 'glow': {
      return new GlowFilter({
        color: parseColor(fx.color),
        distance: Math.max(0, fx.strength),
        outerStrength: Math.max(0, Math.min(1, fx.alpha)) * 4,
        innerStrength: 0,
        quality: 0.2,
      })
    }
    case 'innerShadow': {
      // pixi-filters doesn't ship an inner-shadow filter out of the
      // box in every version — approximate with a GlowFilter set to
      // inner-only + dark color. Good enough for v0.
      return new GlowFilter({
        color: parseColor(fx.color),
        distance: Math.max(0, fx.blur),
        outerStrength: 0,
        innerStrength: Math.max(0, Math.min(1, fx.alpha)) * 4,
        quality: 0.2,
      })
    }
    default:
      return null
  }
}
