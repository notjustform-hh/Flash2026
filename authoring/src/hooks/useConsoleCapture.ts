import { useEffect } from 'react'
import { useStore } from '../engine/document/store'
import type { ConsoleLevel } from '../engine/document/store'

/**
 * Hook that patches `window.console.{log,warn,error,info}` so script
 * output (and any other logs) land in the in-app Console panel.
 *
 * The native console is still called through — you keep the full
 * DevTools experience (stack traces, object expanders, etc.) alongside
 * the in-app view. Users writing frame scripts typically don't have
 * DevTools open; the in-app panel is their primary feedback surface.
 *
 * Only one copy runs for the app lifetime (mounted from App.tsx). We
 * guard against double-patch via a symbol marker — the editor
 * hot-reload path used to stack wrappers and duplicate every log.
 */
const PATCH_MARKER = Symbol.for('flash2026.consolePatched')

type AnyConsole = Console & { [PATCH_MARKER]?: boolean }

export function useConsoleCapture() {
  useEffect(() => {
    const c = window.console as AnyConsole
    if (c[PATCH_MARKER]) return
    c[PATCH_MARKER] = true

    const original: Record<ConsoleLevel, (...args: unknown[]) => void> = {
      log:   c.log.bind(c),
      warn:  c.warn.bind(c),
      error: c.error.bind(c),
      info:  c.info.bind(c),
    }
    const patch = (level: ConsoleLevel) => (...args: unknown[]) => {
      // Always forward to the real console first so DevTools keeps
      // its expandable objects + stack traces.
      original[level](...args)
      try {
        useStore.getState().appendConsoleLog(level, args.map(format).join(' '))
      } catch { /* never let a logging side-effect break anything */ }
    }
    c.log   = patch('log')
    c.warn  = patch('warn')
    c.error = patch('error')
    c.info  = patch('info')

    return () => {
      c.log   = original.log
      c.warn  = original.warn
      c.error = original.error
      c.info  = original.info
      c[PATCH_MARKER] = false
    }
  }, [])
}

/**
 * Stringify an argument for the in-app console. Strings pass through;
 * primitives use String(); objects get a one-shot JSON stringify with
 * a depth guard (circular refs become "[Circular]") and a 2000-char
 * truncation so a huge dump doesn't blow the panel's scroll buffer.
 */
function format(v: unknown): string {
  if (typeof v === 'string') return v
  if (v === null) return 'null'
  if (v === undefined) return 'undefined'
  if (typeof v === 'number' || typeof v === 'boolean' || typeof v === 'bigint') return String(v)
  if (typeof v === 'function') return `[Function ${v.name || 'anonymous'}]`
  if (v instanceof Error) return `${v.name}: ${v.message}`
  try {
    const seen = new WeakSet<object>()
    const s = JSON.stringify(v, (_k, val) => {
      if (val && typeof val === 'object') {
        if (seen.has(val)) return '[Circular]'
        seen.add(val)
      }
      return val
    })
    if (s === undefined) return String(v)
    return s.length > 2000 ? s.slice(0, 2000) + '…' : s
  } catch {
    return String(v)
  }
}
