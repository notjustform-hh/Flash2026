import { useStore } from '../document/store'
import type {
  Document, Transform, DisplayNode, TextNode, ShapeNode, KeyframeSpan, ScriptSpan,
} from '../document/types'
import { IDENTITY_TRANSFORM } from '../document/types'
import { resolveLayer } from '../timeline/resolver'
import { rectPath, ellipsePath, linePath, polylinePath, svgPathBounds } from '../render/shapes'
import { measureTextNode } from '../render/textMetrics'
import { compileScript, runScript, type CompiledScript } from './compile'
import { DisplayObjectProxy, MovieClipProxy } from './proxies'

type NodeEvent = 'click' | 'pointerdown' | 'pointerup' | 'pointerover' | 'pointerout'
type MovieEvent = 'enterFrame' | 'added' | 'removed'

type Listener = (evt?: unknown) => void

/**
 * ScriptRuntime — executes frame scripts and dispatches events during
 * playback. Owned by the Stage component, disposed on unmount.
 *
 * Responsibilities:
 *  - Compile script spans (cached per-span-id, keyed by source)
 *  - When the playhead crosses a frame, fire any script span at that frame
 *  - Fire 'enterFrame' every integer frame advance
 *  - Hold transient transform overrides so `rect.x += 1` has an effect
 *    without writing to the document's keyframes
 *  - Register/dispatch pointer events from PixiJS
 *  - Expose a change callback so the Stage can repaint when overrides
 *    or listeners mutate state
 */
export class ScriptRuntime {
  /** Compiled-function cache: spanId → { source, fn } so we can detect changes. */
  private compiled = new Map<string, { source: string; fn: CompiledScript }>()

  /** Transient transform overrides, node id → partial transform. */
  private overrides = new Map<string, Partial<Transform>>()

  /**
   * Transient text-content overrides, node id → partial TextNode props
   * (text / fontSize / fontFamily / fill / weight / …). Same lifecycle
   * as transform overrides: only live during playback, cleared by
   * reset(). Lets a frame script do `self.exposed.label.text = "..."`.
   */
  private textOverrides = new Map<string, Partial<TextNode>>()

  /**
   * Script-spawned clones, keyed by new nodeId. `layerId` tells the
   * Stage which layer container to drop the clone into. Transient —
   * cleared on reset(); `proxy.duplicate()` creates them, scripts
   * can then mutate the clone via its own proxy (overrides still
   * apply by id). Enables for-loop spawning of elements.
   */
  private transientNodes = new Map<string, { layerId: string; node: DisplayNode }>()

  /**
   * Per-instance playhead state. Each SymbolInstance advances its own
   * local playhead independent of the parent — so two clips of the
   * same symbol can be at different frames, and `self.stop()` inside
   * a nested script only halts that specific instance.
   *
   * Keyed by the SymbolInstance's node id. Seeded lazily on first
   * sighting; cleared on reset().
   */
  private instanceState = new Map<string, {
    symbolId: string
    playhead: number           // 1-based, floating
    isPlaying: boolean
    lastFiredFrame: number     // last integer frame at which scripts fired
  }>()

  /**
   * Runtime-tracked timers. Scripts that call setInterval/setTimeout
   * route through `scriptSetInterval` / `scriptSetTimeout` below; the
   * raw window timers go into these sets so we can cancel them all on
   * stop or reset. Without this an interval set from a frame script
   * would run forever even after the user hits Stop.
   */
  private intervals = new Set<number>()
  private timeouts  = new Set<number>()

  /** node id → event → listeners */
  private nodeListeners = new Map<string, Map<NodeEvent | string, Set<Listener>>>()

  /** symbol id → event → listeners */
  private movieListeners = new Map<string, Map<MovieEvent | string, Set<Listener>>>()

  /**
   * Listeners registered from a specific script span. Used to clear
   * them when the script re-runs (every playhead loop crosses the
   * script's frame) so listeners don't accumulate across loops.
   */
  private spanListeners = new Map<string, Array<{ nodeId: string; event: string; fn: Listener } | { symbolId: string; event: string; fn: Listener; movie: true }>>()

  /** Id of the script span currently executing — enables listener tagging. */
  private executingSpanId: string | null = null

  /** Per-symbol MovieClip proxies (cached). */
  private movieProxies = new Map<string, MovieClipProxy>()

  /** Per-node DisplayObject proxies (cached). */
  private displayProxies = new Map<string, DisplayObjectProxy>()

  /** Per-symbol global bag shared with scripts on that symbol's timeline. */
  private globalsByMovie = new Map<string, Record<string, unknown>>()

  /** Last integer frame that fired scripts — avoids double-firing in the same rAF.
     -1 means "never fired yet", so the first crossing fires cleanly. */
  private lastFiredFrame = -1

  /** Unsubscribe from the playhead watcher — cleared on dispose. */
  private unsubscribePlayhead: (() => void) | null = null

  /**
   * Audio playback. `play(src, opts?)` starts a clip, `stop(src)` stops
   * any instance with the same src. `src` can be a URL (http/data/blob)
   * or an asset id — asset lookup falls back through the doc's assets.
   * Active elements live in this map so reset() can halt them all.
   */
  private audioElements = new Map<string, HTMLAudioElement>()
  /** When set, every Audio element we create routes through this
     AudioContext + MediaStreamDestination so MP4 video export can
     capture the audio tracks. See {@link setRecordingAudioDestination}. */
  private recordingAudioCtx: AudioContext | null = null
  private recordingAudioDest: MediaStreamAudioDestinationNode | null = null
  private audio = {
    play: (src: string, opts?: { loop?: boolean; volume?: number }): void => {
      const url = this.resolveAudioSrc(src)
      if (!url) return
      const existing = this.audioElements.get(src)
      if (existing) { existing.currentTime = 0; existing.play().catch(() => {}); return }
      try {
        const el = new Audio(url)
        // Required for MediaElementSource to see the stream — without
        // this, cross-origin-friendly streams still don't route through
        // Web Audio in some Chromium builds.
        el.crossOrigin = 'anonymous'
        el.loop = Boolean(opts?.loop)
        el.volume = Math.max(0, Math.min(1, opts?.volume ?? 1))
        this.audioElements.set(src, el)
        // Video-export path: route the element through Web Audio so
        // MediaRecorder captures its samples alongside the canvas.
        if (this.recordingAudioCtx && this.recordingAudioDest) {
          try {
            const source = this.recordingAudioCtx.createMediaElementSource(el)
            source.connect(this.recordingAudioDest)
            source.connect(this.recordingAudioCtx.destination)
          } catch (err) {
            // MediaElementSource can only be created once per element.
            // If this fires, the element was already wired — fine.
            console.warn('[Flash2026] audio routing failed, playing without capture', err)
          }
        }
        el.play().catch(err => console.warn('[Flash2026] audio.play failed', err))
      } catch (err) {
        console.warn('[Flash2026] audio element creation failed', err)
      }
    },
    stop: (src: string): void => {
      const el = this.audioElements.get(src)
      if (!el) return
      try { el.pause(); el.currentTime = 0 } catch { /* */ }
      this.audioElements.delete(src)
    },
  }

  /**
   * Install or clear an AudioContext + MediaStreamDestination for the
   * video-export path. When set, every subsequent {@link audio.play}
   * creates its Audio element AND wires it through the given context
   * so the MP4 recorder picks up the samples. Call with `(null, null)`
   * to restore the default (bare Audio → speakers).
   *
   * Existing Audio elements already in flight are NOT retroactively
   * routed — callers should call {@link reset} before recording so
   * the audio map starts empty.
   */
  setRecordingAudioDestination(
    ctx: AudioContext | null,
    dest: MediaStreamAudioDestinationNode | null,
  ): void {
    this.recordingAudioCtx = ctx
    this.recordingAudioDest = dest
  }

  private resolveAudioSrc(src: string): string | null {
    if (!src) return null
    if (/^(https?:|data:|blob:|file:)/.test(src)) return src
    const asset = useStore.getState().doc.assets[src]
    if (asset && asset.kind === 'audio') return asset.data
    return src  // allow relative URL at publish time
  }

  /** Video stubs — will get the audio-style treatment in a later pass. */
  private video = {
    seekAndPlay: (_clipId: string, _t: number) => { /* v0.3 stub */ },
    stop: (_clipId: string) => { /* v0.3 stub */ },
  }

  /** Called when overrides or listeners mutate — Stage redraws. */
  onChange: (() => void) | null = null

  /** The Pixi canvas element, registered by Stage on mount so the
     video-export service can reach it via `runtime.canvas`. Null
     before the Stage has finished mounting. */
  canvas: HTMLCanvasElement | null = null

  constructor() {
    // No wrap reset. The simple rule (fire only when the integer frame
    // changes) handles loops naturally: on a wrap the floor value IS
    // different from the previous one, so scripts at the wrap-landing
    // frame fire once.
  }

  // ─── Lifecycle ────────────────────────────────────────────────

  /** Full reset — wipes listeners, overrides, timers, and fire state.
      Intended for explicit "restart from scratch" via the ⏮ button. */
  reset(): void {
    this.overrides.clear()
    this.textOverrides.clear()
    this.transientNodes.clear()
    this.instanceState.clear()
    this.nodeListeners.clear()
    this.movieListeners.clear()
    this.spanListeners.clear()
    this.bitmapCacheState.clear()
    this.clearAllTimers()
    this.stopAllAudio()
    this.lastFiredFrame = -1
    this.notify()
  }

  /** Called by the playhead hook when isPlaying goes false. Kills all
      runtime-tracked intervals / timeouts + stops audio so scripts
      don't keep running in the background. Does NOT clear listeners
      — that would break click-to-resume. */
  onStop(): void {
    this.clearAllTimers()
    this.stopAllAudio()
  }

  private clearAllTimers(): void {
    for (const id of this.intervals) window.clearInterval(id)
    for (const id of this.timeouts)  window.clearTimeout(id)
    this.intervals.clear()
    this.timeouts.clear()
  }

  /** Stop + release all currently-playing <audio> elements. */
  private stopAllAudio(): void {
    for (const [, el] of this.audioElements) {
      try { el.pause(); el.currentTime = 0 } catch { /* */ }
    }
    this.audioElements.clear()
  }

  /** Timer wrappers handed to scripts. IDs are tracked so we can cancel
      on stop/reset. User-provided fn is guarded so an exception in one
      tick doesn't kill the timer for the next. */
  scriptSetInterval = (fn: () => void, ms: number): number => {
    const id = window.setInterval(() => {
      try { fn() } catch (e) { console.warn('[Flash2026] setInterval handler error', e) }
    }, ms)
    this.intervals.add(id)
    return id
  }
  scriptClearInterval = (id: number): void => {
    if (this.intervals.delete(id)) window.clearInterval(id)
  }
  scriptSetTimeout = (fn: () => void, ms: number): number => {
    const id = window.setTimeout(() => {
      this.timeouts.delete(id)
      try { fn() } catch (e) { console.warn('[Flash2026] setTimeout handler error', e) }
    }, ms)
    this.timeouts.add(id)
    return id
  }
  scriptClearTimeout = (id: number): void => {
    if (this.timeouts.delete(id)) window.clearTimeout(id)
  }

  /** Tracks loaded font URL -> FontFace so re-running the same loadFont
      call doesn't queue up a duplicate load. */
  private loadedFonts = new Map<string, FontFace>()

  /**
   * Script-exposed font loader. Accepts a family name + URL and
   * optional CSS descriptors (e.g. weight, style ranges for variable
   * fonts). Returns a Promise that resolves when the font is ready.
   *
   *   loadFont('Inter', 'https://.../InterVariable.woff2', { weight: '100 900' })
   *     .then(() => { self.exposed.title.fontFamily = 'Inter' });
   */
  scriptLoadFont = (
    family: string,
    url: string,
    descriptors?: { weight?: string; style?: string; stretch?: string; display?: string },
  ): Promise<FontFace> => {
    const key = `${family}|${url}`
    const existing = this.loadedFonts.get(key)
    if (existing) return existing.loaded.then(() => existing)

    if (typeof FontFace === 'undefined' || !(document as unknown as { fonts?: FontFaceSet }).fonts) {
      return Promise.reject(new Error('FontFace API not available'))
    }
    const src = /^url\(/.test(url) ? url : `url(${JSON.stringify(url)})`
    const face = new FontFace(family, src, (descriptors ?? {}) as FontFaceDescriptors)
    this.loadedFonts.set(key, face)
    ;(document as unknown as { fonts: FontFaceSet }).fonts.add(face)
    return face.load().then(loaded => {
      console.log(`[Flash2026] loaded font "${family}" from ${url}`)
      return loaded
    }).catch(err => {
      console.warn(`[Flash2026] loadFont failed for "${family}"`, err)
      throw err
    })
  }

  /** Called when playback STARTS (user hit Play). Fires any scripts at
     the current frame so the initial position's scripts aren't skipped.
     Does NOT clear listeners — they persist across stop/play cycles so
     click-to-resume patterns work. */
  onPlayStart(): void {
    const f = Math.floor(useStore.getState().playhead)
    if (f === this.lastFiredFrame) return
    this.fireScriptsAt(f)
  }

  private fireScriptsAt(f: number): void {
    const doc = useStore.getState().doc
    const symbolId = useStore.getState().selectedSymbolId
    const sym = doc.symbols[symbolId]
    if (!sym) return
    for (const layer of sym.layers) {
      for (const span of layer.spans) {
        if (span.type === 'script' && span.start === f) {
          this.executeScript(span as ScriptSpan, sym.id)
        } else if (span.type === 'audio' && span.start === f) {
          // Audio "fire on crossing" semantics match script spans.
          this.fireAudioSpan(span)
        }
      }
    }
    this.lastFiredFrame = f
  }

  private fireAudioSpan(span: { assetId: string; volume?: number; loop?: boolean }): void {
    // Delegate to the existing audio proxy so volume/loop/stop-on-reset
    // all route through the same tracked `audioElements` map.
    this.audio.play(span.assetId, { loop: Boolean(span.loop), volume: span.volume ?? 1 })
  }

  /** Clear overrides (e.g. on pause if we want state reset). */
  clearOverrides(): void {
    if (this.overrides.size === 0 && this.textOverrides.size === 0) return
    this.overrides.clear()
    this.textOverrides.clear()
    this.notify()
  }

  /** Free all state. Call on component unmount. */
  dispose(): void {
    this.unsubscribePlayhead?.()
    this.unsubscribePlayhead = null
    this.clearAllTimers()
    this.stopAllAudio()
    this.compiled.clear()
    this.overrides.clear()
    this.textOverrides.clear()
    this.nodeListeners.clear()
    this.movieListeners.clear()
    this.movieProxies.clear()
    this.displayProxies.clear()
    this.globalsByMovie.clear()
  }

  // ─── Playhead integration ─────────────────────────────────────

  /**
   * Called from the playhead loop on every rAF tick.
   * Fires enterFrame listeners + any script spans whose frames were
   * crossed between `prev` and `next`, on the root timeline. Then
   * advances every nested SymbolInstance's local playhead by the
   * same dt and fires any nested scripts whose local frame changed.
   */
  onTick(prev: number, next: number): void {
    const nextI = Math.floor(next)
    if (nextI !== this.lastFiredFrame) {
      // enterFrame listeners (root)
      for (const [, listeners] of this.movieListeners) {
        const set = listeners.get('enterFrame')
        if (!set) continue
        for (const fn of set) {
          try { fn() } catch (e) { console.warn('[Flash2026] enterFrame error', e) }
        }
      }
      this.fireScriptsAt(nextI)
    }

    // Advance all known instances' local playheads by the same frame
    // delta as the parent. When the parent loops (dt large negative),
    // the instance playhead would otherwise go below 1 and the
    // resolver would return no nodes — the instance "disappears" for
    // one (or more) loop cycles. Wrap in BOTH directions so the
    // instance rejoins its cycle cleanly on parent loop.
    // Fixes testing.md item 3.
    const dt = next - prev
    for (const [instanceId, state] of this.instanceState) {
      if (!state.isPlaying) continue
      const sym = useStore.getState().doc.symbols[state.symbolId]
      if (!sym) continue
      const total = Math.max(1, sym.totalFrames)
      let p = state.playhead + dt
      // Normalise into [1, total + 1). `((p - 1) % total + total) % total`
      // handles negatives correctly (JS `%` keeps sign of dividend).
      p = 1 + (((p - 1) % total) + total) % total
      state.playhead = p
      const frameI = Math.floor(p)
      if (frameI !== state.lastFiredFrame) {
        this.fireInstanceScriptsAt(instanceId, sym, frameI)
        state.lastFiredFrame = frameI
      }
    }
  }

  // ─── Per-instance lifecycle ────────────────────────────────

  /** Ensure we have state for this SymbolInstance. Called by Stage
      on each draw — seeding on first sight. */
  seedInstance(instanceId: string, symbolId: string): void {
    const cur = this.instanceState.get(instanceId)
    if (cur) {
      if (cur.symbolId !== symbolId) cur.symbolId = symbolId
      return
    }
    const sym = useStore.getState().doc.symbols[symbolId]
    // Button symbols don't auto-advance — their frame is driven by
    // pointer events (Up → Over → Down). MovieClip symbols play.
    const isButton = sym?.type === 'Button'
    this.instanceState.set(instanceId, {
      symbolId,
      playhead: 1,
      isPlaying: !isButton,
      lastFiredFrame: -1,
    })
    // Fire any frame-1 scripts inside the nested timeline immediately,
    // matching the root's onPlayStart behaviour.
    if (sym) this.fireInstanceScriptsAt(instanceId, sym, 1)
    const state = this.instanceState.get(instanceId)
    if (state) state.lastFiredFrame = 1
  }

  /** External access for the Stage draw layer to get the instance's
      current local playhead (so the renderer picks the right frame). */
  getInstancePlayhead(instanceId: string): number | undefined {
    return this.instanceState.get(instanceId)?.playhead
  }

  /** Called by the instance proxy's stop()/play(). */
  setInstancePlaying(instanceId: string, on: boolean): void {
    const s = this.instanceState.get(instanceId)
    if (!s) return
    s.isPlaying = on
    this.notify()
  }

  /** Called by instance proxy's gotoAndPlay / gotoAndStop. */
  setInstancePlayhead(instanceId: string, frame: number, playing: boolean): void {
    const s = this.instanceState.get(instanceId)
    if (!s) return
    s.playhead = Math.max(1, Math.floor(frame))
    s.isPlaying = playing
    s.lastFiredFrame = -1  // re-arm so scripts at the target frame fire
    this.notify()
  }

  // ─── cacheAsBitmap state ─────────────────────────────────────
  //
  // `_this.cacheAsBitmap(true)` from a frame script records the intent
  // here. The Stage reads it per draw and flips Pixi's native
  // `Container.cacheAsTexture(opts)` on the instance's container (or
  // the root container for root-bound scripts). Pixi then renders the
  // subtree to a RenderTexture once and reuses the texture every
  // frame — a 1600-clone grid goes from "redraw every tick" to "blit
  // one texture". `redraw()` flips the dirty flag to force a refresh.
  //
  // Keyed by instanceId (null = root). Entries omitted from the map
  // = caching off (authoring behaviour — live re-render each tick).
  private bitmapCacheState = new Map<string | null, { resolution: number; antialias: boolean; dirty: boolean }>()
  setCacheAsBitmap(instanceId: string | null, on: boolean, opts?: { resolution?: number; antialias?: boolean }): void {
    if (!on) {
      this.bitmapCacheState.delete(instanceId)
    } else {
      this.bitmapCacheState.set(instanceId, {
        resolution: Math.max(1, Math.min(4, opts?.resolution ?? 2)),
        antialias:  opts?.antialias !== false,
        dirty: true,
      })
    }
    this.notify()
  }
  /** Mark the cached texture dirty so pixiStage re-renders it on the
      next draw. Called by `_this.redraw()`. */
  invalidateCacheAsBitmap(instanceId: string | null): void {
    const cur = this.bitmapCacheState.get(instanceId)
    if (cur) { cur.dirty = true; this.notify() }
  }
  /** Read-only accessor for pixiStage. Returns the current cache
      intent (resolution + antialias) plus a `consumeDirty()` method
      the stage calls after it applies the refresh, so subsequent
      draws reuse the cached texture without re-rendering. */
  getCacheAsBitmap(instanceId: string | null): { resolution: number; antialias: boolean; dirty: boolean; consumeDirty: () => void } | null {
    const cur = this.bitmapCacheState.get(instanceId)
    if (!cur) return null
    return {
      resolution: cur.resolution,
      antialias:  cur.antialias,
      dirty: cur.dirty,
      consumeDirty: () => { cur.dirty = false },
    }
  }

  private fireInstanceScriptsAt(instanceId: string, sym: import('../document/types').Symbol, f: number): void {
    for (const layer of sym.layers) {
      for (const span of layer.spans) {
        if (span.type === 'script' && span.start === f) {
          this.executeNestedScript(span as ScriptSpan, instanceId, sym.id)
        } else if (span.type === 'audio' && span.start === f) {
          this.fireAudioSpan(span)
        }
      }
    }
  }

  /** Like executeScript but with a self proxy bound to the instance. */
  private executeNestedScript(span: ScriptSpan, instanceId: string, symbolId: string): void {
    this.clearSpanListeners(span.id)
    const cached = this.compiled.get(span.id)
    let fn: CompiledScript
    if (cached && cached.source === span.source) {
      fn = cached.fn
    } else {
      fn = compileScript(span.source, span.id)
      this.compiled.set(span.id, { source: span.source, fn })
    }
    const _this = this.getInstanceMovieClip(instanceId, symbolId)
    const globals = this.getGlobals(symbolId)
    const _root = this.getRootMovieClip()
    this.executingSpanId = span.id
    try {
      runScript(fn, {
        _this, _root, globals, audio: this.audio, video: this.video,
        setInterval:   this.scriptSetInterval,
        clearInterval: this.scriptClearInterval,
        setTimeout:    this.scriptSetTimeout,
        clearTimeout:  this.scriptClearTimeout,
        loadFont:      this.scriptLoadFont,
      }, span.id)
    } finally {
      this.executingSpanId = null
    }
  }

  // ─── Script execution ─────────────────────────────────────────

  private executeScript(span: ScriptSpan, symbolId: string): void {
    // Clear any listeners this span registered on previous runs —
    // prevents accumulation across playhead loops.
    this.clearSpanListeners(span.id)

    // Cache-on-source: recompile if source text changed.
    const cached = this.compiled.get(span.id)
    let fn: CompiledScript
    if (cached && cached.source === span.source) {
      fn = cached.fn
    } else {
      fn = compileScript(span.source, span.id)
      this.compiled.set(span.id, { source: span.source, fn })
    }
    const _this = this.getMovieClip(symbolId)
    const globals = this.getGlobals(symbolId)
    const _root = this.getRootMovieClip()
    this.executingSpanId = span.id
    try {
      runScript(fn, {
        _this, _root, globals, audio: this.audio, video: this.video,
        setInterval:   this.scriptSetInterval,
        clearInterval: this.scriptClearInterval,
        setTimeout:    this.scriptSetTimeout,
        clearTimeout:  this.scriptClearTimeout,
        loadFont:      this.scriptLoadFont,
      }, span.id)
    } finally {
      this.executingSpanId = null
    }
  }

  private clearSpanListeners(spanId: string): void {
    const list = this.spanListeners.get(spanId)
    if (!list) return
    for (const entry of list) {
      if ('movie' in entry) {
        this.movieListeners.get(entry.symbolId)?.get(entry.event)?.delete(entry.fn)
      } else {
        this.nodeListeners.get(entry.nodeId)?.get(entry.event)?.delete(entry.fn)
      }
    }
    this.spanListeners.delete(spanId)
  }

  // ─── Transforms: read with overrides, write to overrides ──────

  readTransform(nodeId: string): Transform {
    // Transient clones live outside the doc but should read like doc
    // nodes for scripts. Check them first so clone transforms resolve
    // without a doc walk.
    const clone = this.transientNodes.get(nodeId)
    const base = clone
      ? { ...clone.node.transform }
      : (findNodeTransform(useStore.getState().doc, nodeId) ??
         { x: 0, y: 0, scaleX: 1, scaleY: 1, rotation: 0, alpha: 1, visible: true })
    const ov = this.overrides.get(nodeId)
    return ov ? { ...base, ...ov } : base
  }

  writeTransform(nodeId: string, patch: Partial<Transform>): void {
    const cur = this.overrides.get(nodeId) ?? {}
    this.overrides.set(nodeId, { ...cur, ...patch })
    this.notify()
  }

  /** Overlay overrides onto a resolved node. Called by Stage render pass.
      Merges BOTH transform and text-prop overrides — the former covers
      `rect.x = 10`, the latter covers `label.text = 'hello'`. */
  applyOverride<T extends DisplayNode>(node: T): T {
    const tov = this.overrides.get(node.id)
    const tex = this.textOverrides.get(node.id)
    if (!tov && !tex) return node
    let next: T = node
    if (tov) {
      next = { ...next, transform: { ...next.transform, ...tov } } as T
    }
    if (tex && next.kind === 'text') {
      next = { ...next, ...tex } as T
    }
    return next
  }

  hasOverrides(): boolean {
    return this.overrides.size > 0 || this.textOverrides.size > 0
  }

  // ─── Text props: read with overrides, write to overrides ──────

  /** Read a text-node prop, merging transient override over the doc value.
      Clones live in transientNodes — checked first so their initial
      values read correctly before any proxy writes. */
  readTextProp<K extends keyof TextNode>(nodeId: string, key: K): TextNode[K] | undefined {
    const ov = this.textOverrides.get(nodeId)
    if (ov && key in ov) return ov[key] as TextNode[K]
    const clone = this.transientNodes.get(nodeId)
    if (clone && clone.node.kind === 'text') {
      return (clone.node as TextNode)[key]
    }
    const node = findTextNode(useStore.getState().doc, nodeId)
    return node ? (node[key] as TextNode[K]) : undefined
  }

  writeTextProps(nodeId: string, patch: Partial<TextNode>): void {
    const cur = this.textOverrides.get(nodeId) ?? {}
    this.textOverrides.set(nodeId, { ...cur, ...patch })
    this.notify()
  }

  // ─── Script-spawned clones (transient duplicate()) ───────────

  /** Accessor used by the Stage to merge clones into the resolved
      layer nodes before drawing. Returns a shallow snapshot — safe
      to pass downstream without worrying about concurrent mutation. */
  listTransientNodes(): Array<{ layerId: string; node: DisplayNode }> {
    return Array.from(this.transientNodes.values())
  }

  /**
   * Clone a node at runtime. Returns the new node id, or null if the
   * source couldn't be located. The clone lives on the same layer as
   * the source, inherits its properties (transform, text, etc.), and
   * gets a fresh id so it can be addressed by the proxy cache.
   *
   * `patch` is a shallow property override applied to the clone after
   * copy — handy for seeding an offset before returning:
   *   const c = self.exposed.label.duplicate({ x: 100 })
   */
  duplicateNode(sourceId: string, patch?: Partial<DisplayNode & { transform: Partial<Transform> }>): string | null {
    const doc = useStore.getState().doc
    const symbolId = useStore.getState().selectedSymbolId
    const sym = doc.symbols[symbolId]
    if (!sym) return null
    // First look for the source in transientNodes (so clones of clones
    // work), then fall back to the doc's keyframes.
    let sourceLayerId: string | null = null
    let sourceNode: DisplayNode | null = null
    const existingClone = this.transientNodes.get(sourceId)
    if (existingClone) {
      sourceLayerId = existingClone.layerId
      sourceNode = existingClone.node
    } else {
      outer: for (const layer of sym.layers) {
        for (const span of layer.spans) {
          if (span.type !== 'keyframe') continue
          for (const n of span.nodes) {
            if (n.id === sourceId) {
              sourceLayerId = layer.id
              sourceNode = n
              break outer
            }
          }
        }
      }
    }
    if (!sourceLayerId || !sourceNode) return null

    // Fresh id; clone is a shallow copy + new transform object so the
    // source's transform isn't aliased by proxy writes.
    const newId = cryptoRandom()
    // Auto-route transform-ish keys at the top level of the patch into
    // the transform object — so `duplicate({ x: 100 })` actually moves
    // the clone, even though `x` isn't a top-level node field.
    const TRANSFORM_KEYS: Array<keyof Transform> = [
      'x', 'y', 'scaleX', 'scaleY', 'rotation', 'skewX', 'skewY', 'alpha', 'visible',
    ]
    const patchTransform: Partial<Transform> = {}
    const patchRest: Record<string, unknown> = {}
    if (patch) {
      for (const [k, v] of Object.entries(patch)) {
        if (k === 'id' || k === 'kind') continue
        if (k === 'transform' && v && typeof v === 'object') {
          Object.assign(patchTransform, v as Partial<Transform>)
          continue
        }
        if ((TRANSFORM_KEYS as string[]).includes(k)) {
          ;(patchTransform as unknown as Record<string, unknown>)[k] = v
          continue
        }
        patchRest[k] = v
      }
    }
    const clone: DisplayNode = {
      ...sourceNode,
      id: newId,
      transform: { ...sourceNode.transform, ...patchTransform },
      // instanceName would collide via self.exposed — drop it on clones.
      instanceName: undefined,
      ...patchRest,
    } as DisplayNode
    this.transientNodes.set(newId, { layerId: sourceLayerId, node: clone })
    this.notify()
    return newId
  }

  /**
   * Register a fully-formed DisplayNode as a transient on `layerId`
   * (or an auto-picked normal layer of `symbolId` if omitted). Used
   * by the create* primitives — they build the node data and defer
   * to this for the registration + notify.
   *
   * Auto-layer: picks the FIRST non-actions layer of the given
   * symbol, falling back to the first layer if all are actions.
   * Scripts typically live on an Actions layer, and we don't want
   * created primitives to land there (they'd render under clones
   * and scripts don't accept visible children in the Stage view).
   */
  private createTransientNode(node: DisplayNode, symbolId: string, layerId?: string): string | null {
    const doc = useStore.getState().doc
    const sym = doc.symbols[symbolId]
    if (!sym) return null
    let targetLayerId = layerId
    if (!targetLayerId) {
      const nonActions = sym.layers.find(l => l.kind !== 'actions')
      targetLayerId = (nonActions ?? sym.layers[0])?.id
    }
    if (!targetLayerId) return null
    this.transientNodes.set(node.id, { layerId: targetLayerId, node })
    this.notify()
    return node.id
  }

  /**
   * Build a rectangle ShapeNode from options and register it as a
   * transient on `_this`'s symbol. Cleared on reset / stop. Returns
   * the new node id, or null if the owning symbol can't be resolved.
   *
   * Width / height are in local (pre-scale) units. `x / y` locate the
   * rect's top-left corner in the symbol's stage coords. Corner
   * radius is clamped to min(w, h) / 2. Colours accept any CSS-hex
   * string (3, 6, or 8 digits) or null / undefined for "no paint".
   */
  createRect(
    symbolId: string,
    opts: {
      x?: number; y?: number;
      width: number; height: number;
      fill?: string | null;
      stroke?: string | null;
      strokeWidth?: number;
      cornerRadius?: number;
    },
  ): string | null {
    const id = cryptoRandom()
    const w = Math.max(0, Number(opts.width)  || 0)
    const h = Math.max(0, Number(opts.height) || 0)
    const r = Math.max(0, Math.min(Math.min(w, h) / 2, Number(opts.cornerRadius) || 0))
    const node: ShapeNode = {
      kind: 'shape',
      id,
      transform: { ...IDENTITY_TRANSFORM, x: Number(opts.x) || 0, y: Number(opts.y) || 0 },
      d: rectPath(0, 0, w, h, r),
      fill:   opts.fill   === null ? null : (opts.fill   ?? '#2E9BFA'),
      stroke: opts.stroke === null ? null : (opts.stroke ?? null),
      strokeWidth: Number(opts.strokeWidth) || 0,
      bounds: { x: 0, y: 0, width: w, height: h },
      shapeKind: 'rect',
      cornerRadius: r,
    }
    return this.createTransientNode(node, symbolId)
  }

  createEllipse(
    symbolId: string,
    opts: {
      x?: number; y?: number;
      width: number; height: number;
      fill?: string | null;
      stroke?: string | null;
      strokeWidth?: number;
    },
  ): string | null {
    const id = cryptoRandom()
    const w = Math.max(0, Number(opts.width)  || 0)
    const h = Math.max(0, Number(opts.height) || 0)
    const node: ShapeNode = {
      kind: 'shape',
      id,
      transform: { ...IDENTITY_TRANSFORM, x: Number(opts.x) || 0, y: Number(opts.y) || 0 },
      d: ellipsePath(w / 2, h / 2, w / 2, h / 2),
      fill:   opts.fill   === null ? null : (opts.fill   ?? '#2E9BFA'),
      stroke: opts.stroke === null ? null : (opts.stroke ?? null),
      strokeWidth: Number(opts.strokeWidth) || 0,
      bounds: { x: 0, y: 0, width: w, height: h },
      shapeKind: 'ellipse',
    }
    return this.createTransientNode(node, symbolId)
  }

  /** Straight-line primitive — stroked, no fill. Endpoints in symbol
      stage coords. Bounds are computed from min/max of the endpoints. */
  createLine(
    symbolId: string,
    opts: {
      x1: number; y1: number; x2: number; y2: number;
      stroke?: string;
      strokeWidth?: number;
    },
  ): string | null {
    const id = cryptoRandom()
    const x1 = Number(opts.x1) || 0, y1 = Number(opts.y1) || 0
    const x2 = Number(opts.x2) || 0, y2 = Number(opts.y2) || 0
    const minX = Math.min(x1, x2), minY = Math.min(y1, y2)
    const w = Math.abs(x2 - x1),   h = Math.abs(y2 - y1)
    const node: ShapeNode = {
      kind: 'shape',
      id,
      transform: { ...IDENTITY_TRANSFORM, x: minX, y: minY },
      d: linePath(x1 - minX, y1 - minY, x2 - minX, y2 - minY),
      fill: null,
      stroke: opts.stroke ?? '#0e0e0e',
      strokeWidth: Math.max(1, Number(opts.strokeWidth) || 1),
      bounds: { x: 0, y: 0, width: w, height: h },
      shapeKind: 'polyline',
    }
    return this.createTransientNode(node, symbolId)
  }

  /** Arbitrary SVG-path shape. Use for pen/pencil-style geometry
      constructed programmatically. Bounds are derived from the
      path's extent; pass explicit bounds to override. */
  createPath(
    symbolId: string,
    opts: {
      x?: number; y?: number;
      d: string;
      fill?: string | null;
      stroke?: string | null;
      strokeWidth?: number;
      bounds?: { x: number; y: number; width: number; height: number };
    },
  ): string | null {
    const id = cryptoRandom()
    const d = String(opts.d)
    const bounds = opts.bounds ?? svgPathBounds(d)
    const node: ShapeNode = {
      kind: 'shape',
      id,
      transform: { ...IDENTITY_TRANSFORM, x: Number(opts.x) || 0, y: Number(opts.y) || 0 },
      d,
      fill:   opts.fill   === null ? null : (opts.fill   ?? '#2E9BFA'),
      stroke: opts.stroke === null ? null : (opts.stroke ?? null),
      strokeWidth: Number(opts.strokeWidth) || 0,
      bounds,
      shapeKind: 'polyline',
    }
    return this.createTransientNode(node, symbolId)
  }

  /** Text primitive. `x / y` locate the top-left of the text box. */
  createText(
    symbolId: string,
    opts: {
      x?: number; y?: number;
      text: string;
      fontSize?: number;
      fontFamily?: string;
      fontWeight?: number;
      fill?: string;
    },
  ): string | null {
    const id = cryptoRandom()
    // Seed with minimal props + synthetic bounds; measureTextNode
    // will overwrite bounds once the font is actually available.
    const pre: TextNode = {
      kind: 'text',
      id,
      transform: { ...IDENTITY_TRANSFORM, x: Number(opts.x) || 0, y: Number(opts.y) || 0 },
      text: String(opts.text ?? ''),
      fontSize:   Number(opts.fontSize)   || 24,
      fontFamily: String(opts.fontFamily || 'Inter'),
      fontWeight: Number(opts.fontWeight) || 400,
      fill:       String(opts.fill || '#0e0e0e'),
      bounds: { x: 0, y: 0, width: 100, height: 24 },
    }
    try { pre.bounds = measureTextNode(pre) } catch { /* keep seed bounds */ }
    return this.createTransientNode(pre, symbolId)
  }

  /**
   * Remove a transient clone. Doc-backed nodes (authored in the Stage,
   * saved in the .nj) are refused — removing them at runtime would
   * silently diverge the playing movie from the saved document.
   * Returns true if the clone was removed, false otherwise.
   */
  removeTransientNode(nodeId: string): boolean {
    if (!this.transientNodes.has(nodeId)) {
      console.warn(`[Flash2026] remove(): ${nodeId} is not a transient clone — authored nodes can't be removed at runtime. Use visible = false to hide.`)
      return false
    }
    this.transientNodes.delete(nodeId)
    // Drop any overrides / listeners that were attached by scripts to
    // this clone so we don't leak entries that'll never resolve again.
    this.overrides.delete(nodeId)
    this.textOverrides.delete(nodeId)
    this.nodeListeners.delete(nodeId)
    this.displayProxies.delete(nodeId)
    this.notify()
    return true
  }

  // ─── Listeners ────────────────────────────────────────────────

  addMovieClipListener(symbolId: string, event: string, fn: Listener): void {
    if (typeof fn !== 'function') return
    let map = this.movieListeners.get(symbolId)
    if (!map) { map = new Map(); this.movieListeners.set(symbolId, map) }
    let set = map.get(event)
    if (!set) { set = new Set(); map.set(event, set) }
    set.add(fn)
    if (this.executingSpanId) {
      const list = this.spanListeners.get(this.executingSpanId) ?? []
      list.push({ symbolId, event, fn, movie: true })
      this.spanListeners.set(this.executingSpanId, list)
    }
  }
  removeMovieClipListener(symbolId: string, event: string, fn: Listener): void {
    this.movieListeners.get(symbolId)?.get(event)?.delete(fn)
  }

  addNodeListener(nodeId: string, event: string, fn: Listener): void {
    if (typeof fn !== 'function') return
    let map = this.nodeListeners.get(nodeId)
    if (!map) { map = new Map(); this.nodeListeners.set(nodeId, map) }
    let set = map.get(event)
    if (!set) { set = new Set(); map.set(event, set) }
    set.add(fn)
    if (this.executingSpanId) {
      const list = this.spanListeners.get(this.executingSpanId) ?? []
      list.push({ nodeId, event, fn })
      this.spanListeners.set(this.executingSpanId, list)
    }
  }
  removeNodeListener(nodeId: string, event: string, fn: Listener): void {
    this.nodeListeners.get(nodeId)?.get(event)?.delete(fn)
  }

  /** Called by pixiStage when a pointer event fires on a node. */
  dispatchNodeEvent(nodeId: string, event: string, data?: unknown): void {
    const set = this.nodeListeners.get(nodeId)?.get(event)
    if (!set) return
    // Snapshot to avoid re-entrancy issues if a listener adds/removes listeners.
    const snapshot = Array.from(set)
    for (const fn of snapshot) {
      if (typeof fn !== 'function') continue   // defensive
      try { fn(data) } catch (e) { console.warn(`[Flash2026] ${event} handler error`, e) }
    }
  }

  // ─── Proxy accessors ──────────────────────────────────────────

  getMovieClip(symbolId: string): MovieClipProxy {
    let p = this.movieProxies.get(symbolId)
    if (!p) { p = new MovieClipProxy(symbolId, this); this.movieProxies.set(symbolId, p) }
    return p
  }

  /**
   * A proxy bound to the document's root symbol with `instanceId = null`
   * — so `stop() / play() / gotoAndPlay()` on it drive the document's
   * main playhead regardless of whether the calling script is on the
   * root timeline or inside a nested clip. Exposed to user scripts as
   * both `self.root` and the top-level `root` name.
   */
  getRootMovieClip(): MovieClipProxy {
    const rootSymbolId = useStore.getState().doc.rootSymbolId
    return this.getMovieClip(rootSymbolId)
  }

  /** Proxy bound to a specific instance — its stop/play/goto control
      that instance's local playhead; `exposed[name]` resolves into the
      nested symbol's current-frame nodes. */
  private instanceProxies = new Map<string, MovieClipProxy>()
  getInstanceMovieClip(instanceId: string, symbolId: string): MovieClipProxy {
    let p = this.instanceProxies.get(instanceId)
    if (!p) { p = new MovieClipProxy(symbolId, this, instanceId); this.instanceProxies.set(instanceId, p) }
    return p
  }

  getDisplayObject(nodeId: string): DisplayObjectProxy {
    let p = this.displayProxies.get(nodeId)
    if (!p) { p = new DisplayObjectProxy(nodeId, this); this.displayProxies.set(nodeId, p) }
    return p
  }

  /** Resolve `self.exposed.<instanceName>` on the given symbol. */
  getExposedChild(symbolId: string, instanceName: string): DisplayObjectProxy | undefined {
    const doc = useStore.getState().doc
    const sym = doc.symbols[symbolId]
    if (!sym) return undefined
    for (const layer of sym.layers) {
      for (const span of layer.spans) {
        if (span.type !== 'keyframe') continue
        for (const n of (span as KeyframeSpan).nodes) {
          if (n.kind !== 'instance' && n.instanceName === instanceName) {
            return this.getDisplayObject(n.id)
          }
        }
      }
    }
    return undefined
  }

  private getGlobals(symbolId: string): Record<string, unknown> {
    let g = this.globalsByMovie.get(symbolId)
    if (!g) { g = {}; this.globalsByMovie.set(symbolId, g) }
    return g
  }

  // ─── Playback helpers (delegate to store) ─────────────────────

  currentFrame(): number {
    return Math.floor(useStore.getState().playhead)
  }
  currentLabel(): string | null {
    const s = useStore.getState()
    const sym = s.doc.symbols[s.selectedSymbolId]
    if (!sym) return null
    const f = Math.floor(s.playhead)
    for (const layer of sym.layers) {
      for (const span of layer.spans) {
        if (span.type === 'keyframe' && (span as KeyframeSpan).label && span.start === f) {
          return (span as KeyframeSpan).label ?? null
        }
      }
    }
    return null
  }
  resolveFrame(frame: number | string): number {
    if (typeof frame === 'number') return Math.max(1, Math.floor(frame))
    // Label lookup: first matching keyframe label across all layers
    const s = useStore.getState()
    const sym = s.doc.symbols[s.selectedSymbolId]
    if (!sym) return 1
    for (const layer of sym.layers) {
      for (const span of layer.spans) {
        if (span.type === 'keyframe' && (span as KeyframeSpan).label === frame) {
          return span.start
        }
      }
    }
    return 1
  }
  gotoFrame(f: number): void {
    useStore.getState().setPlayhead(f)
  }
  stopPlayback(): void {
    useStore.getState().setPlaying(false)
  }
  startPlayback(): void {
    useStore.getState().setPlaying(true)
  }

  // ─── Internal ─────────────────────────────────────────────────

  private notify() {
    this.onChange?.()
  }
}

// ─── Helpers ────────────────────────────────────────────────────

/** Short random id for transient clones. Prefixed so it's obvious in
    logs these aren't doc-backed nodes. */
function cryptoRandom(): string {
  // 9 chars — collision-tolerant for a session. Browsers always have
  // crypto.getRandomValues; the fallback handles jsdom test envs.
  const rnd = (typeof crypto !== 'undefined' && crypto.getRandomValues)
    ? crypto.getRandomValues(new Uint8Array(6))
    : Array.from({ length: 6 }, () => Math.floor(Math.random() * 256))
  let s = 'c'
  for (const b of rnd) s += (b % 36).toString(36)
  return s
}

/** Walk the doc to find a node's transform. Uses resolved state for tween-aware position. */
function findNodeTransform(doc: Document, nodeId: string): Transform | null {
  const symbolId = useStore.getState().selectedSymbolId
  const sym = doc.symbols[symbolId]
  if (!sym) return null
  const f = useStore.getState().playhead
  for (const layer of sym.layers) {
    const resolved = resolveLayer(layer, f)
    const n = resolved.find(r => r.id === nodeId)
    if (n) return n.transform
  }
  // Fallback: scan keyframes
  for (const layer of sym.layers) {
    for (const span of layer.spans) {
      if (span.type !== 'keyframe') continue
      for (const n of (span as KeyframeSpan).nodes) {
        if (n.id === nodeId) return n.transform
      }
    }
  }
  return null
}

/** Walk the doc to find a text node by id (for proxy reads). */
function findTextNode(doc: Document, nodeId: string): TextNode | null {
  for (const sym of Object.values(doc.symbols)) {
    for (const layer of sym.layers) {
      for (const span of layer.spans) {
        if (span.type !== 'keyframe') continue
        for (const n of (span as KeyframeSpan).nodes) {
          if (n.id === nodeId && n.kind === 'text') return n as TextNode
        }
      }
    }
  }
  return null
}
