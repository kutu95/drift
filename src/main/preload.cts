const { contextBridge, ipcRenderer } = require('electron');

const api = {
  loadData: () => ipcRenderer.invoke('data:load'),
  saveData: (data: unknown) => ipcRenderer.invoke('data:save', data),
  switchPresentation: (bundle: unknown, presentationId: string) =>
    ipcRenderer.invoke('data:switchPresentation', { bundle, presentationId }),
  createPresentation: (bundle: unknown, presentation: unknown) =>
    ipcRenderer.invoke('data:createPresentation', { bundle, presentation }),
  deletePresentation: (bundle: unknown, presentationId: string) =>
    ipcRenderer.invoke('data:deletePresentation', { bundle, presentationId }),
  pickFolder: () => ipcRenderer.invoke('folder:pick'),
  getImageDataUrl: (file: string, assetsDir: string) => ipcRenderer.invoke('image:dataUrl', { file, assetsDir }),
  importImageToAssets: (targetDir: string) => ipcRenderer.invoke('image:import', { targetDir }),
  importImageFolderToAssets: (targetDir: string) => ipcRenderer.invoke('image:importFolder', { targetDir }),
  photoPrismSearch: (args: { baseUrl: string; apiKey?: string; query: string }) => ipcRenderer.invoke('photoprism:search', args),
  photoPrismImportById: (args: { baseUrl: string; apiKey?: string; photoId: string; targetDir: string }) => ipcRenderer.invoke('photoprism:importById', args),
  photoPrismAlbums: (args: { baseUrl: string; apiKey?: string; query?: string }) => ipcRenderer.invoke('photoprism:albums', args),
  photoPrismImportAlbum: (args: { baseUrl: string; apiKey?: string; albumId: string; targetDir: string }) => ipcRenderer.invoke('photoprism:importAlbum', args),
  photoPrismThumbDataUrl: (args: { baseUrl: string; thumbToken?: string; thumbUrl?: string; apiKey?: string }) => ipcRenderer.invoke('photoprism:thumbDataUrl', args),
  aiScoreAxes: (args: { imageId: string; axisIds: string[]; rubricExtra?: string; axes?: unknown[] }) => ipcRenderer.invoke('ai:scoreAxes', args),
  aiModerate: (args: { imageId: string }) => ipcRenderer.invoke('ai:moderate', args),
  aiDryRun: () => ipcRenderer.invoke('ai:dryRun'),
  setPresentationAwake: (enabled: boolean) => ipcRenderer.invoke('presentation:setAwake', enabled),
  deleteUnreferencedAssetFiles: (args: { assetsDir: string; referencedFiles: string[]; dryRun?: boolean }) =>
    ipcRenderer.invoke('assets:deleteUnreferenced', args),
  onAdminShow: (cb: () => void) => {
    const handler = () => cb();
    ipcRenderer.on('admin:show', handler);
    return () => { ipcRenderer.off('admin:show', handler); };
  },
  onPrepareQuit: (cb: () => void | Promise<void>) => {
    const handler = async () => {
      try {
        await cb();
      } finally {
        ipcRenderer.send('app:prepare-quit-done');
      }
    };
    ipcRenderer.on('app:prepare-quit', handler);
    return () => { ipcRenderer.off('app:prepare-quit', handler); };
  }
};

contextBridge.exposeInMainWorld('driftApi', api);
