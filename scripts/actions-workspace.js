/* Workspace (folder tree) functional test + screenshots. */
const os = require('os');
const fs = require('fs');
const path = require('path');

async function suite(ctx) {
  const results = [];
  const ok = (name, cond, extra) => {
    results.push({ name, ok: !!cond, extra: cond ? '' : String(extra || '') });
    console.log((cond ? 'PASS ' : 'FAIL ') + name + (cond ? '' : ' :: ' + (extra || '')));
  };
  const app = window.__app;
  const $ = (s) => document.querySelector(s);
  const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
  const waitFor = async (fn, ms) => {
    const t0 = Date.now();
    while (Date.now() - t0 < (ms || 3000)) { if (fn()) return true; await sleep(25); }
    return false;
  };
  const rows = () => Array.from(document.querySelectorAll('#file-tree .ft-row'));
  const rowByName = (name, type) => rows().find((r) => r.querySelector('.ft-name').textContent === name && (!type || r.dataset.type === type));
  const clickRow = (name, type) => { const r = rowByName(name, type); if (r) r.click(); return !!r; };
  const modalOpen = () => !$('#modal-mask').hidden;
  const modalTitle = () => $('#modal-title').textContent;
  const toastText = () => $('#toast').textContent;
  const fillModal = async (value) => {
    const shown = await waitFor(modalOpen, 1500);
    if (!shown) return false;
    const inp = $('#modal-body input');
    if (inp) inp.value = value;
    const btn = $('#modal-actions .primary') || $('#modal-actions .danger') || $('#modal-actions button');
    if (btn) btn.click();
    await sleep(40);
    return true;
  };
  const clickModal = async (sel) => {
    const shown = await waitFor(modalOpen, 1500);
    if (!shown) return false;
    const b = $(sel);
    if (b) b.click();
    await sleep(40);
    return !!b;
  };
  const norm = (p) => String(p || '').replace(/\\/g, '/').toLowerCase();
  const same = (a, b) => !!a && !!b && norm(a) === norm(b);
  const pj = (a, b) => a.replace(/[\\/]+$/, '') + '\\' + b; // windows: ctx paths use native sep

  try {
    // ---------- 1. open folder ----------
    app.setSideTab('outline');
    const opened = await app.openFolderPath(ctx.ws);
    ok('openFolderPath resolves', opened === true);
    ok('opening a folder switches sidebar to files tab', app.state.sideTab === 'files' && !app.els.filesPanel.hidden && app.els.outlineList.hidden, app.state.sideTab);
    ok('outline pill hidden, files pill visible', app.els.outlineCount.hidden && !app.els.filesCount.hidden);
    ok('folder header shows folder name', !app.els.folderHead.hidden && app.els.folderLabel.textContent === ctx.wsName, app.els.folderLabel.textContent);
    ok('empty-state CTA hidden once a folder is open', app.els.filesEmpty.hidden);
    const legend = rows().map((r) => r.querySelector('.ft-name').textContent + ':' + r.dataset.type);
    ok('dirs listed before files', legend.length > 0 && rows().slice(0, 3).every((r) => r.dataset.type === 'dir'), legend.join(' | '));
    ok('hidden files / node_modules / .assets are skipped', !legend.some((x) => x.indexOf('node_modules') === 0 || x.indexOf('.hidden') === 0 || x.indexOf('图片.assets') === 0), legend.join(' | '));
    ok('markdown + txt files are listed, other files ignored', !!rowByName('笔记.md', 'file') && !!rowByName('杂记.txt', 'file') && !!rowByName('图片.md', 'file') && !rowByName('忽略.log', 'file'), legend.join(' | '));
    ok('nested files are listed recursively', !!rowByName('计划.md', 'file') && !!rowByName('旧稿.md', 'file'), legend.join(' | '));
    ok('files counter matches number of files', app.els.filesCount.textContent === '6', app.els.filesCount.textContent);
    const depth = (name) => parseInt(rowByName(name, 'file').style.getPropertyValue('--depth'), 10);
    ok('nested files are indented by depth', depth('计划.md') === 1 && depth('旧稿.md') === 2, depth('计划.md') + ',' + depth('旧稿.md'));

    // ---------- 2. collapse / expand directory ----------
    const beforeCollapse = rows().length;
    clickRow(ctx.projectName, 'dir');
    // 项目 contains: 计划.md, 草稿.md, 归档/, 归档/旧稿.md => 4 visible rows
    ok('clicking a folder collapses its children', !rowByName('计划.md', 'file') && !rowByName('旧稿.md', 'file') && rows().length === beforeCollapse - 4, rows().map((r) => r.querySelector('.ft-name').textContent).join(','));
    ok('collapsed folder loses the open class', !rowByName(ctx.projectName, 'dir').classList.contains('open'));
    clickRow(ctx.projectName, 'dir');
    ok('clicking again expands its children', !!rowByName('计划.md', 'file') && rows().length === beforeCollapse);

    // ---------- 3. open file from the tree ----------
    clickRow('计划.md', 'file');
    ok('clicking a tree file opens it', await waitFor(() => same(app.state.path, ctx.plan), 2000), app.state.path);
    ok('opened file content is rendered', app.editor.getMarkdown().indexOf('# 项目计划') === 0, app.editor.getMarkdown().slice(0, 30));
    ok('doc title updates to the opened file', $('#doc-name').textContent === '计划.md');
    ok('active file row is highlighted', rowByName('计划.md', 'file').classList.contains('active') && document.querySelectorAll('#file-tree .ft-row.active').length === 1);

    // ---------- 4. dirty doc + clicking another file asks to save ----------
    app.editor.focus();
    app.editor.appendParagraphAtEnd();
    document.execCommand('insertText', false, '未保存的改动');
    ok('editing marks the doc dirty', await waitFor(() => app.state.dirty, 800));
    clickRow('笔记.md', 'file');
    ok('opening another file while dirty shows the save prompt', await waitFor(modalOpen, 1500) && modalTitle() === '保存更改？', modalTitle());
    await clickModal('#modal-actions button');
    ok('cancelling keeps the current doc open', same(app.state.path, ctx.plan) && app.state.dirty);
    clickRow('笔记.md', 'file');
    await clickModal('#modal-actions .danger');
    ok('discarding opens the new file', await waitFor(() => same(app.state.path, ctx.note), 2000), app.state.path);
    ok('discarded doc is clean and old file untouched', !app.state.dirty);
    ok('active highlight moved to the new file', rowByName('笔记.md', 'file').classList.contains('active') && !rowByName('计划.md', 'file').classList.contains('active'));

    // ---------- 5. create file in workspace root ----------
    $('#btn-new-file').click();
    ok('new file opens a prompt', await waitFor(modalOpen, 1500) && modalTitle() === '新建文件', modalTitle());
    await fillModal('灵感');
    ok('created file opens automatically', await waitFor(() => same(app.state.path, ctx.inspire), 2000), app.state.path + ' / ' + toastText());
    ok('extension-less name gets .md appended', app.state.name === '灵感.md', app.state.name);
    ok('new file appears in the tree and is active', !!rowByName('灵感.md', 'file') && rowByName('灵感.md', 'file').classList.contains('active'));
    ok('files counter increased', app.els.filesCount.textContent === '7', app.els.filesCount.textContent);

    // duplicate / invalid names
    $('#btn-new-file').click();
    await waitFor(modalOpen, 1500);
    await fillModal('灵感');
    ok('duplicate name is rejected', await waitFor(() => toastText().indexOf('已存在') >= 0, 1500), toastText());
    ok('state unchanged after rejected name', same(app.state.path, ctx.inspire));
    $('#btn-new-file').click();
    await waitFor(modalOpen, 1500);
    await fillModal('a/b');
    ok('name with path separator is rejected', await waitFor(() => toastText().indexOf('不能包含') >= 0, 1500), toastText());
    $('#btn-new-file').click();
    await waitFor(modalOpen, 1500);
    await fillModal('   ');
    ok('empty name is rejected', await waitFor(() => toastText().indexOf('不能为空') >= 0, 1500), toastText());

    // ---------- 6. create dir + file inside a dir ----------
    $('#btn-new-dir').click();
    ok('new folder opens a prompt', await waitFor(modalOpen, 1500) && modalTitle() === '新建文件夹', modalTitle());
    await fillModal('资料');
    ok('new folder appears in the tree', await waitFor(() => !!rowByName('资料', 'dir'), 2000));
    ok('folder row exposes create-file action', !!rowByName('资料', 'dir').querySelector('button[data-act="newfile"]'));
    rowByName('资料', 'dir').querySelector('button[data-act="newfile"]').click();
    ok('creating inside a folder opens a prompt', await waitFor(modalOpen, 1500) && modalTitle() === '新建文件', modalTitle());
    await fillModal('周报.md');
    ok('file created inside folder opens', await waitFor(() => same(app.state.path, ctx.report), 2000), app.state.path + ' / ' + toastText());
    ok('folder is expanded to reveal the new file', !!rowByName('周报.md', 'file') && rowByName('资料', 'dir').classList.contains('open'));
    ok('nested new file is indented', parseInt(rowByName('周报.md', 'file').style.getPropertyValue('--depth'), 10) === 1);

    // ---------- 7. rename the open file ----------
    rowByName('周报.md', 'file').querySelector('button[data-act="rename"]').click();
    const renameShown = await waitFor(modalOpen, 1500);
    ok('rename prompt prefills current name', renameShown && modalTitle() === '重命名文件' && $('#modal-body input').value === '周报.md', modalTitle() + ':' + ($('#modal-body input') && $('#modal-body input').value));
    await fillModal('周报-第1周');
    ok('renamed file keeps open with updated path', await waitFor(() => same(app.state.path, ctx.reportRenamed), 2000), app.state.path + ' / ' + toastText());
    ok('renamed file gets .md appended and title updates', app.state.name === '周报-第1周.md' && $('#doc-name').textContent === '周报-第1周.md', app.state.name);
    ok('tree shows the new name, not the old one', await waitFor(() => !!rowByName('周报-第1周.md', 'file') && !rowByName('周报.md', 'file'), 1500));
    ok('renamed file row stays highlighted', document.querySelectorAll('#file-tree .ft-row.active').length === 1 && rowByName('周报-第1周.md', 'file').classList.contains('active'));

    // ---------- 8. rename a folder that contains the open file ----------
    clickRow('计划.md', 'file');
    await waitFor(() => same(app.state.path, ctx.plan), 2000);
    rowByName(ctx.projectName, 'dir').querySelector('button[data-act="rename"]').click();
    const dirRenameShown = await waitFor(modalOpen, 1500);
    ok('folder rename prompt', dirRenameShown && modalTitle() === '重命名文件夹', modalTitle());
    await fillModal('项目A');
    ok('renaming folder rebases the open file path', await waitFor(() => same(app.state.path, ctx.planRenamed), 2000), app.state.path + ' / ' + toastText());
    ok('folder + children renamed in tree', await waitFor(() => !!rowByName('项目A', 'dir') && !!rowByName('计划.md', 'file') && !!rowByName('旧稿.md', 'file') && !rowByName(ctx.projectName, 'dir'), 1500));
    ok('rebased file row stays highlighted', rowByName('计划.md', 'file').classList.contains('active') && document.querySelectorAll('#file-tree .ft-row.active').length === 1);
    ok('doc name unchanged after folder rename', app.state.name === '计划.md');

    // ---------- 9. delete a plain file ----------
    rowByName('杂记.txt', 'file').querySelector('button[data-act="delete"]').click();
    const delShown = await waitFor(modalOpen, 1500);
    ok('delete asks for confirmation', delShown && modalTitle() === '删除文件' && $('#modal-body').textContent.indexOf('回收站') >= 0, modalTitle());
    await clickModal('#modal-actions .danger');
    ok('deleted file disappears from the tree', await waitFor(() => !rowByName('杂记.txt', 'file'), 2000));
    ok('deleting another file keeps the open doc', same(app.state.path, ctx.planRenamed));

    // ---------- 10. delete the folder that contains the open file ----------
    rowByName('项目A', 'dir').querySelector('button[data-act="delete"]').click();
    const delDirShown = await waitFor(modalOpen, 1500);
    ok('folder delete confirmation mentions contents', delDirShown && modalTitle() === '删除文件夹' && $('#modal-body').textContent.indexOf('一并移除') >= 0, modalTitle());
    await clickModal('#modal-actions .danger');
    ok('deleting open file folder resets the editor to a blank untitled doc', await waitFor(() => !app.state.path && app.state.name === '未命名.md', 2000), app.state.path + ' / ' + app.state.name);
    ok('deleted folder removed from tree', await waitFor(() => !rowByName('项目A', 'dir') && !rowByName('计划.md', 'file'), 2000));

    // ---------- 11. edit + save refreshes workspace, refresh button picks up outside changes ----------
    clickRow('笔记.md', 'file');
    await waitFor(() => same(app.state.path, ctx.note), 2000);
    app.editor.focus();
    app.editor.appendParagraphAtEnd();
    document.execCommand('insertText', false, '保存后的新段落');
    await waitFor(() => app.state.dirty, 800);
    const saved = await app.saveDoc(false);
    ok('save works for workspace file', saved === true && !app.state.dirty);
    ok('active row still highlighted after save', await waitFor(() => { const r = rowByName('笔记.md', 'file'); return r && r.classList.contains('active'); }, 1500));

    const ext = await qmd.folder.createFile(ctx.ws, '外部新增.md');
    ok('external file created via IPC', !!(ext && ext.path && !ext.error), JSON.stringify(ext));
    ok('tree does not show external file before refresh', !rowByName('外部新增.md', 'file'));
    $('#btn-refresh-tree').click();
    ok('refresh button picks up the external file', await waitFor(() => !!rowByName('外部新增.md', 'file'), 2000));
    ok('refresh keeps the active highlight', rowByName('笔记.md', 'file').classList.contains('active'));

    // ---------- 12. sidebar tabs / collapse ----------
    document.querySelector('.side-tab[data-side="outline"]').click();
    ok('switching to outline tab hides files panel', app.state.sideTab === 'outline' && app.els.filesPanel.hidden && !app.els.outlineList.hidden && !app.els.outlineCount.hidden && app.els.filesCount.hidden);
    ok('outline still lists current doc headings', document.querySelectorAll('#outline-list .outline-item').length >= 1);
    document.querySelector('.side-tab[data-side="files"]').click();
    ok('switching back to files tab restores the tree', app.state.sideTab === 'files' && !app.els.filesPanel.hidden && !!rowByName('笔记.md', 'file'));
    app.toggleOutline();
    ok('sidebar can collapse while on files tab', app.els.outline.classList.contains('collapsed'));
    app.toggleOutline();
    ok('sidebar reopens on files tab', !app.els.outline.classList.contains('collapsed') && app.state.sideTab === 'files' && !app.els.filesPanel.hidden);

    // ---------- 13. persistence ----------
    ok('folder path persisted', localStorage.getItem('lumen.folder') === ctx.ws, localStorage.getItem('lumen.folder'));
    ok('side tab persisted', localStorage.getItem('lumen.sideTab') === 'files', localStorage.getItem('lumen.sideTab'));

    // ---------- 14. IPC validation details ----------
    const bad = await qmd.folder.list(pj(ctx.ws, '不存在的目录'));
    ok('listing a missing folder returns an error', !!(bad && bad.error), JSON.stringify(bad));
    let cr = await qmd.folder.createFile(ctx.ws, 'v1.2');
    ok('createFile appends .md for non-doc extension', cr && cr.name === 'v1.2.md', JSON.stringify(cr));
    let rn = await qmd.folder.rename(cr.path, 'v2');
    ok('rename without extension keeps original extension', rn && rn.name === 'v2.md', JSON.stringify(rn));
    let rn2 = await qmd.folder.rename(rn.path, 'v2.txt');
    ok('rename may switch to another doc extension', rn2 && rn2.name === 'v2.txt', JSON.stringify(rn2));
    const a = await qmd.folder.createFile(ctx.ws, '重复甲.md');
    const b = await qmd.folder.createFile(ctx.ws, '重复乙.md');
    const dup = await qmd.folder.rename(a.path, '重复乙');
    ok('rename onto an existing name is rejected', dup && dup.error && dup.error.indexOf('已存在') >= 0, JSON.stringify(dup));
    const dupDir = await qmd.folder.createDir(ctx.ws, '资料');
    ok('creating a duplicate folder is rejected', dupDir && dupDir.error && dupDir.error.indexOf('已存在') >= 0, JSON.stringify(dupDir));
    const badDir = await qmd.folder.rename(a.path, 'bad:name');
    ok('rename with illegal characters is rejected', badDir && badDir.error && badDir.error.indexOf('不能包含') >= 0, JSON.stringify(badDir));
    ok('temporary validation files left for cleanup', !!(b && b.path));
    const td = await qmd.folder.createDir(ctx.ws, '临时目录');
    await qmd.folder.createFile(td.path, '子.md');
    const tr = await qmd.folder.rename(td.path, '临时目录2');
    const expectNew = ctx.ws.replace(/[\\/]+$/, '') + '\\临时目录2';
    ok('renaming a folder moves it on disk', tr && !tr.error && tr.path === expectNew, JSON.stringify(tr));
    const lr = await qmd.folder.list(tr.path);
    ok('renamed folder still contains its children', lr && !lr.error && lr.tree.length === 1 && lr.tree[0].name === '子.md', JSON.stringify(lr));
    const oldDir = await qmd.folder.list(td.path);
    ok('old folder path is gone after rename', oldDir && !!oldDir.error, JSON.stringify(oldDir));
  } catch (err) {
    console.error('SUITE ERROR:', err && err.stack || err);
    results.push({ name: 'suite error', ok: false, extra: String(err && err.stack || err) });
  }

  // restore app state for whoever runs next (including the user's own last workspace)
  try {
    if (ctx.prevFolder) localStorage.setItem('lumen.folder', ctx.prevFolder); else localStorage.removeItem('lumen.folder');
    if (ctx.prevSideTab) localStorage.setItem('lumen.sideTab', ctx.prevSideTab); else localStorage.removeItem('lumen.sideTab');
    window.__app.setSideTab('outline', false);
  } catch (e) {}

  const fails = results.filter((r) => !r.ok);
  window.__testSummary = { total: results.length, failed: fails.length, fails };
  console.log('TEST SUMMARY: ' + (results.length - fails.length) + '/' + results.length + ' passed');
  return window.__testSummary;
}

module.exports = async function ({ exec, shot, sleep }) {
  const prefs = await exec(`(() => { try { return { folder: localStorage.getItem('lumen.folder'), sideTab: localStorage.getItem('lumen.sideTab') }; } catch (e) { return {}; } })()`);
  const ws = path.join(os.tmpdir(), 'lumen-ws-' + Date.now());
  const mk = (rel, content) => {
    const full = path.join(ws, rel);
    fs.mkdirSync(path.dirname(full), { recursive: true });
    fs.writeFileSync(full, content, 'utf8');
    return full;
  };
  fs.mkdirSync(ws, { recursive: true });
  const plan = mk('项目\\计划.md', '# 项目计划\n\n- 里程碑一\n- 里程碑二\n');
  mk('项目\\草稿.md', '# 草稿\n');
  mk('项目\\归档\\旧稿.md', '# 旧稿\n');
  mk('笔记.md', '# 笔记\n\n一些随手记下的内容。\n');
  mk('杂记.txt', '普通文本\n');
  mk('图片.md', '# 图片\n');
  mk('图片.assets\\a.png', 'x');
  mk('忽略.log', 'x');
  mk('.hidden.md', '# hidden\n');
  mk('node_modules\\pkg\\readme.md', '# pkg\n');
  fs.mkdirSync(path.join(ws, '空目录'), { recursive: true });

  const ctx = {
    ws,
    prevFolder: (prefs && prefs.folder) || null,
    prevSideTab: (prefs && prefs.sideTab) || null,
    wsName: path.basename(ws),
    projectName: '项目',
    plan,
    planRenamed: path.join(ws, '项目A', '计划.md'),
    note: path.join(ws, '笔记.md'),
    inspire: path.join(ws, '灵感.md'),
    report: path.join(ws, '资料', '周报.md'),
    reportRenamed: path.join(ws, '资料', '周报-第1周.md')
  };

  // screenshot: files tab empty state (no workspace yet)
  await exec(`(async () => { const a = window.__app; if (a.state.theme === 'dark') a.toggleTheme(); a.setSideTab('files'); return true; })()`);
  await shot('14-files-empty.png');

  // open + inspect via a first tiny pass so we can screenshot the populated sidebar
  await exec(`(async () => { const a = window.__app; await a.openFolderPath(${JSON.stringify(ws)}); await a.openPath(${JSON.stringify(plan)}); return true; })()`);
  await sleep(250);
  await shot('12-files-sidebar.png');
  await exec(`(async () => { const a = window.__app; const r = await a.openFolderPath(${JSON.stringify(ws)}); return r; })()`).catch(() => {});
  await exec(`(async () => { const a = window.__app; if (a.state.theme !== 'dark') a.toggleTheme(); return true; })()`);
  await shot('13-files-dark.png');
  await exec(`(async () => { const a = window.__app; if (a.state.theme === 'dark') a.toggleTheme(); a.setDoc({ path: null, name: '未命名.md', content: '' }); return true; })()`);
  await sleep(150);

  const summary = await exec('(' + suite.toString() + ')(' + JSON.stringify(ctx) + ')');
  console.log('[workspace] SUMMARY', JSON.stringify(summary.fails, null, 1));

  // disk assertions from the main process
  const log = (name, cond, extra) => console.log((cond ? '[disk] PASS ' : '[disk] FAIL ') + name + (cond ? '' : ' :: ' + (extra || '')));
  log('灵感.md exists on disk', fs.existsSync(ctx.inspire));
  log('资料/周报.md was renamed on disk', !fs.existsSync(ctx.report) && fs.existsSync(ctx.reportRenamed));
  log('renamed folder 项目A was later moved to trash, old 项目 folder never recreated', !fs.existsSync(path.join(ws, '项目')) && !fs.existsSync(path.join(ws, '项目A')));
  log('杂记.txt moved out of workspace', !fs.existsSync(path.join(ws, '杂记.txt')));
  const noteDisk = fs.existsSync(ctx.note) ? fs.readFileSync(ctx.note, 'utf8') : '';
  log('saved edits reached disk', noteDisk.indexOf('保存后的新段落') >= 0, JSON.stringify(noteDisk));
  log('rejected rename left source on disk', fs.existsSync(path.join(ws, '重复甲.md')) && fs.existsSync(path.join(ws, '重复乙.md')) && !fs.existsSync(path.join(ws, '重复乙.md.txt')));

  // cleanup temp workspace
  try { fs.rmSync(ws, { recursive: true, force: true }); } catch (e) {}
  return summary;
};
