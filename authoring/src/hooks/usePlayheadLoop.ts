import { useEffect, useRef } from 'react'
import { useStore } from '../engine/document/store'
import { Playhead } from '../engine/timeline/playhead'
import type { ScriptRuntime } from '../engine/scripting/runtime'

/**
 * Hook that runs the playhead ticker while `isPlaying` is true.
 * Reads symbol fps + totalFrames from the store on the fly, so
 * changes to either are picked up without restart.
 *
 * Optional `runtime` fires script frame-crossings via onTick.
 */
export function usePlayheadLoop(runtime?: ScriptRuntime | null) {
  const playheadRef = useRef<Playhead | null>(null)
  const isPlaying = useStore(s => s.isPlaying)

  useEffect(() => {
    const pl = new Playhead({
      get fps() {
        const s = useStore.getState()
        return s.doc.symbols[s.selectedSymbolId]?.fps ?? s.doc.stage.fps
      },
      get totalFrames() {
        const s = useStore.getState()
        return s.doc.symbols[s.selectedSymbolId]?.totalFrames ?? 1
      },
      get loop() { return true },
      getPlayhead: () => useStore.getState().playhead,
      setPlayhead: (f) => useStore.getState().setPlayhead(f),
      isPlaying:   () => useStore.getState().isPlaying,
      onTick: (nextFrame, prevFrame) => {
        runtime?.onTick(prevFrame, nextFrame)
      },
    })
    playheadRef.current = pl
    return () => {
      pl.stop()
      playheadRef.current = null
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [runtime])

  useEffect(() => {
    if (!playheadRef.current) return
    if (isPlaying) {
      // Fire any script at the current integer frame BEFORE spinning up
      // the rAF loop. If that script calls `self.stop()` synchronously,
      // the store's isPlaying is already false when we check below, and
      // we skip start() entirely — no ghost advance, no click-twice-to-
      // actually-play flicker.
      runtime?.onPlayStart()
      if (!useStore.getState().isPlaying) return
      playheadRef.current.start()
    } else {
      playheadRef.current.stop()
      // Cancel any setInterval / setTimeout the scripts set up during
      // playback. Listeners survive (click-to-resume patterns) — only
      // timer-based background work is killed.
      runtime?.onStop()
    }
  }, [isPlaying, runtime])
}
