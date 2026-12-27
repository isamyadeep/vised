import path from 'node:path'

const MARKER = 'data-vised-live-script'

const VOID_TAGS = new Set([
  'area', 'base', 'br', 'col', 'embed', 'hr', 'img', 'input', 'link', 'meta',
  'param', 'source', 'track', 'wbr',
])

const SKIP_MARK = new Set(['script', 'style', 'link', 'meta', 'title', 'base', 'head', 'slot'])

const RAW_TAGS = new Set(['script', 'style', 'textarea'])


export function annotateAstro(source, file) {
  const m = /^\uFEFF?\s*---/.exec(source)
  let tplStart = 0
  if (m) {
    const after = m[0].length
    const close = /^---[ \t\r]*$/m.exec(source.slice(after))
    if (!close) return source
    const closeEnd = after + close.index + close[0].length
    tplStart = closeEnd + (source[closeEnd] === '\n' ? 1 : 0)
  }
  const n = source.length
  const rel = String(file).replace(/\\/g, '/')
  const inserts = []

  const lineStarts = [0]
  for (let k = 0; k < n; k++) if (source.charCodeAt(k) === 10) lineStarts.push(k + 1)
  const locate = (pos) => {
    let lo = 0
    let hi = lineStarts.length - 1
    while (lo < hi) {
      const mid = (lo + hi + 1) >> 1
      if (lineStarts[mid] <= pos) lo = mid
      else hi = mid - 1
    }
    return { line: lo + 1, col: pos - lineStarts[lo] + 1 }
  }
  const addMark = (insertAt, tagStart) => {
    const { line, col } = locate(tagStart)
    inserts.push({ pos: insertAt, text: ` data-vised-src="${rel}:${line}:${col}"` })
  }

  const isNameChar = (ch) => /[A-Za-z0-9:_.-]/.test(ch)
  const skipString = (pos, quote) => {
    let k = pos + 1
    while (k < n) {
      const c = source[k]
      if (c === '\\') { k += 2; continue }
      if (c === quote) return k + 1
      if (c === '\n' && quote !== '`') return k + 1
      k++
    }
    return n
  }
  const skipLineComment = (pos) => {
    const e = source.indexOf('\n', pos)
    return e === -1 ? n : e + 1
  }
  const skipBlockComment = (pos) => {
    const e = source.indexOf('*/', pos + 2)
    return e === -1 ? n : e + 2
  }
  const skipRegex = (pos) => {
    let k = pos + 1
    let inClass = false
    while (k < n) {
      const c = source[k]
      if (c === '\\') { k += 2; continue }
      if (c === '[') inClass = true
      else if (c === ']') inClass = false
      else if (c === '/' && !inClass) return k + 1
      else if (c === '\n') return k
      k++
    }
    return n
  }
  const slashStartsRegex = (pos) => {
    let k = pos - 1
    while (k >= 0 && /\s/.test(source[k])) k--
    if (k < tplStart) return true
    const c = source[k]
    if ('(,=:[!&|?{};+-*%<>~^'.includes(c)) return true
    if (/[A-Za-z_$]/.test(c)) {
      let w = k
      while (w > tplStart && /[A-Za-z_$]/.test(source[w - 1])) w--
      const word = source.slice(w, k + 1)
      return ['return', 'typeof', 'case', 'in', 'of', 'delete', 'void', 'new', 'else', 'do', 'yield', 'await', 'throw'].includes(word)
    }
    return false
  }

  const scanTagAt = (pos) => {
    let j = pos + 1
    while (j < n && isNameChar(source[j])) j++
    const name = source.slice(pos + 1, j)
    const lower = name.toLowerCase()
    const isComponent = /^[A-Z]/.test(name) || name.includes('.')
    if (!isComponent && /^[a-z]/.test(name) && !SKIP_MARK.has(lower)) addMark(j, pos)

    let k = j
    let selfClosing = false
    while (k < n) {
      const c = source[k]
      if (c === '"' || c === "'") { k = skipString(k, c); continue }
      if (c === '{') { k = skipBraced(k); continue }
      if (c === '>') { selfClosing = source[k - 1] === '/'; k++; break }
      k++
    }
    if (selfClosing || isComponent || VOID_TAGS.has(lower)) return k
    if (RAW_TAGS.has(lower)) {
      const re = new RegExp('</' + lower + '\\s*>', 'ig')
      re.lastIndex = k
      const cm = re.exec(source)
      return cm ? cm.index + cm[0].length : n
    }
    return scanHtml(k, name)
  }

  const scanHtml = (pos, endTag) => {
    let k = pos
    while (k < n) {
      const c = source[k]
      if (c === '<') {
        if (source.startsWith('<!--', k)) {
          const e = source.indexOf('-->', k + 4)
          k = e === -1 ? n : e + 3
          continue
        }
        if (source[k + 1] === '/') {
          const e = source.indexOf('>', k + 2)
          const end = e === -1 ? n : e + 1
          if (endTag) {
            let j = k + 2
            while (j < n && isNameChar(source[j])) j++
            if (source.slice(k + 2, j) === endTag) return end
          }
          k = end
          continue
        }
        if (source[k + 1] === '!' || source[k + 1] === '?') {
          const e = source.indexOf('>', k + 2)
          k = e === -1 ? n : e + 1
          continue
        }
        if (source[k + 1] === '>') { k += 2; continue }
        if (/[A-Za-z]/.test(source[k + 1] || '')) { k = scanTagAt(k); continue }
        k++
        continue
      }
      if (c === '{') { k = skipBraced(k); continue }
      k++
    }
    return n
  }

  const skipTemplate = (pos) => {
    let k = pos + 1
    while (k < n) {
      const c = source[k]
      if (c === '\\') { k += 2; continue }
      if (c === '`') return k + 1
      if (c === '$' && source[k + 1] === '{') { k = skipBraced(k + 1); continue }
      k++
    }
    return n
  }

  const skipBraced = (pos) => {
    let k = pos + 1
    while (k < n) {
      const c = source[k]
      if (c === '"' || c === "'") { k = skipString(k, c); continue }
      if (c === '`') { k = skipTemplate(k); continue }
      if (c === '/' && source[k + 1] === '/') { k = skipLineComment(k); continue }
      if (c === '/' && source[k + 1] === '*') { k = skipBlockComment(k); continue }
      if (c === '/' && slashStartsRegex(k)) { k = skipRegex(k); continue }
      if (c === '{') { k = skipBraced(k); continue }
      if (c === '}') return k + 1
      if (c === '<' && (/[A-Za-z]/.test(source[k + 1] || '') || source[k + 1] === '>')) {
        k = source[k + 1] === '>' ? k + 2 : scanTagAt(k)
        continue
      }
      k++
    }
    return n
  }

  scanHtml(tplStart, null)

  if (inserts.length === 0) return source
  inserts.sort((a, b) => b.pos - a.pos)
  let out = source
  for (const ins of inserts) {
    out = out.slice(0, ins.pos) + ins.text + out.slice(ins.pos)
  }
  return out
}


export function annotateJsx(source, file) {
  const n = source.length
  const rel = String(file).replace(/\\/g, '/')
  const inserts = []

  const lineStarts = [0]
  for (let k = 0; k < n; k++) if (source.charCodeAt(k) === 10) lineStarts.push(k + 1)
  const locate = (pos) => {
    let lo = 0
    let hi = lineStarts.length - 1
    while (lo < hi) {
      const mid = (lo + hi + 1) >> 1
      if (lineStarts[mid] <= pos) lo = mid
      else hi = mid - 1
    }
    return { line: lo + 1, col: pos - lineStarts[lo] + 1 }
  }
  const addMark = (insertAt, tagStart) => {
    const { line, col } = locate(tagStart)
    inserts.push({ pos: insertAt, text: ` data-vised-src="${rel}:${line}:${col}"` })
  }

  const isNameStart = (ch) => /[A-Za-z_$]/.test(ch || '')
  const isNameChar = (ch) => /[A-Za-z0-9_$:.-]/.test(ch || '')

  const skipString = (pos, quote) => {
    let k = pos + 1
    while (k < n) {
      const c = source[k]
      if (c === '\\') { k += 2; continue }
      if (c === quote) return k + 1
      if (c === '\n' && quote !== '`') return k + 1
      k++
    }
    return n
  }
  const skipLineComment = (pos) => {
    const e = source.indexOf('\n', pos)
    return e === -1 ? n : e + 1
  }
  const skipBlockComment = (pos) => {
    const e = source.indexOf('*/', pos + 2)
    return e === -1 ? n : e + 2
  }
  const skipRegex = (pos) => {
    let k = pos + 1
    let inClass = false
    while (k < n) {
      const c = source[k]
      if (c === '\\') { k += 2; continue }
      if (c === '[') inClass = true
      else if (c === ']') inClass = false
      else if (c === '/' && !inClass) return k + 1
      else if (c === '\n') return k
      k++
    }
    return n
  }
  const slashStartsRegex = (pos) => {
    let k = pos - 1
    while (k >= 0 && /\s/.test(source[k])) k--
    if (k < 0) return true
    const c = source[k]
    if ('(,=:[!&|?{};+-*%<>~^'.includes(c)) return true
    if (/[A-Za-z_$]/.test(c)) {
      let w = k
      while (w > 0 && /[A-Za-z0-9_$]/.test(source[w - 1])) w--
      const word = source.slice(w, k + 1)
      return ['return', 'typeof', 'case', 'in', 'of', 'delete', 'void', 'new', 'else', 'do', 'yield', 'await', 'throw'].includes(word)
    }
    return false
  }

  const looksLikeJsxStart = (pos) => {
    const nx = source[pos + 1]
    if (!(nx === '>' || nx === '/' || isNameStart(nx))) return false
    let k = pos - 1
    while (k >= 0 && /\s/.test(source[k])) k--
    if (k < 0) return true
    const c = source[k]
    if ('(,=:{[;!&|?+-*%~^'.includes(c)) return true
    if (c === '>') return source[k - 1] === '='
    if (/[A-Za-z_$]/.test(c)) {
      let w = k
      while (w > 0 && /[A-Za-z0-9_$]/.test(source[w - 1])) w--
      const word = source.slice(w, k + 1)
      return ['return', 'yield', 'await', 'else', 'do', 'throw'].includes(word)
    }
    return false
  }

  const skipTemplate = (pos) => {
    let k = pos + 1
    while (k < n) {
      const c = source[k]
      if (c === '\\') { k += 2; continue }
      if (c === '`') return k + 1
      if (c === '$' && source[k + 1] === '{') { k = skipBraced(k + 1); continue }
      k++
    }
    return n
  }

  const skipBraced = (pos) => {
    let k = pos + 1
    while (k < n) {
      const c = source[k]
      if (c === '"' || c === "'") { k = skipString(k, c); continue }
      if (c === '`') { k = skipTemplate(k); continue }
      if (c === '/' && source[k + 1] === '/') { k = skipLineComment(k); continue }
      if (c === '/' && source[k + 1] === '*') { k = skipBlockComment(k); continue }
      if (c === '/' && slashStartsRegex(k)) { k = skipRegex(k); continue }
      if (c === '{') { k = skipBraced(k); continue }
      if (c === '}') return k + 1
      if (c === '<' && looksLikeJsxStart(k)) { k = scanJsxElement(k); continue }
      k++
    }
    return n
  }

  const scanJsxChildren = (pos, endTag) => {
    let k = pos
    while (k < n) {
      const c = source[k]
      if (c === '{') { k = skipBraced(k); continue }
      if (c === '<') {
        if (source[k + 1] === '/') {
          let j = k + 2
          while (j < n && isNameChar(source[j])) j++
          const closing = source.slice(k + 2, j)
          while (j < n && source[j] !== '>') j++
          const end = j < n ? j + 1 : n
          if (endTag !== null && closing === endTag) return end
          k = end
          continue
        }
        if (source[k + 1] === '!' || source[k + 1] === '?') {
          const e = source.indexOf('>', k + 2)
          k = e === -1 ? n : e + 1
          continue
        }
        if (source[k + 1] === '>' || isNameStart(source[k + 1])) { k = scanJsxElement(k); continue }
        k++
        continue
      }
      k++
    }
    return n
  }

  const scanJsxElement = (pos) => {
    if (source[pos + 1] === '>') return scanJsxChildren(pos + 2, '')
    if (!isNameStart(source[pos + 1])) return pos + 1
    let j = pos + 1
    while (j < n && isNameChar(source[j])) j++
    const name = source.slice(pos + 1, j)
    const lower = name.toLowerCase()
    const isComponent = /^[A-Z]/.test(name) || name.includes('.')
    if (!isComponent && /^[a-z]/.test(name) && !SKIP_MARK.has(lower)) addMark(j, pos)
    let k = j
    let selfClosing = false
    while (k < n) {
      const c = source[k]
      if (c === '"' || c === "'") { k = skipString(k, c); continue }
      if (c === '{') { k = skipBraced(k); continue }
      if (c === '>') { selfClosing = source[k - 1] === '/'; k++; break }
      k++
    }
    if (selfClosing || VOID_TAGS.has(lower)) return k
    return scanJsxChildren(k, name)
  }

  let i = 0
  while (i < n) {
    const c = source[i]
    if (c === '"' || c === "'") { i = skipString(i, c); continue }
    if (c === '`') { i = skipTemplate(i); continue }
    if (c === '/' && source[i + 1] === '/') { i = skipLineComment(i); continue }
    if (c === '/' && source[i + 1] === '*') { i = skipBlockComment(i); continue }
    if (c === '/' && slashStartsRegex(i)) { i = skipRegex(i); continue }
    if (c === '<' && looksLikeJsxStart(i)) { i = scanJsxElement(i); continue }
    i++
  }

  if (inserts.length === 0) return source
  inserts.sort((a, b) => b.pos - a.pos)
  let out = source
  for (const ins of inserts) out = out.slice(0, ins.pos) + ins.text + out.slice(ins.pos)
  return out
}


const OVERLAY_SOURCE = String.raw`(function () {
  'use strict';
  if (window.parent === window) return;
  if (window.__visedLive) return;
  window.__visedLive = true;

  var PROPS = ['display', 'position', 'width', 'height', 'margin', 'padding', 'color',
    'background-color', 'font-size', 'font-weight', 'font-family', 'font-style', 'line-height',
    'letter-spacing', 'text-align', 'text-transform', 'text-wrap',
    'border-radius', 'border', 'box-shadow', 'opacity', 'flex-direction', 'gap',
    'grid-template-columns', 'justify-content', 'align-items', 'z-index'];

  var style = document.createElement('style');
  style.setAttribute('data-vised-live', '');
  style.textContent = '[data-vised-live-sel]{outline:2px solid #f59e0b !important;outline-offset:-1px !important;}';
  (document.head || document.documentElement).appendChild(style);

  var hover = document.createElement('div');
  hover.setAttribute('data-vised-live', '');
  hover.style.cssText = 'position:fixed;pointer-events:none;z-index:2147483646;border:1px dashed #38bdf8;background:rgba(56,189,248,.08);display:none;margin:0;padding:0;left:0;top:0;';
  var tip = document.createElement('div');
  tip.setAttribute('data-vised-live', '');
  tip.style.cssText = 'position:fixed;pointer-events:none;z-index:2147483647;background:#0f172a;color:#e2e8f0;font:11px/1.4 ui-monospace,Consolas,monospace;padding:2px 6px;border-radius:4px;white-space:nowrap;display:none;left:0;top:0;';
  function mount() {
    var host = document.body || document.documentElement;
    host.appendChild(hover);
    host.appendChild(tip);
  }
  if (document.body) mount(); else document.addEventListener('DOMContentLoaded', mount);

  function normFile(f) {
    f = String(f || '');
    if (f.indexOf('file://') === 0) {
      try { f = decodeURIComponent(f.slice(7)); } catch (e) { f = f.slice(7); }
      if (/^\/[A-Za-z]:\//.test(f)) f = f.slice(1);
    }
    return f.replace(/\\/g, '/');
  }
  function ownSrc(el) {
    if (!el || el.nodeType !== 1 || !el.getAttribute) return null;
    var v = el.getAttribute('data-vised-src');
    if (v) return v;
    v = el.getAttribute('data-vised-live-src');
    if (v) return v;
    var f = el.getAttribute('data-astro-source-file');
    var loc = el.getAttribute('data-astro-source-loc');
    if (f && loc) return normFile(f) + ':' + loc;
    return null;
  }
  function captureSource() {
    var els = document.querySelectorAll('[data-astro-source-file]');
    for (var i = 0; i < els.length; i++) {
      var el = els[i];
      if (el.hasAttribute('data-vised-live') || el.hasAttribute('data-vised-live-src')) continue;
      var f = el.getAttribute('data-astro-source-file');
      var loc = el.getAttribute('data-astro-source-loc');
      if (f && loc) el.setAttribute('data-vised-live-src', normFile(f) + ':' + loc);
    }
  }
  captureSource();
  function mapped(el) {
    var n = el;
    while (n && n.nodeType === 1) {
      if (n.hasAttribute && n.hasAttribute('data-vised-live')) return null;
      var tag = (n.tagName || '').toLowerCase();
      if (tag === 'astro-dev-toolbar') return null;
      if (n === document.body || n === document.documentElement) return null;
      var s = ownSrc(n);
      if (s) return { el: n, src: s };
      n = n.parentElement;
    }
    return null;
  }
  function labelOf(el) {
    var s = el.tagName.toLowerCase();
    if (el.id) s += '#' + el.id;
    var cls = (el.getAttribute('class') || '').trim();
    if (cls) s += '.' + cls.split(/\s+/).slice(0, 2).join('.');
    return s;
  }
  function collect(el) {
    var cs = getComputedStyle(el);
    var out = {};
    for (var i = 0; i < PROPS.length; i++) {
      try { out[PROPS[i]] = cs.getPropertyValue(PROPS[i]); } catch (e) {}
    }
    var ctx = {
      ownFontSize: parseFloat(cs.fontSize) || null,
      parentFontSize: el.parentElement ? parseFloat(getComputedStyle(el.parentElement).fontSize) || null : null,
      rootFontSize: parseFloat(getComputedStyle(document.documentElement).fontSize) || null
    };
    return { inline: el.getAttribute('style') || '', computed: out, ctx: ctx };
  }
  function post(type, extra) {
    var msg = { type: type };
    for (var k in extra) msg[k] = extra[k];
    try { parent.postMessage(msg, '*'); } catch (e) {}
  }

  var hoverEl = null, selectedEls = [], rafPending = false;
  function place() {
    rafPending = false;
    if (!hoverEl || !hoverEl.isConnected) {
      hover.style.display = 'none';
      tip.style.display = 'none';
      return;
    }
    var r = hoverEl.getBoundingClientRect();
    hover.style.display = 'block';
    hover.style.left = r.left + 'px';
    hover.style.top = r.top + 'px';
    hover.style.width = r.width + 'px';
    hover.style.height = r.height + 'px';
    tip.textContent = labelOf(hoverEl) + '  ' + Math.round(r.width) + ' x ' + Math.round(r.height);
    tip.style.display = 'block';
    var tl = Math.min(Math.max(0, r.left), window.innerWidth - tip.offsetWidth - 8);
    var tt = r.top - tip.offsetHeight - 4;
    if (tt < 0) tt = r.top + r.height + 4;
    tip.style.left = tl + 'px';
    tip.style.top = tt + 'px';
  }
  function queuePlace() {
    if (rafPending) return;
    rafPending = true;
    requestAnimationFrame(place);
  }

  function parseSrc(s) {
    if (!s) return null;
    var parts = String(s).split(':');
    var col = null, line = null;
    if (parts.length >= 2 && /^\d+$/.test(parts[parts.length - 1])) {
      if (parts.length >= 3 && /^\d+$/.test(parts[parts.length - 2])) {
        col = parseInt(parts.pop(), 10);
        line = parseInt(parts.pop(), 10);
      } else {
        line = parseInt(parts.pop(), 10);
      }
    }
    return { file: normFile(parts.join(':')), line: line, col: col };
  }
  function sameFile(a, b) {
    if (a === b) return true;
    var sa = '/' + a.replace(/^\/+/, '');
    var sb = '/' + b.replace(/^\/+/, '');
    return sa.slice(-sb.length) === sb || sb.slice(-sa.length) === sa;
  }
  function srcMatch(a, b, mode) {
    var x = parseSrc(a), y = parseSrc(b);
    if (!x || !y || x.line === null || y.line === null) return a === b;
    if (x.line !== y.line) return false;
    if (!sameFile(x.file, y.file)) return false;
    if (mode === 'line') return true;
    if (mode === 'loose') return x.col === null || y.col === null || x.col === y.col;
    return (x.col === null) === (y.col === null) && x.col === y.col;
  }
  function findAll(src) {
    var all = document.querySelectorAll('[data-vised-src],[data-vised-live-src],[data-astro-source-file]');
    var exact = [], loose = [], lineOnly = [], i, el, s;
    for (i = 0; i < all.length; i++) {
      el = all[i];
      if (el.hasAttribute('data-vised-live')) continue;
      s = ownSrc(el);
      if (!s) continue;
      if (s === src) exact.push(el);
      else if (srcMatch(s, src, 'exact')) exact.push(el);
      else if (srcMatch(s, src, 'loose')) loose.push(el);
      else if (srcMatch(s, src, 'line')) lineOnly.push(el);
    }
    return exact.length ? exact : (loose.length ? loose : lineOnly);
  }
  function markSelection(els) {
    var i;
    for (i = 0; i < selectedEls.length; i++) {
      try { selectedEls[i].removeAttribute('data-vised-live-sel'); } catch (e) {}
    }
    selectedEls = els.slice();
    for (i = 0; i < selectedEls.length; i++) selectedEls[i].setAttribute('data-vised-live-sel', '');
  }
  function pickTarget(e) {
    var t = e.target;
    if (!t || t.nodeType !== 1) return null;
    return mapped(t);
  }

  document.addEventListener('mousemove', function (e) {
    var m = pickTarget(e);
    var el = m ? m.el : null;
    if (el === hoverEl) { if (el) queuePlace(); return; }
    hoverEl = el;
    queuePlace();
  }, true);
  document.addEventListener('mouseleave', function () { hoverEl = null; queuePlace(); }, true);
  window.addEventListener('scroll', queuePlace, true);
  window.addEventListener('resize', queuePlace, true);

  document.addEventListener('click', function (e) {
    var m = pickTarget(e);
    if (!m) return;
    e.preventDefault();
    e.stopPropagation();
    markSelection([m.el]);
    var info = collect(m.el);
    post('vised:dev-select', { src: m.src, tag: m.el.tagName.toLowerCase(), inline: info.inline, computed: info.computed, ctx: info.ctx });
  }, true);
  document.addEventListener('submit', function (e) { if (pickTarget(e)) e.preventDefault(); }, true);
  document.addEventListener('dragstart', function (e) { if (pickTarget(e)) e.preventDefault(); }, true);

  window.addEventListener('message', function (e) {
    var m = e.data || {};
    if (!m || typeof m.type !== 'string' || m.type.indexOf('vised:dev-') !== 0) return;
    if (m.type === 'vised:dev-sync') {
      if (!m.src) { markSelection([]); return; }
      var els = findAll(String(m.src));
      markSelection(els);
      if (els.length) {
        var info = collect(els[0]);
        post('vised:dev-computed', { src: m.src, inline: info.inline, computed: info.computed, ctx: info.ctx });
      }
    }
  });

  function unescapeCss(raw) {
    return raw.replace(/\\([0-9a-fA-F]{1,6}) ?/g, function (_, h) {
      try { return String.fromCodePoint(parseInt(h, 16)); } catch (e) { return ''; }
    }).replace(/\\(.)/g, '$1');
  }
  function addClassesFromSelector(sel, found) {
    var re = /\.((?:\\(?:[0-9a-fA-F]{1,6}) ?|\\.|[A-Za-z0-9_-])+)/g, m;
    while ((m = re.exec(sel))) {
      var name = unescapeCss(m[1]);
      if (name && name.length <= 80) found[name] = 1;
    }
  }
  function addRules(rules, found) {
    if (!rules) return;
    for (var i = 0; i < rules.length; i++) {
      var rule = rules[i];
      if (!rule) continue;
      if (rule.selectorText) addClassesFromSelector(rule.selectorText, found);
      if (rule.cssRules) addRules(rule.cssRules, found);
    }
  }
  function packageLabel(href) {
    if (!href) return null;
    if (/node_modules|\/@fs\/|\/@id\//i.test(href)) {
      var m = /node_modules\/(?:\.vite\/deps\/)?((?:@[^\/]+\/)?[^\/@?]+)/.exec(href);
      return m ? m[1] : 'a package';
    }
    if (/^https?:/i.test(href)) {
      try { return new URL(href).hostname; } catch (e) { return href; }
    }
    return null;
  }
  function collectSheetClasses() {
    var found = {}, packages = {};
    for (var i = 0; i < document.styleSheets.length; i++) {
      var sheet = document.styleSheets[i];
      var own = {};
      try { addRules(sheet.cssRules, own); } catch (e) { continue; }
      var label = packageLabel(sheet.href || '');
      for (var name in own) {
        found[name] = 1;
        if (label && !packages[name]) packages[name] = label;
      }
    }
    return { classes: Object.keys(found), packages: packages };
  }
  var lastClassSig = '';
  function postClasses() {
    var res = collectSheetClasses();
    var list = res.classes;
    if (!list.length) return;
    var sig = list.length + ':' + list[list.length - 1] + ':' + Object.keys(res.packages).length;
    if (sig === lastClassSig) return;
    lastClassSig = sig;
    post('vised:dev-classes', { classes: list.slice(0, 3000), packages: res.packages });
  }
  var classTimer = null;
  function queueClasses() {
    if (classTimer) clearTimeout(classTimer);
    classTimer = setTimeout(postClasses, 400);
  }
  try {
    new MutationObserver(queueClasses).observe(document.head || document.documentElement, { childList: true, subtree: true });
  } catch (e) {}
  setTimeout(postClasses, 0);
  post('vised:dev-ready', {});
  window.addEventListener('DOMContentLoaded', function () { captureSource(); queueClasses(); });
  window.addEventListener('load', function () { captureSource(); post('vised:dev-ready', {}); setTimeout(postClasses, 100); });
})();`

function overlayTag() {
  const js = OVERLAY_SOURCE.replace(/<\/script/gi, '<\\/script')
  return `<script ${MARKER}>${js}</script>`
}

export function injectOverlayHtml(html) {
  if (html.includes(MARKER)) return html
  const tag = overlayTag()
  const lower = html.toLowerCase()
  const body = lower.lastIndexOf('</body>')
  if (body !== -1) return html.slice(0, body) + tag + html.slice(body)
  const head = lower.lastIndexOf('</head>')
  if (head !== -1) return html.slice(0, head) + tag + html.slice(head)
  const root = lower.lastIndexOf('</html>')
  if (root !== -1) return html.slice(0, root) + tag + html.slice(root)
  return html + tag
}


function toPosix(p) {
  return String(p).replace(/\\/g, '/')
}

function isPageRequest(req) {
  if (req.method !== 'GET' && req.method !== 'HEAD') return false
  const url = req.url || ''
  if (url.startsWith('/@') || url.startsWith('/__')) return false
  if (url.includes('/node_modules/')) return false
  const pathname = url.split('?')[0]
  if (/\.[A-Za-z0-9]+$/.test(pathname)) return false
  return true
}

export function overlayMiddleware(req, res, next) {
  if (!isPageRequest(req)) return next()
  const chunks = []
  let finished = false
  const origEnd = res.end.bind(res)
  res.write = function (chunk, encoding, cb) {
    if (typeof encoding === 'function') { cb = encoding; encoding = undefined }
    if (chunk) {
      chunks.push(Buffer.isBuffer(chunk) ? chunk : Buffer.from(chunk, typeof encoding === 'string' ? encoding : 'utf8'))
    }
    if (typeof cb === 'function') cb()
    return true
  }
  res.end = function (chunk, encoding, cb) {
    if (finished) return res
    finished = true
    if (typeof encoding === 'function') { cb = encoding; encoding = undefined }
    if (chunk) {
      chunks.push(Buffer.isBuffer(chunk) ? chunk : Buffer.from(chunk, typeof encoding === 'string' ? encoding : 'utf8'))
    }
    let body = Buffer.concat(chunks)
    const type = String(res.getHeader('content-type') || '').toLowerCase()
    const enc = String(res.getHeader('content-encoding') || '').toLowerCase()
    if (type.includes('text/html') && (!enc || enc === 'identity')) {
      const html = injectOverlayHtml(body.toString('utf8'))
      body = Buffer.from(html, 'utf8')
      if (res.getHeader('content-length') !== undefined) {
        res.setHeader('content-length', String(body.length))
      }
    }
    return cb ? origEnd(body, cb) : origEnd(body)
  }
  next()
}

export default function vised() {
  let root = process.cwd()
  return {
    name: 'vised-dev',
    apply: 'serve',
    enforce: 'pre',
    configResolved(config) {
      root = config.root || root
    },
    transform(code, id) {
      const q = id.indexOf('?')
      if (q !== -1) return null
      const file = id
      const isAstro = file.endsWith('.astro')
      const isJsx = /\.(jsx|tsx)$/.test(file)
      if (!isAstro && !isJsx) return null
      if (file.includes('/node_modules/') || file.includes('\\node_modules\\')) return null
      if (code.includes('data-vised-src=')) return null
      const rel = toPosix(path.relative(root, file)) || path.basename(file)
      let out = code
      if (isAstro) out = annotateAstro(code, rel)
      else {
        try { out = annotateJsx(code, rel) } catch { out = code }
      }
      if (out === code) return null
      return { code: out, map: null }
    },
    configureServer(server) {
      server.middlewares.use(overlayMiddleware)
    },
  }
}
