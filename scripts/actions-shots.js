/* Capture real screenshots of Lumen states and exercise open/save on disk. */
const os = require('os');
const fs = require('fs');
const path = require('path');

module.exports = async function ({ exec, shot, sleep }) {
  const out = (js) => exec(js);
  const log = (...a) => console.log('[shots]', ...a);

  // welcome shots always show the outline tab, regardless of persisted prefs
  await out(`(() => { window.__app.setSideTab('outline', false); return true; })()`);

  // ---------- light, top of welcome doc ----------
  await out(`(async () => {
    const app = window.__app;
    if (app.state.theme === 'dark') app.toggleTheme();
    if (app.state.mode !== 'wysiwyg') app.setMode('wysiwyg');
    app.els.scroll.scrollTop = 0;
    return true;
  })()`);
  await shot('02-welcome-top.png');

  // ---------- table + task list ----------
  await out(`(async () => {
    const app = window.__app;
    const el = document.querySelector('.blk-table');
    app.els.scroll.scrollTop += el.getBoundingClientRect().top - 140;
    return app.els.scroll.scrollTop;
  })()`);
  await shot('03-table-tasks.png');

  // ---------- code block, ordered list, hr ----------
  await out(`(async () => {
    const app = window.__app;
    const el = document.querySelector('.blk-code');
    app.els.scroll.scrollTop += el.getBoundingClientRect().top - 120;
    return app.els.scroll.scrollTop;
  })()`);
  await shot('04-code-list.png');

  // ---------- selection bubble ----------
  const bubbleInfo = await out(`(async () => {
    const app = window.__app;
    app.els.scroll.scrollTop = 0;
    app.editor.focus();
    const root = app.editor.root;
    const walker = document.createTreeWalker(root, NodeFilter.SHOW_TEXT, null);
    let n, target = null;
    while ((n = walker.nextNode())) {
      const v = n.nodeValue.replace(/\\u200b/g, '');
      if (n.parentNode.closest && n.parentNode.closest('.blk-li') && v.length >= 6) { target = n; break; }
    }
    if (!target) return 'no-target';
    const r = document.createRange();
    r.setStart(target, 0);
    r.setEnd(target, Math.min(4, target.nodeValue.length));
    const sel = getSelection();
    sel.removeAllRanges();
    sel.addRange(r);
    app.editor.focus();
    sel.removeAllRanges();
    sel.addRange(r);
    app.updateBubble();
    return { text: r.toString(), hidden: app.els.bubble.hidden, html: app.els.bubble.outerHTML.slice(0, 80) };
  })()`);
  log('bubble', JSON.stringify(bubbleInfo));
  await shot('05-selection-bubble.png');

  // ---------- link dialog ----------
  await out(`document.querySelector('#bubble button[data-cmd="link"]').click()`);
  await sleep(300);
  await shot('06-link-dialog.png');
  await out(`(function(){ const b = document.querySelectorAll('#modal-actions button'); if (b[0]) b[0].click(); return true; })()`);
  await sleep(250);

  // ---------- insert menu ----------
  await out(`document.getElementById('btn-insert').click()`);
  await sleep(200);
  await shot('07-insert-menu.png');
  await out(`document.getElementById('btn-insert').click()`);
  await sleep(150);

  // ---------- source mode ----------
  await out(`(async () => { window.__app.setMode('source'); window.__app.els.scroll.scrollTop = 0; return true; })()`);
  await sleep(200);
  await shot('08-source-mode.png');
  await out(`(async () => { window.__app.setMode('wysiwyg'); return true; })()`);

  // ---------- dark theme ----------
  await out(`(async () => {
    const app = window.__app;
    if (app.state.theme !== 'dark') app.toggleTheme();
    app.els.scroll.scrollTop = 0;
    return true;
  })()`);
  await shot('09-dark-welcome.png');
  await out(`(async () => {
    const app = window.__app;
    const el = document.querySelector('.blk-code');
    app.els.scroll.scrollTop += el.getBoundingClientRect().top - 120;
    return true;
  })()`);
  await shot('10-dark-code.png');
  await out(`(async () => {
    const app = window.__app;
    if (app.state.theme === 'dark') app.toggleTheme();
    app.els.scroll.scrollTop = 0;
    return true;
  })()`);

  // ---------- real open → edit → save on disk ----------
  const tmpDir = path.join(os.tmpdir(), 'lumen-flow-' + Date.now());
  fs.mkdirSync(tmpDir, { recursive: true });
  const docPath = path.join(tmpDir, '流程测试.md');
  fs.writeFileSync(docPath, '# 打开测试\n\n第一段文字\n\n- 项目一\n- 项目二\n', 'utf8');

  const opened = await out(`(async () => {
    const app = window.__app;
    await app.openPath(${JSON.stringify(docPath)});
    await new Promise(r => setTimeout(r, 120));
    return { name: app.state.name, path: app.state.path, dirty: app.state.dirty, blocks: app.editor.root.children.length, outline: Array.from(document.querySelectorAll('#outline-list .outline-item')).length };
  })()`);
  log('openPath', JSON.stringify(opened));

  await out(`(async () => {
    const app = window.__app;
    app.editor.focus();
    app.editor.appendParagraphAtEnd();
    const ed = app.editor;
    document.execCommand('insertText', false, '由自动化追加的一段。');
    return true;
  })()`);
  await sleep(200);
  const dirtyState = await out(`({ dirty: window.__app.state.dirty, title: document.getElementById('doc-name').textContent })`);
  log('after edit', JSON.stringify(dirtyState));

  const saved = await out(`(async () => {
    const ok = await window.__app.saveDoc(false);
    return { ok, dirty: window.__app.state.dirty, saveText: document.getElementById('st-save-text').textContent, title: document.getElementById('doc-name').textContent };
  })()`);
  log('saveDoc', JSON.stringify(saved));
  const disk = fs.readFileSync(docPath, 'utf8');
  log('disk content:', JSON.stringify(disk));
  await shot('11-saved-file.png');

  return true;
};
