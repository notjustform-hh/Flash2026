/**
 * Playhead ticker.
 *
 * Not a React hook — a plain object you start/stop from the component
 * that hosts the render loop. Advances a floating-point frame counter
 * at the symbol's fps. Snaps to integer frames only on demand (for
 * display). The tick callback receives the new playhead as a float.
 */

export interface PlayheadOptions {
  fps: number
  totalFrames: number
  loop: boolean
  getPlayhead: () => number
  setPlayhead: (frame: number) => void
  onTick?: (frame: number, prevFrame: number) => void
  /**
   * Optional guard polled inside the rAF loop. Lets a script that calls
   * `self.stop()` from `enterFrame` or a pointer handler abort the next
   * tick immediately instead of waiting for React to re-render and run
   * the stop effect — that lag was enough to advance playhead ~0.4
   * frames past the intended stop.
   */
  isPlaying?: () => boolean
}

export class Playhead {
  private rafId: number | null = null
  private lastMs = 0

  constructor(private opts: PlayheadOptions) {}

  start() {
    if (this.rafId !== null) return
    this.lastMs = performance.now()
    const loop = (ms: number) => {
      // If a script / listener flipped isPlaying off since the last
      // frame, bail before advancing. The React effect will also call
      // stop() shortly; this just makes the stop crisp.
      if (this.opts.isPlaying && !this.opts.isPlaying()) {
        this.rafId = null
        return
      }
      const dt = (ms - this.lastMs) / 1000
      this.lastMs = ms
      const prev = this.opts.getPlayhead()
      let next = prev + dt * this.opts.fps
      if (next >= this.opts.totalFrames + 1) {
        if (this.opts.loop) {
          next = 1 + ((next - 1) % this.opts.totalFrames)
        } else {
          next = this.opts.totalFrames
          this.opts.setPlayhead(next)
          this.opts.onTick?.(next, prev)
          this.stop()
          return
        }
      }
      this.opts.setPlayhead(next)
      this.opts.onTick?.(next, prev)
      this.rafId = requestAnimationFrame(loop)
    }
    this.rafId = requestAnimationFrame(loop)
  }

  stop() {
    if (this.rafId !== null) {
      cancelAnimationFrame(this.rafId)
      this.rafId = null
    }
  }

  isRunning() {
    return this.rafId !== null
  }
}
