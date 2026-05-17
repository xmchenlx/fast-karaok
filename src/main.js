const { app, BrowserWindow, dialog, ipcMain, Menu } = require('electron');
const path = require('path');
const fs = require('fs');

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
