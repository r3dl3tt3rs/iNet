/* Namespace, event bus, small utilities, and the h() element helper.
   Every other file hangs a module off window.NW. */
window.NW = {};
(function (NW) {
  'use strict';

  // ---- event bus ----------------------------------------------------------
  const subs = {};
  NW.on = function (evt, fn) {
    (subs[evt] = subs[evt] || []).push(fn);
    return function () { subs[evt] = (subs[evt] || []).filter(function (f) { return f !== fn; }); };
  };
  NW.emit = function (evt, data) {
    (subs[evt] || []).slice().forEach(function (fn) {
      try { fn(data); } catch (e) { console.error('[NW] handler for', evt, e); }
    });
  };

  // ---- utilities ----------------------------------------------------------
  const U = NW.util = {};
  U.uid = function (prefix) {
    return (prefix || 'x') + '_' + Date.now().toString(36) + Math.random().toString(36).slice(2, 7);
  };
  U.slug = function (s) {
    return String(s || '').toLowerCase().normalize('NFKD').replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '').slice(0, 60);
  };
  U.clone = function (o) { return o == null ? o : JSON.parse(JSON.stringify(o)); };
  U.clamp = function (n, lo, hi) { return Math.max(lo, Math.min(hi, n)); };
  U.iso = function (d) {
    return d.getFullYear() + '-' + String(d.getMonth() + 1).padStart(2, '0') + '-' + String(d.getDate()).padStart(2, '0');
  };
  U.today = function () { return U.iso(new Date()); };
  U.addDays = function (isoDate, n) {
    const d = U.parseDate(isoDate) || new Date();
    d.setDate(d.getDate() + n);
    return U.iso(d);
  };
  U.parseDate = function (s) {
    if (!s) return null;
    const m = /^(\d{4})-(\d{2})-(\d{2})/.exec(String(s));
    if (m) return new Date(+m[1], +m[2] - 1, +m[3]);
    const d = new Date(s);
    return isNaN(d) ? null : d;
  };
  U.daysSince = function (s) {
    const d = U.parseDate(s);
    if (!d) return null;
    return Math.round((U.parseDate(U.today()) - d) / 864e5);
  };
  U.fmtDate = function (s) {
    const d = U.parseDate(s);
    if (!d) return '';
    const opts = { month: 'short', day: 'numeric' };
    if (d.getFullYear() !== new Date().getFullYear()) opts.year = 'numeric';
    return d.toLocaleDateString('en-US', opts);
  };
  U.ago = function (s) {
    const n = U.daysSince(s);
    if (n == null) return 'never';
    if (n < 0) return 'in ' + (-n) + (n === -1 ? ' day' : ' days');
    if (n === 0) return 'today';
    if (n === 1) return 'yesterday';
    if (n < 14) return n + ' days ago';
    if (n < 70) return Math.round(n / 7) + ' weeks ago';
    if (n < 730) return Math.round(n / 30.4) + ' months ago';
    return Math.round(n / 365) + ' years ago';
  };
  U.initials = function (name) {
    const parts = String(name || '?').trim().split(/\s+/).filter(Boolean);
    if (!parts.length) return '?';
    return ((parts[0][0] || '') + (parts.length > 1 ? parts[parts.length - 1][0] : '')).toUpperCase();
  };
  U.norm = function (s) {
    return String(s || '').toLowerCase().normalize('NFKD').replace(/&/g, ' and ').replace(/[^a-z0-9 ]+/g, ' ')
      .replace(/\b(inc|llc|ltd|plc|corp|corporation|co|company|lp|llp)\b/g, ' ').replace(/^\s*the\s+/, '')
      .replace(/\s+/g, ' ').trim();
  };
  U.debounce = function (fn, ms) {
    let t = null;
    return function () {
      const args = arguments, self = this;
      clearTimeout(t);
      t = setTimeout(function () { fn.apply(self, args); }, ms);
    };
  };
  // House rule: nothing meant for sending may contain an em or en dash.
  U.noDash = function (text) {
    return String(text || '')
      .replace(/(\d)\s*[–—]\s*(\d)/g, '$1 to $2')
      .replace(/\s*[–—]\s*/g, ', ');
  };
  U.plural = function (n, one, many) { return n + ' ' + (n === 1 ? one : (many || one + 's')); };
  U.csvCell = function (v) {
    const s = v == null ? '' : String(v);
    return /[",\n]/.test(s) ? '"' + s.replace(/"/g, '""') + '"' : s;
  };

  // ---- h(): tiny element builder. All text goes in as text nodes. ---------
  const PROPS = { value: 1, checked: 1, disabled: 1, selected: 1, textContent: 1, htmlFor: 1, open: 1, readOnly: 1 };
  NW.h = function (spec, attrs) {
    const kids = Array.prototype.slice.call(arguments, 2);
    const parts = String(spec).split('.');
    const el = document.createElement(parts[0] || 'div');
    if (parts.length > 1) el.className = parts.slice(1).join(' ');
    if (attrs != null && (typeof attrs !== 'object' || attrs.nodeType || Array.isArray(attrs))) { kids.unshift(attrs); attrs = null; }
    if (attrs) {
      Object.keys(attrs).forEach(function (k) {
        const v = attrs[k];
        if (v == null || v === false) return;
        if (k === 'class') el.className = (el.className ? el.className + ' ' : '') + v;
        else if (k === 'style' && typeof v === 'object') {
          Object.keys(v).forEach(function (p) { if (p.indexOf('--') === 0) el.style.setProperty(p, v[p]); else el.style[p] = v[p]; });
        }
        else if (k === 'dataset') Object.assign(el.dataset, v);
        else if (k.indexOf('on') === 0 && typeof v === 'function') el.addEventListener(k.slice(2), v);
        else if (PROPS[k]) el[k] = v;
        else el.setAttribute(k, v === true ? (k === 'draggable' ? 'true' : '') : v);
      });
    }
    append(el, kids);
    return el;
  };
  function append(el, kids) {
    kids.forEach(function (k) {
      if (k == null || k === false) return;
      if (Array.isArray(k)) append(el, k);
      else if (k.nodeType) el.appendChild(k);
      else el.appendChild(document.createTextNode(String(k)));
    });
  }
  NW.clear = function (el) { while (el.firstChild) el.removeChild(el.firstChild); return el; };
})(window.NW);
