const fs = require('fs');
const path = require('path');
const { pathToFileURL } = require('url');

function escapeHtml(s) {
  return String(s == null ? '' : s).replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));
}

const PRINT_CSS = `
@page { size: A4; margin: 18mm 16mm 18mm 16mm; }
html {
  height: auto !important; overflow: visible !important; background: #ffffff !important;
  -webkit-print-color-adjust: exact; print-color-adjust: exact;
}
body { height: auto !important; overflow: visible !important; background: #ffffff !important; margin: 0 !important; }
#editor { padding: 0 !important; min-height: 0 !important; outline: none !important; caret-color: transparent !important; }
#editor:empty::before { content: none !important; }
#editor > .blk:first-child { margin-top: 0 !important; }
.code-copy, .table-tools { display: none !important; }
.code-lang:empty::before, .code-pre code.is-empty::before { content: none !important; }
.code-pre { white-space: pre-wrap !important; word-break: break-word; overflow: visible !important; }
.blk-p.img-only .md-img { box-shadow: none !important; }
.blk-h { break-after: avoid-page !important; }
tr, .blk-code, .blk-quote, .blk-li, .blk-p.img-only { break-inside: avoid !important; }
thead { display: table-header-group; }
`;

const EXPORT_CSS = `
html { height: auto !important; overflow: visible !important; background: #ffffff !important; }
body { height: auto !important; overflow: visible !important; background: #ffffff !important; margin: 0 !important; }
#editor {
  box-sizing: border-box; max-width: 880px; margin: 0 auto; padding: 56px 64px 104px !important;
  min-height: 0 !important; outline: none !important; caret-color: transparent !important;
}
#editor:empty::before { content: none !important; }
#editor > .blk:first-child { margin-top: 0 !important; }
.code-copy, .table-tools { display: none !important; }
.code-lang:empty::before, .code-pre code.is-empty::before { content: none !important; }
.task-box { pointer-events: none !important; }
.blk-p.img-only .md-img { box-shadow: 0 0 0 1px rgba(15, 23, 42, .07) !important; }
@media (max-width: 720px) {
  #editor { padding: 32px 22px 72px !important; }
}
@media print {
  html, body { background: #ffffff !important; }
  #editor { max-width: none; padding: 0 !important; }
}
`;

function buildDocumentHtml(opts, extraCss) {
  const stylesPath = opts.stylesPath || path.join(__dirname, 'app', 'styles.css');
  const css = fs.readFileSync(stylesPath, 'utf8');
  let base = '';
  if (opts.baseDir) {
    try {
      const href = pathToFileURL(opts.baseDir).href.replace(/\/?$/, '/');
      base = '<base href="' + escapeHtml(href) + '">';
    } catch (e) {}
  }
  return '<!doctype html>\n<html lang="zh-CN">\n<head>\n<meta charset="utf-8">\n' +
    '<meta name="viewport" content="width=device-width, initial-scale=1">\n' +
    '<meta name="generator" content="Lumen">\n' +
    '<title>' + escapeHtml(opts.title || 'Lumen') + '</title>\n' +
    base + '\n<style>\n' + css + '\n</style>\n<style>' + extraCss + '</style>\n' +
    '</head>\n<body>\n<div id="editor">' + (opts.html || '') + '</div>\n</body>\n</html>\n';
}

function buildPrintHtml(opts) {
  return buildDocumentHtml(opts, PRINT_CSS);
}

function buildHtmlExport(opts) {
  return buildDocumentHtml(opts, EXPORT_CSS);
}

module.exports = { buildPrintHtml, buildHtmlExport };
