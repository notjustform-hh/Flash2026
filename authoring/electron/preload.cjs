const { contextBridge, ipcRenderer } = require('electron')

const VALID_CHANNELS = new Set([
  'menu-new-project',
  'menu-open-project',
  'menu-save-project',
  'menu-save-as',
  'menu-publish',
  'menu-undo',
  'menu-redo',
  'menu-cut',
  'menu-copy',
  'menu-paste',
  'menu-delete',
  'menu-play-toggle',
  'menu-insert-keyframe',
  'menu-insert-blank-keyframe',
  'menu-insert-frame',
  'menu-create-tween',
])

contextBridge.exposeInMainWorld('flash2026', {
  on(channel, listener) {
    if (!VALID_CHANNELS.has(channel)) return
    const wrapped = (_event, ...args) => listener(...args)
    ipcRenderer.on(channel, wrapped)
    return () => ipcRenderer.removeListener(channel, wrapped)
  },
  off(channel, listener) {
    ipcRenderer.removeListener(channel, listener)
  },
  saveProject(path, buffer) {
    return ipcRenderer.invoke('save-project', { path, buffer })
  },
  saveProjectAs(suggestedName, buffer) {
    return ipcRenderer.invoke('save-project-as', { suggestedName, buffer })
  },
  publishProject(suggestedName, files) {
    return ipcRenderer.invoke('publish-project', { suggestedName, files })
  },
})
