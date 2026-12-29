export const OVERLAY_JS = String.raw`
(function () {
  'use strict';
  var kind = 'html';
  var selected = null;
  var hoverEl = null;
  var rafPending = false;

  var ho = document.createElement('div');
  ho.setAttribute('data-vised', 'hover');
  ho.style.cssText = 'position:absolute;pointer-events:none;z-index:2147483646;border:1px dashed #38bdf8;background:rgba(56,189,248,.08);display:none;margin:0;padding:0;';
  var tip = document.createElement('div');
  tip.setAttribute('data-vised', 'tip');
  tip.style.cssText = 'position:absolute;pointer-events:none;z-index:2147483647;background:#0f172a;color:#e2e8f0;font:11px/1.4 ui-monospace,Consolas,monospace;padding:2px 6px;border-radius:4px;white-space:nowrap;display:none;box-shadow:0 2px 8px rgba(0,0,0,.4);';
  document.documentElement.appendChild(ho);
  document.documentElement.appendChild(tip);

  function rootEl() { return kind === 'astro' ? document.body : document.documentElement; }

  function pathOf(el) {
    var p = [];
    var n = el;
    var root = rootEl();
    while (n && n !== root) {
      var par = n.parentElement;
      if (!par) return null;
      var idx = 0, c = par.firstElementChild;
      while (c && c !== n) { idx++; c = c.nextElementSibling; }
      p.unshift(idx);
      n = par;
    }
    if (n !== root || !p.length) return null;
    if (kind === 'html') p.unshift(0);
    return p;
  }

  function isOverlay(el) { return el && el.hasAttribute && el.hasAttribute('data-vised'); }

  function byPath(p) {
    if (!p || !p.length) return null;
    var n, i;
    if (kind === 'html') { n = document.documentElement; i = 1; }
    else { n = document.body; i = 0; }
    for (; n && i < p.length; i++) {
      var idx = p[i];
      var c = n.firstElementChild;
      while (c && (isOverlay(c) || idx > 0)) { if (!isOverlay(c)) idx--; c = c.nextElementSibling; }
      n = c;
    }
    return n || null;
  }

  function elRect(el) {
    var r = el.getBoundingClientRect();
    return { left: r.left + window.scrollX, top: r.top + window.scrollY, width: r.width, height: r.height };
  }

  function positionOverlay(el) {
    var r = elRect(el);
    ho.style.display = 'block';
    ho.style.left = r.left + 'px';
    ho.style.top = r.top + 'px';
    ho.style.width = r.width + 'px';
    ho.style.height = r.height + 'px';
    var label = el.tagName.toLowerCase() + (el.id ? '#' + el.id : '');
    var cls = (el.getAttribute('class') || '').trim();
    if (cls) label += '.' + cls.split(/\s+/).slice(0, 2).join('.');
    label += '  ' + Math.round(r.width) + ' x ' + Math.round(r.height);
    tip.textContent = label;
    tip.style.display = 'block';
    var tl = Math.min(r.left, window.scrollX + window.innerWidth - tip.offsetWidth - 8);
    var tt = r.top - tip.offsetHeight - 4;
    if (tt < window.scrollY) tt = r.top + r.height + 4;
    tip.style.left = Math.max(0, tl) + 'px';
    tip.style.top = tt + 'px';
  }

  function hideHover() {
    hoverEl = null;
    ho.style.display = 'none';
    tip.style.display = 'none';
  }

  function applySelection(el) {
    if (selected) selected.removeAttribute('data-vised-selected');
    selected = el;
    if (el) el.setAttribute('data-vised-selected', '');
  }

  document.addEventListener('mousemove', function (e) {
    var t = e.target;
    if (!t || t.nodeType !== 1) return;
    if (t === hoverEl) return;
    hoverEl = t;
    if (!rafPending) {
      rafPending = true;
      requestAnimationFrame(function () {
        rafPending = false;
        if (hoverEl) positionOverlay(hoverEl);
      });
    }
  }, true);

  document.addEventListener('mouseleave', hideHover, true);
  window.addEventListener('scroll', function () {
    if (hoverEl) positionOverlay(hoverEl);
  }, true);

  document.addEventListener('click', function (e) {
    var t = e.target;
    if (editing && (t === editing || editing.contains(t))) return;
    e.preventDefault();
    e.stopPropagation();
    if (!t || t.nodeType !== 1) return;
    applySelection(t);
    var p = pathOf(t);
    if (p) parent.postMessage({ type: 'vised:select', path: p }, '*');
  }, true);

  document.addEventListener('submit', function (e) { e.preventDefault(); }, true);
  document.addEventListener('dragstart', function (e) { e.preventDefault(); }, true);

  var editing = null;
  function commitEdit() {
    if (!editing) return;
    var el = editing;
    var text = el.textContent || '';
    el.removeAttribute('contenteditable');
    el.removeAttribute('data-vised-editing');
    editing = null;
    var p = pathOf(el);
    if (p) parent.postMessage({ type: 'vised:text', path: p, text: text }, '*');
  }
  document.addEventListener('dblclick', function (e) {
    var t = e.target;
    if (!t || t.nodeType !== 1 || t === editing) return;
    var kids = Array.prototype.slice.call(t.childNodes);
    var editable = kids.length > 0 && kids.every(function (c) { return c.nodeType === 3 });
    if (!editable) {
      var hasOwnText = kids.some(function (c) { return c.nodeType === 3 && (c.textContent || '').trim() !== '' });
      if (hasOwnText) parent.postMessage({ type: 'vised:mixed' }, '*');
      return;
    }
    if (kind === 'astro' && /\{[\s\S]*\}/.test(t.textContent || '')) {
      var xp = pathOf(t);
      if (xp) parent.postMessage({ type: 'vised:expr', path: xp }, '*');
      return;
    }
    e.preventDefault();
    e.stopPropagation();
    editing = t;
    t.setAttribute('contenteditable', 'true');
    t.setAttribute('data-vised-editing', '');
    t.focus();
    try {
      var sel = window.getSelection();
      var range = document.createRange();
      range.selectNodeContents(t);
      sel.removeAllRanges();
      sel.addRange(range);
    } catch (err) {}
  }, true);
  document.addEventListener('focusout', function () { setTimeout(commitEdit, 0); }, true);
  document.addEventListener('keydown', function (e) {
    if (editing && e.key === 'Escape') { e.preventDefault(); commitEdit(); }
  }, true);

  function postSize() {
    var h = Math.max(
      document.documentElement ? document.documentElement.scrollHeight : 0,
      document.body ? document.body.scrollHeight : 0
    );
    if (h > 0) parent.postMessage({ type: 'vised:docsize', height: h }, '*');
  }
  window.addEventListener('resize', postSize);
  window.addEventListener('load', postSize, true);
  document.addEventListener('load', function () { setTimeout(postSize, 60); }, true);
  if (typeof ResizeObserver !== 'undefined') {
    var ro = new ResizeObserver(postSize);
    ro.observe(document.documentElement);
    if (document.body) ro.observe(document.body);
  } else {
    setInterval(postSize, 800);
  }
  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', postSize);
  } else {
    postSize();
  }

  var COMPUTED_PROPS = [
    'display', 'position', 'width', 'height', 'margin', 'padding', 'color',
    'background-color', 'font-size', 'font-weight', 'font-family', 'font-style', 'line-height',
    'letter-spacing', 'text-align', 'text-transform',
    'text-wrap',
    'border-radius', 'border', 'box-shadow', 'opacity', 'flex-direction', 'gap',
    'grid-template-columns', 'justify-content', 'align-items', 'z-index'
  ];

  window.addEventListener('message', function (e) {
    if (e.source !== window.parent) return;
    var m = e.data || {};
    if (!m || typeof m.type !== 'string' || m.type.indexOf('vised:') !== 0) return;
    switch (m.type) {
      case 'vised:init':
        kind = m.kind || 'html';
        break;
      case 'vised:selectPath': {
        var el = byPath(m.path || []);
        applySelection(el);
        if (el && m.scroll) {
          var r = el.getBoundingClientRect();
          parent.postMessage({ type: 'vised:scrollto', top: r.top + window.scrollY }, '*');
        }
        break;
      }
      case 'vised:deselect':
        applySelection(null);
        break;
      case 'vised:computed': {
        if (!selected) { parent.postMessage({ type: 'vised:computed', inline: '', computed: null }, '*'); break; }
        var cs = getComputedStyle(selected);
        var out = {};
        for (var i = 0; i < COMPUTED_PROPS.length; i++) {
          var prop = COMPUTED_PROPS[i];
          try { out[prop] = cs.getPropertyValue(prop); } catch (err) {}
        }
        var ctx = {
          ownFontSize: parseFloat(cs.fontSize) || null,
          parentFontSize: selected.parentElement ? parseFloat(getComputedStyle(selected.parentElement).fontSize) || null : null,
          rootFontSize: parseFloat(getComputedStyle(document.documentElement).fontSize) || null
        };
        parent.postMessage({ type: 'vised:computed', inline: selected.getAttribute('style') || '', computed: out, ctx: ctx, path: pathOf(selected) }, '*');
        break;
      }
    }
  });

  parent.postMessage({ type: 'vised:ready' }, '*');
})();
`;
