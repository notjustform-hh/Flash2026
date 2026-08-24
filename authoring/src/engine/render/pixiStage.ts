import { Application, Assets, Container, Graphics, Rectangle, Sprite, Text, TextStyle, Texture } from 'pixi.js'
import type { DisplayNode, ShapeNode, TextNode, BitmapNode, VideoNode, SymbolInstance, Symbol, Stage, Document, LayerKind } from '../document/types'
import { resolveTextStyle } from './textMetrics'
import { buildFilters } from './effects'
import { buildShapeSvg } from './shapeSvg'
import { resolveSymbol } from '../timeline/resolver'

/**
 * Thin wrapper around a PixiJS Application. Lifecycle is owned by
 * React — construct via `createStage()` inside useEffect, call
 * `destroy()` on cleanup. `draw()` is called each frame with the
 * resolved display nodes for all visible layers (already interpolated
 * for tweens). Selection outline + handles render in DOM/SVG over the
 * canvas (see `SelectionOverlay` in components/Stage.tsx) — that way
 * they stay reactive to store changes and the handles can take real
 * mouse events.
 */

export interface StageHandle {
  app: Application
  canvas: HTMLCanvasElement
  root: Container             // holds all layer containers
  setBackground(color: string): void
  setStageSize(w: number, h: number): void
  draw(
    layers: Array<{ layerId: string; nodes: DisplayNode[]; kind?: LayerKind }>,
    assets?: Document['assets'],
    /** When rendering SymbolInstance nodes, we need the full symbols
        map to resolve nested timelines + the current parent playhead
        to keep nested clips in lockstep. Optional for back-compat. */
    context?: {
      symbols: Document['symbols']
      parentPlayhead: number
      /** Called by the nested-instance renderer to get the live local
          playhead for a given SymbolInstance id. If omitted (or returns
          undefined), falls back to parent-lockstep behaviour. */
      getInstancePlayhead?: (instanceId: string) => number | undefined
      /** Called once per draw for each instance we render, so the
          runtime can seed its per-instance playhead state + fire
          frame-1 scripts on first sighting. */
      seedInstance?: (instanceId: string, symbolId: string) => void
      /** Button symbols: pointer events on the instance set its local
          playhead. Called with frame 1 (Up), 2 (Over), or 3 (Down). */
      setInstancePlayhead?: (instanceId: string, frame: number, playing: boolean) => void
      /** cacheAsBitmap state — lets a script freeze an instance's
          contents into a RenderTexture instead of re-rendering the
          subtree every frame. The stage calls this after drawing
          an instance; if it returns non-null, we flip
          `container.cacheAsTexture(opts)` on the instance's container
          (and consume the dirty flag so later draws reuse the
          cached texture). Runtime: `setCacheAsBitmap(instanceId)`. */
      getCacheAsBitmap?: (instanceId: string | null) => { resolution: number; antialias: boolean; dirty: boolean; consumeDirty: () => void } | null
      /** Transient nodes the script runtime has spawned, grouped by
          the layerId they target. The top-level draw already merges
          root-level entries into `layers.nodes`; this map is used by
          `drawSymbolInstance` to reach transients whose layerId sits
          inside a NESTED symbol — otherwise createRect() calls from a
          nested clip's frame script render nothing when the clip is
          viewed from the parent stage. */
      transientsByLayer?: Map<string, DisplayNode[]>
    },
  ): void
  /** Install an event dispatcher — called when a pointer event fires on a node. */
  setEventDispatcher(fn: ((nodeId: string, event: string, data?: unknown) => void) | null): void
  destroy(): void
}

/**
 * Normalise a paint for SVG: colour + opacity. Accepts null → none,
 * 6-char hex, or 8-char hex (RRGGBBAA).
 */
function splitHex(paint: string | null): { color: string; opacity: number } {
  if (!paint) return { color: 'none', opacity: 0 }
  if (paint.startsWith('#') && paint.length === 9) {
    const a = parseInt(paint.slice(7, 9), 16)
    return { color: paint.slice(0, 7), opacity: Number.isFinite(a) ? a / 255 : 1 }
  }
  return { color: paint, opacity: 1 }
}

export async function createStage(host: HTMLElement, stage: Stage): Promise<StageHandle> {
  const app = new Application()
  await app.init({
    width: stage.width,
    height: stage.height,
    background: stage.background,
    antialias: true,
    resolution: window.devicePixelRatio || 1,
    autoDensity: true,
    preference: 'webgl',
  })
  host.appendChild(app.canvas)

  const root = new Container()
  root.label = 'stage-root'
  // Enable Pixi's sort so per-layer zIndex drives draw order. Lets us
  // re-shuffle layer stacking at runtime without destroying/recreating
  // containers.
  root.sortableChildren = true
  app.stage.addChild(root)
  // Selection overlay lives in DOM/SVG (Stage component) — keeps it
  // reactive to store changes and lets the handles take mouse events.

  // Per-layer caches keyed by nodeId. We reuse Pixi objects across
  // frames to keep GC pressure low.
  const shapeCache    = new Map<string, Map<string, Graphics>>()
  const textCache     = new Map<string, Map<string, Text>>()
  const bitmapCache   = new Map<string, Map<string, { sprite: Sprite; mask: Graphics; container: Container }>>()
  const videoCache    = new Map<string, Map<string, { sprite: Sprite; mask: Graphics; container: Container; video: HTMLVideoElement }>>()
  // Nested-symbol caches keyed by the PARENT layerId+instanceId pair.
  // Each entry holds an inner Container that mirrors the symbol's own
  // per-layer containers (hence the recursive shape of the value).
  const instanceCache = new Map<string, Map<string, {
    container: Container
    innerLayers: Map<string, Container>
    innerShape: Map<string, Graphics>
    innerText: Map<string, Text>
  }>>()

  // Textures shared across sprites — keyed by asset id, hosting the
  // Pixi Texture once it's decoded from the base64 data URL.
  // Value is a Promise while loading so multiple sprites referencing
  // the same asset don't trigger duplicate decodes.
  const textureCache = new Map<string, Promise<Texture>>()

  function loadTexture(assetId: string, dataUrl: string): Promise<Texture> {
    const cached = textureCache.get(assetId)
    if (cached) return cached
    const p = Assets.load(dataUrl) as Promise<Texture>
    textureCache.set(assetId, p)
    return p
  }

  /**
   * Event dispatcher — set by the runtime when playback starts. When
   * non-null, each Graphics/Text has eventMode 'static' and pointer
   * events route through here. When null, nodes are inert.
   */
  let eventDispatcher: ((nodeId: string, event: string, data?: unknown) => void) | null = null

  function wireEvents(target: Graphics | Text | Sprite, nodeId: string) {
    if (!eventDispatcher) {
      target.eventMode = 'none'
      target.removeAllListeners()
      return
    }
    target.eventMode = 'static'
    target.cursor = 'pointer'
    target.removeAllListeners()
    const dispatch = (event: string) => (data: unknown) => eventDispatcher?.(nodeId, event, data)
    target.on('click',       dispatch('click'))
    target.on('pointerdown', dispatch('pointerdown'))
    target.on('pointerup',   dispatch('pointerup'))
    target.on('pointerover', dispatch('pointerover') as never)
    target.on('pointerout',  dispatch('pointerout') as never)
  }

  function rewireAllEvents() {
    for (const cache of shapeCache.values()) {
      for (const [id, g] of cache) wireEvents(g, id)
    }
    for (const cache of textCache.values()) {
      for (const [id, t] of cache) wireEvents(t, id)
    }
  }

  function ensureLayer(layerId: string, layerIndex: number, layerCount: number): Container {
    let c = root.getChildByLabel(layerId) as Container | null
    if (!c) {
      c = new Container()
      c.label = layerId
      root.addChild(c)
      shapeCache.set(layerId, new Map())
      textCache.set(layerId, new Map())
      bitmapCache.set(layerId, new Map())
      videoCache.set(layerId, new Map())
      instanceCache.set(layerId, new Map())
    }
    // Layer at array index 0 is the top row in the timeline panel and
    // should render ON TOP of deeper layers (highest zIndex).
    c.zIndex = (layerCount - 1) - layerIndex
    return c
  }

  /**
   * Apply a node's Transform to a Pixi display object.
   *
   * Rotation and skew pivot around the BOUNDS CENTER rather than the
   * top-left corner (testing.md bug 2). We set Pixi's `pivot` to the
   * center and compensate `position` so that at rotation=0 the bbox
   * top-left still lands at (t.x, t.y) — keeps the existing authoring
   * convention (drag-to-position edits `t.x/t.y` of the corner) while
   * rotation behaves the way users expect. Mirrored in the published
   * runtime's `applyTransform`.
   */
  function applyTransform(
    target: Graphics | Text,
    n: ShapeNode | TextNode,
  ) {
    const t = n.transform
    const bx = n.bounds.x
    const by = n.bounds.y
    const bw = n.bounds.width
    const bh = n.bounds.height
    const px = bx + bw / 2
    const py = by + bh / 2
    target.pivot.set(px, py)
    target.position.set(t.x + t.scaleX * px, t.y + t.scaleY * py)
    target.rotation = t.rotation
    target.scale.set(t.scaleX, t.scaleY)
    target.skew.set(t.skewX ?? 0, t.skewY ?? 0)
    target.alpha = t.alpha
    target.visible = t.visible
  }

  function drawShape(g: Graphics, shape: ShapeNode) {
    g.clear()
    if (!shape.d) return
    try {
      g.svg(buildShapeSvg(shape))
    } catch (err) {
      console.warn('[Flash2026] drawShape failed', err, shape)
    }
  }

  function drawText(t: Text, node: TextNode) {
    // Resolve through the shared helper so textTransform + defaults
    // match the measurer and the editor overlay.
    const r = resolveTextStyle(node)
    if (t.text !== r.text) t.text = r.text
    const style = t.style as TextStyle
    if (style.fontSize   !== r.fontSize)   style.fontSize   = r.fontSize
    if (style.fontFamily !== r.fontFamily) style.fontFamily = r.fontFamily
    if (style.fill       !== r.fill)       style.fill       = r.fill
    // Pixi's TextStyle.fontWeight is a string ('normal', 'bold', '100'..);
    // we persist a number in the doc so variable fonts + future
    // interpolation work uniformly. Stringify on the boundary.
    const weightStr = String(r.fontWeight) as TextStyle['fontWeight']
    if (style.fontWeight !== weightStr) style.fontWeight = weightStr
    if (style.fontStyle     !== r.fontStyle)     style.fontStyle     = r.fontStyle
    if (style.align         !== r.textAlign)     style.align         = r.textAlign
    if (style.letterSpacing !== r.letterSpacing) style.letterSpacing = r.letterSpacing
    // Pixi's lineHeight is in pixels, not a multiplier.
    const lhPx = Math.round(r.fontSize * r.lineHeight)
    if (style.lineHeight !== lhPx) style.lineHeight = lhPx
    // Variable-font axes: Pixi 8's TextStyle doesn't expose
    // font-variation-settings, but the browser applies it to canvas 2D
    // text if it's set via CSS on the host canvas. We also bounce it
    // through the shared helper so the editor overlay stays in sync.
    // This is best-effort — Chromium honors it, Safari's support varies.
    applyVariationSettingsToCanvas(app.canvas, r.fontVariationSettings)
  }

  /**
   * Render a SymbolInstance by recursively resolving its referenced
   * symbol's layers at a LOCAL playhead derived from the parent. For
   * Phase 1 that local playhead is `parentPlayhead % nestedTotal` — in
   * lockstep with the parent, no independent stop/play yet. Good for a
   * "library of reusable components" use case; the full MovieClip
   * model (per-instance stop/play/gotoAnd*) lands in Phase 2.
   *
   * Nested node types supported: shape, text. Bitmap / video /
   * further nested SymbolInstances are skipped in Phase 1 — they'd
   * compound the caching complexity and we can layer them in later.
   */
  function drawSymbolInstance(
    node: SymbolInstance,
    layerContainer: Container,
    cache: Map<string, {
      container: Container
      innerLayers: Map<string, Container>
      innerShape:  Map<string, Graphics>
      innerText:   Map<string, Text>
      /** Nested bitmap renders — structurally the same as the
         root-level bitmap cache so drawBitmap() can be reused. */
      innerBitmap: Map<string, { sprite: Sprite; mask: Graphics; container: Container }>
    }>,
    symbols: Document['symbols'],
    /** Resolved local playhead for this specific instance (from Phase
        2 runtime state, or a parent-lockstep fallback for back-compat). */
    localPlayhead: number,
    assets: Document['assets'] | undefined,
    /** Transient nodes grouped by layerId — so createRect / duplicate
        calls made from inside this symbol's frame scripts actually
        show up when the instance is drawn from the parent stage. */
    transientsByLayer?: Map<string, DisplayNode[]>,
    /** Current cacheAsBitmap intent for THIS instance. When present
        and clean, we skip the expensive inner-draw entirely (Pixi
        blits the already-cached texture). Dirty → full redraw, then
        `updateCacheTexture`. Null → cache disabled; draw normally
        and tear down any existing cache on the container. */
    cacheState?: { resolution: number; antialias: boolean; dirty: boolean; consumeDirty: () => void } | null,
  ): void {
    const sym: Symbol | undefined = symbols[node.symbolId]
    let entry = cache.get(node.id)
    if (!entry) {
      const container = new Container()
      layerContainer.addChild(container)
      entry = {
        container,
        innerLayers: new Map(),
        innerShape:  new Map(),
        innerText:   new Map(),
        innerBitmap: new Map(),
      }
      cache.set(node.id, entry)
      wireEvents(container as unknown as Graphics, node.id)
    }
    const { container, innerLayers, innerShape, innerText, innerBitmap } = entry
    // Apply the instance's own transform — pivot around the symbol's
    // stage centre so rotation/skew feel natural (same rule as shapes).
    const t = node.transform
    const ib = node.bounds ?? { x: 0, y: 0, width: 0, height: 0 }
    const ipx = ib.x + ib.width / 2
    const ipy = ib.y + ib.height / 2
    container.pivot.set(ipx, ipy)
    container.position.set(t.x + t.scaleX * ipx, t.y + t.scaleY * ipy)
    container.rotation = t.rotation
    container.scale.set(t.scaleX, t.scaleY)
    container.skew.set(t.skewX ?? 0, t.skewY ?? 0)
    container.alpha = t.alpha
    container.visible = t.visible

    if (!sym) { return }   // dangling reference — just show nothing

    // cacheAsBitmap early-exit: if the script has already frozen this
    // instance into a RenderTexture AND nothing has marked it dirty,
    // skip the entire inner-draw. Pixi's cached texture is served on
    // every render without walking children. The container transform
    // was already applied above so parent-level tweens still move
    // the whole thing around. This is the big win for 1600-clone
    // grids — without it we're still running Graphics.clear() +
    // g.svg(...) on every rect every tick, even though Pixi isn't
    // actually re-rendering them.
    const cacheFlags = container as unknown as { __cacheOn?: boolean }
    if (cacheState && cacheFlags.__cacheOn && !cacheState.dirty) {
      return
    }

    const resolved = resolveSymbol(sym, localPlayhead)
    const seenS = new Set<string>()
    const seenT = new Set<string>()
    const seenB = new Set<string>()
    for (const { layerId, nodes } of resolved) {
      let ic = innerLayers.get(layerId)
      if (!ic) { ic = new Container(); container.addChild(ic); innerLayers.set(layerId, ic) }
      // Merge transient (script-spawned) nodes targeting this nested
      // layer. Without this pass, _this.createRect() calls inside a
      // nested clip's frame script would land in the transient map
      // but never reach the renderer — the clip would look empty
      // when viewed from the parent stage.
      const trans = transientsByLayer?.get(layerId)
      const all = trans && trans.length ? [...nodes, ...trans] : nodes
      for (const n of all) {
        if (n.kind === 'shape') {
          seenS.add(n.id)
          let g = innerShape.get(n.id)
          let freshG = false
          if (!g) { g = new Graphics(); ic.addChild(g); innerShape.set(n.id, g); freshG = true }
          g.clear()
          try { g.svg(buildShapeSvg(n)) } catch { /* ignore */ }
          applyTransform(g, n)
          g.filters = buildFilters(n.effects)
          // Nested shapes need event wiring too — otherwise scripts
          // registered via `bg.on('click', …)` on a clone spawned
          // from inside the clip's frame script never receive events.
          // Mirror the root-level `if (fresh) wireEvents(...)` pattern.
          if (freshG) wireEvents(g, n.id)
        } else if (n.kind === 'text') {
          seenT.add(n.id)
          let tx = innerText.get(n.id)
          let freshT = false
          if (!tx) {
            const r = resolveTextStyle(n)
            tx = new Text({
              text: r.text,
              style: new TextStyle({
                fontSize: r.fontSize,
                fontFamily: r.fontFamily,
                fill: r.fill,
                fontWeight: String(r.fontWeight) as TextStyle['fontWeight'],
                fontStyle: r.fontStyle,
                align: r.textAlign,
                letterSpacing: r.letterSpacing,
                lineHeight: Math.round(r.fontSize * r.lineHeight),
              }),
            })
            ic.addChild(tx)
            innerText.set(n.id, tx)
            freshT = true
          } else {
            drawText(tx, n)
          }
          applyTransform(tx, n)
          if (freshT) wireEvents(tx, n.id)
          tx.filters = buildFilters(n.effects)
        } else if (n.kind === 'bitmap') {
          // Nested bitmap — reuse the root-level drawBitmap since
          // the cache entry shape is the same. assets came in from
          // the parent draw() call so we know where to find the
          // base64 / blob URL.
          seenB.add(n.id)
          drawBitmap(n, ic, innerBitmap, assets)
        }
      }
    }
    // Prune nested nodes that dropped from the resolved list.
    for (const [id, g] of innerShape) if (!seenS.has(id)) { g.destroy(); innerShape.delete(id) }
    for (const [id, tx] of innerText)  if (!seenT.has(id)) { tx.destroy(); innerText.delete(id) }
    for (const [id, e] of innerBitmap) if (!seenB.has(id)) {
      e.container.destroy({ children: true })
      innerBitmap.delete(id)
    }

    // cacheAsBitmap apply / refresh / disable. Runs AFTER the inner
    // draw so the cache captures the fully-rendered tree. Post-cache
    // draws hit the early-exit above and skip this whole function.
    const cApi = container as unknown as {
      cacheAsTexture: (v: boolean | { resolution?: number; antialias?: boolean }) => void
      updateCacheTexture: () => void
      __cacheOn?: boolean
    }
    if (cacheState) {
      if (!cApi.__cacheOn) {
        cApi.cacheAsTexture({ resolution: cacheState.resolution, antialias: cacheState.antialias })
        cApi.__cacheOn = true
      } else if (cacheState.dirty) {
        cApi.updateCacheTexture()
      }
      if (cacheState.dirty) cacheState.consumeDirty()
    } else if (cApi.__cacheOn) {
      cApi.cacheAsTexture(false)
      cApi.__cacheOn = false
    }
  }

  /** Mask graphics per masked-layerId. Reused across draws so we don't
      thrash Pixi objects; re-drawn each frame against the current mask
      layer's shapes at the current playhead. */
  const maskGfxByLayer = new Map<string, Graphics>()

  /** Apply layer masks post-draw. `layers` is the full ordered list
      the draw() call was handed. Top of the stack is layers[0]. */
  function applyLayerMasks(layers: Array<{ layerId: string; nodes: DisplayNode[]; kind?: LayerKind }>): void {
    for (let i = 0; i < layers.length; i++) {
      const l = layers[i]
      if (l.kind !== 'masked') continue
      // Walk up, skipping other 'masked' layers, to find the mask layer.
      let maskLayer: typeof l | null = null
      for (let j = i - 1; j >= 0; j--) {
        const candidate = layers[j]
        if (candidate.kind === 'mask')   { maskLayer = candidate; break }
        if (candidate.kind === 'masked') continue
        break
      }
      const container = root.getChildByLabel(l.layerId) as Container | null
      if (!container) continue
      if (!maskLayer) {
        if (container.mask) container.mask = null
        continue
      }
      let mg = maskGfxByLayer.get(l.layerId)
      if (!mg) {
        mg = new Graphics()
        maskGfxByLayer.set(l.layerId, mg)
        root.addChild(mg)  // must be on display list for mask to work
      }
      mg.clear()
      for (const n of maskLayer.nodes) {
        if (n.kind !== 'shape') continue
        try { mg.svg(`<svg xmlns="http://www.w3.org/2000/svg"><path d="${n.d}" fill="#ffffff"/></svg>`) }
        catch { /* ignore bad path */ }
        const t = n.transform
        // Approximate — compose the path bbox with the transform. For
        // v0 we set the Graphics transform as a whole, which works for
        // single-shape masks. Multi-shape masks with differing
        // transforms fall through to the first shape's transform.
        // Pivot at bounds centre so rotated masks line up with their
        // rotated-around-centre shape content.
        const mpx = n.bounds.x + n.bounds.width / 2
        const mpy = n.bounds.y + n.bounds.height / 2
        mg.pivot.set(mpx, mpy)
        mg.position.set(t.x + t.scaleX * mpx, t.y + t.scaleY * mpy)
        mg.rotation = t.rotation
        mg.scale.set(t.scaleX, t.scaleY)
      }
      if (container.mask !== mg) container.mask = mg
    }
  }

  /** Track the last-applied variation settings on the Pixi canvas so
      we only poke the DOM when it actually changes. */
  let lastAppliedVariationSettings = ''
  function applyVariationSettingsToCanvas(canvas: HTMLCanvasElement, settings: string) {
    if (settings === lastAppliedVariationSettings) return
    lastAppliedVariationSettings = settings
    canvas.style.fontVariationSettings = settings
  }

  /**
   * Bitmap draw:
   *  - One Container per bitmap node, holding a Sprite + a mask Graphics.
   *  - The mask is a rounded rect drawn to `bounds.width × bounds.height`,
   *    with radius = node.cornerRadius (clamped). Zero radius → square.
   *  - The sprite scales to fit bounds (i.e. image fills the box); if
   *    the user later wants "fit" vs "cover" vs per-axis, that's a prop.
   *  - Events route through the sprite so clicking a bitmap works.
   */
  function drawBitmap(
    node: BitmapNode,
    layerContainer: Container,
    cache: Map<string, { sprite: Sprite; mask: Graphics; container: Container }>,
    assets: Document['assets'] | undefined,
  ): void {
    let entry = cache.get(node.id)
    if (!entry) {
      const container = new Container()
      const sprite = new Sprite()
      const mask = new Graphics()
      container.addChild(sprite)
      container.addChild(mask)
      sprite.mask = mask
      layerContainer.addChild(container)
      entry = { sprite, mask, container }
      cache.set(node.id, entry)
      wireEvents(sprite, node.id)
    }
    const { sprite, mask, container } = entry

    // Load / swap texture if needed.
    const asset = assets?.[node.assetId]
    if (asset && asset.data) {
      const currentAssetId = (sprite as unknown as { __assetId?: string }).__assetId
      if (currentAssetId !== node.assetId) {
        ;(sprite as unknown as { __assetId?: string }).__assetId = node.assetId
        loadTexture(node.assetId, asset.data).then(tex => {
          // Guard against race: another node may have swapped the id by now.
          if ((sprite as unknown as { __assetId?: string }).__assetId === node.assetId) {
            sprite.texture = tex
          }
        }).catch(err => console.warn('[Flash2026] bitmap decode failed', err))
      }
    }

    // Stretch sprite to bounds so scale is applied via transform, not the
    // sprite's own dimensions. Keeps node.bounds authoritative.
    sprite.width  = node.bounds.width
    sprite.height = node.bounds.height

    // Re-draw mask. If `crop` is set, mask cuts to that subrect of
    // the bounds; otherwise it covers the whole image.
    const crop = node.crop
    const cropX = crop ? crop.x : 0
    const cropY = crop ? crop.y : 0
    const cropW = crop ? crop.width  : node.bounds.width
    const cropH = crop ? crop.height : node.bounds.height
    const r = Math.max(0, Math.min(
      Math.min(cropW, cropH) / 2,
      node.cornerRadius ?? 0,
    ))
    mask.clear()
    if (r > 0) {
      mask.roundRect(cropX, cropY, cropW, cropH, r).fill({ color: 0xffffff })
    } else {
      mask.rect(cropX, cropY, cropW, cropH).fill({ color: 0xffffff })
    }

    // Apply transform to the container so the sprite + mask move
    // together. Pivot at bounds centre so rotation happens around the
    // image centre (testing.md bug 2).
    const t = node.transform
    const bpx = node.bounds.x + node.bounds.width / 2
    const bpy = node.bounds.y + node.bounds.height / 2
    container.pivot.set(bpx, bpy)
    container.position.set(t.x + t.scaleX * bpx, t.y + t.scaleY * bpy)
    container.rotation = t.rotation
    container.scale.set(t.scaleX, t.scaleY)
    container.skew.set(t.skewX ?? 0, t.skewY ?? 0)
    container.alpha = t.alpha
    container.visible = t.visible
    // Filters apply to the container so the mask doesn't clip the effect's
    // extended bounds (shadow, glow) — they'd otherwise get chopped at
    // the image edge.
    container.filters = buildFilters(node.effects)
  }

  /**
   * Video draw. Similar structure to drawBitmap but the texture source
   * is an HTMLVideoElement that loops + autoplays. We reuse the video
   * element across redraws so playback doesn't restart on each frame.
   */
  function drawVideo(
    node: VideoNode,
    layerContainer: Container,
    cache: Map<string, { sprite: Sprite; mask: Graphics; container: Container; video: HTMLVideoElement }>,
    assets: Document['assets'] | undefined,
  ): void {
    let entry = cache.get(node.id)
    const asset = assets?.[node.assetId]
    if (!entry) {
      const container = new Container()
      const sprite = new Sprite()
      const mask = new Graphics()
      const video = document.createElement('video')
      video.loop = node.loop ?? true
      video.muted = node.muted ?? true
      video.autoplay = true
      video.playsInline = true
      video.crossOrigin = 'anonymous'
      if (asset?.data) { video.src = asset.data; video.play().catch(() => {}) }
      container.addChild(sprite)
      container.addChild(mask)
      sprite.mask = mask
      layerContainer.addChild(container)
      entry = { sprite, mask, container, video }
      cache.set(node.id, entry)
      wireEvents(sprite, node.id)
      // Pixi 8: Texture from a video element auto-updates each frame.
      try {
        const tex = Texture.from(video)
        sprite.texture = tex
      } catch (err) {
        console.warn('[Flash2026] Texture.from(video) failed', err)
      }
    }
    const { sprite, mask, container, video } = entry
    // Swap src if asset changed.
    if (asset?.data && video.src !== asset.data) {
      video.src = asset.data
      video.play().catch(() => {})
    }
    video.loop   = node.loop  ?? true
    video.muted  = node.muted ?? true
    video.volume = Math.max(0, Math.min(1, node.volume ?? 1))

    sprite.width  = node.bounds.width
    sprite.height = node.bounds.height
    const r = Math.max(0, Math.min(
      Math.min(node.bounds.width, node.bounds.height) / 2,
      node.cornerRadius ?? 0,
    ))
    mask.clear()
    if (r > 0) mask.roundRect(0, 0, node.bounds.width, node.bounds.height, r).fill({ color: 0xffffff })
    else       mask.rect(0, 0, node.bounds.width, node.bounds.height).fill({ color: 0xffffff })

    const t = node.transform
    const vpx = node.bounds.x + node.bounds.width / 2
    const vpy = node.bounds.y + node.bounds.height / 2
    container.pivot.set(vpx, vpy)
    container.position.set(t.x + t.scaleX * vpx, t.y + t.scaleY * vpy)
    container.rotation = t.rotation
    container.scale.set(t.scaleX, t.scaleY)
    container.skew.set(t.skewX ?? 0, t.skewY ?? 0)
    container.alpha = t.alpha
    container.visible = t.visible
    container.filters = buildFilters(node.effects)
  }

  const handle: StageHandle = {
    app,
    canvas: app.canvas,
    root,

    setEventDispatcher(fn) {
      eventDispatcher = fn
      rewireAllEvents()
    },

    setBackground(color) {
      // Pixi 8 accepts a ColorSource string on renderer.background.color,
      // but some minor versions are stricter — cast defensively.
      try { app.renderer.background.color = color as unknown as number }
      catch { /* ignore invalid color */ }
    },
    setStageSize(w, h)   { app.renderer.resize(w, h) },

    draw(layers, assets, context) {
      const seenShape    = new Set<string>()
      const seenText     = new Set<string>()
      const seenBitmap   = new Set<string>()
      const seenVideo    = new Set<string>()
      const seenInstance = new Set<string>()
      const layerCount = layers.length
      let layerIndex = 0
      for (const { layerId, nodes } of layers) {
        const container = ensureLayer(layerId, layerIndex++, layerCount)
        const sCache = shapeCache.get(layerId)!
        const tCache = textCache.get(layerId)!
        const bCache = bitmapCache.get(layerId)!
        const vCache = videoCache.get(layerId)!
        for (const node of nodes) {
          if (node.kind === 'shape') {
            seenShape.add(`${layerId}:${node.id}`)
            let g = sCache.get(node.id)
            const fresh = !g
            if (!g) {
              g = new Graphics()
              container.addChild(g)
              sCache.set(node.id, g)
            }
            drawShape(g, node)
            applyTransform(g, node)
            g.filters = buildFilters(node.effects)
            if (fresh) wireEvents(g, node.id)
          } else if (node.kind === 'text') {
            seenText.add(`${layerId}:${node.id}`)
            let t = tCache.get(node.id)
            const fresh = !t
            if (!t) {
              {
                const r = resolveTextStyle(node)
                t = new Text({
                  text: r.text,
                  style: new TextStyle({
                    fontSize: r.fontSize,
                    fontFamily: r.fontFamily,
                    fill: r.fill,
                    fontWeight: String(r.fontWeight) as TextStyle['fontWeight'],
                    fontStyle: r.fontStyle,
                    align: r.textAlign,
                    letterSpacing: r.letterSpacing,
                    lineHeight: Math.round(r.fontSize * r.lineHeight),
                  }),
                })
              }
              container.addChild(t)
              tCache.set(node.id, t)
            }
            drawText(t, node)
            applyTransform(t, node)
            t.filters = buildFilters(node.effects)
            if (fresh) wireEvents(t, node.id)
          } else if (node.kind === 'bitmap') {
            seenBitmap.add(`${layerId}:${node.id}`)
            drawBitmap(node, container, bCache, assets)
          } else if (node.kind === 'video') {
            seenVideo.add(`${layerId}:${node.id}`)
            drawVideo(node, container, vCache, assets)
          } else if (node.kind === 'instance') {
            seenInstance.add(`${layerId}:${node.id}`)
            if (context) {
              context.seedInstance?.(node.id, node.symbolId)
              const nestTotal = Math.max(1, context.symbols[node.symbolId]?.totalFrames ?? 1)
              const localPlayhead = context.getInstancePlayhead?.(node.id)
                ?? (((Math.floor(context.parentPlayhead) - 1) % nestTotal + nestTotal) % nestTotal + 1)
              const nestEntry = instanceCache.get(layerId)!
              // Hand the cache state into drawSymbolInstance; it
              // owns the apply/refresh/teardown lifecycle AND uses
              // the state to short-circuit the inner draw when the
              // cached texture is still valid.
              drawSymbolInstance(
                node, container, nestEntry,
                context.symbols, localPlayhead, assets,
                context.transientsByLayer,
                context.getCacheAsBitmap?.(node.id) ?? null,
              )
              // Wire Button pointer state → local playhead mapping.
              // Done once per instance (not re-wired on every draw).
              const buttonSym = context.symbols[node.symbolId]
              if (buttonSym?.type === 'Button' && context.setInstancePlayhead) {
                const cached = nestEntry.get(node.id)
                if (cached) {
                  const flags = cached.container as unknown as {
                    __buttonWired?: boolean
                    __hitSig?: string
                  }
                  if (!flags.__buttonWired) {
                    flags.__buttonWired = true
                    const c = cached.container
                    c.eventMode = 'static'
                    c.cursor = 'pointer'
                    const setFrame = (f: number) => context.setInstancePlayhead?.(node.id, f, false)
                    c.on('pointerover', () => setFrame(2))
                    c.on('pointerout',  () => setFrame(1))
                    c.on('pointerdown', () => setFrame(3))
                    c.on('pointerup',   () => setFrame(2))
                    c.on('pointerupoutside', () => setFrame(1))
                  }
                  // Re-derive the hit area from the Hit frame's shapes
                  // when the user edits them. We hash the frame-4 shape
                  // ids + bboxes so the rebuild only happens on change.
                  const hit = buildButtonHitArea(buttonSym)
                  if (hit.signature !== flags.__hitSig) {
                    flags.__hitSig = hit.signature
                    cached.container.hitArea = hit.area
                  }
                }
              }
            }
          }
        }
      }
      // Prune unused
      for (const [layerId, cache] of shapeCache) {
        for (const [nodeId, g] of cache) {
          if (!seenShape.has(`${layerId}:${nodeId}`)) {
            g.destroy(); cache.delete(nodeId)
          }
        }
      }
      for (const [layerId, cache] of textCache) {
        for (const [nodeId, t] of cache) {
          if (!seenText.has(`${layerId}:${nodeId}`)) {
            t.destroy(); cache.delete(nodeId)
          }
        }
      }
      for (const [layerId, cache] of bitmapCache) {
        for (const [nodeId, entry] of cache) {
          if (!seenBitmap.has(`${layerId}:${nodeId}`)) {
            entry.container.destroy({ children: true })
            cache.delete(nodeId)
          }
        }
      }
      for (const [layerId, cache] of videoCache) {
        for (const [nodeId, entry] of cache) {
          if (!seenVideo.has(`${layerId}:${nodeId}`)) {
            try { entry.video.pause() } catch { /* ignore */ }
            entry.container.destroy({ children: true })
            cache.delete(nodeId)
          }
        }
      }
      for (const [layerId, cache] of instanceCache) {
        for (const [nodeId, entry] of cache) {
          if (!seenInstance.has(`${layerId}:${nodeId}`)) {
            entry.container.destroy({ children: true })
            cache.delete(nodeId)
          }
        }
      }

      // ── Layer masks ─────────────────────────────────────────────
      // For each 'masked' layer, find the nearest 'mask' layer above
      // (walking up, skipping other 'masked' layers). If found, build
      // a Graphics from that mask layer's shape nodes and set it as
      // the masked layer container's `.mask`. Called *after* the main
      // pass so all layer containers exist.
      applyLayerMasks(layers)

      // Root-level cacheAsBitmap — `_root.cacheAsBitmap(true)` from a
      // script caches the entire main-timeline render. Apply to the
      // Pixi root Container so every layer under it gets snapshotted.
      // Null instanceId = root in the runtime's cache state map.
      if (context?.getCacheAsBitmap) {
        const state = context.getCacheAsBitmap(null)
        const r = root as unknown as {
          cacheAsTexture: (v: boolean | { resolution?: number; antialias?: boolean }) => void
          updateCacheTexture: () => void
          __cacheOn?: boolean
        }
        if (state) {
          if (!r.__cacheOn) {
            r.cacheAsTexture({ resolution: state.resolution, antialias: state.antialias })
            r.__cacheOn = true
          } else if (state.dirty) {
            r.updateCacheTexture()
          }
          if (state.dirty) state.consumeDirty()
        } else if (r.__cacheOn) {
          r.cacheAsTexture(false)
          r.__cacheOn = false
        }
      }
    },

    destroy() {
      app.destroy(true, { children: true })
    },
  }

  return handle
}

/**
 * Build a pointer hit-area for a Button symbol from the shapes on its
 * Hit frame (frame 4 by convention — the 4th keyframe on the primary
 * layer, labelled "Hit" by `addButtonSymbol`).
 *
 * We collect each visible shape/text/bitmap bounding box at frame 4,
 * transform it by the node's own `transform.x/y` + `scaleX/Y`, and
 * return a custom `contains()` that returns true if any rect covers
 * the point. Falls back to the symbol stage rectangle if no shapes
 * are on frame 4 — matches the pre-Hit-frame behaviour so nothing
 * regresses when the Hit frame is left empty.
 *
 * We also return a signature string so the caller can cheaply detect
 * edits and only rebuild on change.
 */
function buildButtonHitArea(sym: Symbol): {
  area: { contains: (x: number, y: number) => boolean }
  signature: string
} {
  const rects: Rectangle[] = []
  const parts: string[] = []
  for (const layer of sym.layers) {
    if (!layer.visible) continue
    const resolved = resolveSymbol(sym, 4)
    // resolveSymbol returns all layers — only pull the current one.
    const own = resolved.find(r => r.layerId === layer.id)
    if (!own) continue
    for (const n of own.nodes) {
      if (n.kind !== 'shape' && n.kind !== 'bitmap' && n.kind !== 'text') continue
      const t = n.transform
      const b = n.bounds
      const sx = Math.abs(t.scaleX || 1)
      const sy = Math.abs(t.scaleY || 1)
      const rx = t.x + b.x * sx
      const ry = t.y + b.y * sy
      const rw = b.width  * sx
      const rh = b.height * sy
      rects.push(new Rectangle(rx, ry, rw, rh))
      parts.push(`${n.id}:${rx.toFixed(1)},${ry.toFixed(1)},${rw.toFixed(1)},${rh.toFixed(1)}`)
    }
  }
  const stage = sym.stage
  if (rects.length === 0 && stage) {
    rects.push(new Rectangle(0, 0, stage.width, stage.height))
    parts.push(`fallback:${stage.width}x${stage.height}`)
  }
  const area = {
    contains(x: number, y: number): boolean {
      for (let i = 0; i < rects.length; i++) {
        if (rects[i].contains(x, y)) return true
      }
      return false
    },
  }
  return { area, signature: parts.join('|') }
}
