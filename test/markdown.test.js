const assert = require('assert');
const MD = require('../app/markdown.js');

let passed = 0;
function check(name, fn) {
  try { fn(); passed++; console.log('  ok  ' + name); }
  catch (e) { console.error('FAIL  ' + name + '\n      ' + e.message); process.exitCode = 1; }
}
const has = (html, sub) => assert.ok(html.includes(sub), `expected to include: ${sub}\n  got: ${html}`);
const hasNot = (html, sub) => assert.ok(!html.includes(sub), `expected NOT to include: ${sub}\n  got: ${html}`);

check('heading levels', () => {
  const h = MD.parse('# One\n## Two\n###### Six');
  has(h, 'data-level="1">One<');
  has(h, 'data-level="2">Two<');
  has(h, 'data-level="6">Six<');
});
check('closing hashes stripped only after space', () => {
  has(MD.parse('# C#'), 'data-level="1">C#<');
  has(MD.parse('## Title ##'), 'data-level="2">Title<');
});
check('inline bold/italic/strike/code', () => {
  has(MD.parse('a **b** *c* ~~d~~ `e`'), '<strong>b</strong>');
  has(MD.parse('a **b** *c* ~~d~~ `e`'), '<em>c</em>');
  has(MD.parse('a **b** *c* ~~d~~ `e`'), '<del>d</del>');
  has(MD.parse('a **b** *c* ~~d~~ `e`'), '<code class="inline-code">e</code>');
});
check('underscore emphasis respects word boundaries', () => {
  hasNot(MD.parse('snake_case_name'), '<em>');
  has(MD.parse('_em_ and **bold**'), '<em>em</em>');
});
check('nested emphasis', () => {
  has(MD.parse('**bold *it* end**'), '<strong>bold <em>it</em> end</strong>');
});
check('escapes', () => {
  const h = MD.parse('\\*not em\\* and \\# hash');
  has(h, '*not em* and # hash');
  hasNot(h, '<em>');
});
check('links and images', () => {
  has(MD.parse('[site](https://a.com "t")'), '<a href="https://a.com" title="t">site</a>');
  has(MD.parse('![alt](img/a.png)'), '<img class="md-img" src="img/a.png" data-src="img/a.png" alt="alt">');
  has(MD.parse('see <https://x.y>'), '<a href="https://x.y">https://x.y</a>');
});
check('code span with backticks inside', () => {
  has(MD.parse('``a ` b``'), '<code class="inline-code">a ` b</code>');
});
check('unordered + ordered + nesting', () => {
  const h = MD.parse('- a\n- b\n  - b1\n  - b2\n- c\n\n1. one\n2. two');
  assert.strictEqual((h.match(/data-list="ul"/g) || []).length, 5);
  has(h, 'data-list="ul" data-depth="1"');
  assert.strictEqual((h.match(/data-list="ol"/g) || []).length, 2);
});
check('task list', () => {
  const h = MD.parse('- [ ] todo\n- [x] done');
  has(h, 'data-list="task"');
  has(h, 'data-checked="false"');
  has(h, 'data-checked="true"');
  has(h, 'checked>');
});
check('blockquote multi-line and separated', () => {
  const h = MD.parse('> a **b**\n> c\n>\n> d');
  assert.strictEqual((h.match(/blk-quote/g) || []).length, 2);
  has(h, 'a <strong>b</strong><br>c');
});
check('fenced code with lang', () => {
  const h = MD.parse('```js\nconst a = 1 < 2;\n```');
  has(h, 'data-lang="js"');
  has(h, 'const a = 1 &lt; 2;');
});
check('table', () => {
  const h = MD.parse('| A | B |\n| --- | :---: |\n| 1 | 2 |\n| x | y |');
  has(h, '<th>A</th>');
  has(h, 'data-align="center"');
  has(h, '<td>1</td>');
  assert.strictEqual((h.match(/<tr>/g) || []).length, 3);
});
check('hr', () => {
  has(MD.parse('---'), 'blk-hr');
  has(MD.parse('* * *'), 'blk-hr');
});
check('paragraph soft break and entity escaping', () => {
  has(MD.parse('line1\nline2'), 'line1<br>line2');
  has(MD.parse('a < b & c'), 'a &lt; b &amp; c');
});
check('list followed by paragraph', () => {
  const h = MD.parse('- a\n- b\n\nhello');
  has(h, 'blk-p">hello<');
});
check('thematic break wins over list item', () => {
  const h = MD.parse('- - -');
  has(h, 'blk-hr');
  hasNot(h, 'blk-li');
});

console.log(`\n${passed} checks passed${process.exitCode ? ' (with failures)' : ''}`);
