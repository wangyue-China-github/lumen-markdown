/* Lumen editor engine — flat block model on a single contenteditable root. */
(function () {
  'use strict';

  var MD = window.MarkdownLite;
  var BLOCK_SELECTOR = '.blk';

  function el(tag, cls) {
    var d = document.createElement(tag);
    if (cls) d.className = cls;
    return d;
  }
  function isText(n) { return n && n.nodeType === 3; }
  function isEl(n) { return n && n.nodeType === 1; }
  function clamp(v, a, b) { return Math.max(a, Math.min(b, v)); }
  // the single non-empty text node of a block, ignoring empty text nodes browsers leave behind
  function soleTextNode(block) {
    var node = null;
    for (var i = 0; i < block.childNodes.length; i++) {
      var c = block.childNodes[i];
      if (!isText(c)) return null;
      if (c.nodeValue.length) { if (node) return null; node = c; }
    }
    return node;
  }

  /* ============================ History ============================ */

  function History(editor) {
    this.editor = editor;
    this.stack = [];
    this.index = -1;
    this.lastTs = 0;
  }
  History.prototype.snap = function () {
    return { html: this.editor.root.innerHTML, sel: this.editor.saveSel() };
  };
  History.prototype.reset = function () {
    this.stack = [this.snap()];
    this.index = 0;
    this.lastTs = 0;
  };
  History.prototype.record = function (force) {
    var cur = this.snap();
    var top = this.stack[this.index];
    if (top && top.html === cur.html) { top.sel = cur.sel; return; }
    var now = Date.now();
    if (!force && top && now - this.lastTs < 700) {
      this.stack[this.index] = cur;
    } else {
      this.stack.length = this.index + 1;
      this.stack.push(cur);
      this.index = this.stack.length - 1;
      if (this.stack.length > 200) { this.stack.shift(); this.index--; }
    }
    this.lastTs = now;
  };
  History.prototype.apply = function (s) {
    var ed = this.editor;
    ed.root.innerHTML = s.html;
    ed.resolveImages();
    ed.refreshBlocks();
    ed.restoreSel(s.sel);
    ed.emitChange({ history: true });
  };
  History.prototype.undo = function () {
    if (this.index <= 0) return false;
    this.index--;
    this.apply(this.stack[this.index]);
    return true;
  };
  History.prototype.redo = function () {
    if (this.index >= this.stack.length - 1) return false;
    this.index++;
    this.apply(this.stack[this.index]);
    return true;
  };

  /* ============================ Editor ============================ */

  function LumenEditor(root, opts) {
    opts = opts || {};
    this.root = root;
    this.onChange = opts.onChange || function () {};
    this.onState = opts.onState || function () {};
    this.docPath = opts.docPath || null;
    this.docDir = opts.docDir || '';
    this.composing = false;
    this.history = new History(this);
    this.hoverCell = null;
    this.bind();
    this.refreshBlocks();
    this.history.reset();
  }

  var P = LumenEditor.prototype;

  /* ---------- coordinates ---------- */

  P.topBlock = function (node) {
    if (!node || node === this.root) return null;
    var n = isEl(node) ? node : node.parentNode;
    while (n && n.parentNode !== this.root) n = n.parentNode;
    return n && n.parentNode === this.root ? n : null;
  };

  P.currentRange = function () {
    var sel = window.getSelection();
    if (!sel || !sel.rangeCount) return null;
    var r = sel.getRangeAt(0);
    if (!this.root.contains(r.startContainer) || !this.root.contains(r.endContainer)) return null;
    return r;
  };

  P.placeCaret = function (node, offset) {
    var sel = window.getSelection();
    var r = document.createRange();
    var max = isText(node) ? node.nodeValue.length : node.childNodes.length;
    r.setStart(node, clamp(offset || 0, 0, max));
    r.collapse(true);
    sel.removeAllRanges();
    sel.addRange(r);
  };

  P.placeCaretAtEnd = function (block) {
    if (!block) return;
    if (block.classList.contains('blk-code')) {
      var code = block.querySelector('code');
      if (code) { this.placeCaret(code, code.textContent.length); return; }
    }
    var walker = document.createTreeWalker(block, NodeFilter.SHOW_TEXT, null);
    var last = null, n;
    while ((n = walker.nextNode())) last = n;
    if (last) this.placeCaret(last, last.nodeValue.length);
    else this.placeCaret(block, block.childNodes.length);
  };

  P.placeCaretAtStart = function (block) {
    if (!block) return;
    if (block.classList.contains('blk-code')) {
      var code = block.querySelector('code');
      if (code) { this.placeCaret(code, 0); return; }
    }
    var walker = document.createTreeWalker(block, NodeFilter.SHOW_TEXT, null);
    var first = walker.nextNode();
    if (first) {
      this.placeCaret(first, first.nodeValue.indexOf('\u200b') === 0 ? 1 : 0);
    } else if (block.querySelector(':scope > .task-box')) {
      var tn = document.createTextNode('\u200b');
      block.appendChild(tn);
      this.placeCaret(tn, 1);
    } else {
      this.placeCaret(block, 0);
    }
  };

  P.saveSel = function () {
    var r = this.currentRange();
    if (!r) return null;
    var pathOf = function (node) {
      var p = [], n = node;
      while (n && n !== this.root) {
        p.unshift(Array.prototype.indexOf.call(n.parentNode.childNodes, n));
        n = n.parentNode;
      }
      return n === this.root ? p : null;
    }.bind(this);
    var s = pathOf(r.startContainer), e = pathOf(r.endContainer);
    if (!s || !e) return null;
    return { s: s, so: r.startOffset, e: e, eo: r.endOffset };
  };

  P.restoreSel = function (s) {
    if (!s) return;
    var resolve = function (path) {
      var n = this.root;
      for (var i = 0; i < path.length; i++) {
        if (!n || !n.childNodes[path[i]]) return null;
        n = n.childNodes[path[i]];
      }
      return n;
    }.bind(this);
    var a = resolve(s.s), b = resolve(s.e);
    if (!a || !b) return;
    try {
      var r = document.createRange();
      var maxA = isText(a) ? a.nodeValue.length : a.childNodes.length;
      var maxB = isText(b) ? b.nodeValue.length : b.childNodes.length;
      r.setStart(a, clamp(s.so, 0, maxA));
      r.setEnd(b, clamp(s.eo, 0, maxB));
      var sel = window.getSelection();
      sel.removeAllRanges();
      sel.addRange(r);
    } catch (err) { /* ignore */ }
  };

  P.isAtStart = function (range, block) {
    if (!range.collapsed) return false;
    var r = document.createRange();
    r.selectNodeContents(block);
    try { r.setEnd(range.startContainer, range.startOffset); } catch (e) { return false; }
    return r.toString().replace(/\u200b/g, '').length === 0;
  };

  P.textOffset = function (block, range) {
    var r = document.createRange();
    r.selectNodeContents(block);
    try { r.setEnd(range.startContainer, range.startOffset); } catch (e) { return 0; }
    return r.toString().length;
  };

  P.insertPlainAtCaret = function (text) {
    var range = this.currentRange();
    if (!range) return;
    if (!range.collapsed) range.deleteContents();
    var node = range.startContainer;
    if (isText(node)) {
      var value = node.nodeValue, off = range.startOffset;
      node.nodeValue = value.slice(0, off) + text + value.slice(off);
      this.placeCaret(node, off + text.length);
      return;
    }
    var tn = document.createTextNode(text);
    node.insertBefore(tn, node.childNodes[range.startOffset] || null);
    this.placeCaret(tn, text.length);
  };

  P.placeAtTextOffset = function (block, offset) {
    var walker = document.createTreeWalker(block, NodeFilter.SHOW_TEXT, null);
    var n, acc = 0, last = null;
    while ((n = walker.nextNode())) {
      var len = n.nodeValue.length;
      if (offset <= acc + len) { this.placeCaret(n, offset - acc); return; }
      acc += len;
      last = n;
    }
    if (last) this.placeCaret(last, last.nodeValue.length);
    else this.placeCaret(block, 0);
  };

  /* ---------- history / change plumbing ---------- */

  P.emitChange = function (meta) {
    this.onChange(meta || {});
  };

  P.commit = function (force) {
    this.refreshBlocks();
    this.history.record(force !== false);
    this.emitChange({});
  };

  P.refreshBlocks = function () {
    var kids = this.root.children;
    for (var i = 0; i < kids.length; i++) {
      var b = kids[i];
      if (b.classList.contains('blk-code')) {
        var code = b.querySelector('code');
        if (code) code.classList.toggle('is-empty', code.textContent === '');
      }
      if (b.classList.contains('blk-p')) {
        var hasImg = !!b.querySelector('img');
        var txt = b.textContent.replace(/\u200b/g, '').trim();
        b.classList.toggle('img-only', hasImg && txt === '' && b.querySelectorAll('img').length >= 1);
      }
    }
    this.updateListNumbers();
  };

  P.updateListNumbers = function () {
    var kids = this.root.children;
    var counters = {};
    var prev = null;
    for (var i = 0; i < kids.length; i++) {
      var b = kids[i];
      if (!b.classList.contains('blk-li')) { counters = {}; prev = null; continue; }
      var type = b.getAttribute('data-list');
      var depth = parseInt(b.getAttribute('data-depth'), 10) || 0;
      if (type === 'ol') {
        var prevDepth = prev ? parseInt(prev.getAttribute('data-depth'), 10) || 0 : -1;
        if (prev && prev.getAttribute('data-list') === 'ol' && prevDepth === depth) {
          counters[depth] = (counters[depth] || 0) + 1;
        } else {
          counters[depth] = 1;
        }
        for (var k in counters) if (+k > depth) delete counters[k];
        b.setAttribute('data-num', String(counters[depth]));
      } else {
        for (var k2 in counters) if (+k2 >= depth) delete counters[k2];
        b.setAttribute('data-num', '1');
      }
      prev = b;
    }
  };

  /* ---------- sanitize ---------- */

  P.sanitize = function () {
    var kids = Array.prototype.slice.call(this.root.childNodes);
    for (var i = 0; i < kids.length; i++) {
      var n = kids[i];
      if (isText(n)) {
        if (n.nodeValue === '') { n.remove(); continue; }
        var p = this.createBlock('p');
        this.root.insertBefore(p, n);
        p.appendChild(n);
        this.cleanParagraph(p);
      } else if (isEl(n) && !n.classList.contains('blk')) {
        var block = this.elementToBlock(n);
        if (block && block !== n) this.root.replaceChild(block, n);
      }
    }
    // normalize blocks: unwrap stray inline wrappers? keep. Remove empty text nodes at block edges
    var blocks = Array.prototype.slice.call(this.root.children);
    blocks.forEach(function (b) {
      if (b.classList.contains('blk-p')) this.cleanParagraph(b);
    }, this);
  };

  P.cleanParagraph = function (p) {
    // single <br> only => empty paragraph
    var only = p.childNodes.length === 1 && isEl(p.firstChild) && p.firstChild.tagName === 'BR';
    if (only) p.innerHTML = '';
    // unwrap invalid nested blocks that browsers sometimes inject (div/p inside block)
    var nested = p.querySelectorAll('div, p, h1, h2, h3, h4, h5, h6, ul, ol, li, table, blockquote, pre');
    if (nested.length) {
      // split the paragraph into separate blocks
      var frag = document.createDocumentFragment();
      var cur = p.cloneNode(false);
      Array.prototype.slice.call(p.childNodes).forEach(function (n) {
        if (isEl(n) && /^(DIV|P|H[1-6]|UL|OL|LI|TABLE|BLOCKQUOTE|PRE)$/.test(n.tagName)) {
          if (cur.childNodes.length) { frag.appendChild(cur); cur = p.cloneNode(false); }
          frag.appendChild(n);
        } else {
          cur.appendChild(n);
        }
      });
      if (cur.childNodes.length) frag.appendChild(cur);
      p.parentNode.insertBefore(frag, p);
      p.remove();
    } else if (p.childNodes.length > 1) {
      // strip leading/trailing <br> browsers leave behind
      while (p.lastChild && isEl(p.lastChild) && p.lastChild.tagName === 'BR' && p.lastChild.previousSibling === null) p.lastChild.remove();
    }
  };

  P.elementToBlock = function (n) {
    var tag = n.tagName;
    if (/^H[1-6]$/.test(tag)) {
      var h = this.createBlock('h', { level: +tag[1] });
      while (n.firstChild) h.appendChild(n.firstChild);
      return h;
    }
    if (tag === 'HR') {
      var wrap = this.createBlock('hr');
      return wrap;
    }
    if (tag === 'PRE') {
      var tmp = document.createElement('div');
      tmp.innerHTML = MD.codeBlockHtml(n.textContent, '');
      return tmp.firstElementChild;
    }
    if (tag === 'BLOCKQUOTE') {
      var q = this.createBlock('quote');
      while (n.firstChild) {
        var c = n.firstChild;
        if (isEl(c) && /^(DIV|P)$/.test(c.tagName) && c.nextSibling) {
          var q2 = this.createBlock('quote');
          while (c.firstChild) q2.appendChild(c.firstChild);
          n.removeChild(c);
          return q2; // remaining handled next pass
        }
        q.appendChild(c);
      }
      return q;
    }
    if (tag === 'UL' || tag === 'OL') {
      var isTask = tag === 'UL';
      var first = n.querySelector('li');
      var tmpLi = this.createBlock('li', { list: tag === 'OL' ? 'ol' : 'ul', depth: 0 });
      var inner = n.textContent.trim();
      tmpLi.textContent = inner;
      // replace whole list with single item (rare browser-generated case)
      return tmpLi;
    }
    // p, div, section, inline elements...
    var p = this.createBlock('p');
    if (/^(P|DIV|SECTION|ARTICLE)$/.test(tag)) {
      while (n.firstChild) p.appendChild(n.firstChild);
    } else {
      p.appendChild(n.cloneNode(true));
    }
    this.cleanParagraph(p);
    return p;
  };

  /* ---------- block factories ---------- */

  P.createBlock = function (kind, opts) {
    opts = opts || {};
    var d;
    if (kind === 'p') { d = el('div', 'blk blk-p'); }
    else if (kind === 'quote') { d = el('div', 'blk blk-quote'); }
    else if (kind === 'h') {
      d = el('div', 'blk blk-h');
      d.setAttribute('data-level', String(opts.level || 1));
    } else if (kind === 'li') {
      d = el('div', 'blk blk-li');
      var list = opts.list || 'ul';
      var depth = opts.depth || 0;
      d.setAttribute('data-list', list);
      d.setAttribute('data-depth', String(depth));
      d.setAttribute('data-num', String(opts.num || 1));
      d.style.setProperty('--depth', String(depth));
      if (list === 'task') this.attachTaskBox(d, !!opts.checked);
    } else if (kind === 'hr') {
      d = el('div', 'blk blk-hr');
      d.setAttribute('contenteditable', 'false');
      d.innerHTML = '<hr>';
    } else if (kind === 'code') {
      var tmp = document.createElement('div');
      tmp.innerHTML = MD.codeBlockHtml(opts.code || '', opts.lang || '');
      d = tmp.firstElementChild;
    }
    return d;
  };

  P.attachTaskBox = function (li, checked) {
    li.setAttribute('data-checked', checked ? 'true' : 'false');
    var box = el('span', 'task-box');
    box.setAttribute('contenteditable', 'false');
    var input = document.createElement('input');
    input.type = 'checkbox';
    input.tabIndex = -1;
    input.checked = !!checked;
    box.appendChild(input);
    li.insertBefore(box, li.firstChild);
  };

  P.detachTaskBox = function (li) {
    li.removeAttribute('data-checked');
    var box = li.querySelector(':scope > .task-box');
    if (box) box.remove();
  };

  /* ---------- extract after caret ---------- */

  P.extractAfterCaret = function (range, block) {
    var r = document.createRange();
    r.setStart(range.startContainer, range.startOffset);
    r.setEnd(block, block.childNodes.length);
    var frag = r.extractContents();
    // strip leading <br> that only existed as a placeholder
    while (frag.firstChild && isEl(frag.firstChild) && frag.firstChild.tagName === 'BR' && !frag.firstChild.nextSibling) {
      frag.firstChild.remove();
    }
    if (frag.firstChild && isEl(frag.firstChild) && frag.firstChild.tagName === 'BR' && frag.childNodes.length > 1) {
      // keep br? leading br causes empty first line; drop it
      frag.firstChild.remove();
    }
    // drop zero-width caret placeholders at both cut edges
    var tailNode = block.lastChild;
    if (isText(tailNode)) {
      tailNode.nodeValue = tailNode.nodeValue.replace(/\u200b+$/, '');
      if (tailNode.nodeValue === '') tailNode.remove();
    }
    var headNode = frag.firstChild;
    if (isText(headNode)) {
      headNode.nodeValue = headNode.nodeValue.replace(/^\u200b+/, '');
      if (headNode.nodeValue === '') headNode.remove();
    }
    return frag;
  };

  /* ---------- Enter ---------- */

  P.handleEnter = function (e, range, block) {
    if (!block) {
      e.preventDefault();
      this.appendParagraphAtEnd();
      return;
    }
    var cls = block.classList;

    if (cls.contains('blk-code')) {
      e.preventDefault();
      if (e.ctrlKey || e.metaKey) { this.exitCodeBlock(block); return; }
      this.insertPlainAtCaret('\n');
      this.commit();
      return;
    }

    if (cls.contains('blk-table')) {
      e.preventDefault();
      if (e.shiftKey) return;
      this.exitTable(block);
      return;
    }

    e.preventDefault();

    if (cls.contains('blk-h')) {
      var afterH = this.extractAfterCaret(range, block);
      var pH = this.createBlock('p');
      if (afterH) pH.appendChild(afterH);
      block.after(pH);
      this.placeCaretAtStart(pH);
      this.commit();
      return;
    }

    if (cls.contains('blk-li')) {
      if (block.textContent.replace(/\u200b/g, '').trim() === '') {
        var depth = parseInt(block.getAttribute('data-depth'), 10) || 0;
        if (depth > 0) {
          block.setAttribute('data-depth', String(depth - 1));
          block.style.setProperty('--depth', String(depth - 1));
          this.placeCaretAtStart(block);
        } else {
          this.liToParagraph(block);
        }
        this.commit();
        return;
      }
      var afterL = this.extractAfterCaret(range, block);
      var next = this.createBlock('li', {
        list: block.getAttribute('data-list'),
        depth: parseInt(block.getAttribute('data-depth'), 10) || 0,
        checked: false,
        num: block.getAttribute('data-num')
      });
      if (afterL) next.appendChild(afterL);
      block.after(next);
      this.placeCaretAtStart(next);
      this.commit();
      return;
    }

    if (cls.contains('blk-quote')) {
      if (block.textContent.replace(/\u200b/g, '').trim() === '') {
        block.className = 'blk blk-p';
        this.placeCaretAtStart(block);
        this.commit();
        return;
      }
      var afterQ = this.extractAfterCaret(range, block);
      var q = this.createBlock('quote');
      if (afterQ) q.appendChild(afterQ);
      block.after(q);
      this.placeCaretAtStart(q);
      this.commit();
      return;
    }

    if (!cls.contains('blk-p')) { return; }

    // markdown shortcuts on Enter (whole paragraph is a single text node)
    if (soleTextNode(block)) {
      var t = soleTextNode(block).nodeValue.replace(/\u200b/g, '').trim();
      if (/^(?:-{3,}|\*{3,}|_{3,})$/.test(t)) {
        var hr = this.createBlock('hr');
        block.replaceWith(hr);
        var afterHr = this.createBlock('p');
        hr.after(afterHr);
        this.placeCaretAtStart(afterHr);
        this.commit();
        return;
      }
      var fm = /^(`{3,}|~{3,})\s*([^\s`]*)$/.exec(t);
      if (fm) {
        var cb = this.createBlock('code', { lang: fm[2], code: '' });
        block.replaceWith(cb);
        var code = cb.querySelector('code');
        this.placeAtTextOffset(code, 0);
        this.commit();
        this.onState({ focusCode: true });
        return;
      }
      if (/^\|.*\|$/.test(t) && t.split('|').length >= 3) {
        var tbl = this.parseToBlock('|' + t.replace(/^\|/, '').replace(/\|$/, '') + '|\n| --- | --- |\n|  |  |');
        if (tbl && tbl.first) {
          block.replaceWith(tbl.frag);
          var cell = tbl.first.querySelector('tbody td') || tbl.first.querySelector('th, td');
          if (cell) this.placeCaretAtEnd(cell);
          this.commit();
          return;
        }
      }
    }

    var after = this.extractAfterCaret(range, block);
    var p = this.createBlock('p');
    if (after) p.appendChild(after);
    block.after(p);
    this.placeCaretAtStart(p);
    this.commit();
  };

  P.appendParagraphAtEnd = function () {
    var last = this.root.lastElementChild;
    var p;
    if (last && last.classList.contains('blk-p') && last.textContent === '' && !last.querySelector('img')) {
      p = last;
    } else {
      p = this.createBlock('p');
      this.root.appendChild(p);
    }
    this.placeCaretAtStart(p);
    this.commit();
  };

  P.parseToBlock = function (md) {
    var tmp = document.createElement('div');
    tmp.innerHTML = MD.parse(md);
    var first = tmp.firstElementChild;
    if (!first) return null;
    var frag = document.createDocumentFragment();
    while (tmp.firstChild) frag.appendChild(tmp.firstChild);
    return { frag: frag, first: first, all: Array.prototype.slice.call(frag.childNodes) };
  };

  P.exitCodeBlock = function (block) {
    var next = block.nextElementSibling;
    var p;
    if (next && next.classList.contains('blk-p') && next.textContent === '' && !next.querySelector('img')) {
      p = next;
      this.placeCaretAtStart(p);
      this.commit();
      return;
    }
    p = this.createBlock('p');
    block.after(p);
    this.placeCaretAtStart(p);
    this.commit();
  };

  P.exitTable = function (block) {
    var next = block.nextElementSibling;
    var p;
    if (next && next.classList.contains('blk-p') && next.textContent.replace(/\u200b/g, '').trim() === '' && !next.querySelector('img')) {
      p = next;
    } else {
      p = this.createBlock('p');
      block.after(p);
    }
    this.placeCaretAtStart(p);
    this.commit();
  };

  P.liToParagraph = function (block) {
    var p = this.createBlock('p');
    Array.prototype.slice.call(block.childNodes).forEach(function (n) {
      if (isEl(n) && n.classList.contains('task-box')) return;
      p.appendChild(n);
    });
    block.replaceWith(p);
    this.placeCaretAtStart(p);
    return p;
  };

  /* ---------- Backspace ---------- */

  P.handleBackspace = function (e, range, block) {
    if (!block) return;
    var cls = block.classList;

    if (cls.contains('blk-code')) {
      var code = block.querySelector('code');
      if (!code) return;
      if (code.textContent === '') {
        e.preventDefault();
        var prev = block.previousElementSibling;
        block.remove();
        if (prev) {
          if (prev.classList.contains('blk-hr') || prev.classList.contains('blk-table')) this.appendParagraphAtEnd();
          else this.placeCaretAtEnd(prev);
        } else {
          this.appendParagraphAtEnd();
        }
        this.commit();
        return;
      }
      if (this.isAtStart(range, code)) {
        e.preventDefault();
        var p = this.createBlock('p');
        p.textContent = code.textContent;
        block.replaceWith(p);
        this.placeAtTextOffset(p, 0);
        this.commit();
      }
      return;
    }

    if (cls.contains('blk-hr') || cls.contains('blk-table')) return;
    if (!range.collapsed) return;

    if (!this.isAtStart(range, block)) return;

    if (cls.contains('blk-li')) {
      var depth = parseInt(block.getAttribute('data-depth'), 10) || 0;
      if (depth > 0) {
        e.preventDefault();
        block.setAttribute('data-depth', String(depth - 1));
        block.style.setProperty('--depth', String(depth - 1));
        this.placeCaretAtStart(block);
        this.commit();
        return;
      }
      e.preventDefault();
      this.liToParagraph(block);
      this.commit();
      return;
    }

    if (cls.contains('blk-h')) {
      e.preventDefault();
      block.className = 'blk blk-p';
      this.placeCaretAtStart(block);
      this.commit();
      return;
    }

    if (cls.contains('blk-quote')) {
      e.preventDefault();
      block.className = 'blk blk-p';
      this.placeCaretAtStart(block);
      this.commit();
      return;
    }

    // paragraph at its start → merge into previous block
    var prev = block.previousElementSibling;
    if (!prev) return;
    e.preventDefault();
    if (prev.classList.contains('blk-hr')) {
      prev.remove();
      this.placeCaretAtStart(block);
      this.commit();
      return;
    }
    if (prev.classList.contains('blk-table')) return;
    if (prev.classList.contains('blk-code')) {
      var c = prev.querySelector('code');
      if (c) this.placeCaret(c, c.textContent.length);
      this.commit();
      return;
    }
    // merge children into prev
    var moveable = Array.prototype.slice.call(block.childNodes);
    moveable.forEach(function (n) {
      prev.appendChild(n);
    });
    block.remove();
    this.placeCaretAtEnd(prev);
    this.commit();
  };

  /* ---------- Tab ---------- */

  P.handleTab = function (e, range, block) {
    if (!block) return;
    var cls = block.classList;
    if (cls.contains('blk-li')) {
      e.preventDefault();
      var depth = parseInt(block.getAttribute('data-depth'), 10) || 0;
      if (e.shiftKey) {
        if (depth > 0) {
          block.setAttribute('data-depth', String(depth - 1));
          block.style.setProperty('--depth', String(depth - 1));
          this.commit();
        }
        return;
      }
      var prev = block.previousElementSibling;
      var maxDepth = prev && prev.classList.contains('blk-li') ? (parseInt(prev.getAttribute('data-depth'), 10) || 0) + 1 : 0;
      if (depth + 1 <= Math.min(maxDepth, 6)) {
        block.setAttribute('data-depth', String(depth + 1));
        block.style.setProperty('--depth', String(depth + 1));
        this.commit();
      }
      return;
    }
    if (cls.contains('blk-code')) {
      e.preventDefault();
      this.insertPlainAtCaret('  ');
      this.commit();
      return;
    }
    if (cls.contains('blk-table')) {
      e.preventDefault();
      this.tableMove(block, range, e.shiftKey ? 'prev' : 'next');
      return;
    }
    e.preventDefault();
  };

  /* ---------- arrows in code blocks ---------- */

  P.handleArrow = function (e, block) {
    if (!block || !block.classList.contains('blk-code')) return;
    var code = block.querySelector('code');
    if (!code) return;
    var range = this.currentRange();
    if (!range || !range.collapsed) return;
    var text = code.textContent;
    var off = this.textOffset(code, range);
    if (e.key === 'ArrowUp' && off === 0) {
      e.preventDefault();
      var prev = block.previousElementSibling;
      if (prev && !prev.classList.contains('blk-hr') && !prev.classList.contains('blk-table') && !prev.classList.contains('blk-code')) this.placeCaretAtEnd(prev);
    } else if (e.key === 'ArrowDown' && off >= text.length && !text.endsWith('\n')) {
      // only when on the last line
      var lastNl = text.lastIndexOf('\n');
      if (off > lastNl) {
        e.preventDefault();
        var next = block.nextElementSibling;
        if (next && !next.classList.contains('blk-hr') && !next.classList.contains('blk-table') && !next.classList.contains('blk-code')) this.placeCaretAtStart(next);
        else this.appendParagraphAtEnd();
      }
    }
  };

  /* ---------- tables ---------- */

  P.tableMove = function (block, range, dir) {
    var cell = null, n = range.startContainer;
    while (n && n !== block) { if (isEl(n) && (n.tagName === 'TD' || n.tagName === 'TH')) { cell = n; break; } n = n.parentNode; }
    if (!cell) return;
    var cells = Array.prototype.slice.call(block.querySelectorAll('th, td'));
    var idx = cells.indexOf(cell);
    if (dir === 'next') {
      if (idx === cells.length - 1) {
        // append row
        var tbody = block.querySelector('tbody');
        var lastRow = tbody.lastElementChild;
        var cols = lastRow ? lastRow.children.length : 1;
        var tr = document.createElement('tr');
        for (var c = 0; c < cols; c++) {
          var td = document.createElement('td');
          var align = cell.getAttribute('data-align');
          if (align) { td.setAttribute('data-align', align); td.style.textAlign = align; }
          tr.appendChild(td);
        }
        tbody.appendChild(tr);
        this.placeCaret(tr.firstElementChild, 0);
      } else {
        this.placeCaret(cells[idx + 1], 0);
      }
    } else if (dir === 'prev') {
      if (idx > 0) this.placeCaret(cells[idx - 1], cells[idx - 1].textContent.length);
    } else if (dir === 'down') {
      var col = cell.cellIndex;
      var row = cell.parentElement;
      var nextRow = row.nextElementSibling;
      if (nextRow && nextRow.children[col]) {
        this.placeCaret(nextRow.children[col], 0);
      } else {
        // last row: exit table into a paragraph below
        var nextBlock = block.nextElementSibling;
        var p = null;
        if (nextBlock && nextBlock.classList.contains('blk-p') && nextBlock.textContent === '') p = nextBlock;
        else { p = this.createBlock('p'); block.after(p); }
        this.placeCaretAtStart(p);
        this.commit();
      }
    }
    this.commit();
  };

  P.activeTableCell = function () {
    var range = this.currentRange();
    if (range) {
      var n = range.startContainer;
      while (n && n !== this.root) {
        if (isEl(n) && (n.tagName === 'TD' || n.tagName === 'TH')) return { cell: n, block: this.topBlock(n) };
        n = n.parentNode;
      }
    }
    if (this.hoverCell && this.root.contains(this.hoverCell)) {
      var cc = this.hoverCell.closest('td, th');
      if (cc) return { cell: cc, block: this.topBlock(cc) };
    }
    return null;
  };

  P.tableAction = function (act) {
    var info = this.activeTableCell();
    if (!info) return;
    var cell = info.cell, block = info.block;
    var table = block.querySelector('table');
    var row = cell.parentElement;
    var tbody = table.querySelector('tbody');
    var thead = table.querySelector('thead');
    var col = cell.cellIndex;

    if (act === 'row-add') {
      var newRow = document.createElement('tr');
      var cols = row.children.length;
      for (var i = 0; i < cols; i++) {
        var td = document.createElement('td');
        var al = row.children[i].getAttribute('data-align');
        if (al) { td.setAttribute('data-align', al); td.style.textAlign = al; }
        newRow.appendChild(td);
      }
      if (row.parentElement === thead) tbody.insertBefore(newRow, tbody.firstChild);
      else row.after(newRow);
      this.placeCaret(newRow.children[clamp(col, 0, cols - 1)], 0);
    } else if (act === 'row-del') {
      if (row.parentElement === thead) return;
      var next = row.nextElementSibling || row.previousElementSibling;
      row.remove();
      if (!tbody.children.length) {
        // keep at least one body row
        var fresh = document.createElement('tr');
        var cols2 = table.querySelectorAll('thead th').length;
        for (var j = 0; j < cols2; j++) fresh.appendChild(document.createElement('td'));
        tbody.appendChild(fresh);
        next = fresh;
      }
      if (next && next.children[clamp(col, 0, next.children.length - 1)]) this.placeCaret(next.children[clamp(col, 0, next.children.length - 1)], 0);
    } else if (act === 'col-add') {
      Array.prototype.slice.call(table.querySelectorAll('tr')).forEach(function (tr) {
        var isHead = tr.parentElement === thead;
        var nc = document.createElement(isHead ? 'th' : 'td');
        var ref = tr.children[col];
        var al = ref ? ref.getAttribute('data-align') : '';
        if (al) { nc.setAttribute('data-align', al); nc.style.textAlign = al; }
        if (ref) ref.after(nc); else tr.appendChild(nc);
      });
      var r = (row.parentElement === thead ? tbody.firstElementChild || thead.firstElementChild : row);
      if (r && r.children[col + 1]) this.placeCaret(r.children[col + 1], 0);
    } else if (act === 'col-del') {
      var totalCols = row.children.length;
      if (totalCols <= 1) { this.tableAction('table-del'); return; }
      Array.prototype.slice.call(table.querySelectorAll('tr')).forEach(function (tr) {
        if (tr.children[col]) tr.children[col].remove();
      });
      var target = row.children[clamp(col, 0, totalCols - 2)];
      if (target) this.placeCaret(target, 0);
    } else if (act === 'table-del') {
      var pb = block.nextElementSibling;
      block.remove();
      if (pb && pb.classList.contains('blk-p')) this.placeCaretAtStart(pb);
      else {
        var lastB = this.root.lastElementChild;
        if (lastB) this.placeCaretAtEnd(lastB); else this.appendParagraphAtEnd();
      }
    }
    this.commit();
  };

  /* ---------- inputs rules ---------- */

  P.applyInputRules = function () {
    var range = this.currentRange();
    if (!range || !range.collapsed) return;
    var block = this.topBlock(range.startContainer);
    if (!block) return;
    var cls = block.classList;
    if (cls.contains('blk-code') || cls.contains('blk-table') || cls.contains('blk-hr')) return;

    // block-level shortcuts: paragraph consisting of a single text node
    if (cls.contains('blk-p') && soleTextNode(block)) {
      var node = soleTextNode(block);
      if (range.startContainer === node && /^\u200b*$/.test(node.nodeValue.slice(range.startOffset))) {
        var text = node.nodeValue.slice(0, range.startOffset).replace(/\u00a0/g, ' ').replace(/\u200b/g, '');
        var m;
        if ((m = /^(#{1,6}) $/.exec(text))) {
          block.textContent = '';
          return this.replaceBlockKeepText(block, this.createBlock('h', { level: m[1].length }));
        }
        if ((m = /^([-*+]) \[([ xX]?)\] (.*)$/.exec(text))) {
          block.textContent = '';
          var taskLi = this.createBlock('li', { list: 'task', depth: 0, checked: m[2].toLowerCase() === 'x' });
          if (m[3]) taskLi.appendChild(document.createTextNode(m[3]));
          return this.replaceBlockKeepText(block, taskLi);
        }
        if ((m = /^([-*+]) $/.exec(text))) {
          block.textContent = '';
          return this.replaceBlockKeepText(block, this.createBlock('li', { list: 'ul', depth: 0 }));
        }
        if ((m = /^(\d+)([.)]) $/.exec(text))) {
          block.textContent = '';
          return this.replaceBlockKeepText(block, this.createBlock('li', { list: 'ol', depth: 0, num: 1 }));
        }
        if ((m = /^> $/.exec(text))) {
          block.textContent = '';
          return this.replaceBlockKeepText(block, this.createBlock('quote'));
        }
        if ((m = /^(`{3,}|~{3,})([^\s`]*) $/.exec(text))) {
          var cb = this.createBlock('code', { lang: m[2], code: '' });
          block.replaceWith(cb);
          this.placeAtTextOffset(cb.querySelector('code'), 0);
          this.commit();
          return;
        }
        if (/^(-{3,}|\*{3,}|_{3,}) $/.test(text)) {
          var hr = this.createBlock('hr');
          var p = this.createBlock('p');
          block.replaceWith(hr);
          hr.after(p);
          this.placeCaretAtStart(p);
          this.commit();
          return;
        }
      }
    }

    // list item: "[ ] " / "[x] " → task item
    if (cls.contains('blk-li') && soleTextNode(block)) {
      var n2 = soleTextNode(block);
      if (range.startContainer === n2 && /^\u200b*$/.test(n2.nodeValue.slice(range.startOffset))) {
        var tm = /^\[([ xX]?)\] $/.exec(n2.nodeValue.slice(0, range.startOffset).replace(/\u00a0/g, ' ').replace(/\u200b/g, ''));
        if (tm) {
          n2.nodeValue = '';
          block.setAttribute('data-list', 'task');
          this.attachTaskBox(block, tm[1].toLowerCase() === 'x');
          this.placeCaret(n2, 0);
          this.commit();
          return;
        }
      }
    }

    this.applyInlineRules(range, block);
  };

  P.replaceBlockKeepText = function (block, newBlock) {
    this.root.focus();
    while (block.firstChild) newBlock.appendChild(block.firstChild);
    block.replaceWith(newBlock);
    // put caret at end of the (now empty or retained) content
    var walker = document.createTreeWalker(newBlock, NodeFilter.SHOW_TEXT, null);
    var last = null, n;
    while ((n = walker.nextNode())) last = n;
    if (last) this.placeCaret(last, last.nodeValue.length);
    else this.placeCaret(newBlock, newBlock.childNodes.length);
    this.commit();
  };

  P.applyInlineRules = function (range, block) {
    var node = range.startContainer;
    if (!isText(node)) return false;
    var before = node.nodeValue.slice(0, range.startOffset);
    var after = node.nodeValue.slice(range.startOffset);
    var rules = [
      { re: /\*\*([^\s*](?:[^*]*[^\s*])?)\*\*$/, tag: 'strong' },
      { re: /~~([^\s~](?:[^~]*[^\s~])?)~~$/, tag: 'del' },
      { re: /(?<!\*)\*([^\s*](?:[^*]*[^\s*])?)\*$/, tag: 'em' },
      { re: /`([^`](?:[^`]*[^`])?)`$/, tag: 'code' },
      { re: /!\[([^\]]*)\]\(([^)\s]+)\)$/, tag: 'img' },
      { re: /\[([^\]]+)\]\(([^)\s]+)\)$/, tag: 'a' }
    ];
    for (var i = 0; i < rules.length; i++) {
      var rule = rules[i];
      var m = rule.re.exec(before);
      if (!m) continue;
      var pre = before.slice(0, m.index);
      node.nodeValue = pre;
      var wrapper;
      if (rule.tag === 'img') {
        wrapper = document.createElement('img');
        wrapper.className = 'md-img';
        wrapper.alt = m[1];
        wrapper.setAttribute('data-src', m[2]);
        wrapper.src = this.resolveSrc(m[2]);
      } else if (rule.tag === 'a') {
        wrapper = document.createElement('a');
        wrapper.href = /^[a-z][a-z0-9+.-]*:|^[#/.]/i.test(m[2]) ? m[2] : 'https://' + m[2];
        wrapper.textContent = m[1];
      } else {
        wrapper = document.createElement(rule.tag);
        if (rule.tag === 'code') wrapper.className = 'inline-code';
        wrapper.textContent = m[1];
      }
      var parent = node.parentNode;
      if (node.nextSibling) parent.insertBefore(wrapper, node.nextSibling);
      else parent.appendChild(wrapper);
      // Chromium folds a caret sitting on a text-node edge back into the
      // neighbouring inline element, so keep a zero-width-space text node
      // around it and park the caret strictly inside that node.
      var tail = document.createTextNode('\u200b' + after.replace(/^\u200b+/, '') + '\u200b');
      wrapper.after(tail);
      if (pre === '' && node.parentNode) node.remove();
      this.placeCaret(tail, 1);
      this.commit();
      return true;
    }
    return false;
  };

  /* ---------- inline formatting ---------- */

  P.normalizeInline = function () {
    var map = { B: 'strong', I: 'em', S: 'del', STRIKE: 'del' };
    var root = this.root;
    // convert tags
    Array.prototype.slice.call(root.querySelectorAll('b, i, s, strike')).forEach(function (n) {
      var want = map[n.tagName];
      if (!want) return;
      var w = document.createElement(want);
      while (n.firstChild) w.appendChild(n.firstChild);
      n.replaceWith(w);
    });
    // unwrap stray spans (browser leftovers)
    Array.prototype.slice.call(root.querySelectorAll('span')).forEach(function (n) {
      if (n.classList.contains('task-box') || n.classList.contains('code-lang') || n.classList.contains('code-dots')) return;
      if (n.closest('.code-head')) return;
      var parent = n.parentNode;
      while (n.firstChild) parent.insertBefore(n.firstChild, n);
      n.remove();
    });
    // flatten nested identical emphasis
    Array.prototype.slice.call(root.querySelectorAll('strong, em, del')).forEach(function (n) {
      var child = n.firstChild;
      while (child) {
        var next = child.nextSibling;
        if (isEl(child) && child.tagName === n.tagName && !child.querySelector('img')) {
          while (child.firstChild) n.insertBefore(child.firstChild, child);
          child.remove();
        }
        child = next;
      }
      if (!n.textContent && !n.querySelector('img')) n.remove();
    });
  };

  P.selectOffsets = function (block, start, end) {
    var locate = function (off) {
      var walker = document.createTreeWalker(block, NodeFilter.SHOW_TEXT, null);
      var n, acc = 0, last = null;
      while ((n = walker.nextNode())) {
        var len = n.nodeValue.length;
        if (off <= acc + len) return { node: n, off: off - acc };
        acc += len;
        last = n;
      }
      return last ? { node: last, off: last.nodeValue.length } : { node: block, off: block.childNodes.length };
    };
    var a = locate(start), b = locate(end);
    var sel = window.getSelection();
    var r = document.createRange();
    r.setStart(a.node, a.off);
    r.setEnd(b.node, b.off);
    sel.removeAllRanges();
    sel.addRange(r);
  };

  P.execFormat = function (cmd) {
    this.root.focus();
    var range = this.currentRange();
    var block = range ? this.topBlock(range.startContainer) : null;
    var same = block && block === this.topBlock(range.endContainer);
    var sOff = same ? this.textOffset(block, range) : 0;
    var eOff = same ? this.textOffset(block, { startContainer: range.endContainer, startOffset: range.endOffset }) : 0;
    document.execCommand('styleWithCSS', false, false);
    document.execCommand(cmd, false, null);
    this.normalizeInline();
    if (same && block.isConnected) this.selectOffsets(block, sOff, eOff);
    this.commit(true);
  };

  P.fmtBold = function () { this.execFormat('bold'); };
  P.fmtItalic = function () { this.execFormat('italic'); };
  P.fmtStrike = function () { this.execFormat('strikeThrough'); };

  P.closestInline = function (node, selector) {
    var n = isEl(node) ? node : node.parentNode;
    var block = this.topBlock(node);
    while (n && n !== block && n !== this.root) {
      if (isEl(n) && n.matches(selector)) return n;
      n = n.parentNode;
    }
    return null;
  };

  P.unwrapEl = function (n) {
    var parent = n.parentNode;
    while (n.firstChild) parent.insertBefore(n.firstChild, n);
    n.remove();
  };

  P.fmtCode = function () {
    this.root.focus();
    var range = this.currentRange();
    if (!range) return;
    var startBlock = this.topBlock(range.startContainer);
    if (!startBlock || startBlock.classList.contains('blk-code') || startBlock.classList.contains('blk-table')) return;
    if (range.collapsed) return;
    var existing = this.closestInline(range.startContainer, 'code.inline-code');
    if (existing && existing.textContent === range.toString()) {
      this.unwrapEl(existing);
      this.commit(true);
      return;
    }
    // per-block wrap
    var blocks = Array.prototype.slice.call(this.root.children).filter(function (b) {
      var r = document.createRange();
      r.selectNodeContents(b);
      return range.intersectsNode(b) && !b.classList.contains('blk-code') && !b.classList.contains('blk-table') && !b.classList.contains('blk-hr');
    });
    var lastNode = null;
    blocks.forEach(function (b) {
      var r = document.createRange();
      r.setStart(range.startContainer, range.startOffset);
      r.setEnd(range.endContainer, range.endOffset);
      var br = document.createRange();
      br.selectNodeContents(b);
      if (r.compareBoundaryPoints(Range.START_TO_START, br) < 0) r.setStart(br.startContainer, br.startOffset);
      if (r.compareBoundaryPoints(Range.END_TO_END, br) > 0) r.setEnd(br.endContainer, br.endOffset);
      if (r.collapsed) return;
      var code = document.createElement('code');
      code.className = 'inline-code';
      try {
        code.appendChild(r.extractContents());
        r.insertNode(code);
        lastNode = code;
      } catch (e) { /* skip */ }
    }, this);
    if (lastNode) {
      var sel = window.getSelection();
      var nr = document.createRange();
      nr.selectNodeContents(lastNode);
      sel.removeAllRanges();
      sel.addRange(nr);
    }
    this.commit(true);
  };

  P.fmtLink = function (url) {
    this.root.focus();
    var range = this.currentRange();
    if (!range) return;
    url = (url || '').trim();
    var anchor = this.closestInline(range.startContainer, 'a');
    if (!url) {
      if (anchor) { this.unwrapEl(anchor); this.commit(true); }
      return;
    }
    if (!/^[a-z][a-z0-9+.-]*:|^[#/.]/i.test(url)) url = 'https://' + url;
    if (anchor) {
      anchor.setAttribute('href', url);
      this.commit(true);
      return;
    }
    if (range.collapsed) {
      var a = document.createElement('a');
      a.href = url;
      a.textContent = url.replace(/^https?:\/\//, '');
      range.insertNode(a);
      this.placeCaret(a.parentNode, Array.prototype.indexOf.call(a.parentNode.childNodes, a) + 1);
      this.commit(true);
      return;
    }
    var a2 = document.createElement('a');
    a2.href = url;
    try {
      a2.appendChild(range.extractContents());
      range.insertNode(a2);
      var sel = window.getSelection();
      var nr = document.createRange();
      nr.setStartAfter(a2);
      nr.collapse(true);
      sel.removeAllRanges();
      sel.addRange(nr);
    } catch (e) { return; }
    this.commit(true);
  };

  /* ---------- block commands (toolbar / menu) ---------- */

  P.selectedBlocks = function () {
    var range = this.currentRange();
    if (!range) return [];
    if (range.collapsed) {
      var b = this.topBlock(range.startContainer);
      return b ? [b] : [];
    }
    return Array.prototype.slice.call(this.root.children).filter(function (b) {
      var r = document.createRange();
      r.selectNodeContents(b);
      return r.intersectsNode(range);
    });
  };

  P.setHeading = function (level) {
    this.root.focus();
    var blocks = this.selectedBlocks();
    if (!blocks.length) return;
    var caretBlock = null;
    blocks.forEach(function (b) {
      if (b.classList.contains('blk-code') || b.classList.contains('blk-table') || b.classList.contains('blk-hr')) return;
      if (b.classList.contains('blk-h') && parseInt(b.getAttribute('data-level'), 10) === level) {
        if (b.classList.contains('blk-h')) { b.className = 'blk blk-p'; b.removeAttribute('data-level'); }
        caretBlock = b;
        return;
      }
      if (b.classList.contains('blk-li')) {
        var box = b.querySelector(':scope > .task-box'); if (box) box.remove();
        b.removeAttribute('data-list'); b.removeAttribute('data-depth'); b.removeAttribute('data-num'); b.removeAttribute('data-checked');
        b.style.removeProperty('--depth');
      }
      b.className = 'blk blk-h';
      b.setAttribute('data-level', String(level));
      caretBlock = b;
    });
    if (caretBlock) this.placeCaretAtEnd(caretBlock);
    this.commit(true);
  };

  P.setParagraph = function () {
    this.root.focus();
    this.selectedBlocks().forEach(function (b) {
      if (b.classList.contains('blk-h')) { b.className = 'blk blk-p'; b.removeAttribute('data-level'); }
      else if (b.classList.contains('blk-quote') || b.classList.contains('blk-li')) {
        if (b.classList.contains('blk-li')) {
          var box = b.querySelector(':scope > .task-box'); if (box) box.remove();
          b.removeAttribute('data-list'); b.removeAttribute('data-depth'); b.removeAttribute('data-num'); b.removeAttribute('data-checked');
          b.style.removeProperty('--depth');
        }
        b.className = 'blk blk-p';
      }
    });
    this.commit(true);
  };

  P.toggleList = function (type) {
    this.root.focus();
    var range = this.currentRange();
    if (!range) return;
    var blocks = this.selectedBlocks();
    var last = null;
    blocks.forEach(function (b) {
      if (b.classList.contains('blk-code') || b.classList.contains('blk-table') || b.classList.contains('blk-hr')) return;
      var isLi = b.classList.contains('blk-li');
      if (isLi && b.getAttribute('data-list') === type) {
        this.liToParagraph(b);
        last = b; // replaced, ignore
        return;
      }
      if (isLi) {
        var old = b.getAttribute('data-list');
        if (old === 'task') { var box = b.querySelector(':scope > .task-box'); if (box) box.remove(); b.removeAttribute('data-checked'); }
        b.setAttribute('data-list', type);
        if (type === 'task') this.attachTaskBox(b, false);
        last = b;
        return;
      }
      // paragraph / heading / quote → list item (in place)
      if (b.classList.contains('blk-h')) b.removeAttribute('data-level');
      var li = this.createBlock('li', { list: type, depth: 0, checked: false });
      while (b.firstChild) li.appendChild(b.firstChild);
      b.replaceWith(li);
      last = li;
    }, this);
    if (last) this.placeCaretAtEnd(last);
    this.commit(true);
  };

  P.toggleQuote = function () {
    this.root.focus();
    var last = null;
    this.selectedBlocks().forEach(function (b) {
      if (b.classList.contains('blk-code') || b.classList.contains('blk-table') || b.classList.contains('blk-hr')) return;
      if (b.classList.contains('blk-quote')) {
        b.className = 'blk blk-p';
        last = b;
        return;
      }
      if (b.classList.contains('blk-li')) {
        var box = b.querySelector(':scope > .task-box'); if (box) box.remove();
        b.removeAttribute('data-list'); b.removeAttribute('data-depth'); b.removeAttribute('data-num'); b.removeAttribute('data-checked');
        b.style.removeProperty('--depth');
      }
      b.className = 'blk blk-quote';
      last = b;
    });
    if (last) this.placeCaretAtEnd(last);
    this.commit(true);
  };

  P.insertCodeBlock = function (lang) {
    this.root.focus();
    var range = this.currentRange();
    var block = range ? this.topBlock(range.startContainer) : null;
    var cb = this.createBlock('code', { lang: lang || '', code: '' });
    if (block && block.classList.contains('blk-p') && block.textContent.trim() === '' && !block.querySelector('img')) {
      block.replaceWith(cb);
    } else if (block) {
      block.after(cb);
    } else {
      this.root.appendChild(cb);
    }
    this.placeAtTextOffset(cb.querySelector('code'), 0);
    this.commit(true);
  };

  P.insertHr = function () {
    this.root.focus();
    var range = this.currentRange();
    var block = range ? this.topBlock(range.startContainer) : null;
    var hr = this.createBlock('hr');
    var p = this.createBlock('p');
    if (block && block.classList.contains('blk-p') && block.textContent.trim() === '' && !block.querySelector('img')) {
      block.replaceWith(hr);
      hr.after(p);
    } else if (block) {
      block.after(hr);
      hr.after(p);
    } else {
      this.root.appendChild(hr);
      hr.after(p);
    }
    this.placeCaretAtStart(p);
    this.commit(true);
  };

  P.insertTable = function (rows, cols) {
    rows = rows || 3; cols = cols || 3;
    this.root.focus();
    var range = this.currentRange();
    var block = range ? this.topBlock(range.startContainer) : null;
    var head = [];
    for (var c = 0; c < cols; c++) head.push('列 ' + (c + 1));
    var lines = ['| ' + head.join(' | ') + ' |', '|' + new Array(cols + 1).join(' --- |')];
    for (var r = 0; r < rows; r++) lines.push('|' + new Array(cols + 1).join('  |'));
    var res = this.parseToBlock(lines.join('\n'));
    if (!res) return;
    var first = res.all[0];
    if (block && block.classList.contains('blk-p') && block.textContent.trim() === '' && !block.querySelector('img')) {
      block.replaceWith(res.frag);
    } else if (block) {
      block.after(res.frag);
    } else {
      this.root.appendChild(res.frag);
    }
    var cell = first.querySelector('th, td');
    if (cell) this.placeCaret(cell, 0);
    this.commit(true);
  };

  P.insertImage = function (info) {
    // info: { rel, abs?, dataUrl?, alt }
    this.root.focus();
    var range = this.currentRange();
    var block = range ? this.topBlock(range.startContainer) : null;
    var img = document.createElement('img');
    img.className = 'md-img';
    img.alt = info.alt || '';
    if (info.rel) {
      img.setAttribute('data-src', info.rel);
      img.src = info.abs ? window.qmd.path.fileUrl(this.docDir, info.rel) : (info.dataUrl || info.rel);
    } else {
      img.setAttribute('data-src', info.dataUrl);
      img.src = info.dataUrl;
    }
    img.addEventListener('load', function () { img.classList.remove('img-broken'); });
    img.addEventListener('error', function () { img.classList.add('img-broken'); });
    var target;
    if (block && block.classList.contains('blk-p') && block.textContent.trim() === '' && !block.querySelector('img')) {
      target = block;
    } else {
      target = this.createBlock('p');
      if (block) block.after(target); else this.root.appendChild(target);
    }
    target.appendChild(img);
    // caret after the image in a trailing text position
    var r = document.createRange();
    r.setStart(target, target.childNodes.length);
    r.collapse(true);
    var sel = window.getSelection();
    sel.removeAllRanges();
    sel.addRange(r);
    this.commit(true);
  };

  /* ---------- images ---------- */

  P.resolveSrc = function (raw) {
    raw = raw || '';
    if (/^(https?:|data:|file:|blob:)/i.test(raw)) return raw;
    return window.qmd.path.fileUrl(this.docDir, raw);
  };

  P.resolveImages = function () {
    var imgs = this.root.querySelectorAll('img.md-img');
    for (var i = 0; i < imgs.length; i++) {
      var img = imgs[i];
      var raw = img.getAttribute('data-src') || img.getAttribute('src') || '';
      img.classList.remove('img-broken');
      img.onload = function () { this.classList.remove('img-broken'); };
      img.onerror = function () { this.classList.add('img-broken'); };
      img.src = this.resolveSrc(raw);
    }
  };

  P.setDocInfo = function (docPath, docDir) {
    this.docPath = docPath || null;
    this.docDir = docDir || '';
  };

  /* ---------- document io ---------- */

  P.setMarkdown = function (md, docPath, docDir) {
    this.setDocInfo(docPath, docDir);
    this.root.innerHTML = MD.parse(md);
    this.resolveImages();
    this.refreshBlocks();
    this.history.reset();
    this.emitChange({ silent: true });
  };

  P.getMarkdown = function () {
    return MD.serialize(this.root);
  };

  P.isEmpty = function () {
    var t = this.root.textContent.replace(/\u200b/g, '').trim();
    return t === '' && !this.root.querySelector('img, table, hr, pre');
  };

  P.getStats = function () {
    var text = '';
    Array.prototype.slice.call(this.root.children).forEach(function (b) {
      if (b.classList.contains('blk-code')) {
        var c = b.querySelector('code');
        if (c) text += c.textContent + '\n';
      } else if (b.classList.contains('blk-table')) {
        text += b.querySelector('table').innerText + '\n';
      } else {
        text += b.innerText + '\n';
      }
    });
    var cjk = (text.match(/[\u3400-\u9FFF\uF900-\uFAFF\u3040-\u30FF]/g) || []).length;
    var words = (text.replace(/[\u3400-\u9FFF\uF900-\uFAFF\u3040-\u30FF]/g, ' ').match(/[A-Za-z0-9]+(?:['’-][A-Za-z0-9]+)*/g) || []).length;
    var chars = text.replace(/\u200b/g, '').replace(/\s+/g, '').length;
    var count = cjk + words;
    var minutes = Math.max(1, Math.round(cjk / 400 + words / 220));
    return { count: count, chars: chars, minutes: minutes, cjk: cjk, words: words };
  };

  P.getHeadings = function () {
    var out = [];
    Array.prototype.slice.call(this.root.children).forEach(function (b) {
      if (b.classList.contains('blk-h')) {
        var t = b.textContent.replace(/\u200b/g, '').trim();
        out.push({ level: parseInt(b.getAttribute('data-level'), 10) || 1, text: t || '未命名标题', el: b });
      }
    });
    return out;
  };

  P.getState = function () {
    var range = this.currentRange();
    var block = range ? this.topBlock(range.startContainer) : null;
    var st = {
      bold: false, italic: false, strike: false, code: false, link: false,
      heading: 0, list: null, quote: false, inCode: false, inTable: false, collapsed: true, active: !!block, block: block
    };
    if (!range) return st;
    st.collapsed = range.collapsed;
    if (!block) return st;
    var n = range.startContainer;
    var probe = isEl(n) ? n : n.parentNode;
    while (probe && probe !== this.root) {
      var tag = probe.tagName;
      if (tag === 'STRONG' || tag === 'B') st.bold = true;
      else if (tag === 'EM' || tag === 'I') st.italic = true;
      else if (tag === 'DEL' || tag === 'S' || tag === 'STRIKE') st.strike = true;
      else if (tag === 'CODE') { if (probe.closest('.blk-code')) st.inCode = true; else st.code = true; }
      else if (tag === 'A') st.link = true;
      probe = probe.parentNode;
    }
    if (block.classList.contains('blk-code')) st.inCode = true;
    if (block.classList.contains('blk-table')) st.inTable = true;
    if (block.classList.contains('blk-h')) st.heading = parseInt(block.getAttribute('data-level'), 10) || 1;
    if (block.classList.contains('blk-li')) st.list = block.getAttribute('data-list');
    if (block.classList.contains('blk-quote')) st.quote = true;
    return st;
  };

  /* ---------- events ---------- */

  P.bind = function () {
    var self = this;

    this.root.addEventListener('compositionstart', function () { self.composing = true; });
    this.root.addEventListener('compositionend', function () {
      self.composing = false;
      // the following input event handles the rest
    });

    this.root.addEventListener('keydown', function (e) {
      if (e.isComposing || self.composing || e.keyCode === 229) return;
      var range = self.currentRange();
      var block = range ? self.topBlock(range.startContainer) : null;
      // code lang input
      var langEl = e.target.closest && e.target.closest('.code-lang');
      if (langEl) {
        if (e.key === 'Enter' || e.key === 'Escape') { e.preventDefault(); langEl.blur(); }
        return;
      }
      if (e.key === 'Enter') { self.handleEnter(e, range, block); return; }
      if (e.key === 'Backspace') { if (range) self.handleBackspace(e, range, block); return; }
      if (e.key === 'Tab') { self.handleTab(e, range, block); return; }
      if (e.key === 'ArrowUp' || e.key === 'ArrowDown') { if (range) self.handleArrow(e, block); return; }
      if (e.key === 'Escape') {
        if (block && block.classList.contains('blk-code')) { e.preventDefault(); self.exitCodeBlock(block); }
        return;
      }
      // undo / redo
      var mod = e.ctrlKey || e.metaKey;
      if (mod && !e.altKey) {
        var k = e.key.toLowerCase();
        if (k === 'z' && !e.shiftKey) { e.preventDefault(); self.undo(); }
        else if ((k === 'z' && e.shiftKey) || k === 'y') { e.preventDefault(); self.redo(); }
      }
    });

    this.root.addEventListener('beforeinput', function (e) {
      if (e.isComposing || self.composing) return;
      var range = self.currentRange();
      var block = range ? self.topBlock(range.startContainer) : null;
      if (!block || !block.classList.contains('blk-code')) return;
      // Chromium misplaces native typing right after a trailing newline in
      // plaintext-only code; insert the text ourselves at the real caret.
      if (e.inputType === 'insertText' && e.data != null) {
        e.preventDefault();
        self.insertPlainAtCaret(e.data);
        self.refreshBlocks();
        self.history.record(false);
        self.emitChange({});
      }
    });

    this.root.addEventListener('input', function (e) {
      if (e.isComposing || self.composing) return;
      self.sanitize();
      if (e.inputType !== 'historyUndo' && e.inputType !== 'historyRedo') {
        self.applyInputRules();
      }
      if (langElCheck(self)) return;
      self.refreshBlocks();
      self.history.record(false);
      self.emitChange({});
    });

    function langElCheck(ed) {
      var active = document.activeElement;
      if (active && active.classList && active.classList.contains('code-lang')) {
        var blk = active.closest('.blk-code');
        if (blk) blk.setAttribute('data-lang', active.textContent.trim().toLowerCase());
        return true;
      }
      return false;
    }

    this.root.addEventListener('paste', function (e) {
      var cd = e.clipboardData;
      if (!cd) return;
      // images are handled at app level (onPasteImage)
      var items = cd.items ? Array.prototype.slice.call(cd.items) : [];
      var hasImage = items.some(function (it) { return it.kind === 'file' && /^image\//.test(it.type); });
      if (hasImage) return; // let app-level handler take over
      var text = cd.getData('text/plain');
      var inCode = document.activeElement && document.activeElement.closest && document.activeElement.closest('.blk-code');
      if (inCode) {
        e.preventDefault();
        self.insertPlainAtCaret(text);
        self.commit();
        return;
      }
      if (text == null) return;
      e.preventDefault();
      // plain text only; newlines become <br>
      var lines = text.replace(/\r\n?/g, '\n').split('\n');
      var html = lines.map(function (l) {
        return l.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
      }).join('<br>');
      document.execCommand('insertHTML', false, html);
    });

    // task checkbox toggling + code copy + table tools + lang focus
    this.root.addEventListener('click', function (e) {
      var box = e.target.closest && e.target.closest('.task-box');
      if (box) {
        // No preventDefault here: the click's default activation flips the native checkbox
        // before this handler runs, and cancelling it would make Chromium roll the check back.
        var li = box.closest('.blk-li');
        if (!li) return;
        var checked = li.getAttribute('data-checked') !== 'true';
        li.setAttribute('data-checked', checked ? 'true' : 'false');
        var input = box.querySelector('input');
        if (input) input.checked = checked;
        self.commit(true);
        return;
      }
      var copyBtn = e.target.closest && e.target.closest('.code-copy');
      if (copyBtn) {
        e.preventDefault();
        var blk = copyBtn.closest('.blk-code');
        var code = blk && blk.querySelector('code');
        if (code) {
          navigator.clipboard.writeText(code.textContent).then(function () {
            copyBtn.textContent = '已复制';
            copyBtn.classList.add('done');
            setTimeout(function () { copyBtn.textContent = '复制'; copyBtn.classList.remove('done'); }, 1400);
          });
        }
        return;
      }
      var actBtn = e.target.closest && e.target.closest('.table-tools button[data-act]');
      if (actBtn) {
        e.preventDefault();
        self.tableAction(actBtn.getAttribute('data-act'));
        return;
      }
      var lang = e.target.closest && e.target.closest('.code-lang');
      if (lang) {
        // select all text in the lang chip for quick replacement
        setTimeout(function () {
          var r = document.createRange();
          r.selectNodeContents(lang);
          var sel = window.getSelection();
          sel.removeAllRanges();
          sel.addRange(r);
        }, 0);
        return;
      }
    });

    this.root.addEventListener('mousedown', function (e) {
      var box = e.target.closest && e.target.closest('.task-box');
      if (box) e.preventDefault();
      var cell = e.target.closest && e.target.closest('td, th');
      if (cell && self.root.contains(cell)) self.hoverCell = cell;
    });

    this.root.addEventListener('mouseover', function (e) {
      var cell = e.target.closest && e.target.closest('td, th');
      if (cell && self.root.contains(cell)) self.hoverCell = cell;
    });

    this.root.addEventListener('focusout', function (e) {
      var lang = e.target;
      if (lang && lang.classList && lang.classList.contains('code-lang')) {
        var blk = lang.closest('.blk-code');
        if (blk) {
          var v = lang.textContent.replace(/\s+/g, '');
          blk.setAttribute('data-lang', v);
          lang.textContent = v;
          lang.setAttribute('data-lang', v);
        }
        self.commit(true);
      }
    });
  };

  P.undo = function () { var ok = this.history.undo(); return ok; };
  P.redo = function () { var ok = this.history.redo(); return ok; };

  P.focus = function () { this.root.focus(); };

  P.focusEnd = function () {
    var last = this.root.lastElementChild;
    if (last && !last.classList.contains('blk-hr') && !last.classList.contains('blk-table') && !last.classList.contains('blk-code')) {
      this.placeCaretAtEnd(last);
    } else {
      this.appendParagraphAtEnd();
    }
  };

  window.LumenEditor = LumenEditor;
})();
