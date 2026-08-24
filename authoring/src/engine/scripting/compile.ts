/**
 * Compile a frame-script's source string into a callable function.
 *
 * Parameters injected into the user's script scope:
 *   _this, _root                   — Flash-style names: the current
 *                                    MovieClip and the main timeline.
 *   self, root                     — aliases of the above (kept for
 *                                    backwards-compat with fixtures /
 *                                    docs from earlier builds).
 *   globals, audio, video          — ambient objects
 *   stop, play, gotoAndPlay,       — convenience aliases for
 *   gotoAndStop                       _this.stop(), _this.play(), …
 *                                    so Flash-style `stop()` works.
 *
 * Errors during compilation return a function that logs and no-ops, so
 * a single bad script doesn't stop playback for the whole movie.
 */

export type LoadFontDescriptors = {
  weight?: string
  style?: string
  stretch?: string
  display?: string
}

export type CompiledScript = (
  _this:       unknown,
  _root:       unknown,
  self:        unknown,   // alias of _this
  root:        unknown,   // alias of _root
  globals:     Record<string, unknown>,
  audio:       unknown,
  video:       unknown,
  stop:        () => void,
  play:        () => void,
  gotoAndPlay: (frame: number | string) => void,
  gotoAndStop: (frame: number | string) => void,
  setInterval:   (fn: () => void, ms: number) => number,
  clearInterval: (id: number) => void,
  setTimeout:    (fn: () => void, ms: number) => number,
  clearTimeout:  (id: number) => void,
  loadFont:      (family: string, url: string, descriptors?: LoadFontDescriptors) => Promise<FontFace>,
) => void

export function compileScript(source: string, spanId: string): CompiledScript {
  try {
    // eslint-disable-next-line @typescript-eslint/no-implied-eval, no-new-func
    const fn = new Function(
      '_this', '_root', 'self', 'root', 'globals', 'audio', 'video',
      'stop', 'play', 'gotoAndPlay', 'gotoAndStop',
      'setInterval', 'clearInterval', 'setTimeout', 'clearTimeout',
      'loadFont',
      source,
    )
    return fn as CompiledScript
  } catch (err) {
    console.warn(`[Flash2026] frame script compile error (${spanId})`, err)
    return () => { /* no-op */ }
  }
}

/** Run a compiled script, catching runtime errors so the play loop survives. */
export function runScript(
  fn: CompiledScript,
  ctx: {
    /** Flash-style "this" binding — the MovieClip whose frame this
       script runs in. Root-timeline scripts get the root proxy,
       nested-clip scripts get the instance-bound proxy. */
    _this: { stop: () => void; play: () => void; gotoAndPlay: (f: number | string) => void; gotoAndStop: (f: number | string) => void }
    /** Flash-style _root — always the document's main timeline. */
    _root: unknown
    globals: Record<string, unknown>
    audio: unknown
    video: unknown
    /** Runtime-tracked timer wrappers. Using window.setInterval directly
       inside a script leaks across play/stop — the tracked versions get
       cleared on stop + reset so playback halts actually halt. */
    setInterval:   (fn: () => void, ms: number) => number
    clearInterval: (id: number) => void
    setTimeout:    (fn: () => void, ms: number) => number
    clearTimeout:  (id: number) => void
    loadFont:      (family: string, url: string, descriptors?: LoadFontDescriptors) => Promise<FontFace>
  },
  spanId: string,
) {
  try {
    // Inject the Flash-style names as primary and the older `self` /
    // `root` as identical aliases so pre-rename scripts still run.
    fn(
      ctx._this, ctx._root, ctx._this, ctx._root,
      ctx.globals, ctx.audio, ctx.video,
      () => ctx._this.stop(),
      () => ctx._this.play(),
      (f) => ctx._this.gotoAndPlay(f),
      (f) => ctx._this.gotoAndStop(f),
      ctx.setInterval, ctx.clearInterval,
      ctx.setTimeout,  ctx.clearTimeout,
      ctx.loadFont,
    )
  } catch (err) {
    console.warn(`[Flash2026] frame script runtime error (${spanId})`, err)
  }
}
