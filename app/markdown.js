/* Lumen Markdown engine: parse(md) -> editor block HTML, serialize(rootEl) -> markdown.
   Works in both browser (window.MarkdownLite) and Node (module.exports) for tests. */
(function (root, factory) {
  if (typeof module === 'object' && module.exports) module.exports = factory();
  else root.MarkdownLite = factory();
})(typeof self !== 'undefined' ? self : this, function () {
  'use strict';

  function esc(s) {
    return String(s).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
  }
  function escAttr(s) { return esc(s).replace(/'/g, '&#39;'); }
  function isWordChar(ch) { return !!ch && /[\p{L}\p{N}]/u.test(ch); }

  var PUNCT = /[\\`*_{}\[\]()#+\-.!~>|]/;

  /* ============================ inline ============================ */

  function matchLink(src, i) {
    // src[i] === '['
    var depth = 0, j = i;
    for (; j < src.length; j++) {
      if (src[j] === '\\') { j++; continue; }
      if (src[j] === '[') depth++;
      else if (src[j] === ']') { depth--; if (depth === 0) break; }
    }
    if (depth !== 0 || src[j + 1] !== '(') return null;
    var text = src.slice(i + 1, j);
    var k = j + 2, pdepth = 1;
    for (; k < src.length; k++) {
      if (src[k] === '\\') { k++; continue; }
      if (src[k] === '(') pdepth++;
      else if (src[k] === ')') { pdepth--; if (pdepth === 0) break; }
    }
    if (pdepth !== 0) return null;
    var inside = src.slice(j + 2, k).trim();
    var url = inside, title = '';
    var tm = /^(\S+)\s+["'](.*)["']$/.exec(inside);
    if (tm) { url = tm[1]; title = tm[2]; }
    if (url.length > 1 && url[0] === '<' && url[url.length - 1] === '>') {
      url = url.slice(1, -1).replace(/\\([()])/g, '$1');
    }
    return { text: text, url: url, title: title, end: k + 1 };
  }

  function findCloseD(src, from, delim, ch) {
    var single = delim.length === 1;
    var j = src.indexOf(delim, from);
    while (j !== -1) {
      var before = src[j - 1];
      var after = src[j + delim.length];
      var ok = j > from;
      if (ok && single && (before === ch || after === ch)) ok = false;
      if (ok && /\s/.test(before)) ok = false;
      if (ok && ch === '_' && isWordChar(after)) ok = false;
      if (ok) return j;
      j = src.indexOf(delim, j + 1);
    }
    return -1;
  }

  function inline(src) {
    var out = '';
    var i = 0;
    var n = src.length;
    while (i < n) {
      var c = src[i];
      if (c === '\\' && i + 1 < n && PUNCT.test(src[i + 1])) {
        out += esc(src[i + 1]); i += 2; continue;
      }
      if (c === '`') {
        var run = 1; while (src[i + run] === '`') run++;
        var fence = new Array(run + 1).join('`');
        var j = src.indexOf(fence, i + run);
        while (j !== -1) {
          var k = j;
          while (src[k] === '`') k++;
          if (k - j !== run) { j = src.indexOf(fence, k); continue; }
          break;
        }
        if (j !== -1) {
          var code = src.slice(i + run, j);
          if (code.length > 1 && code[0] === ' ' && code[code.length - 1] === ' ' && code.trim() !== '') code = code.slice(1, -1);
          out += '<code class="inline-code">' + esc(code) + '</code>';
          i = j + run; continue;
        }
      }
      if (c === '!' && src[i + 1] === '[') {
        var im = matchLink(src, i + 1);
        if (im) {
          out += '<img class="md-img" src="' + escAttr(im.url) + '" data-src="' + escAttr(im.url) + '" alt="' + escAttr(im.text) + '"' +
            (im.title ? ' title="' + escAttr(im.title) + '"' : '') + '>';
          i = im.end; continue;
        }
      }
      if (c === '[') {
        var lm = matchLink(src, i);
        if (lm) {
          out += '<a href="' + escAttr(lm.url) + '"' + (lm.title ? ' title="' + escAttr(lm.title) + '"' : '') + '>' + inline(lm.text) + '</a>';
          i = lm.end; continue;
        }
      }
      if (c === '<') {
        var am = /^<((?:https?:\/\/|mailto:)[^\s<>]+)>/.exec(src.slice(i));
        if (am) { out += '<a href="' + escAttr(am[1]) + '">' + esc(am[1]) + '</a>'; i += am[0].length; continue; }
      }
      if (c === '~' && src[i + 1] === '~') {
        var tj = src.indexOf('~~', i + 2);
        while (tj !== -1 && (tj === i + 2 || /\s/.test(src[tj - 1]))) tj = src.indexOf('~~', tj + 1);
        if (tj !== -1) {
          out += '<del>' + inline(src.slice(i + 2, tj)) + '</del>';
          i = tj + 2; continue;
        }
      }
      if (c === '*' || c === '_') {
        var prev = src[i - 1], next = src[i + 1];
        var canOpen = next && !/\s/.test(next) && (c === '*' || !isWordChar(prev));
        if (canOpen) {
          if (src[i + 1] === c) {
            var sj = findCloseD(src, i + 2, c + c, c);
            if (sj !== -1) {
              out += '<strong>' + inline(src.slice(i + 2, sj)) + '</strong>';
              i = sj + 2; continue;
            }
          }
          var ej = findCloseD(src, i + 1, c, c);
          if (ej !== -1) {
            out += '<em>' + inline(src.slice(i + 1, ej)) + '</em>';
            i = ej + 1; continue;
          }
        }
      }
      if (c === '\n') { out += '<br>'; i++; continue; }
      out += esc(c); i++;
    }
    return out;
  }

  /* ============================ blocks ============================ */

  var RE_FENCE = /^ {0,3}(`{3,}|~{3,})\s*([^\s`]*)\s*$/;
  var RE_HEADING = /^ {0,3}(#{1,6})(?:[ \t]+(.*?))?[ \t]*$/;
  var RE_HR = /^ {0,3}(?:(?:\*[ \t]*){3,}|(?:-[ \t]*){3,}|(?:_[ \t]*){3,})$/;
  var RE_QUOTE = /^ {0,3}>[ \t]?(.*)$/;
  var RE_LIST = /^([ \t]*)([-*+]|\d{1,9}[.)])(?:[ \t]+(.*)|[ \t]*)$/;
  var RE_TASK = /^\[([ xX])\][ \t]+(.*)$/;
  var RE_TABLE_DELIM = /^\s*\|?\s*:?-{2,}:?\s*(?:\|\s*:?-{2,}:?\s*)*\|?\s*$/;

  function codeBlockHtml(code, lang) {
    return '<div class="blk blk-code" data-lang="' + escAttr(lang || '') + '">' +
      '<div class="code-head" contenteditable="false">' +
      '<span class="code-dots"><i></i><i></i><i></i></span>' +
      '<span class="code-lang" contenteditable="true" spellcheck="false" data-empty="TEXT" data-lang="' + escAttr(lang || '') + '">' + esc(lang || '') + '</span>' +
      '<button class="code-copy" type="button" tabindex="-1">复制</button>' +
      '</div>' +
      '<pre class="code-pre"><code contenteditable="plaintext-only" spellcheck="false">' + esc(code) + '</code></pre>' +
      '</div>';
  }

  function hrHtml() {
    return '<div class="blk blk-hr" contenteditable="false"><hr></div>';
  }

  function paragraphHtml(content) {
    return '<div class="blk blk-p">' + content + '</div>';
  }

  function headingHtml(level, content) {
    return '<div class="blk blk-h" data-level="' + level + '">' + content + '</div>';
  }

  function liHtml(listType, depth, content, checked) {
    var checkedAttr = listType === 'task' ? ' data-checked="' + (checked ? 'true' : 'false') + '"' : '';
    var box = listType === 'task'
      ? '<span class="task-box" contenteditable="false"><input type="checkbox" tabindex="-1"' + (checked ? ' checked' : '') + '></span>'
      : '';
    return '<div class="blk blk-li" data-list="' + listType + '" data-depth="' + depth + '" data-num="1"' + checkedAttr +
      ' style="--depth:' + depth + '">' + box + content + '</div>';
  }

  function quoteHtml(content) {
    return '<div class="blk blk-quote">' + content + '</div>';
  }

  function splitTableRow(line) {
    var s = line.trim();
    if (s[0] === '|') s = s.slice(1);
    if (s.length && s[s.length - 1] === '|' && s[s.length - 2] !== '\\') s = s.slice(0, -1);
    var cells = [], cur = '';
    for (var k = 0; k < s.length; k++) {
      if (s[k] === '\\' && s[k + 1] === '|') { cur += '|'; k++; continue; }
      if (s[k] === '|') { cells.push(cur.trim()); cur = ''; continue; }
      cur += s[k];
    }
    cells.push(cur.trim());
    return cells;
  }

  function parseTable(lines, start) {
    var header = splitTableRow(lines[start]);
    var isDelim = function (l) { return l.indexOf('|') !== -1 && RE_TABLE_DELIM.test(l) && l.indexOf('-') !== -1; };
    if (!isDelim(lines[start + 1])) return null;
    var aligns = splitTableRow(lines[start + 1]).map(function (c) {
      var l = c[0] === ':', r = c[c.length - 1] === ':';
      return l && r ? 'center' : r ? 'right' : l ? 'left' : '';
    });
    var cols = header.length;
    var body = [];
    var i = start + 2;
    while (i < lines.length && lines[i].trim() !== '' && lines[i].indexOf('|') !== -1) {
      var row = splitTableRow(lines[i]);
      if (row.length === 1 && row[0] === '') break;
      body.push(row);
      i++;
    }
    var cell = function (tag, align, content) {
      return '<' + tag + (align ? ' data-align="' + align + '" style="text-align:' + align + '"' : '') + '>' + inline(content || '') + '</' + tag + '>';
    };
    var html = '<div class="blk blk-table">' +
      '<div class="table-tools" contenteditable="false">' +
      '<button type="button" data-act="row-add" tabindex="-1">+ 行</button>' +
      '<button type="button" data-act="row-del" tabindex="-1">− 行</button>' +
      '<button type="button" data-act="col-add" tabindex="-1">+ 列</button>' +
      '<button type="button" data-act="col-del" tabindex="-1">− 列</button>' +
      '<button type="button" data-act="table-del" class="danger" tabindex="-1">删除表格</button>' +
      '</div><table class="md-table"><thead><tr>';
    for (var c = 0; c < cols; c++) html += cell('th', aligns[c] || '', header[c]);
    html += '</tr></thead><tbody>';
    body.forEach(function (row) {
      html += '<tr>';
      for (var c2 = 0; c2 < cols; c2++) html += cell('td', aligns[c2] || '', row[c2]);
      html += '</tr>';
    });
    html += '</tbody></table></div>';
    return { html: html, next: i };
  }

  function parseList(lines, start) {
    var out = [];
    var stack = [];
    var i = start;
    var lastItem = null; // { depth, indent, listType }
    var first = true;
    while (i < lines.length) {
      var line = lines[i];
      if (/^\s*$/.test(line)) {
        // loose list: keep going only if next non-blank line is another list item
        var k = i + 1;
        while (k < lines.length && /^\s*$/.test(lines[k])) k++;
        if (k < lines.length && RE_LIST.test(lines[k])) { i = k; continue; }
        break;
      }
      var m = RE_LIST.exec(line);
      if (m) {
        var indent = m[1].replace(/\t/g, '    ').length;
        var marker = m[2];
        var content = m[3] || '';
        var ordered = /\d/.test(marker);
        var listType = ordered ? 'ol' : 'ul';
        var checked = null;
        var tm = RE_TASK.exec(content);
        if (tm) { listType = 'task'; checked = tm[1].toLowerCase() === 'x'; content = tm[2]; }
        if (first) { stack = [indent]; first = false; }
        else {
          while (stack.length > 1 && indent < stack[stack.length - 1] - 1) stack.pop();
          if (indent > stack[stack.length - 1] + 1 && stack.length < 7) stack.push(indent);
          else if (indent <= stack[stack.length - 1] - 1 && stack.length === 1) stack[0] = indent;
        }
        var depth = stack.length - 1;
        out.push(liHtml(listType, depth, inline(content), checked));
        lastItem = { depth: depth, indent: indent };
        i++;
        continue;
      }
      // continuation line for the previous item (indented, non-list)
      if (lastItem && /^[ \t]+\S/.test(line)) {
        out[out.length - 1] = out[out.length - 1].replace(/<\/div>$/, '<br>' + inline(line.trim()) + '</div>');
        i++;
        continue;
      }
      break;
    }
    return { html: out.join(''), next: i };
  }

  function parseQuote(lines, start) {
    var qLines = [];
    var i = start;
    while (i < lines.length) {
      var qm = RE_QUOTE.exec(lines[i]);
      if (qm) { qLines.push(qm[1]); i++; continue; }
      if (/^\s*$/.test(lines[i]) && i + 1 < lines.length && RE_QUOTE.test(lines[i + 1])) {
        qLines.push(''); i++; continue;
      }
      break;
    }
    // consecutive non-blank lines form one quote block; blank lines separate quote blocks
    var out = [];
    var buf = [];
    var flush = function () {
      if (!buf.length) return;
      out.push(quoteHtml(inline(buf.join('\n'))));
      buf = [];
    };
    qLines.forEach(function (l) {
      if (l.trim() === '') flush();
      else buf.push(l.replace(/\s+$/, ''));
    });
    flush();
    return { html: out.join(''), next: i };
  }

  function parse(md) {
    md = String(md == null ? '' : md).replace(/\r\n?/g, '\n');
    var lines = md.split('\n');
    var blocks = [];
    var i = 0;
    var n = lines.length;
    while (i < n) {
      var line = lines[i];
      if (/^\s*$/.test(line)) { i++; continue; }

      var m = RE_FENCE.exec(line);
      if (m) {
        var fence = m[1], lang = m[2] || '';
        var close = new RegExp('^ {0,3}' + (fence[0] === '`' ? '`' : '~') + '{' + fence.length + ',}\\s*$');
        var codeLines = [];
        i++;
        while (i < n) {
          if (close.test(lines[i])) { i++; break; }
          codeLines.push(lines[i]); i++;
        }
        while (codeLines.length && /^\s*$/.test(codeLines[codeLines.length - 1])) codeLines.pop();
        blocks.push(codeBlockHtml(codeLines.join('\n'), lang));
        continue;
      }

      m = RE_HEADING.exec(line);
      if (m) {
        var level = m[1].length;
        var content = (m[2] || '').replace(/\s+#+\s*$/, '');
        blocks.push(headingHtml(level, inline(content)));
        i++; continue;
      }

      if (RE_HR.test(line)) { blocks.push(hrHtml()); i++; continue; }

      if (RE_QUOTE.test(line)) {
        var qr = parseQuote(lines, i);
        blocks.push(qr.html); i = qr.next; continue;
      }

      if (line.indexOf('|') !== -1 && i + 1 < n) {
        var tr = parseTable(lines, i);
        if (tr) { blocks.push(tr.html); i = tr.next; continue; }
      }

      if (RE_LIST.test(line)) {
        var lr = parseList(lines, i);
        blocks.push(lr.html); i = lr.next; continue;
      }

      // paragraph
      var pLines = [];
      while (i < n) {
        var l = lines[i];
        if (/^\s*$/.test(l)) break;
        if (pLines.length > 0) {
          if (RE_FENCE.test(l) || RE_HEADING.test(l) || RE_HR.test(l) || RE_QUOTE.test(l) || RE_LIST.test(l)) break;
          if (l.indexOf('|') !== -1 && i + 1 < n && RE_TABLE_DELIM.test(lines[i + 1]) && lines[i + 1].indexOf('-') !== -1) break;
        }
        pLines.push(l.replace(/\s+$/, ''));
        i++;
      }
      blocks.push(paragraphHtml(inline(pLines.join('\n'))));
    }
    return blocks.join('');
  }

  /* ============================ serialize (DOM) ============================ */

  function escapeMd(text, escapePipe) {
    var out = '';
    for (var i = 0; i < text.length; i++) {
      var c = text[i];
      if (c === '\\' || c === '*' || c === '`' || c === '~' || c === '[' || c === ']') { out += '\\' + c; continue; }
      if (c === '|' && escapePipe) { out += '\\|'; continue; }
      if (c === '_') {
        var prev = text[i - 1] || '', next = text[i + 1] || '';
        if (!isWordChar(prev) || !isWordChar(next)) out += '\\_'; else out += c;
        continue;
      }
      out += c;
    }
    return out;
  }

  function escapeLineStart(md) {
    return md.split('\n').map(function (line) {
      if (/^\s*(?:#{1,6}\s|>|[-+]\s|\d+[.)]\s|```|~~~|\|)/.test(line) || /^\s*(?:[-*_]\s*){3,}$/.test(line)) {
        return line.replace(/^(\s*)(.)/, '$1\\$2');
      }
      return line;
    }).join('\n');
  }

  function longestRun(text, ch) {
    var best = 0, cur = 0;
    for (var i = 0; i < text.length; i++) {
      if (text[i] === ch) { cur++; if (cur > best) best = cur; } else cur = 0;
    }
    return best;
  }

  function inlineFromNode(node, opts) {
    opts = opts || {};
    var out = '';
    for (var i = 0; i < node.childNodes.length; i++) {
      var n = node.childNodes[i];
      if (n.nodeType === 3) { out += escapeMd(n.nodeValue.replace(/\u200b/g, '').replace(/\u00a0/g, ' '), opts.inCell); continue; }
      if (n.nodeType !== 1) continue;
      var tag = n.tagName.toUpperCase();
      if (tag === 'BR') { out += opts.inCell ? '<br>' : '  \n'; continue; }
      if (n.classList && n.classList.contains('task-box')) continue;
      if (tag === 'INPUT') continue;
      if (tag === 'IMG') {
        var src = n.getAttribute('data-src') || n.getAttribute('src') || '';
        var url = /\s/.test(src) ? '<' + src + '>' : src;
        out += '![' + (n.getAttribute('alt') || '') + '](' + url + ')';
        continue;
      }
      if (tag === 'CODE') {
        var t = n.textContent;
        var ticks = longestRun(t, '`') + 1;
        var fence = new Array(ticks + 1).join('`');
        var pad = (t[0] === '`' || t[t.length - 1] === '`' || (t[0] === ' ' && t[t.length - 1] === ' ' && t.trim())) ? ' ' : '';
        out += fence + pad + t + pad + fence;
        continue;
      }
      if (tag === 'STRONG' || tag === 'B') {
        var si = inlineFromNode(n, opts);
        out += si.trim() ? '**' + si + '**' : si; continue;
      }
      if (tag === 'EM' || tag === 'I') {
        var ei = inlineFromNode(n, opts);
        out += ei.trim() ? '*' + ei + '*' : ei; continue;
      }
      if (tag === 'DEL' || tag === 'S' || tag === 'STRIKE') {
        var di = inlineFromNode(n, opts);
        out += di.trim() ? '~~' + di + '~~' : di; continue;
      }
      if (tag === 'A') {
        var href = n.getAttribute('href') || '';
        var inner = inlineFromNode(n, opts);
        out += '[' + inner + '](' + (/[()\s]/.test(href) ? '<' + href + '>' : href) + ')';
        continue;
      }
      out += inlineFromNode(n, opts);
    }
    return out;
  }

  function serializeTable(el) {
    var rows = Array.prototype.slice.call(el.querySelectorAll('tr'));
    if (!rows.length) return '';
    var grid = rows.map(function (tr) {
      return Array.prototype.slice.call(tr.children).map(function (cell) {
        return inlineFromNode(cell, { inCell: true }).trim();
      });
    });
    var aligns = Array.prototype.slice.call(rows[0].children).map(function (th) {
      return th.getAttribute('data-align') || '';
    });
    var cols = grid[0].length;
    var pad = function (r, c) { return r[c] !== undefined ? r[c] : ''; };
    var line = function (r) {
      var cells = [];
      for (var c = 0; c < cols; c++) cells.push(' ' + pad(r, c) + ' ');
      return '|' + cells.join('|') + '|';
    };
    var delim = '|' + aligns.map(function (a) {
      return a === 'center' ? ' :---: ' : a === 'right' ? ' ---: ' : a === 'left' ? ' :--- ' : ' --- ';
    }).join('|') + '|';
    var out = [line(grid[0]), delim];
    for (var r = 1; r < grid.length; r++) out.push(line(grid[r]));
    return out.join('\n');
  }

  function serialize(root) {
    var parts = [];
    var prev = null; // { kind: 'li'|'quote'|other, listType }
    var children = Array.prototype.slice.call(root.children || []);
    children.forEach(function (el) {
      if (!el.classList) return;
      var md = null;
      var kind = 'other';
      var listType = null;
      if (el.classList.contains('blk-p')) {
        var imgs = el.querySelectorAll('img');
        var txt = inlineFromNode(el, {}).trim();
        if (imgs.length && txt.replace(/!\[[^\]]*\]\([^)]*\)/g, '').trim() === '') {
          md = txt; // image-only paragraph
        } else {
          md = txt ? escapeLineStart(txt) : '';
        }
      } else if (el.classList.contains('blk-h')) {
        var level = parseInt(el.getAttribute('data-level'), 10) || 1;
        md = new Array(level + 1).join('#') + ' ' + inlineFromNode(el, {}).trim();
      } else if (el.classList.contains('blk-li')) {
        kind = 'li';
        listType = el.getAttribute('data-list') || 'ul';
        var depth = parseInt(el.getAttribute('data-depth'), 10) || 0;
        var text = inlineFromNode(el, {}).trim();
        var indent = new Array(depth + 1).join('    ');
        var marker = listType === 'ol' ? ((parseInt(el.getAttribute('data-num'), 10) || 1) + '.') : listType === 'task' ? '-' : '-';
        var lines = text.split('\n');
        var head = indent + marker + ' ';
        if (listType === 'task') head += el.getAttribute('data-checked') === 'true' ? '[x] ' : '[ ] ';
        md = head + lines[0] + lines.slice(1).map(function (l) {
          return '\n' + indent + '    ' + l;
        }).join('');
      } else if (el.classList.contains('blk-quote')) {
        kind = 'quote';
        var qt = inlineFromNode(el, {}).trim();
        md = qt.split('\n').map(function (l) { return l.trim() ? '> ' + l : '>'; }).join('\n');
      } else if (el.classList.contains('blk-code')) {
        var codeEl = el.querySelector('code');
        var code = codeEl ? codeEl.textContent.replace(/\n$/, '') : '';
        var lang = el.getAttribute('data-lang') || '';
        md = '```' + lang + '\n' + code + '\n```';
      } else if (el.classList.contains('blk-hr')) {
        md = '---';
      } else if (el.classList.contains('blk-table')) {
        md = serializeTable(el);
      }
      if (md === null || md === '') {
        if (kind === 'other' && !el.classList.contains('blk-p')) return;
        if (md === '') return;
      }
      var sep = '';
      if (parts.length) {
        if (kind === 'li' && prev && prev.kind === 'li') sep = '\n';
        else if (kind === 'quote' && prev && prev.kind === 'quote') sep = '\n>\n';
        else sep = '\n\n';
      }
      parts.push(sep + md);
      prev = { kind: kind, listType: listType };
    });
    var result = parts.join('');
    return result ? result + '\n' : '';
  }

  return {
    parse: parse,
    serialize: serialize,
    inline: inline,
    escapeMd: escapeMd,
    codeBlockHtml: codeBlockHtml,
    liHtml: liHtml,
    headingHtml: headingHtml,
    paragraphHtml: paragraphHtml,
    quoteHtml: quoteHtml,
    hrHtml: hrHtml
  };
});
