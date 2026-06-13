const { app, BrowserWindow, dialog, ipcMain, Menu } = require('electron');
const path = require('path');
const fs = require('fs');
const os = require('os');
const { extractAudio } = require(path.join(__dirname, 'audio.js'));

function appendLog(message) {
  const logDir = app.getPath('userData')
  const file = path.join(logDir, 'fast-karaok.log')
  const line = `[${new Date().toISOString()}] ${String(message)}\n`
  return fs.promises.appendFile(file, line, 'utf8').then(() => file)
}

function runFile(command, args, options = {}) {
  const { execFile } = require('child_process')
  return new Promise((resolve) => {
    execFile(command, args, { windowsHide: true, ...options }, (error, stdout, stderr) => {
      resolve({ error, stdout, stderr, command, args })
    })
  })
}

async function runPythonScript(script, wavPath) {
  const projectPython = path.join(__dirname, '..', '.venv', 'Scripts', 'python.exe')
  let candidates = []
  const pythonEnv = {
    ...process.env,
    HF_ENDPOINT: process.env.HF_ENDPOINT || 'https://hf-mirror.com',
    FAST_KARAOK_MODEL_DIR:
      process.env.FAST_KARAOK_MODEL_DIR || path.join(__dirname, '..', 'models'),
  }

  if (fs.existsSync(projectPython)) {
    candidates.push({ command: projectPython, args: [script, wavPath] })
  } else {
    candidates = [
      { command: 'py', args: ['-3', script, wavPath] },
      { command: 'python', args: [script, wavPath] },
      { command: 'python3', args: [script, wavPath] },
    ]
  }

  const failures = []
  for (const candidate of candidates) {
    const result = await runFile(candidate.command, candidate.args, { env: pythonEnv })
    if (!result.error) return result

    failures.push(
      `${candidate.command}: ${result.error.message}${result.stderr ? `\n${result.stderr}` : ''}`,
    )
  }

  return {
    error: new Error(`Python 转写失败。尝试过：${failures.join('\n')}`),
    stdout: '',
    stderr: failures.join('\n'),
  }
}

function formatCopyTimestamp(date = new Date()) {
  const pad = (value, length = 2) => String(value).padStart(length, '0')
  return [
    date.getFullYear(),
    pad(date.getMonth() + 1),
    pad(date.getDate()),
    pad(date.getHours()),
    pad(date.getMinutes()),
    pad(date.getSeconds()),
  ].join('')
}

async function buildAvailableAssCopyPath(filePath) {
  const parsed = path.parse(filePath)
  const stamp = formatCopyTimestamp()

  for (let sequence = 1; sequence <= 999; sequence++) {
    const fileName = `${parsed.name}_${stamp}${String(sequence).padStart(3, '0')}${parsed.ext || '.ass'}`
    const copyPath = path.join(parsed.dir, fileName)
    try {
      await fs.promises.access(copyPath, fs.constants.F_OK)
    } catch (err) {
      return copyPath
    }
  }

  throw new Error('当前秒内副本数量已达到上限，请稍后再保存')
}

function createWindow() {
  const win = new BrowserWindow({
    width: 1100,
    height: 760,
    webPreferences: {
      preload: path.join(__dirname, 'preload.js'),
      contextIsolation: true,
      nodeIntegration: false,
    },
  });

  win.loadFile(path.join(__dirname, 'index.html'));

  // Context menu to inspect element
  win.webContents.on('context-menu', (event, params) => {
    const menu = Menu.buildFromTemplate([
      {
        label: 'Inspect Element',
        click: () => {
          win.webContents.inspectElement(params.x, params.y);
          if (win.webContents.isDevToolsOpened() === false) {
            win.webContents.openDevTools({ mode: 'undocked' });
          }
        }
      }
    ]);
    menu.popup({ window: win });
  });

  // Add application menu shortcut for toggling DevTools (Ctrl/Cmd+Shift+I)
  const menuTemplate = [
    {
      label: 'View',
      submenu: [
        {
          label: 'Toggle DevTools',
          accelerator: process.platform === 'darwin' ? 'Cmd+Opt+I' : 'Ctrl+Shift+I',
          click: (_, browserWindow) => {
            if (!browserWindow) return;
            if (browserWindow.webContents.isDevToolsOpened()) browserWindow.webContents.closeDevTools();
            else browserWindow.webContents.openDevTools({ mode: 'undocked' });
          }
        }
      ]
    }
  ];
  const menu = Menu.buildFromTemplate(menuTemplate);
  Menu.setApplicationMenu(menu);

  ipcMain.handle('show-open-dialog', async (_, options) => {
    return await dialog.showOpenDialog(win, options);
  });

  ipcMain.handle('show-save-dialog', async (_, options) => {
    return await dialog.showSaveDialog(win, options);
  });

  ipcMain.handle('read-file', async (_, filePath, encoding = 'utf8') => {
    return await fs.promises.readFile(filePath, encoding);
  });

  ipcMain.handle('write-file', async (_, filePath, data, encoding = 'utf8') => {
    return await fs.promises.writeFile(filePath, data, encoding);
  });

  ipcMain.handle('save-ass-content', async (_, payload = {}) => {
    try {
      const { originalPath, data, saveCopy } = payload
      if (!originalPath) throw new Error('请先打开一个 ASS 字幕文件')
      if (typeof data !== 'string') throw new Error('没有可保存的字幕内容')

      const targetPath = saveCopy
        ? await buildAvailableAssCopyPath(originalPath)
        : originalPath

      await fs.promises.writeFile(targetPath, data, 'utf8')
      return { ok: true, path: targetPath, copy: Boolean(saveCopy) }
    } catch (err) {
      await appendLog(`save-ass-content failed: ${err.stack || err.message}`)
      return { ok: false, error: err.message || String(err) }
    }
  });

  ipcMain.handle('file-exists', async (_, filePath) => {
    try {
      await fs.promises.access(filePath, fs.constants.F_OK);
      return true;
    } catch (err) {
      return false;
    }
  });

  ipcMain.handle('extract-audio', async (_, inputPath, options = {}) => {
    try {
      if (!inputPath) throw new Error('inputPath required')

      const base = path.basename(inputPath, path.extname(inputPath))
      const outName = `${base}-extract.wav`
      const outPath = path.join(os.tmpdir(), outName)

      const res = await extractAudio(inputPath, outPath, options)
      return { ok: true, path: res }
    } catch (err) {
      await appendLog(`extract-audio failed: ${err.stack || err.message}\n${err.stderr || ''}`)
      return { ok: false, error: `${err.message}${err.stderr ? `\n${err.stderr}` : ''}` }
    }
  });

  ipcMain.handle('transcribe-audio', async (_, inputPath, options = {}) => {
    try {
      if (!inputPath) throw new Error('inputPath required')

      const startMs = Number.isFinite(options.startMs) ? Math.max(0, options.startMs) : null
      const endMs = Number.isFinite(options.endMs) ? Math.max(startMs || 0, options.endMs) : null
      const shouldExtract = path.extname(inputPath).toLowerCase() !== '.wav' || startMs != null || endMs != null
      let wavPath = inputPath

      if (shouldExtract) {
        const base = path.basename(inputPath, path.extname(inputPath)).replace(/[^\w.-]+/g, '_')
        const range = startMs != null && endMs != null ? `-${startMs}-${endMs}` : ''
        const outName = `${base}${range}-transcribe.wav`
        wavPath = path.join(os.tmpdir(), outName)
        await extractAudio(inputPath, wavPath, { startMs, endMs })
      }

      const script = path.join(__dirname, '..', 'scripts', 'transcribe.py')
      await appendLog(`transcribe-audio start: input=${inputPath} wav=${wavPath} startMs=${startMs} endMs=${endMs}`)
      const result = await runPythonScript(script, wavPath)

      if (result.stderr) await appendLog(`transcribe-audio stderr:\n${result.stderr}`)
      if (result.error) {
        await appendLog(`transcribe-audio failed: ${result.error.stack || result.error.message}`)
        return { ok: false, error: `${result.error.message}${result.stderr ? `\n${result.stderr}` : ''}` }
      }

      try {
        const parsed = JSON.parse(result.stdout)
        if (parsed && parsed.error) return { ok: false, error: parsed.error }
        const offsetSeconds = startMs != null ? startMs / 1000 : 0
        const words = (Array.isArray(parsed) ? parsed : []).map((word) => ({
          ...word,
          start: Number(word.start || 0) + offsetSeconds,
          end: Number(word.end || 0) + offsetSeconds,
        }))
        return { ok: true, words, wavPath }
      } catch (e) {
        await appendLog(`transcribe-audio invalid json: ${e.message}\nstdout:\n${result.stdout}`)
        return { ok: false, error: `invalid json output: ${e.message}${result.stderr ? `\n${result.stderr}` : ''}` }
      }
    } catch (err) {
      await appendLog(`transcribe-audio exception: ${err.stack || err.message}\n${err.stderr || ''}`)
      return { ok: false, error: `${err.message}${err.stderr ? `\n${err.stderr}` : ''}` }
    }
  });

  ipcMain.handle('write-log', async (_, msg) => {
    try {
      const file = await appendLog(msg)
      return { ok: true, path: file }
    } catch (e) {
      return { ok: false, error: e.message }
    }
  })
}

app.whenReady().then(() => {
  createWindow();

  app.on('activate', function () {
    if (BrowserWindow.getAllWindows().length === 0) createWindow();
  });
});

app.on('window-all-closed', function () {
  if (process.platform !== 'darwin') app.quit();
});
