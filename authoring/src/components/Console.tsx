import { useEffect, useRef } from 'react'
import { Trash2, X } from 'react-feather'
import { useStore } from '../engine/document/store'
import type { ConsoleLevel } from '../engine/document/store'

/**
 * Console panel — renders the in-app capture of window.console
 * output. Lives in the bottom row next to the Timeline when
 * `consoleOpen` is true; contents come from `useConsoleCapture`.
 *
 * Auto-scrolls to the newest entry UNLESS the user has scrolled up
 * (common pattern in Chrome DevTools): once the user pins their view
 * higher in the buffer, we stop yanking them back down. Scrolling
 * back within ~8px of the bottom re-arms the auto-follow behaviour.
 */
export function Console() {
  const consoleLog    = useStore(s => s.consoleLog)
  const clearConsole  = useStore(s => s.clearConsole)
  const setConsoleOpen = useStore(s => s.setConsoleOpen)

  const scroller = useRef<HTMLDivElement | null>(null)
  const followRef = useRef(true)

  useEffect(() => {
    const el = scroller.current
    if (!el) return
    if (followRef.current) {
      el.scrollTop = el.scrollHeight
    }
  }, [consoleLog])

  const onScroll = () => {
    const el = scroller.current
    if (!el) return
    const nearBottom = el.scrollHeight - (el.scrollTop + el.clientHeight) < 8
    followRef.current = nearBottom
  }

  return (
    <div
      className="flex flex-col"
      style={{
        height: '100%',
        background: 'var(--bg-float)',
      }}
    >
      {/* Header */}
      <div
        className="flex items-center gap-3 px-3"
        style={{ height: 28, background: 'var(--bg)', flexShrink: 0 }}
      >
        <div className="caps" style={{ fontSize: 10, letterSpacing: '0.2em', color: 'var(--text-lo)' }}>
          Console
        </div>
        {consoleLog.length > 0 && (
          <div className="mono" style={{ fontSize: 10, color: 'var(--text-mid)' }}>
            {consoleLog.length} line{consoleLog.length === 1 ? '' : 's'}
          </div>
        )}
        <div style={{ flex: 1 }} />
        <button
          className="pill icon-only"
          style={{ height: 20, width: 20 }}
          title="Clear console"
          onClick={clearConsole}
          disabled={consoleLog.length === 0}
        >
          <Trash2 size={10} />
        </button>
        <button
          className="pill icon-only"
          style={{ height: 20, width: 20 }}
          title="Close console"
          onClick={() => setConsoleOpen(false)}
        >
          <X size={10} />
        </button>
      </div>

      {/* Log rows */}
      <div
        ref={scroller}
        onScroll={onScroll}
        className="flex-1 overflow-y-auto"
        style={{
          fontFamily: "'JetBrains Mono', ui-monospace, monospace",
          fontSize: 11,
          lineHeight: 1.5,
          padding: '4px 0',
        }}
      >
        {consoleLog.length === 0 && (
          <div style={{ padding: '8px 12px', color: 'var(--text-lo)', fontSize: 11 }}>
            Script output will appear here. Try <code>console.log(&apos;hi&apos;)</code> from a frame script.
          </div>
        )}
        {consoleLog.map(entry => (
          <div
            key={entry.id}
            style={{
              display: 'flex',
              gap: 10,
              padding: '1px 12px',
              color: colourFor(entry.level),
              whiteSpace: 'pre-wrap',
              wordBreak: 'break-word',
              borderLeft: entry.level === 'error'
                ? '2px solid var(--err, #e55)'
                : entry.level === 'warn'
                  ? '2px solid var(--warn, #e9a23b)'
                  : '2px solid transparent',
              background: entry.level === 'error'
                ? 'color-mix(in srgb, var(--err, #e55) 8%, transparent)'
                : entry.level === 'warn'
                  ? 'color-mix(in srgb, var(--warn, #e9a23b) 8%, transparent)'
                  : 'transparent',
            }}
          >
            <span style={{ color: 'var(--text-lo)', flexShrink: 0 }}>
              {timeOf(entry.time)}
            </span>
            <span style={{ flex: 1 }}>{entry.text}</span>
          </div>
        ))}
      </div>
    </div>
  )
}

function colourFor(level: ConsoleLevel): string {
  switch (level) {
    case 'error': return 'var(--text)'
    case 'warn':  return 'var(--text)'
    case 'info':  return 'var(--accent)'
    case 'log':
    default:      return 'var(--text)'
  }
}

function timeOf(ms: number): string {
  const d = new Date(ms)
  const pad = (n: number) => String(n).padStart(2, '0')
  return `${pad(d.getHours())}:${pad(d.getMinutes())}:${pad(d.getSeconds())}`
}
