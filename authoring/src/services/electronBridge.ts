// Thin typed wrapper around the Electron preload bridge.
// All methods degrade to a no-op warning when run in a plain browser
// context (useful for `npm run dev` outside of Electron).

type MenuChannel =
  | 'menu-new-project' | 'menu-open-project' | 'menu-save-project' | 'menu-save-as'
  | 'menu-publish' | 'menu-undo' | 'menu-redo'
  | 'menu-cut' | 'menu-copy' | 'menu-paste' | 'menu-delete'
  | 'menu-play-toggle'
  | 'menu-insert-keyframe' | 'menu-insert-blank-keyframe' | 'menu-insert-frame'
  | 'menu-create-tween'

interface Flash2026Bridge {
  on(channel: MenuChannel, listener: (...args: unknown[]) => void): (() => void) | void
  off(channel: MenuChannel, listener: (...args: unknown[]) => void): void
  saveProject(path: string, buffer: ArrayBuffer): Promise<{ saved: boolean; path?: string }>
  saveProjectAs(suggestedName: string, buffer: ArrayBuffer): Promise<{ saved: boolean; path?: string }>
  publishProject(suggestedName: string, files: Array<{ name: string; buffer: ArrayBuffer }>):
    Promise<{ published: boolean; path?: string }>
}

const nullBridge: Flash2026Bridge = {
  on() {},
  off() {},
  async saveProject() { return { saved: false } },
  async saveProjectAs() { return { saved: false } },
  async publishProject() { return { published: false } },
}

export function getBridge(): Flash2026Bridge {
  const api = (window as unknown as { flash2026?: Flash2026Bridge }).flash2026
  return api ?? nullBridge
}

export const IS_ELECTRON = typeof window !== 'undefined' &&
  Boolean((window as unknown as { flash2026?: unknown }).flash2026)
