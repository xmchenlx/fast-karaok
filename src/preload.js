const { contextBridge, ipcRenderer } = require('electron');

contextBridge.exposeInMainWorld('electronAPI', {
  openFile: (options) => ipcRenderer.invoke('show-open-dialog', options),
  saveFile: (options) => ipcRenderer.invoke('show-save-dialog', options),
  // file ops via main process for reliability in packaged apps
  readFile: (filePath, encoding = 'utf8') => ipcRenderer.invoke('read-file', filePath, encoding),
  writeFile: (filePath, data, encoding = 'utf8') => ipcRenderer.invoke('write-file', filePath, data, encoding),
  fileExists: (filePath) => ipcRenderer.invoke('file-exists', filePath),
  saveAssContent: (payload) => ipcRenderer.invoke('save-ass-content', payload),
  // extract audio from media via main process
  extractAudio: (inputPath, options) => ipcRenderer.invoke('extract-audio', inputPath, options),
  transcribeAudio: (inputPath, options) => ipcRenderer.invoke('transcribe-audio', inputPath, options),
  log: (msg) => ipcRenderer.invoke('write-log', msg),
});
