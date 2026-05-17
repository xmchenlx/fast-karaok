const { contextBridge, ipcRenderer } = require('electron');

contextBridge.exposeInMainWorld('electronAPI', {
  openFile: (options) => ipcRenderer.invoke('show-open-dialog', options),
  saveFile: (options) => ipcRenderer.invoke('show-save-dialog', options),
  // file ops via main process for reliability in packaged apps
  readFile: (filePath, encoding = 'utf8') => ipcRenderer.invoke('read-file', filePath, encoding),
  writeFile: (filePath, data, encoding = 'utf8') => ipcRenderer.invoke('write-file', filePath, data, encoding),
});
