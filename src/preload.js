'use strict';

const { contextBridge, ipcRenderer } = require('electron');

// API segura expuesta a las ventanas (configuración y alarma).
contextBridge.exposeInMainWorld('api', {
  // Configuración
  getConfig: () => ipcRenderer.invoke('config:get'),
  saveConfig: (cfg) => ipcRenderer.invoke('config:save', cfg),
  listVideos: () => ipcRenderer.invoke('videos:list'),
  openVideosFolder: () => ipcRenderer.invoke('videos:openFolder'),
  testAlarm: () => ipcRenderer.invoke('alarm:test'),
  hideWindow: () => ipcRenderer.invoke('window:hide'),
  onConfigChanged: (cb) =>
    ipcRenderer.on('config:changed', (_e, cfg) => cb(cfg)),

  // Alarma
  alarmData: () => ipcRenderer.invoke('alarm:data'),
  newMessage: () => ipcRenderer.invoke('alarm:newMessage'),
  dismiss: (phrase) => ipcRenderer.invoke('alarm:dismiss', phrase)
});
