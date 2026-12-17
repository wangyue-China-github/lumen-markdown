/* HTML export tests: UI entries, real files, quality checks, screenshots. */
const os = require('os');
const fs = require('fs');
const path = require('path');
const { BrowserWindow } = require('electron');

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
  const toastText = () => document.getElementById('toast').textContent;

  try {
    // ---------- 0. visible UI entries ----------
    const exportBtn = $('#btn-export');
    const exportMenu = $('#export-menu');
    ok('titlebar export button mentions both PDF and HTML', !!exportBtn && exportBtn.title.indexOf('PDF') >= 0 && exportBtn.title.indexOf('HTML') >= 0 && exportBtn.offsetWidth > 0, exportBtn && exportBtn.title);
    ok('app exposes exportPdf and exportHtml', typeof app.exportPdf === 'function' && typeof app.exportHtml === 'function');
    ok('no PDF import API or entry points remain', app.importPdf === undefined && typeof qmd.pdf === 'undefined' && !$('#btn-import-pdf') && !$('#btn-empty-pdf'));

    exportBtn.click();
    await sleep(60);
    const expItems = Array.from(document.querySelectorAll('#export-menu button[data-export]'));
    ok('clicking export button opens the export menu', !exportMenu.hidden && expItems.length === 2, expItems.length);
    const pdfItem = expItems.find((b) => b.dataset.export === 'pdf');
    const htmlItem = expItems.find((b) => b.dataset.export === 'html');
    ok('export menu lists PDF and HTML entries', !!pdfItem && !!htmlItem && pdfItem.textContent.indexOf('导出为 PDF') >= 0 && htmlItem.textContent.indexOf('导出为 HTML') >= 0, expItems.map((b) => b.textContent).join('|'));
    const mr = exportMenu.getBoundingClientRect();
    ok('export menu is positioned inside the window below the button', mr.top >= exportBtn.getBoundingClientRect().bottom && mr.left >= 0 && mr.right <= window.innerWidth, JSON.stringify({ top: mr.top, left: mr.left, right: mr.right, w: window.innerWidth }));
    exportBtn.click();
    await sleep(40);
    ok('clicking export button again closes the menu', exportMenu.hidden);

    exportBtn.click();
    await sleep(40);
    document.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true }));
    await sleep(40);
    ok('Escape closes the export menu', exportMenu.hidden);

    exportBtn.click();
    await sleep(40);
    $('#btn-insert').click();
    await sleep(40);
    ok('opening the insert menu closes the export menu', exportMenu.hidden && !$('#insert-menu').hidden);
    $('#btn-insert').click();
    await sleep(30);

    // ---------- 1. normal HTML export ----------
    await app.openPath(ctx.doc);
    ok('report doc opened', app.state.name === '报告.md', app.state.name);
    ok('freshly opened doc is clean', app.state.dirty === false);
    const e1 = await app.exportHtml({ targetPath: ctx.html1 });
    ok('exportHtml resolves true', e1 === true);
    ok('toast reports exported HTML file name', await waitFor(() => toastText().indexOf('已导出 HTML') >= 0 && toastText().indexOf('报告.html') >= 0, 1500), toastText());
    ok('lastExport path recorded', app.state.lastExport === ctx.html1, app.state.lastExport);
    ok('exporting HTML does not dirty the document', app.state.dirty === false);

    // ---------- 2. export from source mode ----------
    app.setMode('source');
    ok('source mode active before HTML export', app.state.mode === 'source');
    const e2 = await app.exportHtml({ targetPath: ctx.html2 });
    ok('HTML export from source mode succeeds', e2 === true);
    ok('source mode switches back to wysiwyg after HTML export', app.state.mode === 'wysiwyg');

    // ---------- 3. dark theme still exports a light, readable page ----------
    app.toggleTheme();
    ok('dark theme active', app.state.theme === 'dark');
    const e3 = await app.exportHtml({ targetPath: ctx.html3 });
    ok('HTML export in dark theme succeeds', e3 === true);
    app.toggleTheme();
    ok('theme restored to light', app.state.theme === 'light');

    // ---------- 4. image document ----------
    await app.openPath(ctx.imageDoc);
    ok('image doc opened', app.state.name === '图标.md', app.state.name);
    ok('image element rendered in editor', await waitFor(() => !!document.querySelector('#editor img.md-img'), 1500));
    const e4 = await app.exportHtml({ targetPath: ctx.htmlImg });
    ok('HTML export with image succeeds', e4 === true);

    // ---------- 5. empty document ----------
    app.setDoc({ path: null, name: '空白.md', content: '' });
    const e5 = await app.exportHtml({ targetPath: ctx.htmlBlank });
    ok('exporting a blank document as HTML still succeeds', e5 === true);

    // ---------- 6. chinese file name ----------
    await app.openPath(ctx.chineseDoc);
    ok('chinese-named doc opened', app.state.name === '周报·第一周.md', app.state.name);
    const e6 = await app.exportHtml({ targetPath: ctx.htmlCn });
    ok('export chinese-named doc as HTML succeeds', e6 === true);
    ok('toast shows chinese html name', await waitFor(() => toastText().indexOf('周报·第一周.html') >= 0, 1500), toastText());

    // ---------- 7. error handling for an unwritable target ----------
    const bad = await qmd.export.html({ html: '<p>x</p>', title: 't', baseDir: '', targetPath: ctx.badTarget });
    ok('unwritable HTML target returns an error object', !!(bad && bad.error), JSON.stringify(bad));

    // leave the app on the welcome document
    await app.openFolderPath(ctx.ws);
    await app.openPath(ctx.welcome);
    app.setSideTab('outline');
    await sleep(120);
  } catch (err) {
    console.error('SUITE ERROR:', err && err.stack || err);
    results.push({ name: 'suite error', ok: false, extra: String(err && err.stack || err) });
  }

  const fails = results.filter((r) => !r.ok);
  window.__testSummary = { total: results.length, failed: fails.length, fails };
  console.log('TEST SUMMARY: ' + (results.length - fails.length) + '/' + results.length + ' passed');
  return window.__testSummary;
}

module.exports = async function ({ exec, shot, sleep }) {
  const log = (...a) => console.log('[exp-html]', ...a);
  const prefs = await exec(`(() => { try { return { folder: localStorage.getItem('lumen.folder'), sideTab: localStorage.getItem('lumen.sideTab'), outline: localStorage.getItem('lumen.outline'), theme: localStorage.getItem('lumen.theme') }; } catch (e) { return {}; } })()`);
  const tmpDir = path.join(os.tmpdir(), 'lumen-exphtml-' + Date.now());
  fs.mkdirSync(tmpDir, { recursive: true });
  const reportDoc = path.join(tmpDir, '报告.md');
  fs.writeFileSync(reportDoc, [
    '# 季度总结报告',
    '',
    '这是第一段正文，用来验证导出结果保留完整排版，并且包含 **加粗文字** 与 `行内代码`。段落写得长一些，让它自然折行，这样才能检验较长的中文段落在网页中的显示效果。',
    '',
    '第二段包含英文与中文混合内容，比如 Electron 和 Markdown，还有一个链接 [Lumen](https://example.com)，以及一段足够长的描述文字用来确保这一行在网页中也会自动换行到下一行继续显示。',
    '',
    '## 工作计划',
    '',
    '- 完成 PDF 导出功能',
    '- 增加 HTML 导出',
    '- 检查长文档排版',
    '',
    '1. 第一步：收集资料',
    '2. 第二步：整理文档',
    '3. 第三步：交付成果',
    '',
    '### 注意事项',
    '',
    '> 这是一段引用文字。',
    '',
    '| 姓名 | 角色 | 备注 |',
    '| --- | --- | --- |',
    '| 王月 | 用户 | 喜欢蓝色 |',
    '| 小李 | 开发 | 写代码 |',
    '',
    '```js',
    "const hello = 'world';",
    'console.log(hello);',
    '```',
    '',
    '最后一段结束语。',
    ''
  ].join('\n'), 'utf8');
  const chineseDoc = path.join(tmpDir, '周报·第一周.md');
  fs.writeFileSync(chineseDoc, '# 周报 · 第一周\n\n- 完成 HTML 导出\n- 检查中文文件名\n', 'utf8');
  const imgDir = path.join(tmpDir, '图片文档');
  fs.mkdirSync(imgDir, { recursive: true });
  fs.copyFileSync(path.join(__dirname, '..', 'assets', 'icon.png'), path.join(imgDir, 'icon.png'));
  const imageDoc = path.join(imgDir, '图标.md');
  fs.writeFileSync(imageDoc, '# 图片导出测试\n\n![Lumen 图标](icon.png)\n\n图片下方的一段说明文字。\n', 'utf8');
  const ws = path.join(tmpDir, '工作区');
  fs.mkdirSync(ws, { recursive: true });
  fs.writeFileSync(path.join(ws, '笔记.md'), '# 笔记\n\n随手记录。\n', 'utf8');

  const ctx = {
    doc: reportDoc,
    chineseDoc,
    imageDoc,
    ws,
    welcome: path.join(__dirname, '..', 'sample', 'welcome.md'),
    html1: path.join(tmpDir, '报告.html'),
    html2: path.join(tmpDir, 'from-source.html'),
    html3: path.join(tmpDir, 'from-dark.html'),
    htmlImg: path.join(tmpDir, '图标.html'),
    htmlBlank: path.join(tmpDir, 'blank.html'),
    htmlCn: path.join(tmpDir, '周报·第一周.html'),
    badTarget: path.join(tmpDir, 'no-such-dir', 'x.html')
  };

  // ---------- screenshot: export menu open on the welcome document ----------
  await exec(`(async () => {
    const a = window.__app;
    if (a.state.theme === 'dark') a.toggleTheme();
    if (a.els.outline.classList.contains('collapsed')) a.toggleOutline();
    a.state.workspace = null; a.state.tree = []; a.renderTree();
    a.setSideTab('outline', false);
    await a.openPath(${JSON.stringify(ctx.welcome)});
    return true;
  })()`);
  await sleep(200);
  await exec(`(() => { const a = window.__app; a.toggleExportMenu(); return true; })()`);
  await sleep(250);
  await shot('17-export-menu.png');
  await exec(`(() => { window.__app.hideExportMenu(); return true; })()`);

  const summary = await exec('(' + suite.toString() + ')(' + JSON.stringify(ctx) + ')');
  log('SUMMARY', JSON.stringify(summary.fails, null, 1));

  // restore app state (including the user's previously opened workspace) for whoever runs next
  await exec(`(() => {
    try {
      const p = ${JSON.stringify(prefs || {})};
      if (p.folder) localStorage.setItem('lumen.folder', p.folder); else localStorage.removeItem('lumen.folder');
      if (p.sideTab) localStorage.setItem('lumen.sideTab', p.sideTab); else localStorage.removeItem('lumen.sideTab');
      if (p.outline != null) localStorage.setItem('lumen.outline', p.outline);
      if (p.theme != null) localStorage.setItem('lumen.theme', p.theme);
    } catch (e) {}
    const a = window.__app;
    a.state.workspace = null; a.state.tree = []; a.renderTree();
    a.setSideTab('outline', false);
    return true;
  })()`);

  // ---------- preview of the exported HTML in a real browser window ----------
  const pw = new BrowserWindow({ width: 1000, height: 1000, show: true, frame: false, title: 'HTML 导出预览', backgroundColor: '#ffffff', webPreferences: { contextIsolation: true, sandbox: true } });
  try {
    if (fs.existsSync(ctx.html1)) {
      await pw.loadFile(ctx.html1);
      await sleep(350);
      const info = await pw.webContents.executeJavaScript(`(() => ({
        title: document.title,
        h1: Array.from(document.querySelectorAll('#editor .blk-h[data-level="1"]')).map((e) => e.textContent),
        h2: Array.from(document.querySelectorAll('#editor .blk-h[data-level="2"]')).map((e) => e.textContent),
        h3: Array.from(document.querySelectorAll('#editor .blk-h[data-level="3"]')).map((e) => e.textContent),
        lis: document.querySelectorAll('#editor .blk-li').length,
        scrollHeight: document.documentElement.scrollHeight,
        editorWidth: Math.round(document.querySelector('#editor').getBoundingClientRect().width),
        w: window.innerWidth,
        h: window.innerHeight
      }))()`);
      log('html preview info', JSON.stringify(info));
      await sleep(300);
      let img = null;
      try {
        img = await pw.webContents.capturePage();
      } catch (err) {
        log('plain capturePage failed, retrying with rect', err && err.message);
        img = await pw.webContents.capturePage({ x: 0, y: 0, width: info.w, height: info.h });
      }
      const outDir = process.env.QMD_SHOT_OUT || path.join(process.cwd(), 'shots');
      const out = path.join(outDir, '20-html-export-preview.png');
      fs.writeFileSync(out, img.toPNG());
      log('html preview shot', out, JSON.stringify(img.getSize()));
    } else {
      log('html preview skipped: exported file missing');
    }
  } finally {
    pw.destroy();
  }

  // ---------- disk / file content checks ----------
  const check = (name, cond, extra) => log((cond ? '[disk] PASS ' : '[disk] FAIL ') + name + (cond ? '' : ' :: ' + JSON.stringify(extra)));
  const read = (f) => (fs.existsSync(f) ? fs.readFileSync(f, 'utf8') : '');
  const html1 = read(ctx.html1);
  check('报告的 HTML exported file exists', fs.existsSync(ctx.html1));
  check('html starts with doctype + charset', /^<!doctype html>\n<html lang="zh-CN">\n<head>\n<meta charset="utf-8">/.test(html1), html1.slice(0, 80));
  check('html has document title and generator meta', html1.indexOf('<title>报告.md</title>') >= 0 && html1.indexOf('<meta name="generator" content="Lumen">') >= 0);
  check('html inlines styles and editor container', (html1.match(/<style>/g) || []).length === 2 && html1.indexOf('<div id="editor">') >= 0 && html1.indexOf('@media (max-width: 720px)') >= 0);
  check('html contains rendered document content', html1.indexOf('季度总结报告') >= 0 && html1.indexOf('class="blk') >= 0 && html1.indexOf('完成 PDF 导出功能') >= 0);
  const body1 = html1.slice(html1.indexOf('<div id="editor">'));
  check('html body has no app chrome, scripts or editables', html1.indexOf('<div id="editor">') >= 0 && body1.indexOf('titlebar') < 0 && body1.indexOf('statusbar') < 0 && body1.indexOf('contenteditable') < 0 && body1.indexOf('<script') < 0 && body1.indexOf('id="source"') < 0, body1.slice(0, 120));
  check('html is self-contained (no external stylesheet/script links)', html1.indexOf('<link') < 0 && html1.indexOf('src="http') < 0);
  const html2 = read(ctx.html2);
  check('source-mode HTML export also valid and complete', html2.indexOf('季度总结报告') >= 0 && html2.indexOf('<div id="editor">') >= 0 && Math.abs(html2.length - html1.length) < 200, { a: html1.length, b: html2.length });
  const html3 = read(ctx.html3);
  check('dark-theme export matches light export and keeps a light html root', /^<!doctype html>\n<html lang="zh-CN">/.test(html3) && html3.indexOf('季度总结报告') >= 0 && html3.slice(0, 200).indexOf('data-theme') < 0 && Math.abs(html3.length - html1.length) < 200, { a: html1.length, c: html3.length, head: html3.slice(0, 120) });
  const htmlImg = read(ctx.htmlImg);
  const htmlBlank = read(ctx.htmlBlank);
  check('image in exported HTML is embedded as data URL', /<img\b[^>]*src="data:image\/png;base64,[A-Za-z0-9+/=]{100,}/.test(htmlImg) && !/<img\b[^>]*\bsrc="file:/i.test(htmlImg), htmlImg.match(/<img[^>]{0,80}/));
  check('image HTML is heavier than blank HTML', htmlImg.length > htmlBlank.length + 5000, { img: htmlImg.length, blank: htmlBlank.length });
  const blankBody = htmlBlank.slice(htmlBlank.indexOf('<div id="editor">'));
  check('blank doc HTML is still well-formed', /^<!doctype html>/.test(htmlBlank) && htmlBlank.indexOf('<div id="editor">') >= 0 && htmlBlank.indexOf('</html>') > 0 && blankBody.indexOf('titlebar') < 0, htmlBlank.length);
  const htmlCn = read(ctx.htmlCn);
  check('chinese-named HTML export valid', htmlCn.indexOf('<title>周报·第一周.md</title>') >= 0 && htmlCn.indexOf('周报 · 第一周') >= 0);
  check('unwritable HTML target produced no file', !fs.existsSync(ctx.badTarget));
  check('preview window did not leak', BrowserWindow.getAllWindows().length === 1, BrowserWindow.getAllWindows().length);

  // cleanup
  try { fs.rmSync(tmpDir, { recursive: true, force: true }); } catch (err) {}
  return summary;
};
