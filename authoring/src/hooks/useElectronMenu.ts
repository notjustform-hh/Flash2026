import { useEffect } from 'react'
import { getBridge } from '../services/electronBridge'
import { useStore } from '../engine/document/store'
import { encodeProject, decodeProject } from '../services/projectFile'
import { exportToHTML } from '../engine/publish/exportHTML'

/**
 * Is the currently-focused element a text field / editor where the
 * native clipboard should take precedence (Monaco, inputs, textareas,
 * contenteditable)? If so, routing cut/copy/paste to execCommand
 * gives the user the expected text-editing behaviour.
 */
function isTextInput(): boolean {
  const el = document.activeElement as HTMLElement | null
  if (!el) return false
  const tag = el.tagName
  if (tag === 'INPUT' || tag === 'TEXTAREA') return true
  if (el.isContentEditable) return true
  if (el.closest('.monaco-editor')) return true
  return false
}

/** Wire Electron menu IPC events to store actions. */
export function useElectronMenu() {
  useEffect(() => {
    const bridge = getBridge()
    const offs: Array<(() => void) | void> = []

    offs.push(bridge.on('menu-new-project', () => useStore.getState().newProject()))
    offs.push(bridge.on('menu-play-toggle', () => useStore.getState().togglePlaying()))
    offs.push(bridge.on('menu-undo', () => useStore.getState().undo()))
    offs.push(bridge.on('menu-redo', () => useStore.getState().redo()))

    // ── Clipboard dual dispatch ─────────────────────────────────
    // In a text input → native clipboard (execCommand).
    // On the stage   → our store's node clipboard.
    offs.push(bridge.on('menu-cut', () => {
      if (isTextInput()) document.execCommand('cut')
      else useStore.getState().cutSelection()
    }))
    offs.push(bridge.on('menu-copy', () => {
      if (isTextInput()) document.execCommand('copy')
      else useStore.getState().copySelection()
    }))
    offs.push(bridge.on('menu-paste', () => {
      if (isTextInput()) document.execCommand('paste')
      else useStore.getState().pasteClipboard()
    }))
    offs.push(bridge.on('menu-delete', () => {
      if (isTextInput()) {
        // Text fields handle Delete natively; no-op.
      } else {
        useStore.getState().deleteSelection()
      }
    }))

    offs.push(bridge.on('menu-insert-keyframe', () => {
      const s = useStore.getState()
      if (s.selectedLayerId) s.insertKeyframe(s.selectedLayerId, s.selectedFrame)
    }))
    offs.push(bridge.on('menu-insert-blank-keyframe', () => {
      const s = useStore.getState()
      if (s.selectedLayerId) s.insertBlankKeyframe(s.selectedLayerId, s.selectedFrame)
    }))
    offs.push(bridge.on('menu-insert-frame', () => {
      const s = useStore.getState()
      if (s.selectedLayerId) s.extendFrame(s.selectedLayerId, s.selectedFrame)
    }))

    offs.push(bridge.on('menu-save-project', async () => {
      const s = useStore.getState()
      const buf = encodeProject(s.doc)
      const ab = buf.buffer.slice(buf.byteOffset, buf.byteOffset + buf.byteLength) as ArrayBuffer
      if (s.filePath) {
        await bridge.saveProject(s.filePath, ab)
      } else {
        await bridge.saveProjectAs(s.doc.name, ab)
      }
    }))

    offs.push(bridge.on('menu-save-as', async () => {
      const s = useStore.getState()
      const buf = encodeProject(s.doc)
      const ab = buf.buffer.slice(buf.byteOffset, buf.byteOffset + buf.byteLength) as ArrayBuffer
      await bridge.saveProjectAs(s.doc.name, ab)
    }))

    offs.push(bridge.on('menu-open-project', (payload: unknown) => {
      const p = payload as { path: string; buffer: ArrayBuffer } | undefined
      if (!p) return
      try {
        const doc = decodeProject(p.buffer)
        useStore.getState().loadDocument(doc, p.path)
      } catch (err) {
        console.error('Failed to open project:', err)
      }
    }))

    offs.push(bridge.on('menu-publish', async () => {
      const s = useStore.getState()
      const html = exportToHTML(s.doc)
      const name = `${(s.doc.name || 'Untitled').replace(/\s+/g, '_')}.html`
      const buf = new TextEncoder().encode(html).buffer as ArrayBuffer
      await bridge.publishProject(s.doc.name || 'Untitled', [{ name, buffer: buf }])
    }))

    return () => { offs.forEach(off => off && off()) }
  }, [])
}
