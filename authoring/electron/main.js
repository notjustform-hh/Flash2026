import { app, BrowserWindow, Menu, dialog, shell, ipcMain } from 'electron'
import { execSync } from 'child_process'
import path from 'path'
import fs from 'fs'
import { fileURLToPath } from 'url'

const __filename = fileURLToPath(import.meta.url)
const __dirname = path.dirname(__filename)
const isDev = process.env.NODE_ENV === 'development'

// Fix PATH on macOS — Electron launched from Finder/Dock gets a minimal PATH.
if (process.platform === 'darwin') {
  const home = process.env.HOME || ''
  const extra = [
    '/usr/local/bin',
    '/opt/homebrew/bin',
    path.join(home, '.local', 'bin'),
    '/usr/local/sbin',
  ]
  process.env.PATH = [...extra, process.env.PATH || ''].join(':')
  try {
    const shellPath = execSync('/bin/zsh -ilc "echo $PATH"', {
      encoding: 'utf-8',
      timeout: 3000,
    }).trim()
    if (shellPath) process.env.PATH = shellPath
  } catch { /* fallback to manual paths */ }
}

let mainWindow

// Paths the user picked in a native Open/Save dialog. The renderer runs
// project frame scripts (new Function), so it must never be able to name
// an arbitrary file path for the main process to write to.
const approvedProjectPaths = new Set()

function isAllowedExternalUrl(url) {
  try {
    const { protocol } = new URL(url)
    return protocol === 'https:' || protocol === 'http:' || protocol === 'mailto:'
  } catch { return false }
}

/** Reduce a renderer-supplied name to a single safe path segment. */
function safeSegment(name, fallback) {
  const cleaned = String(name ?? '')
    .replace(/[\\/:*?"<>|\u0000-\u001f]/g, '_')
    .replace(/^\.+/, '')
    .trim()
    .slice(0, 120)
  return cleaned || fallback
}

/** True if `target` resolves to a location inside `root`. */
function isInside(root, target) {
  const rel = path.relative(root, target)
  return rel !== '' && !rel.startsWith('..') && !path.isAbsolute(rel)
}

async function createWindow() {
  mainWindow = new BrowserWindow({
    width: 1400,
    height: 900,
    minWidth: 1100,
    minHeight: 720,
    titleBarStyle: 'hiddenInset',
    trafficLightPosition: { x: 14, y: 17 },
    webPreferences: {
      nodeIntegration: false,
      contextIsolation: true,
      preload: path.join(__dirname, 'preload.cjs'),
    },
    // Show immediately — PixiJS + Monaco init is async and can delay
    // `ready-to-show` long enough that the window never appears at all.
    show: true,
    center: true,
    backgroundColor: '#0e0e0e',
  })

  if (isDev) {
    const ports = [5173, 5174, 5175]
    let loaded = false
    for (const port of ports) {
      try {
        await mainWindow.loadURL(`http://localhost:${port}`)
        loaded = true
        break
      } catch { /* try next port */ }
    }
    if (!loaded) {
      mainWindow.loadFile(path.join(__dirname, '..', 'dist', 'index.html'))
    }
  } else {
    mainWindow.loadFile(path.join(__dirname, '..', 'dist', 'index.html'))
  }

  mainWindow.once('ready-to-show', () => {
    mainWindow.focus()
  })

  mainWindow.on('closed', () => { mainWindow = null })

  mainWindow.webContents.setWindowOpenHandler(({ url }) => {
    if (isAllowedExternalUrl(url)) shell.openExternal(url)
    return { action: 'deny' }
  })

  // Never let the editor window itself navigate away from the app.
  mainWindow.webContents.on('will-navigate', (event, url) => {
    const current = mainWindow.webContents.getURL()
    if (url === current) return
    event.preventDefault()
    if (isAllowedExternalUrl(url)) shell.openExternal(url)
  })

  createMenu()
}

function createMenu() {
  const template = [
    {
      label: 'Flash2026',
      submenu: [
        {
          label: 'About Flash2026',
          click: () => {
            dialog.showMessageBox(mainWindow, {
              type: 'info',
              title: 'About',
              message: 'Flash2026',
              detail: 'Browser-native Flash successor.\nA NotJustForm studio project.',
            })
          },
        },
        { type: 'separator' },
        { role: 'services' },
        { type: 'separator' },
        { role: 'hide' },
        { role: 'hideothers' },
        { role: 'unhide' },
        { type: 'separator' },
        { role: 'quit' },
      ],
    },
    {
      label: 'File',
      submenu: [
        {
          label: 'New Project',
          accelerator: 'CmdOrCtrl+N',
          click: () => mainWindow?.webContents.send('menu-new-project'),
        },
        {
          label: 'Open...',
          accelerator: 'CmdOrCtrl+O',
          click: async () => {
            const result = await dialog.showOpenDialog(mainWindow, {
              properties: ['openFile'],
              filters: [{ name: 'Flash2026 Project', extensions: ['nj'] }],
            })
            if (!result.canceled && result.filePaths[0]) {
              approvedProjectPaths.add(result.filePaths[0])
              const buf = fs.readFileSync(result.filePaths[0])
              mainWindow?.webContents.send('menu-open-project', {
                path: result.filePaths[0],
                buffer: buf.buffer.slice(buf.byteOffset, buf.byteOffset + buf.byteLength),
              })
            }
          },
        },
        {
          label: 'Save',
          accelerator: 'CmdOrCtrl+S',
          click: () => mainWindow?.webContents.send('menu-save-project'),
        },
        {
          label: 'Save As...',
          accelerator: 'CmdOrCtrl+Shift+S',
          click: () => mainWindow?.webContents.send('menu-save-as'),
        },
        { type: 'separator' },
        {
          label: 'Publish…',
          accelerator: 'CmdOrCtrl+E',
          click: () => mainWindow?.webContents.send('menu-publish'),
        },
      ],
    },
    {
      label: 'Edit',
      submenu: [
        { label: 'Undo', accelerator: 'CmdOrCtrl+Z', click: () => mainWindow?.webContents.send('menu-undo') },
        { label: 'Redo', accelerator: 'CmdOrCtrl+Shift+Z', click: () => mainWindow?.webContents.send('menu-redo') },
        { type: 'separator' },
        // Clipboard items route through the renderer so we can dual-
        // dispatch: native clipboard when a text input is focused,
        // stage-node clipboard otherwise.
        { label: 'Cut',   accelerator: 'CmdOrCtrl+X', click: () => mainWindow?.webContents.send('menu-cut') },
        { label: 'Copy',  accelerator: 'CmdOrCtrl+C', click: () => mainWindow?.webContents.send('menu-copy') },
        { label: 'Paste', accelerator: 'CmdOrCtrl+V', click: () => mainWindow?.webContents.send('menu-paste') },
        { type: 'separator' },
        { label: 'Delete', click: () => mainWindow?.webContents.send('menu-delete') },
        { role: 'selectAll' },
      ],
    },
    {
      label: 'Timeline',
      submenu: [
        { label: 'Play / Stop', accelerator: 'Space', click: () => mainWindow?.webContents.send('menu-play-toggle') },
        { label: 'Insert Keyframe', accelerator: 'F6', click: () => mainWindow?.webContents.send('menu-insert-keyframe') },
        { label: 'Insert Blank Keyframe', accelerator: 'F7', click: () => mainWindow?.webContents.send('menu-insert-blank-keyframe') },
        { label: 'Insert Frame', accelerator: 'F5', click: () => mainWindow?.webContents.send('menu-insert-frame') },
        { type: 'separator' },
        { label: 'Create Motion Tween', click: () => mainWindow?.webContents.send('menu-create-tween') },
      ],
    },
    {
      label: 'View',
      submenu: [
        { role: 'reload' },
        { role: 'forceReload' },
        ...(isDev || !app.isPackaged ? [{ role: 'toggleDevTools' }] : []),
        { type: 'separator' },
        { role: 'resetZoom' },
        { role: 'zoomIn' },
        { role: 'zoomOut' },
        { type: 'separator' },
        { role: 'togglefullscreen' },
      ],
    },
    {
      label: 'Window',
      submenu: [
        { role: 'minimize' },
        { role: 'zoom' },
        { type: 'separator' },
        { role: 'front' },
      ],
    },
  ]

  Menu.setApplicationMenu(Menu.buildFromTemplate(template))
}

// ─── Project file IPC ────────────────────────────────────────────

async function saveProjectViaDialog(suggestedName, buffer) {
  const result = await dialog.showSaveDialog(mainWindow, {
    defaultPath: `${safeSegment(suggestedName, 'Untitled')}.nj`,
    filters: [{ name: 'Flash2026 Project', extensions: ['nj'] }],
  })
  if (result.canceled || !result.filePath) return { saved: false }
  approvedProjectPaths.add(result.filePath)
  fs.writeFileSync(result.filePath, Buffer.from(buffer))
  return { saved: true, path: result.filePath }
}

ipcMain.handle('save-project-as', async (event, { suggestedName, buffer }) => {
  return saveProjectViaDialog(suggestedName, buffer)
})

ipcMain.handle('save-project', async (event, { path: filePath, buffer }) => {
  if (!filePath) return { saved: false, reason: 'no-path' }
  // Only overwrite a file the user opened or saved through a native
  // dialog this session. Anything else falls back to Save As.
  if (!approvedProjectPaths.has(filePath)) {
    return saveProjectViaDialog(path.basename(filePath, '.nj'), buffer)
  }
  fs.writeFileSync(filePath, Buffer.from(buffer))
  return { saved: true, path: filePath }
})

ipcMain.handle('publish-project', async (event, { suggestedName, files }) => {
  const result = await dialog.showOpenDialog(mainWindow, {
    title: 'Publish to folder',
    properties: ['openDirectory', 'createDirectory'],
    buttonLabel: 'Publish here',
  })
  if (result.canceled || !result.filePaths[0]) return { published: false }

  const outDir = path.join(result.filePaths[0], safeSegment(suggestedName, 'published'))
  fs.mkdirSync(outDir, { recursive: true })
  for (const f of files) {
    const dest = path.resolve(outDir, String(f?.name ?? ''))
    if (!isInside(outDir, dest)) {
      console.warn('[flash2026] publish: refusing path outside output folder:', f?.name)
      continue
    }
    fs.mkdirSync(path.dirname(dest), { recursive: true })
    fs.writeFileSync(dest, Buffer.from(f.buffer))
  }
  return { published: true, path: outDir }
})

// ─── App lifecycle ───────────────────────────────────────────────

app.whenReady().then(createWindow)

app.on('window-all-closed', () => {
  if (process.platform !== 'darwin') app.quit()
})

app.on('activate', () => {
  if (BrowserWindow.getAllWindows().length === 0) createWindow()
})
