'use strict';
const { contextBridge, ipcRenderer } = require('electron');

contextBridge.exposeInMainWorld('cpaAPI', {
  info: function () { return ipcRenderer.invoke('app:info'); },

  loadData: function () { return ipcRenderer.invoke('data:load'); },
  saveData: function (payload) { return ipcRenderer.invoke('data:save', payload); },
  listBackups: function () { return ipcRenderer.invoke('data:backups'); },
  backupNow: function () { return ipcRenderer.invoke('data:backupNow'); },
  restoreBackup: function (name) { return ipcRenderer.invoke('data:restore', name); },
  chooseDataFile: function () { return ipcRenderer.invoke('data:choose'); },
  openDataFolder: function () { return ipcRenderer.invoke('data:openFolder'); },
  exportBackup: function (text) { return ipcRenderer.invoke('data:export', text); },
  importBackup: function () { return ipcRenderer.invoke('data:import'); },

  getAiConfig: function () { return ipcRenderer.invoke('ai:getPublic'); },
  setAiConfig: function (patch) { return ipcRenderer.invoke('ai:set', patch); },
  recognize: function (dataUrl) { return ipcRenderer.invoke('ai:recognize', dataUrl); },

  onMenu: function (channel, cb) {
    var ch = 'menu:' + channel;
    ipcRenderer.on(ch, function () { cb(); });
  }
});
