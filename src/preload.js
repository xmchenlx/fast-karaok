const { contextBridge, ipcRenderer } = require('electron');
const fs = require('fs');

contextBridge.exposeInMainWorld('electronAPI', {
  openFile: (options) => ipcRenderer.invoke('show-open-dialog', options),
  saveFile: (options) => ipcRenderer.invoke('show-save-dialog', options),
  readFile: (filePath, encoding = 'utf8') => fs.promises.readFile(filePath, encoding),
  writeFile: (filePath, data, encoding = 'utf8') => fs.promises.writeFile(filePath, data, encoding),
});
