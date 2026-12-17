const { app, BrowserWindow, ipcMain, dialog, Menu, nativeImage, shell } = require('electron');
const path = require('path');
const fs = require('fs');
const fsp = fs.promises;
const { fileURLToPath } = require('url');
const { buildPrintHtml, buildHtmlExport } = require('./print.js');

let win = null;
let docState = { path: null, dirty: false };
const IS_MAC = process.platform === 'darwin';

function createWindow() {
  win = new BrowserWindow({
    width: 1440,
    height: 920,
    minWidth: 920,
    minHeight: 600,
    show: false,
    backgroundColor: '#f2f5fa',
    icon: path.join(__dirname, 'assets', 'icon.png'),
    ...(IS_MAC
      ? { titleBarStyle: 'hiddenInset', trafficLightPosition: { x: 16, y: 18 } }
      : { frame: false }),
    webPreferences: {
      preload: path.join(__dirname, 'preload.js'),
      contextIsolation: true,
      nodeIntegration: false,
      sandbox: false,
      spellcheck: false
    }
  });

  win.loadFile(path.join(__dirname, 'app', 'index.html'));
  win.once('ready-to-show', () => {
    win.show();
    if (process.env.QMD_AUTOMATION !== '1') win.focus();
  });

  win.on('maximize', () => win.webContents.send('win:state', { maximized: true }));
  win.on('unmaximize', () => win.webContents.send('win:state', { maximized: false }));

  win.on('close', (e) => {
    if (docState.dirty && process.env.QMD_AUTOMATION !== '1') {
      e.preventDefault();
      const choice = dialog.showMessageBoxSync(win, {
        type: 'warning',
        buttons: ['保存并退出', '不保存', '取消'],
        defaultId: 0,
        cancelId: 2,
        title: '流明',
        message: '文档尚未保存，是否先保存？'
      });
      if (choice === 2) return;
      if (choice === 1) { docState.dirty = false; win.close(); return; }
      win.webContents.send('menu:command', 'file:save-and-close');
    }
  });

  win.webContents.setWindowOpenHandler(({ url }) => {
    if (/^https?:/i.test(url)) shell.openExternal(url);
    return { action: 'deny' };
  });

  win.webContents.on('will-navigate', (e) => e.preventDefault());
}

function buildMenu() {
  const send = (cmd) => () => win && win.webContents.send('menu:command', cmd);
  const tpl = [
    {
      label: '文件',
      submenu: [
        { label: '新建', accelerator: 'CmdOrCtrl+N', click: send('file:new') },
        { label: '打开…', accelerator: 'CmdOrCtrl+O', click: send('file:open') },
        { label: '打开文件夹…', accelerator: 'CmdOrCtrl+Alt+O', click: send('folder:open') },
        { type: 'separator' },
        { label: '保存', accelerator: 'CmdOrCtrl+S', click: send('file:save') },
        { label: '另存为…', accelerator: 'CmdOrCtrl+Shift+S', click: send('file:save-as') },
        { label: '导出为 PDF…', accelerator: 'CmdOrCtrl+P', click: send('file:export-pdf') },
        { label: '导出为 HTML…', click: send('file:export-html') },
        { type: 'separator' },
        { label: '退出', role: 'quit' }
      ]
    },
    {
      label: '编辑',
      submenu: [
        { label: '撤销', accelerator: 'CmdOrCtrl+Z', click: send('edit:undo') },
        { label: '重做', accelerator: 'CmdOrCtrl+Y', click: send('edit:redo') },
        { type: 'separator' },
        { label: '剪切', role: 'cut' }, { label: '复制', role: 'copy' }, { label: '粘贴', role: 'paste' },
        { type: 'separator' },
        { label: '格式', submenu: [
          { label: '加粗', accelerator: 'CmdOrCtrl+B', click: send('fmt:bold') },
          { label: '斜体', accelerator: 'CmdOrCtrl+I', click: send('fmt:italic') },
          { label: '删除线', accelerator: 'CmdOrCtrl+Shift+X', click: send('fmt:strike') },
          { label: '行内代码', accelerator: 'CmdOrCtrl+Shift+E', click: send('fmt:code') },
          { label: '链接', accelerator: 'CmdOrCtrl+K', click: send('fmt:link') },
          { type: 'separator' },
          { label: '正文', accelerator: 'CmdOrCtrl+0', click: send('fmt:p') },
          { label: '一级标题', accelerator: 'CmdOrCtrl+1', click: send('fmt:h1') },
          { label: '二级标题', accelerator: 'CmdOrCtrl+2', click: send('fmt:h2') },
          { label: '三级标题', accelerator: 'CmdOrCtrl+3', click: send('fmt:h3') },
          { type: 'separator' },
          { label: '代码块', accelerator: 'CmdOrCtrl+Shift+C', click: send('fmt:codeblock') },
          { label: '引用', accelerator: 'CmdOrCtrl+Shift+Q', click: send('fmt:quote') },
          { label: '表格', accelerator: 'CmdOrCtrl+T', click: send('fmt:table') },
          { label: '分割线', accelerator: 'CmdOrCtrl+Shift+H', click: send('fmt:hr') },
          { label: '图片…', accelerator: 'CmdOrCtrl+Shift+I', click: send('insert:image') }
        ]}
      ]
    },
    {
      label: '视图',
      submenu: [
        { label: '切换源码模式', accelerator: 'CmdOrCtrl+/', click: send('view:source') },
        { label: '切换大纲', accelerator: 'CmdOrCtrl+Shift+O', click: send('view:outline') },
        { label: '切换深色主题', accelerator: 'CmdOrCtrl+Shift+D', click: send('view:theme') },
        { type: 'separator' },
        { label: '放大', accelerator: 'CmdOrCtrl+Shift+=', click: send('view:zoom-in') },
        { label: '缩小', accelerator: 'CmdOrCtrl+Shift+-', click: send('view:zoom-out') },
        { label: '实际大小', accelerator: 'CmdOrCtrl+Shift+0', click: send('view:zoom-reset') },
        { type: 'separator' },
        { label: '开发者工具', accelerator: 'F12', click: () => win.webContents.toggleDevTools() }
      ]
    }
  ];
  if (IS_MAC) {
    tpl.unshift({ role: 'appMenu' });
    tpl.push({ role: 'windowMenu' });
  }
  Menu.setApplicationMenu(Menu.buildFromTemplate(tpl));
}

/* ---------- IPC ---------- */

ipcMain.on('win:minimize', () => win.minimize());
ipcMain.on('win:toggle-maximize', () => (win.isMaximized() ? win.unmaximize() : win.maximize()));
ipcMain.on('win:close', () => win.close());
ipcMain.handle('win:is-maximized', () => win.isMaximized());

ipcMain.on('doc:state', (_e, state) => { docState = state; });

ipcMain.handle('file:open-dialog', async () => {
  const r = await dialog.showOpenDialog(win, {
    title: '打开 Markdown 文件',
    properties: ['openFile'],
    filters: [
      { name: 'Markdown', extensions: ['md', 'markdown', 'mdown', 'txt'] },
      { name: '所有文件', extensions: ['*'] }
    ]
  });
  if (r.canceled || !r.filePaths[0]) return null;
  return readDoc(r.filePaths[0]);
});

ipcMain.handle('file:read', async (_e, p) => {
  try { return readDoc(p); } catch (err) { return { error: err.message }; }
});

async function readDoc(p) {
  const content = await fsp.readFile(p, 'utf8');
  return { path: p, name: path.basename(p), content };
}

ipcMain.handle('file:save', async (_e, { path: p, content, saveAs }) => {
  let target = p;
  if (!target || saveAs) {
    const r = await dialog.showSaveDialog(win, {
      title: saveAs ? '另存为' : '保存 Markdown 文件',
      defaultPath: p || path.join(app.getPath('documents'), '未命名.md'),
      filters: [{ name: 'Markdown', extensions: ['md'] }, { name: '所有文件', extensions: ['*'] }]
    });
    if (r.canceled || !r.filePath) return null;
    target = r.filePath;
  }
  await fsp.writeFile(target, content, 'utf8');
  return { path: target, name: path.basename(target) };
});

ipcMain.handle('image:pick', async () => {
  const r = await dialog.showOpenDialog(win, {
    title: '插入图片',
    properties: ['openFile'],
    filters: [{ name: '图片', extensions: ['png', 'jpg', 'jpeg', 'gif', 'webp', 'svg', 'bmp'] }]
  });
  if (r.canceled || !r.filePaths[0]) return null;
  return { path: r.filePaths[0], name: path.basename(r.filePaths[0]) };
});

// Persist a pasted/dropped image next to the document: <stem>.assets/<name>
ipcMain.handle('image:save-data', async (_e, { docPath, data, ext }) => {
  const buf = Buffer.from(data, 'base64');
  if (!docPath) return { dataUrl: 'data:image/' + (ext === 'svg' ? 'svg+xml' : ext) + ';base64,' + data };
  const dir = path.dirname(docPath);
  const stem = path.basename(docPath, path.extname(docPath));
  const assetDir = path.join(dir, stem + '.assets');
  await fsp.mkdir(assetDir, { recursive: true });
  const stamp = new Date().toISOString().replace(/[-:T.Z]/g, '').slice(0, 14);
  let name = `image-${stamp}.${ext}`;
  let i = 1;
  while (fs.existsSync(path.join(assetDir, name))) name = `image-${stamp}-${i++}.${ext}`;
  const abs = path.join(assetDir, name);
  await fsp.writeFile(abs, buf);
  return { rel: `${stem}.assets/${name}`, abs };
});

ipcMain.handle('image:copy-file', async (_e, { docPath, srcPath }) => {
  const ext = path.extname(srcPath).toLowerCase();
  if (!docPath) {
    const buf = await fsp.readFile(srcPath);
    const mime = ext === '.svg' ? 'image/svg+xml' : ext === '.jpg' || ext === '.jpeg' ? 'image/jpeg' : ext === '.gif' ? 'image/gif' : ext === '.webp' ? 'image/webp' : 'image/png';
    return { dataUrl: `data:${mime};base64,${buf.toString('base64')}` };
  }
  const dir = path.dirname(docPath);
  const stem = path.basename(docPath, path.extname(docPath));
  const assetDir = path.join(dir, stem + '.assets');
  await fsp.mkdir(assetDir, { recursive: true });
  let name = path.basename(srcPath);
  let i = 1;
  while (fs.existsSync(path.join(assetDir, name))) {
    name = path.basename(srcPath, ext) + `-${i++}` + ext;
  }
  const abs = path.join(assetDir, name);
  await fsp.copyFile(srcPath, abs);
  return { rel: `${stem}.assets/${name}`, abs };
});

/* ---------- PDF export ---------- */

async function printOnce(html, settleMs) {
  const tmpFile = path.join(app.getPath('temp'), 'lumen-print-' + Date.now() + '-' + Math.random().toString(36).slice(2, 8) + '.html');
  await fsp.writeFile(tmpFile, html, 'utf8');
  const printWin = new BrowserWindow({
    show: false, width: 900, height: 1200,
    webPreferences: { javascript: false, sandbox: true, contextIsolation: true, spellcheck: false, backgroundThrottling: false }
  });
  try {
    await printWin.loadFile(tmpFile);
    await new Promise((r) => setTimeout(r, settleMs));
    return await printWin.webContents.printToPDF({
      printBackground: true,
      preferCSSPageSize: true
    });
  } finally {
    if (!printWin.isDestroyed()) printWin.destroy();
    fsp.unlink(tmpFile).catch(() => {});
  }
}

async function renderPdf(payload, target) {
  const source = payload.html || '';
  const html = buildPrintHtml({
    html: source,
    title: payload.title || '流明',
    baseDir: payload.baseDir || ''
  });
  const visibleText = source.replace(/<[^>]*>/g, '').replace(/&nbsp;/g, ' ').replace(/\u200b/g, '').trim().length;
  const hasImage = /<img\b/i.test(source);
  const expectContent = visibleText > 0 || hasImage;
  let pdf = null;
  // A freshly created hidden window can occasionally report an empty layout on
  // its very first printToPDF; a blank PDF is far smaller than any real page.
  for (const settleMs of [250, 500, 900]) {
    pdf = await printOnce(html, settleMs);
    if (!expectContent || (pdf && pdf.length > 2500)) break;
  }
  await fsp.writeFile(target, pdf);
  return pdf.length;
}

ipcMain.handle('export:pdf', async (_e, payload) => {
  try {
    let target = process.env.QMD_AUTOMATION === '1' && payload && payload.targetPath;
    const defaultName = (payload && payload.defaultName) || '未命名.pdf';
    if (!target) {
      let defaultDir = payload && payload.baseDir;
      if (!defaultDir || !fs.existsSync(defaultDir)) defaultDir = app.getPath('documents');
      const r = await dialog.showSaveDialog(win, {
        title: '导出为 PDF',
        defaultPath: path.join(defaultDir, defaultName),
        filters: [{ name: 'PDF 文档', extensions: ['pdf'] }]
      });
      if (r.canceled || !r.filePath) return null;
      target = r.filePath;
    }
    const bytes = await renderPdf(payload || {}, target);
    return { path: target, name: path.basename(target), bytes };
  } catch (err) {
    return { error: err.message };
  }
});

const HTML_MIME = { '.png': 'image/png', '.jpg': 'image/jpeg', '.jpeg': 'image/jpeg', '.gif': 'image/gif', '.webp': 'image/webp', '.svg': 'image/svg+xml', '.bmp': 'image/bmp' };

// Embed locally referenced images as data URLs so the exported HTML is portable.
async function inlineLocalImages(html) {
  const re = /(<img\b[^>]*?\bsrc=")(file:[^"]+)(")/gi;
  const found = [];
  let m;
  while ((m = re.exec(html))) found.push({ full: m[0], pre: m[1], url: m[2], post: m[3] });
  if (!found.length) return html;
  let out = html;
  for (const it of found) {
    try {
      const p = fileURLToPath(it.url);
      const st = await fsp.stat(p);
      if (!st.isFile() || st.size > 12 * 1024 * 1024) continue;
      const buf = await fsp.readFile(p);
      const mime = HTML_MIME[path.extname(p).toLowerCase()] || 'image/png';
      const dataUrl = 'data:' + mime + ';base64,' + buf.toString('base64');
      out = out.replace(it.full, () => it.pre + dataUrl + it.post);
    } catch (e) {}
  }
  return out;
}

// Drop editor-only attributes so the exported page is inert static markup.
function sanitizeExportHtml(html) {
  return html
    .replace(/\scontenteditable="[^"]*"/gi, '')
    .replace(/<input\b[^>]*>/gi, (tag) => (/\btype="checkbox"/i.test(tag) && !/\bdisabled\b/i.test(tag) ? tag.replace(/\s*\/?>$/, ' disabled>') : tag));
}

ipcMain.handle('export:html', async (_e, payload) => {
  try {
    let target = process.env.QMD_AUTOMATION === '1' && payload && payload.targetPath;
    const defaultName = (payload && payload.defaultName) || '未命名.html';
    if (!target) {
      let defaultDir = payload && payload.baseDir;
      if (!defaultDir || !fs.existsSync(defaultDir)) defaultDir = app.getPath('documents');
      const r = await dialog.showSaveDialog(win, {
        title: '导出为 HTML',
        defaultPath: path.join(defaultDir, defaultName),
        filters: [{ name: 'HTML 文档', extensions: ['html', 'htm'] }]
      });
      if (r.canceled || !r.filePath) return null;
      target = r.filePath;
    }
    const body = await inlineLocalImages(sanitizeExportHtml((payload && payload.html) || ''));
    const html = buildHtmlExport({
      html: body,
      title: (payload && payload.title) || '流明',
      baseDir: (payload && payload.baseDir) || ''
    });
    await fsp.writeFile(target, html, 'utf8');
    return { path: target, name: path.basename(target), bytes: Buffer.byteLength(html, 'utf8') };
  } catch (err) {
    return { error: err.message };
  }
});

/* ---------- folder workspace ---------- */

const DOC_EXT = new Set(['.md', '.markdown', '.mdown', '.txt']);
const SKIP_DIRS = new Set(['node_modules', '.git', '.svn', '.hg', '.idea', '.vscode']);
const TREE_LIMIT = 3000;

function isHiddenName(name) {
  return name.startsWith('.') || name.startsWith('~$');
}

function checkEntryName(name) {
  if (typeof name !== 'string') throw new Error('名称无效');
  name = name.trim();
  if (!name) throw new Error('名称不能为空');
  if (/[\\/:*?"<>|]/.test(name)) throw new Error('名称不能包含 \\ / : * ? " < > |');
  if (name === '.' || name === '..') throw new Error('名称无效');
  if (isHiddenName(name)) throw new Error('名称不能以 . 或 ~$ 开头');
  return name;
}

async function readTree(dir, depth, budget) {
  if (depth > 8 || budget.n <= 0) return [];
  let entries;
  try { entries = await fsp.readdir(dir, { withFileTypes: true }); } catch (err) { return []; }
  const dirs = [], files = [];
  for (const ent of entries) {
    if (budget.n <= 0) break;
    const name = ent.name;
    if (isHiddenName(name)) continue;
    const full = path.join(dir, name);
    if (ent.isDirectory()) {
      if (SKIP_DIRS.has(name) || /\.assets$/i.test(name)) continue;
      budget.n--;
      dirs.push({ type: 'dir', name, path: full, children: await readTree(full, depth + 1, budget) });
    } else if (ent.isFile()) {
      if (!DOC_EXT.has(path.extname(name).toLowerCase())) continue;
      budget.n--;
      files.push({ type: 'file', name, path: full });
    }
  }
  const cmp = (a, b) => a.name.localeCompare(b.name, 'zh-Hans-CN', { numeric: true, sensitivity: 'base' });
  dirs.sort(cmp);
  files.sort(cmp);
  return dirs.concat(files);
}

async function listFolder(dir) {
  const st = await fsp.stat(dir);
  if (!st.isDirectory()) throw new Error('不是文件夹');
  return { path: dir, name: path.basename(dir), tree: await readTree(dir, 0, { n: TREE_LIMIT }) };
}

ipcMain.handle('folder:open-dialog', async () => {
  const r = await dialog.showOpenDialog(win, { title: '打开文件夹', properties: ['openDirectory'] });
  if (r.canceled || !r.filePaths[0]) return null;
  try { return await listFolder(r.filePaths[0]); } catch (err) { return { error: err.message }; }
});

ipcMain.handle('folder:list', async (_e, dir) => {
  try { return await listFolder(dir); } catch (err) { return { error: err.message }; }
});

ipcMain.handle('folder:create-file', async (_e, { dir, name }) => {
  try {
    let n = checkEntryName(name);
    if (!DOC_EXT.has(path.extname(n).toLowerCase())) n += '.md';
    const full = path.join(dir, n);
    if (fs.existsSync(full)) return { error: '已存在同名文件或文件夹' };
    await fsp.writeFile(full, '', 'utf8');
    return { path: full, name: n };
  } catch (err) { return { error: err.message }; }
});

ipcMain.handle('folder:create-dir', async (_e, { dir, name }) => {
  try {
    const n = checkEntryName(name);
    const full = path.join(dir, n);
    if (fs.existsSync(full)) return { error: '已存在同名文件或文件夹' };
    await fsp.mkdir(full);
    return { path: full, name: n };
  } catch (err) { return { error: err.message }; }
});

ipcMain.handle('folder:rename', async (_e, { path: oldPath, name }) => {
  try {
    if (!oldPath || !path.isAbsolute(oldPath)) return { error: '路径无效' };
    let n = checkEntryName(name);
    const isDir = (await fsp.stat(oldPath)).isDirectory();
    if (!isDir) {
      const oldExt = path.extname(oldPath);
      const newExt = path.extname(n);
      if (newExt.toLowerCase() !== oldExt.toLowerCase() && !DOC_EXT.has(newExt.toLowerCase())) n += oldExt;
    }
    const newPath = path.join(path.dirname(oldPath), n);
    if (newPath === oldPath) return { path: newPath, name: n, isDir };
    if (fs.existsSync(newPath)) return { error: '已存在同名文件或文件夹' };
    await fsp.rename(oldPath, newPath);
    return { path: newPath, name: n, isDir };
  } catch (err) { return { error: err.message }; }
});

ipcMain.handle('folder:remove', async (_e, target) => {
  try {
    if (!target || !path.isAbsolute(target)) return { error: '路径无效' };
    await shell.trashItem(target);
    return { ok: true };
  } catch (err) { return { error: err.message }; }
});

ipcMain.handle('shell:open-external', (_e, url) => {
  if (/^https?:/i.test(url)) shell.openExternal(url);
});

ipcMain.handle('app:welcome-path', () => path.join(__dirname, 'sample', 'welcome.md'));

app.whenReady().then(() => {
  app.setAppUserModelId('com.lumen.markdown');
  buildMenu();
  createWindow();

  // Automation / screenshot hook: QMD_SHOT=<js file> QMD_SHOT_OUT=<dir>
  if (process.env.QMD_SHOT && win) {
    win.webContents.once('did-finish-load', async () => {
      try {
        const runner = require(path.resolve(process.env.QMD_SHOT));
        await runner({ win, app, path, fs });
      } catch (err) {
        console.error('[shot] failed:', err);
      } finally {
        setTimeout(() => app.exit(0), 300);
      }
    });
  }
});

app.on('window-all-closed', () => { if (process.platform !== 'darwin') app.quit(); });
app.on('activate', () => { if (BrowserWindow.getAllWindows().length === 0) createWindow(); });
