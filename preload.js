const { contextBridge, ipcRenderer, webUtils } = require('electron');
const path = require('path');
const { pathToFileURL } = require('url');

function fileUrl(dir, rel) {
  if (!rel) return '';
  if (/^(https?:|data:|file:)/i.test(rel)) return rel;
  if (path.isAbsolute(rel)) return pathToFileURL(rel).href;
  return pathToFileURL(path.resolve(dir || '', rel)).href;
}

function absPath(dir, rel) {
  if (!rel) return '';
  if (path.isAbsolute(rel)) return rel;
  return path.resolve(dir || '', rel);
}

contextBridge.exposeInMainWorld('qmd', {
  platform: process.platform,
  win: {
    minimize: () => ipcRenderer.send('win:minimize'),
    toggleMaximize: () => ipcRenderer.send('win:toggle-maximize'),
    close: () => ipcRenderer.send('win:close'),
    isMaximized: () => ipcRenderer.invoke('win:is-maximized'),
    onState: (cb) => ipcRenderer.on('win:state', (_e, s) => cb(s))
  },
  doc: {
    setState: (state) => ipcRenderer.send('doc:state', state),
    openDialog: () => ipcRenderer.invoke('file:open-dialog'),
    read: (p) => ipcRenderer.invoke('file:read', p),
    save: (payload) => ipcRenderer.invoke('file:save', payload),
    welcomePath: () => ipcRenderer.invoke('app:welcome-path')
  },
  image: {
    pick: () => ipcRenderer.invoke('image:pick'),
    saveData: (payload) => ipcRenderer.invoke('image:save-data', payload),
    copyFile: (payload) => ipcRenderer.invoke('image:copy-file', payload)
  },
  export: {
    pdf: (payload) => ipcRenderer.invoke('export:pdf', payload),
    html: (payload) => ipcRenderer.invoke('export:html', payload)
  },
  folder: {
    openDialog: () => ipcRenderer.invoke('folder:open-dialog'),
    list: (dir) => ipcRenderer.invoke('folder:list', dir),
    createFile: (dir, name) => ipcRenderer.invoke('folder:create-file', { dir, name }),
    createDir: (dir, name) => ipcRenderer.invoke('folder:create-dir', { dir, name }),
    rename: (p, name) => ipcRenderer.invoke('folder:rename', { path: p, name }),
    remove: (p) => ipcRenderer.invoke('folder:remove', p)
  },
  menu: {
    onCommand: (cb) => ipcRenderer.on('menu:command', (_e, cmd) => cb(cmd))
  },
  shell: {
    openExternal: (url) => ipcRenderer.invoke('shell:open-external', url)
  },
  path: {
    fileUrl,
    abs: absPath,
    basename: (p) => (p ? path.basename(p) : ''),
    dirname: (p) => (p ? path.dirname(p) : ''),
    stem: (p) => (p ? path.basename(p, path.extname(p)) : ''),
    ext: (p) => (p ? path.extname(p).replace('.', '').toLowerCase() : '')
  },
  files: {
    getPath: (file) => { try { return webUtils.getPathForFile(file); } catch (e) { return ''; } }
  }
});
