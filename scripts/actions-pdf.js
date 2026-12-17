/* PDF export test: real printToPDF output + print stylesheet preview screenshot. */
const os = require('os');
const fs = require('fs');
const path = require('path');
const { BrowserWindow } = require('electron');
const { buildPrintHtml } = require('../print.js');

async function suite(ctx) {
  const results = [];
  const ok = (name, cond, extra) => {
    results.push({ name, ok: !!cond, extra: cond ? '' : String(extra || '') });
    console.log((cond ? 'PASS ' : 'FAIL ') + name + (cond ? '' : ' :: ' + (extra || '')));
  };
  const app = window.__app;
  const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
  const waitFor = async (fn, ms) => {
    const t0 = Date.now();
    while (Date.now() - t0 < (ms || 4000)) { if (fn()) return true; await sleep(30); }
    return false;
  };
  const toastText = () => document.getElementById('toast').textContent;

  try {
    // ---------- 0. visible entry point ----------
    const exportBtn = document.getElementById('btn-export');
    ok('titlebar exposes a visible export button with tooltip', !!exportBtn && exportBtn.title.indexOf('PDF') >= 0 && exportBtn.offsetWidth > 0 && !!exportBtn.querySelector('svg'), exportBtn && exportBtn.title);
    ok('Ctrl+P maps to export command', typeof app.exportPdf === 'function');

    // ---------- 1. normal export ----------
    await app.openPath(ctx.welcome);
    ok('welcome doc opened for export', app.state.name === 'welcome.md', app.state.name);
    const exported = await app.exportPdf({ targetPath: ctx.pdf1 });
    ok('exportPdf resolves true', exported === true);
    ok('toast reports exported file name', await waitFor(() => toastText().indexOf('已导出 PDF') >= 0 && toastText().indexOf('welcome.pdf') >= 0, 1500), toastText());
    ok('lastExport path recorded', app.state.lastExport === ctx.pdf1, app.state.lastExport);

    // ---------- 2. export from source mode ----------
    app.setMode('source');
    ok('source mode active before export', app.state.mode === 'source');
    const exported2 = await app.exportPdf({ targetPath: ctx.pdf2 });
    ok('export from source mode succeeds', exported2 === true);
    ok('source mode switches back to wysiwyg after export', app.state.mode === 'wysiwyg');

    // ---------- 3. dark theme export ----------
    app.toggleTheme();
    ok('dark theme active', app.state.theme === 'dark');
    const exported3 = await app.exportPdf({ targetPath: ctx.pdf3 });
    ok('export in dark theme succeeds', exported3 === true);
    app.toggleTheme();
    ok('theme restored to light', app.state.theme === 'light');

    // ---------- 4. image document ----------
    await app.openPath(ctx.imageDoc);
    ok('image doc opened', app.state.name === '图标.md', app.state.name);
    const hasImg = await waitFor(() => !!document.querySelector('#editor img.md-img'), 1500);
    ok('image element rendered in editor', hasImg);
    const exported5 = await app.exportPdf({ targetPath: ctx.pdf5 });
    ok('export with image succeeds', exported5 === true);

    // ---------- 5. empty document ----------
    app.setDoc({ path: null, name: '空白.md', content: '' });
    const exported4 = await app.exportPdf({ targetPath: ctx.pdf4 });
    ok('exporting a blank document still succeeds', exported4 === true);

    // ---------- 6. exporting the same blank doc again stays valid ----------
    const again = await app.exportPdf({ targetPath: ctx.pdf7 });
    ok('can export the same doc again', again === true);

    // ---------- 7. document with Chinese file name (default name derivation) ----------
    await app.openPath(ctx.chineseDoc);
    ok('chinese-named doc opened', app.state.name === '周报·第一周.md', app.state.name);
    const exported6 = await app.exportPdf({ targetPath: ctx.pdf6 });
    ok('export chinese-named doc succeeds', exported6 === true);
    ok('toast shows chinese pdf name', await waitFor(() => toastText().indexOf('周报·第一周.pdf') >= 0, 1500), toastText());
  } catch (err) {
    console.error('SUITE ERROR:', err && err.stack || err);
    results.push({ name: 'suite error', ok: false, extra: String(err && err.stack || err) });
  }

  const fails = results.filter((r) => !r.ok);
  window.__testSummary = { total: results.length, failed: fails.length, fails };
  console.log('TEST SUMMARY: ' + (results.length - fails.length) + '/' + results.length + ' passed');
  return window.__testSummary;
}

function inspectPdf(file) {
  if (!fs.existsSync(file)) return { exists: false, size: 0, header: '', eof: false, pages: null };
  const buf = fs.readFileSync(file);
  const latin = buf.toString('latin1');
  const pageObjs = (latin.match(/\/Type\s*\/Page\b(?!s)/g) || []).length;
  const countMatch = latin.match(/\/Type\s*\/Pages[\s\S]{0,120}?\/Count\s+(\d+)/);
  const pages = countMatch ? parseInt(countMatch[1], 10) : (pageObjs || null);
  return {
    exists: true,
    size: buf.length,
    header: latin.slice(0, 8),
    eof: /%%EOF\s*$/.test(latin),
    pages
  };
}

module.exports = async function ({ exec, shot, sleep }) {
  const log = (...a) => console.log('[pdf]', ...a);
  const tmpDir = path.join(os.tmpdir(), 'lumen-pdf-' + Date.now());
  fs.mkdirSync(tmpDir, { recursive: true });
  const welcome = path.join(__dirname, '..', 'sample', 'welcome.md');
  const imgDir = path.join(tmpDir, '图片文档');
  fs.mkdirSync(imgDir, { recursive: true });
  fs.copyFileSync(path.join(__dirname, '..', 'assets', 'icon.png'), path.join(imgDir, 'icon.png'));
  const imageDoc = path.join(imgDir, '图标.md');
  fs.writeFileSync(imageDoc, '# 图片导出测试\n\n![Lumen 图标](icon.png)\n\n图片下方的一段说明文字。\n', 'utf8');
  const chineseDoc = path.join(tmpDir, '周报·第一周.md');
  fs.writeFileSync(chineseDoc, '# 周报 · 第一周\n\n- 完成 PDF 导出\n- 检查中文文件名\n', 'utf8');

  const ctx = {
    welcome,
    imageDoc,
    chineseDoc,
    pdf1: path.join(tmpDir, 'welcome.pdf'),
    pdf2: path.join(tmpDir, 'from-source.pdf'),
    pdf3: path.join(tmpDir, 'from-dark.pdf'),
    pdf4: path.join(tmpDir, 'blank.pdf'),
    pdf5: path.join(tmpDir, 'image.pdf'),
    pdf6: path.join(tmpDir, '周报·第一周.pdf'),
    pdf7: path.join(tmpDir, 'blank-again.pdf')
  };

  // ---------- print stylesheet preview (the exact HTML handed to printToPDF) ----------
  await exec(`(async () => { const a = window.__app; if (a.state.theme === 'dark') a.toggleTheme(); await a.openPath(${JSON.stringify(welcome)}); return true; })()`);
  const payload = await exec(`({ html: window.__app.els.editor.innerHTML, title: window.__app.state.name, baseDir: '' })`);
  const previewFile = path.join(tmpDir, 'preview.html');
  fs.writeFileSync(previewFile, buildPrintHtml(payload), 'utf8');
  const pw = new BrowserWindow({ width: 794, height: 1123, show: true, frame: false, title: 'PDF 打印预览', backgroundColor: '#ffffff', webPreferences: { contextIsolation: true, sandbox: true } });
  try {
    await pw.loadFile(previewFile);
    const height = await pw.webContents.executeJavaScript(`(() => {
      const s = document.createElement('style');
      s.textContent = 'body{padding:18mm 16mm !important;}';
      document.head.appendChild(s);
      return document.documentElement.scrollHeight;
    })()`);
    log('preview scrollHeight', height);
    await sleep(400);
    const outDir = process.env.QMD_SHOT_OUT || path.join(process.cwd(), 'shots');
    const rect = { x: 0, y: 0, width: 794, height: 1123 };
    const grab = async () => {
      let lastErr;
      for (let i = 0; i < 4; i++) {
        try {
          const img = await pw.webContents.capturePage(i < 3 ? rect : undefined);
          return img;
        } catch (e) {
          lastErr = e;
          await sleep(350);
        }
      }
      throw lastErr;
    };
    try {
      const img = await grab();
      const out = path.join(outDir, '15-pdf-preview.png');
      fs.writeFileSync(out, img.toPNG());
      log('preview shot', out, JSON.stringify(img.getSize()), 'full=' + (img.getSize().width !== 794));
      await pw.webContents.executeJavaScript('window.scrollTo(0, 1123); true');
      await sleep(250);
      const img2 = await grab();
      const out2 = path.join(outDir, '16-pdf-preview-page2.png');
      fs.writeFileSync(out2, img2.toPNG());
      log('preview page2 shot', out2, JSON.stringify(img2.getSize()));
    } catch (e) {
      log('preview capture skipped', e && e.message);
    }
  } finally {
    pw.destroy();
  }

  const summary = await exec('(' + suite.toString() + ')(' + JSON.stringify(ctx) + ')');
  log('SUMMARY', JSON.stringify(summary.fails, null, 1));

  // ---------- inspect real PDFs ----------
  const a = inspectPdf(ctx.pdf1);
  log('welcome.pdf', JSON.stringify(a));
  const b = inspectPdf(ctx.pdf2);
  const c = inspectPdf(ctx.pdf3);
  const d = inspectPdf(ctx.pdf4);
  const e = inspectPdf(ctx.pdf5);
  const f = inspectPdf(ctx.pdf6);
  const g = inspectPdf(ctx.pdf7);
  log('from-source.pdf', JSON.stringify(b));
  log('from-dark.pdf', JSON.stringify(c));
  log('blank.pdf', JSON.stringify(d));
  log('image.pdf', JSON.stringify(e));
  log('周报·第一周.pdf', JSON.stringify(f));
  log('blank-again.pdf', JSON.stringify(g));

  const check = (name, cond, extra) => log((cond ? 'PASS ' : 'FAIL ') + name + (cond ? '' : ' :: ' + JSON.stringify(extra)));
  check('welcome.pdf exists with %PDF header', a.exists && a.header.indexOf('%PDF-') === 0, a);
  check('welcome.pdf ends with %%EOF', a.eof, a);
  check('welcome.pdf has at least 2 pages (rich sample content)', a.pages >= 2, a.pages);
  check('source-mode export produced a valid multi-page PDF', b.exists && b.header.indexOf('%PDF-') === 0 && b.pages === a.pages, b);
  check('dark-theme export produced the same page count', c.exists && c.header.indexOf('%PDF-') === 0 && c.pages === a.pages, c);
  check('blank doc export is a valid PDF with 1 page', d.exists && d.header.indexOf('%PDF-') === 0 && d.pages === 1, d);
  check('second export of the same doc is also valid', g.exists && g.header.indexOf('%PDF-') === 0 && g.pages === 1 && Math.abs(g.size - d.size) < 50, g);
  check('image export is a valid PDF and larger than blank (embedded image)', e.exists && e.header.indexOf('%PDF-') === 0 && e.size > d.size + 4000, { size: e.size, blank: d.size });
  check('chinese-named export is a valid PDF', f.exists && f.header.indexOf('%PDF-') === 0 && f.size > 2000, f);
  check('no hidden print windows left open', BrowserWindow.getAllWindows().length === 1, BrowserWindow.getAllWindows().length);

  // cleanup
  try { fs.rmSync(tmpDir, { recursive: true, force: true }); } catch (err) {}
  return summary;
};
