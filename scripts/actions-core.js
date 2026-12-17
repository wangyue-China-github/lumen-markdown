/* Functional smoke tests executed inside the renderer via QMD_ACTIONS. */
async function suite() {
  const results = [];
  const ok = (name, cond, extra) => {
    results.push({ name, ok: !!cond, extra: cond ? '' : String(extra || '') });
    console.log((cond ? 'PASS ' : 'FAIL ') + name + (cond ? '' : ' :: ' + (extra || '')));
  };
  const ed = window.__app.editor;
  const root = ed.root;
  const key = (k, opts) => {
    const target = document.activeElement || root;
    target.dispatchEvent(new KeyboardEvent('keydown', Object.assign({ key: k, bubbles: true, cancelable: true }, opts || {})));
  };
  const type = (t) => {
    // mirror real keyboard input: beforeinput (cancelable) then default insertion
    const ev = new InputEvent('beforeinput', { inputType: 'insertText', data: t, bubbles: true, cancelable: true });
    const target = document.activeElement || root;
    if (target.dispatchEvent(ev)) document.execCommand('insertText', false, t);
  };
  const blocks = () => Array.from(root.children);
  const lastBlock = () => root.lastElementChild;

  try {
    // ---------- 1. heading shortcut ----------
    window.__app.setDoc({ path: null, name: 't.md', content: '' });
    ed.focus();
    ed.appendParagraphAtEnd();
    type('# ');
    ok('type "# " converts to H1', blocks()[0] && blocks()[0].classList.contains('blk-h') && blocks()[0].getAttribute('data-level') === '1', blocks()[0] && blocks()[0].outerHTML);
    type('标题一');
    ok('H1 keeps following text', blocks()[0].textContent === '标题一', blocks()[0].textContent);
    key('Enter');
    ok('Enter in heading creates paragraph after', blocks().length === 2 && blocks()[1].classList.contains('blk-p'), blocks().length);
    type('- ');
    ok('type "- " converts to bullet list', blocks()[1].classList.contains('blk-li') && blocks()[1].getAttribute('data-list') === 'ul', blocks()[1].outerHTML);
    type('第一项');
    key('Enter');
    type('第二项');
    ok('Enter creates next list item', blocks().length === 3 && blocks()[2].getAttribute('data-list') === 'ul');
    key('Tab');
    ok('Tab indents list item', blocks()[2].getAttribute('data-depth') === '1', blocks()[2].getAttribute('data-depth'));
    key('Tab', { shiftKey: true });
    ok('Shift+Tab outdents', blocks()[2].getAttribute('data-depth') === '0');
    key('Tab');
    type('子项');
    key('Enter');
    key('Enter');
    ok('Enter on empty nested item outdents instead of exiting', blocks().length === 4 && blocks()[3].getAttribute('data-depth') === '0' && blocks()[3].textContent === '', 'len=' + blocks().length + ' depth=' + (blocks()[3] && blocks()[3].getAttribute('data-depth')));
    key('Enter');
    ok('Enter on empty top-level item returns to paragraph', lastBlock().classList.contains('blk-p'), lastBlock().className);

    // ---------- 2. ordered list numbering ----------
    type('1. ');
    ok('type "1. " converts to ordered list', lastBlock().classList.contains('blk-li') && lastBlock().getAttribute('data-list') === 'ol', lastBlock().outerHTML);
    type('甲');
    key('Enter'); type('乙'); key('Enter'); type('丙');
    const ols = blocks().filter(b => b.getAttribute('data-list') === 'ol');
    ok('ordered list numbers 1,2,3', ols.length === 3 && ols.map(b => b.getAttribute('data-num')).join(',') === '1,2,3', ols.map(b => b.getAttribute('data-num')).join(','));
    key('Enter'); key('Enter');

    // ---------- 3. quote ----------
    type('> ');
    ok('type "> " converts to quote', lastBlock().classList.contains('blk-quote'), lastBlock().className);
    type('引用一');
    key('Enter');
    ok('Enter in quote creates another quote block', lastBlock().classList.contains('blk-quote') && lastBlock() !== blocks().find(b => b.textContent === '引用一'));
    key('Enter');
    ok('Enter on empty quote returns to paragraph', lastBlock().classList.contains('blk-p'), lastBlock().className);

    // ---------- 4. inline rules ----------
    type('这里有**加粗**');
    ok('typing **x** creates <strong>', !!lastBlock().querySelector('strong') && lastBlock().querySelector('strong').textContent === '加粗', lastBlock().innerHTML);
    type('和*斜体*');
    ok('typing *x* creates <em>', !!lastBlock().querySelector('em'), lastBlock().innerHTML);
    type('和~~删除~~');
    ok('typing ~~x~~ creates <del>', !!lastBlock().querySelector('del'), lastBlock().innerHTML);
    type('和`code`');
    ok('typing backtick code creates inline code', !!lastBlock().querySelector('code.inline-code') && lastBlock().querySelector('code.inline-code').textContent === 'code', lastBlock().innerHTML);
    type(' [链接](https://a.com)');
    ok('typing markdown link converts', !!lastBlock().querySelector('a') && lastBlock().querySelector('a').getAttribute('href') === 'https://a.com', lastBlock().innerHTML);
    key('Enter');

    // ---------- 5. code block ----------
    type('```js');
    ok('plain ```js stays paragraph before Enter', lastBlock().classList.contains('blk-p') && lastBlock().textContent === '```js', lastBlock().outerHTML);
    key('Enter');
    ok('Enter on ```js creates code block', lastBlock().classList.contains('blk-code') && lastBlock().getAttribute('data-lang') === 'js', lastBlock().outerHTML.slice(0, 140));
    type('const a = 1;');
    key('Enter');
    type('const b = 2;');
    ok('newline inserted in code block', lastBlock().querySelector('code').textContent === 'const a = 1;\nconst b = 2;', JSON.stringify(lastBlock().querySelector('code') && lastBlock().querySelector('code').textContent));
    const codeBlk = lastBlock();
    key('Enter', { ctrlKey: true });
    ok('Ctrl+Enter exits code block into paragraph', lastBlock() !== codeBlk && lastBlock().classList.contains('blk-p'), lastBlock().className);
    type('代码之后');

    // ---------- 6. table shortcut & navigation ----------
    key('Enter');
    type('| 名称 | 数量 |');
    key('Enter');
    ok('Enter on | a | b | creates table', lastBlock().classList.contains('blk-table'), lastBlock().className);
    const tbl = lastBlock();
    ok('table has 2 header cols + 1 body row', tbl.querySelectorAll('thead th').length === 2 && tbl.querySelectorAll('tbody tr').length === 1, tbl.querySelectorAll('th').length + '/' + tbl.querySelectorAll('tbody tr').length);
    type('苹果');
    key('Tab');
    type('3');
    ok('Tab moves to next cell', tbl.querySelectorAll('tbody td')[1].textContent === '3', tbl.querySelector('tbody').innerHTML);
    key('Tab');
    ok('Tab at last cell appends a row', tbl.querySelectorAll('tbody tr').length === 2, tbl.querySelectorAll('tbody tr').length);
    const cell0 = tbl.querySelector('tbody td');
    ed.hoverCell = cell0;
    ed.placeCaret(cell0, 0);
    ed.tableAction('col-add');
    ok('col-add adds a column', tbl.querySelectorAll('thead th').length === 3, tbl.querySelectorAll('thead th').length);
    ed.placeCaret(tbl.querySelector('thead th'), 0);
    ed.hoverCell = tbl.querySelector('thead th');
    ed.tableAction('row-add');
    ok('row-add adds a body row', tbl.querySelectorAll('tbody tr').length === 3, tbl.querySelectorAll('tbody tr').length);
    ed.tableAction('row-del');
    ok('row-del removes a row', tbl.querySelectorAll('tbody tr').length === 2, tbl.querySelectorAll('tbody tr').length);

    // ---------- 7. hr ----------
    key('Enter');
    type('---');
    key('Enter');
    ok('Enter on --- creates divider', !!root.querySelector('.blk-hr') && lastBlock().previousElementSibling.classList.contains('blk-hr'), lastBlock().previousElementSibling && lastBlock().previousElementSibling.className);
    type('分割线之后');

    // ---------- 8. task list ----------
    key('Enter');
    type('- [ ] 待办一');
    ok('type "- [ ] " creates task block', lastBlock().getAttribute('data-list') === 'task' && lastBlock().getAttribute('data-checked') === 'false', lastBlock().outerHTML);
    const taskBlk = lastBlock();
    const taskInput = taskBlk.querySelector('.task-box input');
    taskInput.click();
    ok('clicking checkbox toggles task', taskBlk.getAttribute('data-checked') === 'true', taskBlk.getAttribute('data-checked'));
    ok('checkbox visual state turns checked', taskInput.checked === true, taskInput.checked);
    taskInput.click();
    ok('clicking checkbox again unchecks both state and box', taskBlk.getAttribute('data-checked') === 'false' && taskInput.checked === false, JSON.stringify({ attr: taskBlk.getAttribute('data-checked'), checked: taskInput.checked }));
    taskInput.click();
    ok('third click checks the task again', taskBlk.getAttribute('data-checked') === 'true' && taskInput.checked === true, JSON.stringify({ attr: taskBlk.getAttribute('data-checked'), checked: taskInput.checked }));
    key('Enter'); type('待办二');
    ok('Enter in task creates unchecked next task', lastBlock().getAttribute('data-list') === 'task' && lastBlock().getAttribute('data-checked') === 'false' && !!lastBlock().querySelector('.task-box'), lastBlock().outerHTML.slice(0, 120));

    // ---------- 9. serialization ----------
    const md = ed.getMarkdown();
    ok('md: heading', md.includes('# 标题一'), md);
    ok('md: nested bullet', /- 第一项\n {4}- 第二项子项/.test(md), md);
    ok('md: ordered list', md.includes('1. 甲\n2. 乙\n3. 丙'), md);
    ok('md: quote', md.includes('> 引用一'), md);
    ok('md: inline bold/em/del/code/link', md.includes('**加粗**') && md.includes('*斜体*') && md.includes('~~删除~~') && md.includes('`code`') && md.includes('[链接](https://a.com)'), md);
    ok('md: fenced code', md.includes('```js\nconst a = 1;\nconst b = 2;\n```'), md);
    ok('md: table', md.includes('| 名称 |  | 数量 |') && md.includes('| --- | --- | --- |') && md.includes('| 苹果 |  | 3 |'), md);
    ok('md: hr', /\n---\n/.test(md), md);
    ok('md: task', md.includes('- [x] 待办一') && md.includes('- [ ] 待办二'), md);

    // ---------- 10. round trip ----------
    window.__app.setDoc({ path: null, name: 't2.md', content: md });
    const md2 = ed.getMarkdown();
    ok('round trip: serialize(parse(md)) === md', md2 === md, '\n--- expected ---\n' + md + '\n--- got ---\n' + md2);

    // ---------- 11. welcome doc round trip ----------
    const welcome = await window.qmd.doc.read(await window.qmd.doc.welcomePath());
    window.__app.setDoc({ path: null, name: 'w.md', content: welcome.content });
    const w1 = ed.getMarkdown();
    window.__app.setDoc({ path: null, name: 'w.md', content: w1 });
    const w2 = ed.getMarkdown();
    ok('welcome doc round trip stable', w1 === w2 && w1.length > 500, 'len ' + w1.length + ' vs ' + w2.length);
    ok('welcome doc heading count', ed.root.querySelectorAll('.blk-h').length === 7, ed.root.querySelectorAll('.blk-h').length);

    // ---------- 12. undo / redo ----------
    window.__app.setDoc({ path: null, name: 'u.md', content: '第一段' });
    ed.focus();
    ed.placeCaretAtEnd(blocks()[0]);
    type('追加');
    const afterType = blocks()[0].textContent;
    ed.undo();
    const afterUndo = blocks()[0].textContent;
    ed.redo();
    const afterRedo = blocks()[0].textContent;
    ok('undo/redo typing', afterType === '第一段追加' && afterUndo === '第一段' && afterRedo === '第一段追加', [afterType, afterUndo, afterRedo].join(' / '));

    // ---------- 13. backspace merge ----------
    window.__app.setDoc({ path: null, name: 'b.md', content: '第一段\n\n第二段' });
    ed.focus();
    ed.placeCaretAtStart(blocks()[1]);
    key('Backspace');
    ok('Backspace at paragraph start merges with previous', blocks().length === 1 && blocks()[0].textContent === '第一段第二段', blocks().map(b => b.textContent).join('|'));

    // ---------- 14. format commands ----------
    window.__app.setDoc({ path: null, name: 'f.md', content: 'hello world' });
    ed.focus();
    const r = document.createRange();
    const t = blocks()[0].firstChild;
    r.setStart(t, 0); r.setEnd(t, 5);
    const sel = window.getSelection(); sel.removeAllRanges(); sel.addRange(r);
    ed.fmtBold();
    ok('fmtBold wraps selection in <strong>', blocks()[0].innerHTML === '<strong>hello</strong> world', blocks()[0].innerHTML);
    ed.fmtItalic();
    ok('fmtItalic nests <em> inside', blocks()[0].innerHTML.includes('<strong><em>hello</em></strong>') || blocks()[0].innerHTML.includes('<em><strong>hello</strong></em>'), blocks()[0].innerHTML);
    ed.fmtCode();
    ok('fmtCode wraps selection in inline code', !!blocks()[0].querySelector('code.inline-code'), blocks()[0].innerHTML);
    ed.placeCaret(blocks()[0], 0);
    ed.setHeading(2);
    ok('setHeading(2) converts paragraph to H2', blocks()[0].classList.contains('blk-h') && blocks()[0].getAttribute('data-level') === '2', blocks()[0].outerHTML.slice(0, 90));
    ed.setHeading(2);
    ok('setHeading(2) again toggles back to paragraph', blocks()[0].classList.contains('blk-p'), blocks()[0].className);
    ed.toggleList('ul');
    ok('toggleList(ul) converts to bullet item', blocks()[0].classList.contains('blk-li') && blocks()[0].getAttribute('data-list') === 'ul', blocks()[0].className);
    ed.toggleList('task');
    ok('toggleList(task) adds checkbox', !!blocks()[0].querySelector('.task-box'), blocks()[0].outerHTML.slice(0, 120));
    ed.toggleQuote();
    ok('toggleQuote converts to quote', blocks()[0].classList.contains('blk-quote') && !blocks()[0].querySelector('.task-box'), blocks()[0].outerHTML.slice(0, 120));

    // ---------- 15. insert helpers ----------
    window.__app.setDoc({ path: null, name: 'i.md', content: 'para' });
    ed.focus();
    ed.placeCaretAtEnd(blocks()[0]);
    ed.insertTable(2, 2);
    ok('insertTable inserts after current paragraph', blocks().length === 2 && blocks()[1].classList.contains('blk-table'), blocks().map(b => b.className).join('|'));
    ed.insertHr();
    ok('insertHr inserts divider + paragraph', blocks().length === 4 && blocks()[2].classList.contains('blk-hr') && blocks()[3].classList.contains('blk-p'), blocks().map(b => b.className).join('|'));
    ed.insertCodeBlock('ts');
    ok('insertCodeBlock replaces trailing empty paragraph', blocks().length === 4 && blocks()[3].classList.contains('blk-code') && blocks()[3].getAttribute('data-lang') === 'ts', blocks().map(b => b.className + ':' + (b.getAttribute('data-lang') || '')).join('|'));
  } catch (err) {
    console.error('SUITE ERROR:', err && err.stack || err);
    results.push({ name: 'suite error', ok: false, extra: String(err && err.stack || err) });
  }

  const fails = results.filter(r => !r.ok);
  window.__testSummary = { total: results.length, failed: fails.length, fails };
  console.log('TEST SUMMARY: ' + (results.length - fails.length) + '/' + results.length + ' passed');
  return window.__testSummary;
}

module.exports = async function ({ exec }) {
  const summary = await exec('(' + suite.toString() + ')()');
  console.log('SUMMARY', JSON.stringify(summary.fails, null, 1));
};
