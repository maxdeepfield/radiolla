const { contextBridge, ipcRenderer, webUtils } = require('electron');

contextBridge.exposeInMainWorld('ipcRenderer', {
  invoke: (channel, streamUrl) => {
    if (channel === 'fetch-stream-metadata') {
      return ipcRenderer.invoke(channel, streamUrl);
    }
  },
});

contextBridge.exposeInMainWorld('radiollaFiles', {
  pick: () => ipcRenderer.invoke('pick-audio-files'),
  prepare: filePath => ipcRenderer.invoke('prepare-local-audio', filePath),
  resolveDrop: files => {
    const paths = files
      .map(file => webUtils.getPathForFile(file))
      .filter(Boolean);
    return ipcRenderer.invoke('resolve-dropped-audio', paths);
  },
  consumePending: () => ipcRenderer.invoke('consume-pending-audio-files'),
  loadPlaylist: () => ipcRenderer.invoke('load-playlist'),
  savePlaylist: playlist => ipcRenderer.invoke('save-playlist', playlist),
  onOpen: callback => {
    const listener = (_event, files) => callback(files);
    ipcRenderer.on('open-audio-files', listener);
    return () => ipcRenderer.removeListener('open-audio-files', listener);
  },
});
