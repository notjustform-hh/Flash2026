import { useEffect } from 'react'
import { useStore } from '../engine/document/store'

/**
 * App-wide keyboard shortcuts.
 *   V / T / P / B / R / O / A / I   tools
 *   Space                            play/stop
 *   F5 / F6 / F7                     extend / keyframe / blank keyframe
 *   F9                                toggle script panel on current frame
 *   Cmd/Ctrl+Z / Shift+Z            undo / redo
 *   Delete / Backspace               clear selection (future: delete selected)
 */
export function useKeyboardShortcuts() {
  useEffect(() => {
    const handler = (e: KeyboardEvent) => {
      const target = e.target as HTMLElement | null
      const typing = target?.tagName === 'INPUT' ||
                     target?.tagName === 'TEXTAREA' ||
                     target?.isContentEditable ||
                     target?.classList?.contains('monaco-editor') ||
                     Boolean(target?.closest?.('.monaco-editor'))
      if (typing) return

      const s = useStore.getState()

      if (e.code === 'Space') {
        e.preventDefault()
        s.togglePlaying()
        return
      }

      if ((e.metaKey || e.ctrlKey) && e.key === 'z' && !e.shiftKey) {
        e.preventDefault(); s.undo(); return
      }
      if ((e.metaKey || e.ctrlKey) && ((e.key === 'z' && e.shiftKey) || e.key === 'y')) {
        e.preventDefault(); s.redo(); return
      }

      // Zoom: Cmd+= / Cmd+- / Cmd+0
      if ((e.metaKey || e.ctrlKey) && (e.key === '=' || e.key === '+')) {
        e.preventDefault()
        const cur = s.stageFit ? 1 : s.stageZoom
        s.setStageZoom(Math.min(16, cur * 1.25))
        return
      }
      if ((e.metaKey || e.ctrlKey) && e.key === '-') {
        e.preventDefault()
        const cur = s.stageFit ? 1 : s.stageZoom
        s.setStageZoom(Math.max(0.05, cur / 1.25))
        return
      }
      if ((e.metaKey || e.ctrlKey) && e.key === '0') {
        e.preventDefault(); s.setStageFit(true); return
      }

      // Grid + snap toggles. Flash-era muscle memory: ⌘' for grid,
      // ⌘; for snap. Fall back to plain ' / ; when nothing else claims them.
      if ((e.metaKey || e.ctrlKey) && e.key === "'") {
        e.preventDefault(); s.toggleGrid(); return
      }
      if ((e.metaKey || e.ctrlKey) && e.key === ';') {
        e.preventDefault(); s.toggleSnap(); return
      }

      if (e.key === 'F5') {
        e.preventDefault()
        if (s.selectedLayerId) s.extendFrame(s.selectedLayerId, s.selectedFrame)
        return
      }
      if (e.key === 'F6') {
        e.preventDefault()
        if (s.selectedLayerId) s.insertKeyframe(s.selectedLayerId, s.selectedFrame)
        return
      }
      if (e.key === 'F7') {
        e.preventDefault()
        if (s.selectedLayerId) s.insertBlankKeyframe(s.selectedLayerId, s.selectedFrame)
        return
      }
      // Break apart: ⌘B on a selection containing SymbolInstances
      // replaces them with their symbol's frame-1 content in place.
      if ((e.metaKey || e.ctrlKey) && e.key === 'b' && !e.shiftKey) {
        e.preventDefault()
        s.breakApartInstances()
        return
      }
      if (e.key === 'F8') {
        e.preventDefault()
        // Classic Flash: F8 = Convert to Symbol. Prompts for a name if
        // anything is selected; otherwise no-op.
        if (s.selectedNodeIds.length === 0) return
        const defaultName = `Symbol ${Object.keys(s.doc.symbols).length}`
        const name = window.prompt('Symbol name:', defaultName)
        if (name === null) return
        s.convertToSymbol(name || defaultName)
        return
      }
      if (e.key === 'F9') {
        e.preventDefault()
        // Toggle: if a script already exists at current frame, open; else create.
        if (!s.selectedLayerId) return
        const sym = s.doc.symbols[s.selectedSymbolId]
        const layer = sym?.layers.find(l => l.id === s.selectedLayerId)
        if (!layer) return
        const existing = layer.spans.find(sp => sp.type === 'script' && sp.start === s.selectedFrame)
        if (existing) {
          s.setSelectedScriptSpan(
            s.selectedScriptSpanId === existing.id ? null : existing.id
          )
        } else {
          const id = s.addScriptSpan(s.selectedLayerId, s.selectedFrame)
          if (id) s.setSelectedScriptSpan(id)
        }
        return
      }

      if ((e.key === 'Delete' || e.key === 'Backspace') && s.selectedNodeIds.length > 0) {
        e.preventDefault()
        s.deleteSelection()
        return
      }

      // Esc: clear selection (deselect everything) — lets user get
      // back to the Document properties panel quickly.
      if (e.key === 'Escape' && s.selectedNodeIds.length > 0) {
        e.preventDefault()
        s.setSelectedNodes([])
        return
      }

      const toolKey: Record<string, typeof s.activeTool> = {
        v: 'select', t: 'transform', p: 'pen', b: 'pencil',
        r: 'rect', o: 'ellipse', a: 'text', i: 'eyedrop',
      }
      const key = e.key.toLowerCase()
      if (toolKey[key] && !e.metaKey && !e.ctrlKey && !e.altKey) {
        e.preventDefault()
        s.setActiveTool(toolKey[key])
      }
    }
    window.addEventListener('keydown', handler)
    return () => window.removeEventListener('keydown', handler)
  }, [])
}
