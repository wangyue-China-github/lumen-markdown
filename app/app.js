/* Lumen — application shell */
(function () {
  'use strict';

  window.addEventListener('error', function (e) {
    console.error('[window error]', e.message, (e.filename || '').split('/').pop() + ':' + e.lineno, e.error && e.error.stack ? e.error.stack.split('\n')[1] : '');
  });
  window.addEventListener('unhandledrejection', function (e) {
    console.error('[unhandled rejection]', e.reason && (e.reason.stack || e.reason.message) || e.reason);
  });

  var $ = function (s) { return document.querySelector(s); };
  var $$ = function (s) { return Array.prototype.slice.call(document.querySelectorAll(s)); };

  var els = {
    html: document.documentElement,
    editor: $('#editor'),
    source: $('#source'),
    paper: $('#paper'),
    scroll: $('#editor-scroll'),
    docName: $('#doc-name'),
    dirtyDot: $('#dirty-dot'),
    outline: $('#outline'),
    outlineList: $('#outline-list'),
    outlineCount: $('#outline-count'),
    sideTabs: $('#side-tabs'),
    filesPanel: $('#files-panel'),
    filesCount: $('#files-count'),
    filesEmpty: $('#files-empty'),
    folderHead: $('#folder-head'),
    folderName: $('#folder-name'),
    folderLabel: $('#folder-label'),
    fileTree: $('#file-tree'),
    btnNewFile: $('#btn-new-file'),
    btnNewDir: $('#btn-new-dir'),
    btnRefreshTree: $('#btn-refresh-tree'),
    btnSwitchFolder: $('#btn-switch-folder'),
    btnOpenFolder: $('#btn-open-folder'),
    bubble: $('#bubble'),
    insertMenu: $('#insert-menu'),
    exportMenu: $('#export-menu'),
    btnInsert: $('#btn-insert'),
    btnOutline: $('#btn-outline'),
    btnTheme: $('#btn-theme'),
    btnExport: $('#btn-export'),
    winMin: $('#win-min'), winMax: $('#win-max'), winClose: $('#win-close'),
    stWords: $('#st-words'), stChars: $('#st-chars'), stMin: $('#st-min'), stMode: $('#st-mode'),
    stSave: $('#st-save'), stSaveText: $('#st-save-text'),
    modalMask: $('#modal-mask'), modalTitle: $('#modal-title'), modalBody: $('#modal-body'), modalActions: $('#modal-actions'),
    toast: $('#toast')
  };

  var state = {
    path: null, name: '未命名.md', dirty: false, mode: 'wysiwyg',
    theme: 'light', outlineOpen: true, zoom: 1, savedAt: null, loading: false, sourceDirty: false,
    sideTab: 'outline', workspace: null, tree: []
  };
  var collapsedDirs = {};
  var editor = null;
  var lastSel = null;
  var modalResolver = null;
  var toastTimer = 0;
  var recentCmd = {};

  /* ============================ helpers ============================ */

  function setDirty(v) {
    if (state.dirty === v) return;
    state.dirty = v;
    qmd.doc.setState({ path: state.path, dirty: v });
    refreshTitle();
    refreshSaveState();
  }

  function refreshTitle() {
    els.docName.textContent = state.name;
    els.dirtyDot.hidden = !state.dirty;
    document.title = (state.dirty ? '● ' : '') + state.name + ' — 流明';
  }

  function refreshSaveState() {
    var el = els.stSave, txt = els.stSaveText;
    el.classList.remove('saved', 'dirty', 'error');
    if (state.dirty) {
      el.classList.add('dirty');
      txt.textContent = '有未保存的更改';
    } else if (state.savedAt) {
      el.classList.add('saved');
      var d = state.savedAt;
      var hh = String(d.getHours()).padStart(2, '0');
      var mm = String(d.getMinutes()).padStart(2, '0');
      txt.textContent = '已保存 ' + hh + ':' + mm;
    } else {
      txt.textContent = state.path ? '已保存' : '新文档';
    }
  }

  function statsFromMarkdown(md) {
    var text = md.replace(/^```.*$/gm, '').replace(/[#>*`~_\[\]|]/g, ' ');
    var cjk = (text.match(/[\u3400-\u9FFF\uF900-\uFAFF\u3040-\u30FF]/g) || []).length;
    var words = (text.replace(/[\u3400-\u9FFF\uF900-\uFAFF\u3040-\u30FF]/g, ' ').match(/[A-Za-z0-9]+(?:['’-][A-Za-z0-9]+)*/g) || []).length;
    return { count: cjk + words, chars: text.replace(/\s+/g, '').length, minutes: Math.max(1, Math.round(cjk / 400 + words / 220)) };
  }

  function updateStats() {
    var s = state.mode === 'source' ? statsFromMarkdown(els.source.value) : editor.getStats();
    els.stWords.textContent = s.count;
    els.stChars.textContent = s.chars;
    els.stMin.textContent = s.minutes;
  }

  function toast(msg) {
    els.toast.textContent = msg;
    els.toast.hidden = false;
    clearTimeout(toastTimer);
    toastTimer = setTimeout(function () { els.toast.hidden = true; }, 2000);
  }

  /* ============================ modal ============================ */

  function openModal(opts) {
    return new Promise(function (resolve) {
      modalResolver = resolve;
      els.modalTitle.textContent = opts.title || '';
      els.modalBody.innerHTML = '';
      if (opts.message) {
        var p = document.createElement('p');
        p.textContent = opts.message;
        els.modalBody.appendChild(p);
      }
      var inputEl = null;
      if (opts.input) {
        inputEl = document.createElement('input');
        inputEl.type = 'text';
        inputEl.value = opts.value || '';
        inputEl.placeholder = opts.placeholder || '';
        inputEl.spellcheck = false;
        els.modalBody.appendChild(inputEl);
      }
      els.modalActions.innerHTML = '';
      (opts.buttons || [{ label: '确定', value: 'ok', kind: 'primary' }]).forEach(function (b) {
        var btn = document.createElement('button');
        btn.textContent = b.label;
        if (b.kind) btn.className = b.kind;
        btn.addEventListener('click', function () {
          closeModal(inputEl ? inputEl.value.trim() : b.value);
        });
        els.modalActions.appendChild(btn);
      });
      els.modalMask.hidden = false;
      els.modalMask._inputEl = inputEl;
      setTimeout(function () {
        if (inputEl) { inputEl.focus(); inputEl.select(); }
        else {
          var p2 = els.modalActions.querySelector('.primary') || els.modalActions.querySelector('button');
          if (p2) p2.focus();
        }
      }, 0);
    });
  }

  function closeModal(value) {
    if (!modalResolver) return;
    var r = modalResolver;
    modalResolver = null;
    els.modalMask.hidden = true;
    els.modalMask._inputEl = null;
    r(value);
  }

  function promptModal(opts) {
    return openModal({
      title: opts.title, message: opts.message, input: true, value: opts.value || '', placeholder: opts.placeholder,
      buttons: [
        { label: '取消', value: null },
        { label: opts.okText || '确定', value: 'ok', kind: 'primary' }
      ]
    });
  }

  function confirmModal(opts) {
    return openModal({ title: opts.title, message: opts.message, buttons: opts.buttons });
  }

  /* ============================ document lifecycle ============================ */

  function refreshAll() {
    refreshTitle();
    refreshSaveState();
    updateStats();
    renderOutline();
  }

  function setDoc(info) {
    state.loading = true;
    state.path = info.path || null;
    state.name = info.name || '未命名.md';
    state.dirty = false;
    state.savedAt = null;
    state.sourceDirty = false;
    if (state.mode !== 'wysiwyg') {
      setMode('wysiwyg', true);
    }
    editor.setMarkdown(info.content || '', state.path, state.path ? qmd.path.dirname(state.path) : '');
    state.loading = false;
    qmd.doc.setState({ path: state.path, dirty: false });
    els.scroll.scrollTop = 0;
    lastSel = null;
    refreshAll();
    updateActiveFileRow();
    hideBubble();
  }

  async function confirmDiscard() {
    if (!state.dirty) return true;
    var res = await confirmModal({
      title: '保存更改？',
      message: '“' + state.name + '” 有尚未保存的更改。如果不保存，这些更改将会丢失。',
      buttons: [
        { label: '取消', value: 'cancel' },
        { label: '不保存', value: 'discard', kind: 'danger' },
        { label: '保存', value: 'save', kind: 'primary' }
      ]
    });
    if (res === 'save') return await saveDoc(false);
    return res === 'discard';
  }

  async function newDoc() {
    if (!(await confirmDiscard())) return;
    setDoc({ path: null, name: '未命名.md', content: '' });
    editor.focus();
  }

  async function openDoc() {
    if (!(await confirmDiscard())) return;
    var r = await qmd.doc.openDialog();
    if (r && !r.error) setDoc({ path: r.path, name: r.name, content: r.content });
    else if (r && r.error) toast('打开失败：' + r.error);
  }

  async function openPath(p) {
    if (!(await confirmDiscard())) return false;
    var r = await qmd.doc.read(p);
    if (r && !r.error) { setDoc({ path: r.path, name: r.name, content: r.content }); return true; }
    toast('无法打开文件');
    return false;
  }

  async function saveDoc(saveAs) {
    var content = state.mode === 'source' ? els.source.value : editor.getMarkdown();
    try {
      var r = await qmd.doc.save({ path: state.path, content: content, saveAs: !!saveAs });
      if (!r) return false;
      var pathChanged = r.path !== state.path;
      state.path = r.path;
      state.name = r.name;
      state.savedAt = new Date();
      state.dirty = false;
      state.sourceDirty = false;
      if (pathChanged) {
        editor.setDocInfo(state.path, qmd.path.dirname(state.path));
        editor.resolveImages();
      }
      qmd.doc.setState({ path: state.path, dirty: false });
      refreshTitle();
      refreshSaveState();
      if (state.workspace && isUnder(state.path, state.workspace.path)) refreshTree();
      toast('已保存 · ' + state.name);
      return true;
    } catch (err) {
      els.stSave.classList.add('error');
      toast('保存失败：' + (err && err.message ? err.message : err));
      return false;
    }
  }

  /* ============================ export (PDF / HTML) ============================ */

  var exporting = false;
  function exportPayload(ext) {
    var stem = state.path ? qmd.path.stem(state.path) : state.name.replace(/\.(md|markdown|mdown|txt)$/i, '');
    return {
      html: els.editor.innerHTML,
      title: state.name,
      baseDir: state.path ? qmd.path.dirname(state.path) : '',
      defaultName: (stem || '未命名') + '.' + ext
    };
  }

  async function exportPdf(opts) {
    if (exporting) return false;
    exporting = true;
    try {
      if (state.mode === 'source') setMode('wysiwyg');
      var payload = exportPayload('pdf');
      if (opts && opts.targetPath) payload.targetPath = opts.targetPath;
      var r = await qmd.export.pdf(payload);
      if (!r) return false;
      if (r.error) { toast('导出失败：' + r.error); return false; }
      state.lastExport = r.path;
      toast('已导出 PDF · ' + r.name);
      return true;
    } catch (err) {
      toast('导出失败：' + (err && err.message ? err.message : err));
      return false;
    } finally {
      exporting = false;
    }
  }

  async function exportHtml(opts) {
    if (exporting) return false;
    exporting = true;
    try {
      if (state.mode === 'source') setMode('wysiwyg');
      var payload = exportPayload('html');
      if (opts && opts.targetPath) payload.targetPath = opts.targetPath;
      var r = await qmd.export.html(payload);
      if (!r) return false;
      if (r.error) { toast('导出失败：' + r.error); return false; }
      state.lastExport = r.path;
      toast('已导出 HTML · ' + r.name);
      return true;
    } catch (err) {
      toast('导出失败：' + (err && err.message ? err.message : err));
      return false;
    } finally {
      exporting = false;
    }
  }

  /* ============================ mode ============================ */

  function autosizeSource() {
    els.source.style.height = 'auto';
    els.source.style.height = Math.max(420, els.source.scrollHeight) + 'px';
  }

  function setMode(mode, force) {
    if (!force && state.mode === mode) return;
    var prev = state.mode;
    if (mode === 'source') {
      if (prev === 'wysiwyg') {
        els.source.value = editor.getMarkdown();
        state.sourceDirty = false;
        els.source.setSelectionRange(0, 0);
      }
      els.source.hidden = false;
      els.editor.hidden = true;
      els.paper.dataset.mode = 'source';
      autosizeSource();
    } else {
      els.source.hidden = true;
      els.editor.hidden = false;
      els.paper.dataset.mode = '';
      if (prev === 'source' && state.sourceDirty) {
        state.loading = true;
        editor.setMarkdown(els.source.value, state.path, state.path ? qmd.path.dirname(state.path) : '');
        state.loading = false;
      }
    }
    state.mode = mode;
    $$('.mode-btn').forEach(function (b) { b.classList.toggle('active', b.dataset.mode === mode); });
    els.stMode.textContent = mode === 'source' ? '源码模式' : '所见即所得';
    hideBubble();
    hideInsertMenu();
    updateStats();
    renderOutline();
  }

  /* ============================ outline ============================ */

  function currentHeadings() {
    if (state.mode === 'source') {
      var out = [];
      els.source.value.split('\n').forEach(function (line, idx) {
        var m = /^(#{1,6})\s+(.*?)\s*#*\s*$/.exec(line);
        if (m) out.push({ level: m[1].length, text: m[2] || '未命名标题', line: idx });
      });
      return out;
    }
    return editor.getHeadings();
  }

  function renderOutline() {
    var hs = currentHeadings();
    els.outlineCount.textContent = hs.length;
    els.outlineList.innerHTML = '';
    activeIdx = -1;
    if (!hs.length) {
      var empty = document.createElement('div');
      empty.className = 'outline-empty';
      empty.innerHTML = '<b>◌</b>还没有标题<br>输入 <code># </code> 开始构建文档结构';
      els.outlineList.appendChild(empty);
      return;
    }
    hs.forEach(function (h, i) {
      var btn = document.createElement('button');
      btn.className = 'outline-item lv' + h.level;
      btn.style.setProperty('--indent', String(Math.min(h.level - 1, 4)));
      btn.textContent = h.text;
      btn.title = h.text;
      btn.addEventListener('click', function () { jumpToHeading(h); });
      els.outlineList.appendChild(btn);
    });
    updateActiveHeading();
  }

  function jumpToHeading(h) {
    if (state.mode === 'source') {
      var lines = els.source.value.split('\n');
      var pos = 0;
      for (var i = 0; i < h.line; i++) pos += lines[i].length + 1;
      els.source.focus();
      els.source.setSelectionRange(pos, pos + lines[h.line].length);
      var lh = parseFloat(getComputedStyle(els.source).lineHeight) || 26;
      els.source.scrollTop = 0;
      els.scroll.scrollTop = Math.max(0, 44 + h.line * lh - 80);
      return;
    }
    if (!h.el) return;
    var top = h.el.getBoundingClientRect().top - els.scroll.getBoundingClientRect().top + els.scroll.scrollTop - 46;
    els.scroll.scrollTo({ top: Math.max(0, top), behavior: 'smooth' });
  }

  var activeIdx = -1;
  function setActiveOutline(idx) {
    if (idx === activeIdx) return;
    activeIdx = idx;
    var items = els.outlineList.querySelectorAll('.outline-item');
    for (var i = 0; i < items.length; i++) items[i].classList.toggle('active', i === idx);
    if (idx >= 0 && items[idx]) {
      var it = items[idx];
      var list = els.outlineList;
      var top = it.offsetTop, bottom = top + it.offsetHeight;
      if (top < list.scrollTop + 8) list.scrollTop = top - 8;
      else if (bottom > list.scrollTop + list.clientHeight - 8) list.scrollTop = bottom - list.clientHeight + 8;
    }
  }

  function updateActiveHeading() {
    var hs = currentHeadings();
    if (!hs.length) { setActiveOutline(-1); return; }
    if (state.mode === 'source') {
      var caretLine = els.source.value.slice(0, els.source.selectionStart || 0).split('\n').length - 1;
      var idx = -1;
      hs.forEach(function (h, i) { if (h.line <= caretLine) idx = i; });
      setActiveOutline(idx);
      return;
    }
    var top = els.scroll.getBoundingClientRect().top + 110;
    var idx2 = 0;
    hs.forEach(function (h, i) {
      if (h.el && h.el.getBoundingClientRect().top <= top) idx2 = i;
    });
    if (els.scroll.scrollTop + els.scroll.clientHeight >= els.scroll.scrollHeight - 4) idx2 = hs.length - 1;
    setActiveOutline(idx2);
  }

  function toggleOutline() {
    state.outlineOpen = !state.outlineOpen;
    els.outline.classList.toggle('collapsed', !state.outlineOpen);
    els.btnOutline.classList.toggle('active', state.outlineOpen);
    localStorage.setItem('lumen.outline', state.outlineOpen ? '1' : '0');
  }

  /* ============================ folder workspace ============================ */

  var ICON = {
    caret: '<svg viewBox="0 0 24 24" width="10" height="10" fill="none" stroke="currentColor" stroke-width="2.6" stroke-linecap="round" stroke-linejoin="round"><polyline points="9 6 15 12 9 18"/></svg>',
    folder: '<svg viewBox="0 0 24 24" width="16" height="16" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><path d="M3 6.8A1.8 1.8 0 0 1 4.8 5h4l1.7 1.8h8.7A1.8 1.8 0 0 1 21 8.6v8.6a1.8 1.8 0 0 1-1.8 1.8H4.8A1.8 1.8 0 0 1 3 17.2z"/></svg>',
    folderOpen: '<svg viewBox="0 0 24 24" width="16" height="16" fill="currentColor" fill-opacity=".16" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><path d="M3 6.8A1.8 1.8 0 0 1 4.8 5h4l1.7 1.8h8.7A1.8 1.8 0 0 1 21 8.6v8.6a1.8 1.8 0 0 1-1.8 1.8H4.8A1.8 1.8 0 0 1 3 17.2z"/></svg>',
    file: '<svg viewBox="0 0 24 24" width="15" height="15" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><path d="M7 3.5h6.5L18.5 8.5V19a1.5 1.5 0 0 1-1.5 1.5H7A1.5 1.5 0 0 1 5.5 19V5A1.5 1.5 0 0 1 7 3.5z"/><path d="M13.5 3.5v5h5"/></svg>',
    plus: '<svg viewBox="0 0 24 24" width="13" height="13" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round"><path d="M12 5v14M5 12h14"/></svg>',
    pencil: '<svg viewBox="0 0 24 24" width="13" height="13" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round"><path d="M4 20h4l10.5-10.5a2.1 2.1 0 0 0-3-3L5 17v3z"/><path d="m13.5 7.5 3 3"/></svg>',
    trash: '<svg viewBox="0 0 24 24" width="13" height="13" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round"><path d="M4.5 6.5h15M9.5 6.5V4.8a1 1 0 0 1 1-1h3a1 1 0 0 1 1 1v1.7M6.5 6.5l.9 12.2a1.6 1.6 0 0 0 1.6 1.5h6a1.6 1.6 0 0 0 1.6-1.5l.9-12.2"/></svg>'
  };

  function normPath(p) { return String(p || '').replace(/\\/g, '/').replace(/\/+$/, ''); }
  function samePath(a, b) {
    return !!a && !!b && normPath(a).toLowerCase() === normPath(b).toLowerCase();
  }
  function isUnder(target, dir) {
    if (!target || !dir) return false;
    var t = normPath(target).toLowerCase(), d = normPath(dir).toLowerCase();
    return t === d || t.indexOf(d + '/') === 0;
  }
  function rebasePath(target, oldBase, newBase) {
    if (!target) return null;
    if (samePath(target, oldBase)) return newBase;
    if (isUnder(target, oldBase)) return newBase.replace(/[\\/]+$/, '') + target.slice(oldBase.length);
    return null;
  }

  function setSideTab(tab, persist) {
    state.sideTab = tab === 'files' ? 'files' : 'outline';
    $$('.side-tab').forEach(function (b) { b.classList.toggle('active', b.dataset.side === state.sideTab); });
    var files = state.sideTab === 'files';
    els.outlineList.hidden = files;
    els.filesPanel.hidden = !files;
    els.outlineCount.hidden = files;
    els.filesCount.hidden = !files;
    if (persist !== false) localStorage.setItem('lumen.sideTab', state.sideTab);
    if (files) updateActiveFileRow();
  }

  function countFiles(nodes) {
    var n = 0;
    (nodes || []).forEach(function (x) { n += x.type === 'file' ? 1 : countFiles(x.children); });
    return n;
  }

  function applyWorkspace(r, activate) {
    var prev = state.workspace && state.workspace.path;
    if (!samePath(prev, r.path)) collapsedDirs = {};
    state.workspace = { path: r.path, name: r.name };
    state.tree = r.tree || [];
    try { localStorage.setItem('lumen.folder', r.path); } catch (e) {}
    if (!els.folderHead) return;
    if (activate !== false) {
      if (!state.outlineOpen) toggleOutline();
      setSideTab('files');
    }
    renderTree();
  }

  async function openFolderDialog() {
    var r = await qmd.folder.openDialog();
    if (!r) return false;
    if (r.error) { toast('打开文件夹失败：' + r.error); return false; }
    applyWorkspace(r);
    return true;
  }

  async function openFolderPath(p) {
    var r = await qmd.folder.list(p);
    if (!r || r.error) { toast('无法读取文件夹'); return false; }
    applyWorkspace(r);
    return true;
  }

  async function refreshTree() {
    if (!state.workspace) return false;
    var r = await qmd.folder.list(state.workspace.path);
    if (!r || r.error) {
      if (r && r.error) toast('文件夹已无法访问，已关闭工作区');
      state.workspace = null;
      state.tree = [];
      collapsedDirs = {};
      try { localStorage.removeItem('lumen.folder'); } catch (e) {}
      renderTree();
      return false;
    }
    state.tree = r.tree || [];
    renderTree();
    return true;
  }

  function buildTreeRow(node, depth) {
    var isDir = node.type === 'dir';
    var row = document.createElement('div');
    row.className = 'ft-row ' + (isDir ? 'dir' : 'file');
    row.dataset.path = node.path;
    row.dataset.type = node.type;
    row.style.setProperty('--depth', String(Math.min(depth, 6)));
    row.setAttribute('role', 'treeitem');
    row.title = node.path;

    var isOpen = isDir && !collapsedDirs[node.path];
    if (isDir) row.classList.toggle('open', isOpen);
    else if (samePath(node.path, state.path)) row.classList.add('active');

    var caret = document.createElement('span');
    caret.className = 'ft-caret' + (isDir && !(node.children && node.children.length) ? ' empty' : '');
    if (isDir) caret.innerHTML = ICON.caret;
    row.appendChild(caret);

    var ic = document.createElement('span');
    ic.className = 'ft-ic';
    ic.innerHTML = isDir ? (isOpen ? ICON.folderOpen : ICON.folder) : ICON.file;
    row.appendChild(ic);

    var nm = document.createElement('span');
    nm.className = 'ft-name';
    nm.textContent = node.name;
    row.appendChild(nm);

    var acts = document.createElement('span');
    acts.className = 'ft-actions';
    acts.innerHTML =
      (isDir ? '<button data-act="newfile" title="在此新建文件">' + ICON.plus + '</button>' : '') +
      '<button data-act="rename" title="重命名">' + ICON.pencil + '</button>' +
      '<button data-act="delete" class="del" title="删除">' + ICON.trash + '</button>';
    row.appendChild(acts);
    return row;
  }

  function buildTreeNodes(nodes, depth) {
    var frag = document.createDocumentFragment();
    (nodes || []).forEach(function (node) {
      frag.appendChild(buildTreeRow(node, depth));
      if (node.type === 'dir' && !collapsedDirs[node.path] && node.children && node.children.length) {
        frag.appendChild(buildTreeNodes(node.children, depth + 1));
      }
    });
    return frag;
  }

  function renderTree() {
    if (!els.fileTree) return;
    els.filesCount.textContent = String(countFiles(state.tree));
    els.fileTree.innerHTML = '';
    if (!state.workspace) {
      els.folderHead.hidden = true;
      els.filesEmpty.hidden = false;
      els.fileTree.hidden = true;
      return;
    }
    els.fileTree.hidden = false;
    els.folderHead.hidden = false;
    els.filesEmpty.hidden = true;
    els.folderLabel.textContent = state.workspace.name;
    els.folderName.title = state.workspace.path;
    if (!state.tree.length) {
      var empty = document.createElement('div');
      empty.className = 'outline-empty';
      empty.innerHTML = '<b>◌</b>还没有 Markdown 文档<br>点击上方 <code>+</code> 新建文件';
      els.fileTree.appendChild(empty);
      return;
    }
    els.fileTree.appendChild(buildTreeNodes(state.tree, 0));
  }

  function updateActiveFileRow() {
    if (!els.fileTree) return;
    var rows = els.fileTree.querySelectorAll('.ft-row.file');
    for (var i = 0; i < rows.length; i++) rows[i].classList.toggle('active', samePath(rows[i].dataset.path, state.path));
  }

  function onTreeClick(e) {
    var row = e.target.closest('.ft-row');
    if (!row) return;
    var p = row.dataset.path;
    var isDir = row.dataset.type === 'dir';
    var act = e.target.closest('button[data-act]');
    if (act) {
      var kind = act.dataset.act;
      if (kind === 'newfile') createFileIn(p);
      else if (kind === 'rename') renameEntry(p, isDir);
      else if (kind === 'delete') deleteEntry(p, isDir);
      return;
    }
    if (isDir) {
      if (collapsedDirs[p]) delete collapsedDirs[p]; else collapsedDirs[p] = true;
      renderTree();
    } else {
      if (samePath(p, state.path)) return;
      openPath(p);
    }
  }

  async function createFileIn(dir) {
    if (!state.workspace || !dir) return;
    var where = samePath(dir, state.workspace.path) ? state.workspace.name : qmd.path.basename(dir);
    var name = await promptModal({
      title: '新建文件',
      message: '在 “' + where + '” 中新建 Markdown 文件',
      placeholder: '例如：读书笔记.md',
      okText: '创建'
    });
    if (name === null || name === undefined) return;
    var r = await qmd.folder.createFile(dir, name);
    if (!r || r.error) { toast('新建失败：' + (r && r.error ? r.error : '未知错误')); return; }
    if (!samePath(dir, state.workspace.path)) delete collapsedDirs[dir];
    await refreshTree();
    toast('已创建 · ' + r.name);
    await openPath(r.path);
  }

  async function createDirIn() {
    if (!state.workspace) return;
    var name = await promptModal({
      title: '新建文件夹',
      message: '在 “' + state.workspace.name + '” 中新建文件夹',
      placeholder: '例如：笔记',
      okText: '创建'
    });
    if (name === null || name === undefined) return;
    var r = await qmd.folder.createDir(state.workspace.path, name);
    if (!r || r.error) { toast('新建失败：' + (r && r.error ? r.error : '未知错误')); return; }
    await refreshTree();
    toast('已创建文件夹 · ' + r.name);
  }

  async function renameEntry(p, isDir) {
    if (!state.workspace) return;
    var oldName = qmd.path.basename(p);
    var name = await promptModal({
      title: isDir ? '重命名文件夹' : '重命名文件',
      message: '为 “' + oldName + '” 输入新名称',
      value: oldName,
      okText: '重命名'
    });
    if (name === null || name === undefined) return;
    if (name === oldName) return;
    var r = await qmd.folder.rename(p, name);
    if (!r || r.error) { toast('重命名失败：' + (r && r.error ? r.error : '未知错误')); return; }
    if (r.path && r.path !== p) {
      var moved = [];
      Object.keys(collapsedDirs).forEach(function (k) {
        var nk = rebasePath(k, p, r.path);
        if (nk) moved.push([k, nk]);
      });
      moved.forEach(function (pair) { collapsedDirs[pair[1]] = collapsedDirs[pair[0]]; delete collapsedDirs[pair[0]]; });
      var rebased = rebasePath(state.path, p, r.path);
      if (rebased) {
        state.path = rebased;
        state.name = qmd.path.basename(rebased);
        editor.setDocInfo(state.path, qmd.path.dirname(state.path));
        editor.resolveImages();
        qmd.doc.setState({ path: state.path, dirty: state.dirty });
        refreshTitle();
      }
    }
    await refreshTree();
    updateActiveFileRow();
    toast('已重命名 · ' + r.name);
  }

  async function deleteEntry(p, isDir) {
    if (!state.workspace) return;
    var name = qmd.path.basename(p);
    var res = await confirmModal({
      title: isDir ? '删除文件夹' : '删除文件',
      message: '将 “' + name + '” 移到回收站？' + (isDir ? '文件夹内的所有内容会一并移除。' : ''),
      buttons: [
        { label: '取消', value: null },
        { label: '移到回收站', value: 'ok', kind: 'danger' }
      ]
    });
    if (res !== 'ok') return;
    var r = await qmd.folder.remove(p);
    if (!r || r.error) {
      toast('删除失败：' + (r && r.error ? r.error : '未知错误'));
      await refreshTree();
      return;
    }
    delete collapsedDirs[p];
    if (state.path && isUnder(state.path, p)) {
      setDoc({ path: null, name: '未命名.md', content: '' });
      editor.focus();
    }
    await refreshTree();
    toast('已移到回收站 · ' + name);
  }

  /* ============================ theme & zoom ============================ */

  function applyTheme(t) {
    state.theme = t;
    els.html.setAttribute('data-theme', t);
    localStorage.setItem('lumen.theme', t);
  }
  function toggleTheme() { applyTheme(state.theme === 'dark' ? 'light' : 'dark'); }

  var ZOOMS = [0.85, 0.9, 0.95, 1, 1.08, 1.16, 1.25, 1.35];
  function applyZoom() {
    els.paper.style.zoom = String(state.zoom);
    localStorage.setItem('lumen.zoom', String(state.zoom));
  }
  function zoomStep(dir) {
    var i = ZOOMS.indexOf(state.zoom);
    if (i === -1) {
      // snap to nearest
      i = 0;
      ZOOMS.forEach(function (z, k) { if (Math.abs(z - state.zoom) < Math.abs(ZOOMS[i] - state.zoom)) i = k; });
    }
    state.zoom = ZOOMS[Math.max(0, Math.min(ZOOMS.length - 1, i + dir))];
    applyZoom();
    toast('缩放 ' + Math.round(state.zoom * 100) + '%');
  }
  function zoomReset() { state.zoom = 1; applyZoom(); }

  /* ============================ formatting & bubble ============================ */

  function ensureEditorSelection() {
    editor.focus();
    var r = editor.currentRange();
    if (!r) {
      if (lastSel) editor.restoreSel(lastSel);
      else editor.focusEnd();
    }
  }

  function withEditor(fn) {
    if (state.mode !== 'wysiwyg') return;
    ensureEditorSelection();
    fn();
    updateBubble();
  }

  function hideBubble() { els.bubble.hidden = true; }

  function updateBubble() {
    if (state.mode !== 'wysiwyg' || modalResolver) { hideBubble(); return; }
    var r = editor.currentRange();
    if (!r) { hideBubble(); return; }
    var st = editor.getState();
    if (r.collapsed || st.inCode || st.inTable || !st.active) { hideBubble(); return; }
    if (r.startContainer === r.endContainer && r.startContainer.nodeType === 1) { hideBubble(); return; }
    var rect = r.getBoundingClientRect();
    if (!rect || (rect.width === 0 && rect.height === 0)) { hideBubble(); return; }
    els.bubble.hidden = false;
    var bw = els.bubble.offsetWidth, bh = els.bubble.offsetHeight;
    var left = rect.left + rect.width / 2 - bw / 2;
    left = Math.max(10, Math.min(window.innerWidth - bw - 10, left));
    var top = rect.top - bh - 10;
    if (top < 54) top = rect.bottom + 10;
    els.bubble.style.left = left + 'px';
    els.bubble.style.top = top + 'px';
    els.bubble.querySelectorAll('button[data-cmd]').forEach(function (b) {
      var c = b.dataset.cmd;
      var on = false;
      if (c === 'bold') on = st.bold;
      else if (c === 'italic') on = st.italic;
      else if (c === 'strike') on = st.strike;
      else if (c === 'code') on = st.code;
      else if (c === 'link') on = st.link;
      else if (c === 'quote') on = st.quote;
      else if (c === 'h1') on = st.heading === 1;
      else if (c === 'h2') on = st.heading === 2;
      else if (c === 'h3') on = st.heading === 3;
      b.classList.toggle('active', on);
    });
  }

  function runFormatCommand(cmd) {
    if (state.mode !== 'wysiwyg') return;
    ensureEditorSelection();
    if (cmd === 'bold') editor.fmtBold();
    else if (cmd === 'italic') editor.fmtItalic();
    else if (cmd === 'strike') editor.fmtStrike();
    else if (cmd === 'code') editor.fmtCode();
    else if (cmd === 'quote') editor.toggleQuote();
    else if (cmd === 'h1' || cmd === 'h2' || cmd === 'h3') editor.setHeading(parseInt(cmd[1], 10));
    else if (cmd === 'link') { openLinkDialog(); return; }
    lastSel = editor.saveSel();
    updateBubble();
  }

  async function openLinkDialog() {
    var range = editor.currentRange();
    var existing = '';
    if (range) {
      var a = editor.closestInline(range.startContainer, 'a');
      if (a) existing = a.getAttribute('href') || '';
    }
    var saved = editor.saveSel();
    var url = await promptModal({
      title: existing ? '编辑链接' : '插入链接',
      message: existing ? '修改链接地址；清空地址并确定可移除链接。' : '为选中的文字添加链接。',
      placeholder: 'https://example.com',
      value: existing,
      okText: existing ? '更新' : '插入'
    });
    if (url === null) return;
    editor.focus();
    editor.restoreSel(saved);
    editor.fmtLink(url);
    lastSel = editor.saveSel();
  }

  /* ============================ images ============================ */

  function bufferToBase64(buf) {
    var bytes = new Uint8Array(buf);
    var bin = '';
    var chunk = 0x8000;
    for (var i = 0; i < bytes.length; i += chunk) {
      bin += String.fromCharCode.apply(null, bytes.subarray(i, i + chunk));
    }
    return btoa(bin);
  }

  async function placeImageFile(srcPath, name) {
    var saved = editor.saveSel();
    var res = await qmd.image.copyFile({ docPath: state.path, srcPath: srcPath });
    editor.focus();
    if (saved) editor.restoreSel(saved);
    var alt = name.replace(/\.[^.]+$/, '');
    if (res.rel) editor.insertImage({ rel: res.rel, abs: res.abs, alt: alt });
    else editor.insertImage({ dataUrl: res.dataUrl, alt: alt });
    lastSel = editor.saveSel();
  }

  async function insertImageFromPicker() {
    if (state.mode !== 'wysiwyg') { toast('请切换到所见即所得模式后插入图片'); return; }
    var picked = await qmd.image.pick();
    if (!picked) return;
    ensureEditorSelection();
    await placeImageFile(picked.path, picked.name);
    toast('已插入图片');
  }

  document.addEventListener('paste', async function (e) {
    if (state.mode !== 'wysiwyg' || modalResolver) return;
    var items = e.clipboardData ? Array.prototype.slice.call(e.clipboardData.items || []) : [];
    var imgItem = items.find(function (it) { return it.kind === 'file' && /^image\//.test(it.type); });
    if (!imgItem) return;
    e.preventDefault();
    var file = imgItem.getAsFile();
    if (!file) return;
    var ext = (file.type.split('/')[1] || 'png').replace('jpeg', 'jpg').replace('svg+xml', 'svg');
    try {
      var buf = await file.arrayBuffer();
      var data = bufferToBase64(buf);
      var saved = editor.saveSel();
      var res = await qmd.image.saveData({ docPath: state.path, data: data, ext: ext });
      editor.focus();
      if (saved) editor.restoreSel(saved);
      if (res.rel) editor.insertImage({ rel: res.rel, abs: res.abs, alt: 'image' });
      else editor.insertImage({ dataUrl: res.dataUrl, alt: 'image' });
      lastSel = editor.saveSel();
    } catch (err) {
      toast('粘贴图片失败');
    }
  });

  /* ============================ drag & drop ============================ */

  var IMG_EXT = /^(png|jpe?g|gif|webp|svg|bmp)$/i;
  var MD_EXT = /^(md|markdown|mdown|txt)$/i;
  var dragDepth = 0;

  document.addEventListener('dragover', function (e) { e.preventDefault(); });
  document.addEventListener('dragenter', function (e) {
    e.preventDefault();
    dragDepth++;
    document.getElementById('app').classList.add('dragging');
  });
  document.addEventListener('dragleave', function () {
    dragDepth = Math.max(0, dragDepth - 1);
    if (!dragDepth) document.getElementById('app').classList.remove('dragging');
  });
  document.addEventListener('drop', async function (e) {
    e.preventDefault();
    dragDepth = 0;
    document.getElementById('app').classList.remove('dragging');
    var files = e.dataTransfer ? Array.prototype.slice.call(e.dataTransfer.files || []) : [];
    if (!files.length) return;
    for (var i = 0; i < files.length; i++) {
      var f = files[i];
      var p = qmd.files.getPath(f);
      var ext = qmd.path.ext(p || f.name);
      if (IMG_EXT.test(ext)) {
        if (state.mode !== 'wysiwyg') { toast('请切换到所见即所得模式后插入图片'); continue; }
        if (p) { ensureEditorSelection(); await placeImageFile(p, f.name); }
      } else if (MD_EXT.test(ext)) {
        if (p) await openPath(p);
      }
    }
  });

  /* ============================ insert / export menus ============================ */

  function hideInsertMenu() {
    els.insertMenu.hidden = true;
    els.btnInsert.classList.remove('open');
  }
  function toggleInsertMenu() {
    if (!els.insertMenu.hidden) { hideInsertMenu(); return; }
    hideExportMenu();
    var r = els.btnInsert.getBoundingClientRect();
    els.insertMenu.style.top = (r.bottom + 8) + 'px';
    els.insertMenu.style.left = Math.max(8, Math.min(window.innerWidth - 240, r.right - 232)) + 'px';
    els.insertMenu.hidden = false;
    els.btnInsert.classList.add('open');
  }
  function hideExportMenu() {
    els.exportMenu.hidden = true;
    els.btnExport.classList.remove('open');
  }
  function toggleExportMenu() {
    if (!els.exportMenu.hidden) { hideExportMenu(); return; }
    hideInsertMenu();
    var r = els.btnExport.getBoundingClientRect();
    els.exportMenu.style.top = (r.bottom + 8) + 'px';
    els.exportMenu.style.left = Math.max(8, Math.min(window.innerWidth - 264, r.right - 248)) + 'px';
    els.exportMenu.hidden = false;
    els.btnExport.classList.add('open');
  }

  /* ============================ command dispatcher ============================ */

  async function runCommand(cmd) {
    if (modalResolver) return;
    var now = Date.now();
    if (recentCmd[cmd] && now - recentCmd[cmd] < 140) return;
    recentCmd[cmd] = now;

    switch (cmd) {
      case 'file:new': newDoc(); break;
      case 'file:open': openDoc(); break;
      case 'folder:open': openFolderDialog(); break;
      case 'file:save': saveDoc(false); break;
      case 'file:save-as': saveDoc(true); break;
      case 'file:export-pdf': exportPdf(); break;
      case 'file:export-html': exportHtml(); break;
      case 'file:save-and-close':
        saveDoc(false).then(function (ok) {
          if (ok) { qmd.doc.setState({ path: state.path, dirty: false }); qmd.win.close(); }
        });
        break;
      case 'edit:undo':
        if (document.activeElement === els.source) document.execCommand('undo');
        else if (state.mode === 'wysiwyg') { editor.focus(); editor.undo(); }
        break;
      case 'edit:redo':
        if (document.activeElement === els.source) document.execCommand('redo');
        else if (state.mode === 'wysiwyg') { editor.focus(); editor.redo(); }
        break;
      case 'fmt:bold': runFormatCommand('bold'); break;
      case 'fmt:italic': runFormatCommand('italic'); break;
      case 'fmt:strike': runFormatCommand('strike'); break;
      case 'fmt:code': runFormatCommand('code'); break;
      case 'fmt:link': runFormatCommand('link'); break;
      case 'fmt:p': withEditor(function () { editor.setParagraph(); }); break;
      case 'fmt:h1': runFormatCommand('h1'); break;
      case 'fmt:h2': runFormatCommand('h2'); break;
      case 'fmt:h3': runFormatCommand('h3'); break;
      case 'fmt:quote': runFormatCommand('quote'); break;
      case 'fmt:codeblock': withEditor(function () { editor.insertCodeBlock(''); }); break;
      case 'fmt:table': withEditor(function () { editor.insertTable(3, 3); }); break;
      case 'fmt:hr': withEditor(function () { editor.insertHr(); }); break;
      case 'insert:image': insertImageFromPicker(); break;
      case 'view:source': setMode(state.mode === 'source' ? 'wysiwyg' : 'source'); break;
      case 'view:outline': toggleOutline(); break;
      case 'view:theme': toggleTheme(); break;
      case 'view:zoom-in': zoomStep(1); break;
      case 'view:zoom-out': zoomStep(-1); break;
      case 'view:zoom-reset': zoomReset(); break;
    }
  }

  /* ============================ editor callbacks ============================ */

  var outlineTimer = 0;
  function scheduleOutline() {
    clearTimeout(outlineTimer);
    outlineTimer = setTimeout(function () { renderOutline(); }, 140);
  }

  function onEditorChange(meta) {
    if (state.loading) return;
    if (!meta || !meta.silent) {
      setDirty(true);
      updateStats();
      scheduleOutline();
    }
    lastSel = editor.saveSel() || lastSel;
  }

  /* ============================ bindings ============================ */

  function bindTitlebar() {
    els.winMin.addEventListener('click', function () { qmd.win.minimize(); });
    els.winMax.addEventListener('click', function () { qmd.win.toggleMaximize(); });
    els.winClose.addEventListener('click', function () { qmd.win.close(); });
    qmd.win.onState(function (s) { document.body.classList.toggle('maximized', !!s.maximized); });
    qmd.win.isMaximized().then(function (v) { document.body.classList.toggle('maximized', !!v); });
  }

  function bindUI() {
    // prevent focus stealing so the editor selection survives toolbar clicks
    document.addEventListener('mousedown', function (e) {
      if (e.target.closest && e.target.closest('button, #bubble, #insert-menu, #export-menu')) e.preventDefault();
    });

    $$('.mode-btn').forEach(function (b) {
      b.addEventListener('click', function () { setMode(b.dataset.mode); });
    });

    els.btnOutline.addEventListener('click', toggleOutline);
    els.btnTheme.addEventListener('click', toggleTheme);
    els.btnExport.addEventListener('click', toggleExportMenu);
    els.btnInsert.addEventListener('click', toggleInsertMenu);

    $$('.side-tab').forEach(function (b) {
      b.addEventListener('click', function () { setSideTab(b.dataset.side); });
    });
    els.btnNewFile.addEventListener('click', function () { if (state.workspace) createFileIn(state.workspace.path); });
    els.btnNewDir.addEventListener('click', function () { if (state.workspace) createDirIn(); });
    els.btnRefreshTree.addEventListener('click', function () { refreshTree(); });
    els.btnSwitchFolder.addEventListener('click', openFolderDialog);
    els.btnOpenFolder.addEventListener('click', openFolderDialog);
    els.fileTree.addEventListener('click', onTreeClick);

    els.exportMenu.addEventListener('click', function (e) {
      var btn = e.target.closest('button[data-export]');
      if (!btn) return;
      var kind = btn.dataset.export;
      hideExportMenu();
      if (kind === 'pdf') exportPdf();
      else if (kind === 'html') exportHtml();
    });

    els.insertMenu.addEventListener('click', function (e) {
      var btn = e.target.closest('button[data-insert]');
      if (!btn) return;
      var kind = btn.dataset.insert;
      hideInsertMenu();
      if (kind === 'table') withEditor(function () { editor.insertTable(3, 3); });
      else if (kind === 'code') withEditor(function () { editor.insertCodeBlock(''); });
      else if (kind === 'image') insertImageFromPicker();
      else if (kind === 'task') withEditor(function () { editor.toggleList('task'); });
      else if (kind === 'quote') runFormatCommand('quote');
      else if (kind === 'hr') withEditor(function () { editor.insertHr(); });
    });

    document.addEventListener('mousedown', function (e) {
      if (!els.insertMenu.hidden && !e.target.closest('#insert-menu') && !e.target.closest('#btn-insert')) hideInsertMenu();
      if (!els.exportMenu.hidden && !e.target.closest('#export-menu') && !e.target.closest('#btn-export')) hideExportMenu();
    });

    els.bubble.addEventListener('click', function (e) {
      var btn = e.target.closest('button[data-cmd]');
      if (!btn) return;
      runFormatCommand(btn.dataset.cmd);
    });

    document.addEventListener('selectionchange', function () {
      var sel = window.getSelection();
      if (!sel || !sel.rangeCount) return;
      var r = sel.getRangeAt(0);
      if (!els.editor.contains(r.commonAncestorContainer)) { return; }
      lastSel = editor.saveSel() || lastSel;
      updateBubble();
      if (state.mode === 'source') return;
      updateActiveHeading();
    });

    els.scroll.addEventListener('scroll', function () {
      hideBubble();
      hideInsertMenu();
      hideExportMenu();
      updateActiveHeading();
    }, { passive: true });

    window.addEventListener('resize', hideBubble);

    // click below content focuses end of document
    document.getElementById('paper-tail').addEventListener('click', function () {
      if (state.mode === 'wysiwyg') editor.focusEnd();
      else els.source.focus();
    });

    // source textarea
    els.source.addEventListener('input', function () {
      state.sourceDirty = true;
      setDirty(true);
      autosizeSource();
      updateStats();
      renderOutline();
    });
    ['keyup', 'click', 'focus'].forEach(function (ev) {
      els.source.addEventListener(ev, function () { updateActiveHeading(); });
    });

    // menu commands from main process
    qmd.menu.onCommand(function (cmd) { runCommand(cmd); });

    // modal mask click closes
    els.modalMask.addEventListener('mousedown', function (e) {
      if (e.target === els.modalMask) closeModal(null);
    });

    // global keyboard shortcuts (fallback if menu accelerators don't fire)
    window.addEventListener('keydown', function (e) {
      if (modalResolver) {
        if (e.key === 'Escape') { e.preventDefault(); closeModal(null); }
        else if (e.key === 'Enter' && !e.isComposing) {
          var inp = els.modalMask._inputEl;
          e.preventDefault();
          closeModal(inp ? inp.value.trim() : null);
        }
        return;
      }
      var mod = e.ctrlKey || e.metaKey;
      if (mod && e.altKey && !e.shiftKey) {
        if (e.key.toLowerCase() === 'o') { e.preventDefault(); runCommand('folder:open'); }
        return;
      }
      if (!mod || e.altKey) {
        if (e.key === 'Escape') { hideInsertMenu(); hideExportMenu(); hideBubble(); }
        return;
      }
      var k = e.key.toLowerCase();
      var cmd = null;
      if (!e.shiftKey) {
        cmd = ({
          's': 'file:save', 'o': 'file:open', 'n': 'file:new', 'p': 'file:export-pdf',
          'b': 'fmt:bold', 'i': 'fmt:italic', 'k': 'fmt:link', 't': 'fmt:table',
          '0': 'fmt:p', '1': 'fmt:h1', '2': 'fmt:h2', '3': 'fmt:h3',
          '/': 'view:source'
        })[k];
      } else {
        cmd = ({
          's': 'file:save-as', 'x': 'fmt:strike', 'e': 'fmt:code', 'c': 'fmt:codeblock',
          'q': 'fmt:quote', 'h': 'fmt:hr', 'i': 'insert:image',
          'o': 'view:outline', 'd': 'view:theme',
          '=': 'view:zoom-in', '+': 'view:zoom-in', '-': 'view:zoom-out', '0': 'view:zoom-reset'
        })[k];
      }
      if (cmd) { e.preventDefault(); runCommand(cmd); }
    }, true);
  }

  /* ============================ boot ============================ */

  async function boot() {
    els.html.dataset.os = qmd.platform === 'darwin' ? 'mac' : 'win';
    // restore preferences
    var theme = localStorage.getItem('lumen.theme') || 'light';
    applyTheme(theme);
    if (localStorage.getItem('lumen.outline') === '0') {
      state.outlineOpen = false;
      els.outline.classList.add('collapsed');
    }
    els.btnOutline.classList.toggle('active', state.outlineOpen);
    var z = parseFloat(localStorage.getItem('lumen.zoom') || '1');
    state.zoom = isNaN(z) ? 1 : z;
    applyZoom();

    editor = new LumenEditor(els.editor, { onChange: onEditorChange });
    bindTitlebar();
    bindUI();

    // restore sidebar tab and last workspace
    var savedTab = localStorage.getItem('lumen.sideTab');
    setSideTab(savedTab === 'files' ? 'files' : 'outline', false);

    // load welcome document (unsaved buffer)
    try {
      var wp = await qmd.doc.welcomePath();
      var r = await qmd.doc.read(wp);
      setDoc({ path: null, name: '欢迎使用 流明.md', content: r && r.content ? r.content : '# 欢迎使用 Lumen 流明\n' });
    } catch (err) {
      setDoc({ path: null, name: '未命名.md', content: '' });
    }

    var lastFolder = null;
    try { lastFolder = localStorage.getItem('lumen.folder'); } catch (e) {}
    if (lastFolder) {
      var fr = await qmd.folder.list(lastFolder);
      if (fr && !fr.error) applyWorkspace(fr, savedTab === 'files');
      else { try { localStorage.removeItem('lumen.folder'); } catch (e) {} }
    }
    renderTree();
    editor.focus();

    window.__app = {
      editor: editor, state: state, els: els,
      runCommand: runCommand, setDoc: setDoc, openPath: openPath, saveDoc: saveDoc,
      setMode: setMode, toggleTheme: toggleTheme, toggleOutline: toggleOutline,
      renderOutline: renderOutline, updateBubble: updateBubble, updateStats: updateStats,
      exportPdf: exportPdf, exportHtml: exportHtml,
      toggleExportMenu: toggleExportMenu, hideExportMenu: hideExportMenu,
      setSideTab: setSideTab, openFolderDialog: openFolderDialog, openFolderPath: openFolderPath,
      refreshTree: refreshTree, renderTree: renderTree, createFileIn: createFileIn,
      createDirIn: createDirIn, renameEntry: renameEntry, deleteEntry: deleteEntry
    };
    window.__appReady = true;
  }

  boot();
})();
