import type { Document } from '../document/types'
import { RUNTIME_TEMPLATE } from './runtimeTemplate'

/** Pin Pixi to the version we author against. Update when bumping the dep. */
const PIXI_CDN = 'https://cdn.jsdelivr.net/npm/pixi.js@8.6.6/dist/pixi.min.js'
/** pixi-filters for shadow / glow / inner shadow. Built-in filters
    like BlurFilter live in pixi.js core, but DropShadowFilter and
    GlowFilter are in this side-bundle. Loaded after pixi.js. */
const PIXI_FILTERS_CDN = 'https://cdn.jsdelivr.net/npm/pixi-filters@6.1.1/dist/browser/pixi-filters.min.js'

/**
 * Build a single HTML document that plays the given .nj document.
 *
 * The result is ~150 KB and self-contained: open it in any modern
 * browser and the movie plays. Pixi is loaded from a CDN; if you want
 * fully offline output, inline the Pixi source yourself — out of scope
 * for v0.3 publish.
 */
export function exportToHTML(doc: Document): string {
  const title = escapeHtml(doc.name || 'Untitled')
  // Escape so text like "</script>" or "<!--" inside the document can't
  // break out of the inline <script> block it is embedded in.
  const docJson = JSON.stringify(doc)
    .replace(/</g, '\\u003c')
    .replace(/\u2028/g, '\\u2028')
    .replace(/\u2029/g, '\\u2029')
  const bg = escapeAttr(doc.stage.background || '#000000')

  // Collect the distinct fontFamily values used in the doc so we can
  // preload them from Google Fonts. Authored fonts that aren't on
  // Google Fonts will still fall back to the system stack — users can
  // also load a specific URL from a frame script via loadFont().
  const fontFamilies = collectFontFamilies(doc)
  const fontLinks = buildGoogleFontsLinks(fontFamilies)

  const responsive = !!(doc.settings?.export?.responsive)
  // Responsive mode: let the canvas fill the viewport and skip the
  // centred letterbox. The runtime itself does the renderer resize
  // and anchor recomputation — CSS just removes the scaling cap.
  const stageStyle = responsive
    ? `
  html, body { margin: 0; padding: 0; height: 100%; width: 100%; background: ${bg}; overflow: hidden; }
  body { font-family: ${cssFontFallback(fontFamilies[0])}; }
  #flash2026-stage, #flash2026-stage canvas { width: 100vw; height: 100vh; display: block; line-height: 0; }
  #flash2026-stage { position: fixed; inset: 0; }`
    : `
  html, body { margin: 0; padding: 0; height: 100%; background: ${bg}; }
  body { display: flex; align-items: center; justify-content: center; font-family: ${cssFontFallback(fontFamilies[0])}; }
  #flash2026-stage canvas { max-width: 100%; max-height: 100vh; display: block; }
  #flash2026-stage { line-height: 0; }`

  return `<!doctype html>
<html lang="en">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>${title}</title>
${fontLinks}
<style>${stageStyle}
</style>
</head>
<body>
<div id="flash2026-stage"></div>
<script src="${PIXI_CDN}"></script>
<script src="${PIXI_FILTERS_CDN}"></script>
<script>
window.__FLASH2026_DOC__ = ${docJson};
</script>
<script>${RUNTIME_TEMPLATE}</script>
</body>
</html>
`
}

// ─── Font preloading ───────────────────────────────────────────────

/** Collect every distinct `fontFamily` value used by text nodes in the doc. */
function collectFontFamilies(doc: Document): string[] {
  const set = new Set<string>()
  for (const sym of Object.values(doc.symbols)) {
    for (const layer of sym.layers) {
      for (const span of layer.spans) {
        if (span.type !== 'keyframe') continue
        for (const n of span.nodes) {
          if (n.kind === 'text' && n.fontFamily) set.add(n.fontFamily.trim())
        }
      }
    }
  }
  // Inter is our default, so include it even if no text uses it — the
  // export might still need it for late-added text via scripts.
  set.add('Inter')
  return Array.from(set).filter(Boolean)
}

/**
 * Build a `<link>` to Google Fonts for the families we can guess are
 * hosted there. We request the variable-font axes (wght 100..900,
 * slnt / ital) so fontWeight/fontStyle/fontVariationSettings all work
 * at publish time. Unknown families fall through silently.
 */
function buildGoogleFontsLinks(families: string[]): string {
  if (families.length === 0) return ''
  // Strip quoted alternates ("Times New Roman" → Times New Roman) and
  // keep only the first fallback, which is what authoring stores.
  const q = families
    .map(f => f.replace(/["']/g, '').split(',')[0].trim())
    .filter(f => f && /^[A-Za-z][A-Za-z0-9 \-]*$/.test(f))   // looks like a font name, not system shorthand
    .map(f => `family=${encodeURIComponent(f).replace(/%20/g, '+')}:ital,wght@0,100..900;1,100..900`)
  if (q.length === 0) return ''
  const href = `https://fonts.googleapis.com/css2?${q.join('&')}&display=swap`
  return `<link rel="preconnect" href="https://fonts.googleapis.com">
<link rel="preconnect" href="https://fonts.gstatic.com" crossorigin>
<link href="${escapeAttr(href)}" rel="stylesheet">`
}

function cssFontFallback(family: string | undefined): string {
  if (!family) return `Inter, -apple-system, BlinkMacSystemFont, 'Segoe UI', Roboto, sans-serif`
  // Quote names with spaces.
  const name = /\s/.test(family) ? `"${family.replace(/"/g, '\\"')}"` : family
  return `${name}, -apple-system, BlinkMacSystemFont, 'Segoe UI', Roboto, sans-serif`
}

// ─── HTML escaping ─────────────────────────────────────────────────

function escapeHtml(s: string): string {
  return s
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
}

function escapeAttr(s: string): string {
  return escapeHtml(s).replace(/"/g, '&quot;')
}
