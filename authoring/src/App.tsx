import { useMemo, useEffect } from 'react'
import { TopBar } from './components/TopBar'
import { ToolsRail } from './components/ToolsRail'
import { Stage } from './components/Stage'
import { Library } from './components/Library'
import { Inspector } from './components/Inspector'
import { Timeline } from './components/Timeline'
import { ScriptPanel } from './components/ScriptPanel'
import { Console } from './components/Console'
import { RecordingIndicator } from './components/ExportDialog'
import { ErrorBoundary } from './components/ErrorBoundary'
import { useStore } from './engine/document/store'
import { ScriptRuntime } from './engine/scripting/runtime'
import { usePlayheadLoop } from './hooks/usePlayheadLoop'
import { useKeyboardShortcuts } from './hooks/useKeyboardShortcuts'
import { useElectronMenu } from './hooks/useElectronMenu'
import { useConsoleCapture } from './hooks/useConsoleCapture'

export function App() {
  // One runtime for the app lifetime. Stage registers as its event
  // dispatcher + redraw subscriber; the playhead loop feeds it onTick
  // AND invokes onPlayStart at the right moment. Keeping both in
  // usePlayheadLoop means a frame-1 `self.stop()` can abort the rAF
  // before it ever spins up — otherwise the playhead would twitch
  // forward a fraction of a frame on each click.
  const runtime = useMemo(() => new ScriptRuntime(), [])
  useEffect(() => () => runtime.dispose(), [runtime])

  // Theme — stamped on <html> so CSS variables pick the right set.
  // The store reads localStorage / system preference on first load;
  // this effect just keeps the DOM in sync with whatever it resolved.
  const theme = useStore(s => s.theme)
  useEffect(() => {
    document.documentElement.setAttribute('data-theme', theme)
  }, [theme])

  usePlayheadLoop(runtime)
  useKeyboardShortcuts()
  useElectronMenu()
  useConsoleCapture()

  const scriptOpen = useStore(s => s.selectedScriptSpanId)
  const consoleOpen = useStore(s => s.consoleOpen)

  return (
    <ErrorBoundary>
      {/* 2026-04-20 overhaul — one unified workspace surface. The root
         div paints --bg end-to-end; TopBar, ToolsRail, the Library /
         Inspector aside (or ScriptPanel), and the timeline's action
         bar all float over that surface rather than living inside
         full-width chrome strips. The timeline itself shares --bg
         and only the layer rows get a subtle strip. */}
      <div
        className="flex flex-col h-screen w-screen overflow-hidden"
        style={{ background: 'var(--bg)' }}
      >
        <TopBar runtime={runtime} />

        <div className="flex flex-1 overflow-hidden" style={{ paddingTop: 2 }}>
          <ToolsRail />
          <Stage runtime={runtime} />
          {/* Right column — a vertical flex that contains the
             primary panel (ScriptPanel when editing code, otherwise
             Library + Inspector aside) AND the optional Console
             stacked below it. Opening the console shrinks the
             primary panel to make room, so the code editor and the
             output live in the same column. */}
          <div
            className="flex flex-col"
            style={{
              width: scriptOpen ? 480 : 280,
              flexShrink: 0,
              margin: '8px 10px 8px 0',
              gap: 10,
            }}
          >
            <div
              className="flex flex-col"
              style={{
                flex: 1,
                minHeight: 0,
                background: 'var(--bg-float)',
                borderRadius: 12,
                overflow: 'hidden',
                boxShadow: 'var(--shadow-float)',
              }}
            >
              {scriptOpen ? (
                <ScriptPanel />
              ) : (
                <>
                  <Library />
                  <Inspector />
                </>
              )}
            </div>
            {consoleOpen && (
              <div
                style={{
                  height: 240,
                  flexShrink: 0,
                  background: 'var(--bg-float)',
                  borderRadius: 12,
                  overflow: 'hidden',
                  boxShadow: 'var(--shadow-float)',
                }}
              >
                <Console />
              </div>
            )}
          </div>
        </div>

        {/* Timeline — full width of the window now that the Console
           lives in the right column. */}
        <Timeline />
      </div>
      {/* Floating red-dot toast while an MP4 export is recording.
         Mounted outside the main layout so it overlays cleanly and
         is never clipped. */}
      <RecordingIndicator />
    </ErrorBoundary>
  )
}
