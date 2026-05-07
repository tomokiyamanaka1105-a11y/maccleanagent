const { contextBridge, ipcRenderer } = require('electron');

const VALID_CACHE_KEYS = ['appCache', 'logs', 'tmp', 'npmCache', 'pipCache', 'brewCache'];

contextBridge.exposeInMainWorld('api', {
  getStorageInfo:   ()           => ipcRenderer.invoke('get-storage-info'),
  scanCaches:       ()           => ipcRenderer.invoke('scan-caches'),
  runClean: (keys) => {
    if (!Array.isArray(keys) || !keys.every(k => VALID_CACHE_KEYS.includes(k))) {
      return Promise.reject(new Error('invalid keys'));
    }
    return ipcRenderer.invoke('run-clean', keys);
  },
  sendNotification: (opts)       => ipcRenderer.invoke('send-notification', opts),
  scanLargeFiles:   ()           => ipcRenderer.invoke('scan-large-files'),
  deleteFile: (filePath) => {
    if (typeof filePath !== 'string' || filePath.length > 4096) {
      return Promise.reject(new Error('invalid path'));
    }
    return ipcRenderer.invoke('delete-file', filePath);
  },
  getSettings:      ()           => ipcRenderer.invoke('get-settings'),
  saveSettings:     (settings)   => ipcRenderer.invoke('save-settings', settings),
  getLicense:       ()           => ipcRenderer.invoke('get-license'),
  validateLicense: (key) => {
    if (typeof key !== 'string' || key.length > 100) {
      return Promise.reject(new Error('invalid key'));
    }
    return ipcRenderer.invoke('validate-license', key);
  },
  openCheckout: (plan) => {
    if (!['once', 'sub'].includes(plan)) return;
    return ipcRenderer.invoke('open-checkout', plan);
  },
  getFreeCleanStatus: () => ipcRenderer.invoke('get-free-clean-status'),
  getTrashItems:      () => ipcRenderer.invoke('get-trash-items'),
  restoreFile: (id) => {
    if (typeof id !== 'string') {
      return Promise.reject(new Error('invalid id'));
    }
    return ipcRenderer.invoke('restore-file', id);
  },
  emptyTrash: () => ipcRenderer.invoke('empty-trash'),
  onLicenseActivated: (cb) => {
    ipcRenderer.on('license-activated', (_event, data) => cb(data));
  },
});
