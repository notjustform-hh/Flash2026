import type { Transform } from '../document/types'
import type { ScriptRuntime } from './runtime'

/**
 * DisplayObjectProxy — the object a user gets when accessing
 * `self.exposed.<instanceName>` in a frame script.
 *
 * Property reads merge the node's resolved transform with any
 * runtime overrides. Property writes go into the runtime's override
 * layer, which is applied during playback and cleared on stop.
 *
 * `on(event, fn)` registers a listener through the runtime.
 */
export class DisplayObjectProxy {
  constructor(
    public readonly nodeId: string,
    private runtime: ScriptRuntime,
  ) {}

  private readTransform(): Transform {
    return this.runtime.readTransform(this.nodeId)
  }
  private patch(patch: Partial<Transform>) {
    this.runtime.writeTransform(this.nodeId, patch)
  }

  get x()        { return this.readTransform().x }
  set x(v: number) { this.patch({ x: v }) }
  get y()        { return this.readTransform().y }
  set y(v: number) { this.patch({ y: v }) }
  get scaleX()   { return this.readTransform().scaleX }
  set scaleX(v: number) { this.patch({ scaleX: v }) }
  get scaleY()   { return this.readTransform().scaleY }
  set scaleY(v: number) { this.patch({ scaleY: v }) }
  get rotation() { return this.readTransform().rotation }
  set rotation(v: number) { this.patch({ rotation: v }) }
  get alpha()    { return this.readTransform().alpha }
  set alpha(v: number) { this.patch({ alpha: v }) }
  get visible()  { return this.readTransform().visible }
  set visible(v: boolean) { this.patch({ visible: v }) }

  // ─── Text-node props (no-op for shapes) ──────────────────────
  // Writing these on a non-text node is harmless — the override only
  // applies in pixiStage if the underlying node is a text node.

  get text(): string {
    return (this.runtime.readTextProp(this.nodeId, 'text') as string | undefined) ?? ''
  }
  set text(v: string) {
    this.runtime.writeTextProps(this.nodeId, { text: String(v) })
  }

  get fontSize(): number {
    return (this.runtime.readTextProp(this.nodeId, 'fontSize') as number | undefined) ?? 0
  }
  set fontSize(v: number) {
    this.runtime.writeTextProps(this.nodeId, { fontSize: Number(v) })
  }

  get fontFamily(): string {
    return (this.runtime.readTextProp(this.nodeId, 'fontFamily') as string | undefined) ?? ''
  }
  set fontFamily(v: string) {
    this.runtime.writeTextProps(this.nodeId, { fontFamily: String(v) })
  }

  get fontWeight(): number {
    return (this.runtime.readTextProp(this.nodeId, 'fontWeight') as number | undefined) ?? 400
  }
  set fontWeight(v: number) {
    this.runtime.writeTextProps(this.nodeId, { fontWeight: Number(v) })
  }

  get fill(): string {
    return (this.runtime.readTextProp(this.nodeId, 'fill') as string | undefined) ?? ''
  }
  set fill(v: string) {
    this.runtime.writeTextProps(this.nodeId, { fill: String(v) })
  }

  on(event: string, fn: (evt?: unknown) => void): void {
    this.runtime.addNodeListener(this.nodeId, event, fn)
  }

  off(event: string, fn: (evt?: unknown) => void): void {
    this.runtime.removeNodeListener(this.nodeId, event, fn)
  }

  /**
   * Clone this node at runtime. Returns a proxy to the new clone, or
   * `undefined` if the source couldn't be located. The clone lives
   * only during playback — ⏮ restart clears them all. Pass a shallow
   * patch to seed initial property overrides on the clone:
   *
   *   var row = self.exposed.label
   *   for (var i = 1; i < 10; i++) {
   *     var copy = row.duplicate({ x: i * 120, text: 'item ' + i })
   *   }
   */
  duplicate(patch?: Record<string, unknown>): DisplayObjectProxy | undefined {
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    const newId = (this.runtime as any).duplicateNode(this.nodeId, patch)
    if (!newId) return undefined
    return this.runtime.getDisplayObject(newId)
  }

  /**
   * Remove this clone from the stage. Only works on runtime-created
   * clones (from `duplicate()`). On authored nodes it's a no-op + a
   * console warning — hide those with `.visible = false` instead.
   * Returns true if something was actually removed.
   */
  remove(): boolean {
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    return (this.runtime as any).removeTransientNode(this.nodeId)
  }
}

/**
 * MovieClipProxy — passed to frame scripts as `self`.
 *
 * Provides timeline control (stop / play / gotoAndPlay / gotoAndStop),
 * introspection (currentFrame), persistent `scope`, and access to
 * children on stage by instance name via `self.exposed.<name>`.
 */
export class MovieClipProxy {
  public readonly scope: Record<string, unknown> = {}
  public readonly exposed: Record<string, DisplayObjectProxy>

  /**
   * A MovieClipProxy may be bound to a specific instance (via
   * `instanceId`) — in that case stop/play/goto control that
   * instance's LOCAL playhead rather than the root timeline. The
   * root symbol's proxy has `instanceId === null` and falls back to
   * the document's playhead + playing state.
   */
  constructor(
    public readonly symbolId: string,
    private runtime: ScriptRuntime,
    public readonly instanceId: string | null = null,
  ) {
    // Proxy for exposed children — resolves lazily so it always
    // reflects the current set of named nodes on stage.
    this.exposed = new Proxy({} as Record<string, DisplayObjectProxy>, {
      get: (_t, name) => {
        if (typeof name !== 'string') return undefined
        return runtime.getExposedChild(symbolId, name)
      },
      has: (_t, name) => {
        if (typeof name !== 'string') return false
        return runtime.getExposedChild(symbolId, name) !== undefined
      },
    })
  }

  get currentFrame(): number {
    if (this.instanceId) {
      const p = this.runtime.getInstancePlayhead(this.instanceId)
      return p !== undefined ? Math.floor(p) : 1
    }
    return this.runtime.currentFrame()
  }
  get currentLabel(): string | null {
    return this.runtime.currentLabel()
  }

  /**
   * Reach the root (main) timeline from anywhere — including nested
   * MovieClip scripts. `_this.root.gotoAndPlay('intro')` from inside
   * a button handler drives the main playhead. Top-level `_root` is
   * a direct shortcut; they refer to the same proxy.
   */
  get root(): MovieClipProxy {
    return this.runtime.getRootMovieClip()
  }

  // ─── Primitive creation at runtime ──────────────────────────
  // These mirror the toolbar drawing tools (rect, ellipse, line,
  // path, text). They spawn transient nodes — same lifecycle as
  // `duplicate()`: wiped on ⏮, stop(), or gotoAndStop(). Returns a
  // DisplayObjectProxy so you can chain wires + transform tweaks:
  //   var btn = _this.createRect({ x: 10, y: 10, width: 120, height: 32, fill: '#2E9BFA' });
  //   btn.on('click', function () { _root.gotoAndPlay('about'); });

  createRect(opts: {
    x?: number; y?: number;
    width: number; height: number;
    fill?: string | null;
    stroke?: string | null;
    strokeWidth?: number;
    cornerRadius?: number;
  }): DisplayObjectProxy | undefined {
    const id = this.runtime.createRect(this.symbolId, opts)
    return id ? this.runtime.getDisplayObject(id) : undefined
  }

  createEllipse(opts: {
    x?: number; y?: number;
    width: number; height: number;
    fill?: string | null;
    stroke?: string | null;
    strokeWidth?: number;
  }): DisplayObjectProxy | undefined {
    const id = this.runtime.createEllipse(this.symbolId, opts)
    return id ? this.runtime.getDisplayObject(id) : undefined
  }

  createLine(opts: {
    x1: number; y1: number; x2: number; y2: number;
    stroke?: string;
    strokeWidth?: number;
  }): DisplayObjectProxy | undefined {
    const id = this.runtime.createLine(this.symbolId, opts)
    return id ? this.runtime.getDisplayObject(id) : undefined
  }

  createPath(opts: {
    x?: number; y?: number;
    d: string;
    fill?: string | null;
    stroke?: string | null;
    strokeWidth?: number;
    bounds?: { x: number; y: number; width: number; height: number };
  }): DisplayObjectProxy | undefined {
    const id = this.runtime.createPath(this.symbolId, opts)
    return id ? this.runtime.getDisplayObject(id) : undefined
  }

  createText(opts: {
    x?: number; y?: number;
    text: string;
    fontSize?: number;
    fontFamily?: string;
    fontWeight?: number;
    fill?: string;
  }): DisplayObjectProxy | undefined {
    const id = this.runtime.createText(this.symbolId, opts)
    return id ? this.runtime.getDisplayObject(id) : undefined
  }

  // ─── cacheAsBitmap ──────────────────────────────────────────
  //
  // Freeze this MovieClip's content into a RenderTexture. Pixi
  // renders the subtree once, at `resolution`x (default 2), then
  // reuses the texture every frame until caching is disabled. Cuts
  // the cost of large clone counts / static scenes dramatically:
  // 1600 grid-duplicated rects stop being 1600 Graphics each frame
  // and become one Sprite blit.
  //
  //   // After spawning 1600 clones on frame 1:
  //   _this.cacheAsBitmap(true);
  //
  //   // Higher-dpi sampling for retina crispness:
  //   _this.cacheAsBitmap(true, { resolution: 3 });
  //
  //   // If you mutate cached content, force a refresh:
  //   _this.redraw();
  //
  //   // Back to live rendering:
  //   _this.cacheAsBitmap(false);
  cacheAsBitmap(on: boolean, opts?: { resolution?: number; antialias?: boolean }): void {
    this.runtime.setCacheAsBitmap(this.instanceId, on, opts)
  }

  /** Force a re-render of the cached texture on the next draw. Call
      after mutating the cached subtree (e.g. changing a clone's
      position). No-op if cacheAsBitmap isn't enabled on this clip. */
  redraw(): void {
    this.runtime.invalidateCacheAsBitmap(this.instanceId)
  }

  stop(): void {
    if (this.instanceId) this.runtime.setInstancePlaying(this.instanceId, false)
    else this.runtime.stopPlayback()
  }
  play(): void {
    if (this.instanceId) this.runtime.setInstancePlaying(this.instanceId, true)
    else this.runtime.startPlayback()
  }
  gotoAndPlay(frame: number | string): void {
    const f = this.runtime.resolveFrame(frame)
    if (this.instanceId) { this.runtime.setInstancePlayhead(this.instanceId, f, true); return }
    this.runtime.gotoFrame(f)
    this.runtime.startPlayback()
  }
  gotoAndStop(frame: number | string): void {
    const f = this.runtime.resolveFrame(frame)
    if (this.instanceId) { this.runtime.setInstancePlayhead(this.instanceId, f, false); return }
    this.runtime.gotoFrame(f)
    this.runtime.stopPlayback()
  }

  /** MovieClip-scoped events: 'enterFrame', 'added', 'removed'. */
  on(event: string, fn: (evt?: unknown) => void): void {
    this.runtime.addMovieClipListener(this.symbolId, event, fn)
  }
  off(event: string, fn: (evt?: unknown) => void): void {
    this.runtime.removeMovieClipListener(this.symbolId, event, fn)
  }
}
