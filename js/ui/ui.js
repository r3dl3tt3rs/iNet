/* Shared interface pieces: toasts, dialogs, chips, meters, form fields, a rows editor,
   a small renderer for Claude's plain-text answers, and icons. */
(function (NW) {
  'use strict';
  const h = NW.h, U = NW.util, C = NW.config;
  const ui = NW.ui = {};

  // ---- icons (static markup, never user data) --------------------------------
  const ICONS = {
    week: '<path d="M4 6h16v14H4zM4 10h16M8 3v4M16 3v4"/>',
    contacts: '<circle cx="9" cy="8" r="3.2"/><path d="M3 20c.6-3.6 3-5.4 6-5.4s5.4 1.8 6 5.4M16 5.2a3 3 0 0 1 0 5.6M18 14.8c1.8.6 2.8 2.4 3 5.2"/>',
    map: '<circle cx="6" cy="7" r="2.4"/><circle cx="18" cy="6" r="2.4"/><circle cx="12" cy="17" r="2.8"/><path d="M8.2 7.6l7.4-1.2M7.2 9l3.4 5.6M16.8 8l-3.4 6.6"/>',
    paths: '<circle cx="5" cy="18" r="2.2"/><circle cx="19" cy="6" r="2.2"/><path d="M7 17c5-1 3-9 10-10"/>',
    updates: '<path d="M4 12a8 8 0 0 1 14-5.3M20 12a8 8 0 0 1-14 5.3M18 3v4h-4M6 21v-4h4"/>',
    setup: '<path d="M4 7h10M18 7h2M4 17h4M12 17h8"/><circle cx="16" cy="7" r="2"/><circle cx="10" cy="17" r="2"/>',
    opps: '<path d="M4 8h16v11H4zM9 8V5h6v3M4 13h16"/>',
    landscape: '<rect x="3.5" y="4" width="9" height="9" rx="1.5"/><rect x="14.5" y="4" width="6" height="5" rx="1.5"/><rect x="14.5" y="11" width="6" height="9" rx="1.5"/><rect x="3.5" y="15" width="9" height="5" rx="1.5"/>',
    firms: '<path d="M5 20V5h9v15M14 10h5v10M3 20h18M8 9h3M8 13h3M8 17h3"/>',
    plus: '<path d="M12 5v14M5 12h14"/>',
    x: '<path d="M6 6l12 12M18 6L6 18"/>',
    search: '<circle cx="11" cy="11" r="6"/><path d="M16 16l4.5 4.5"/>',
    mail: '<path d="M3.5 6h17v12h-17zM4 7l8 6 8-6"/>',
    pen: '<path d="M4 20l1-4.5L16.5 4l3.5 3.5L8.5 19zM14 6.5l3.5 3.5"/>',
    link: '<path d="M10 14a4 4 0 0 0 5.7 0l3-3a4 4 0 0 0-5.7-5.7l-1 1M14 10a4 4 0 0 0-5.7 0l-3 3A4 4 0 0 0 11 18.7l1-1"/>',
    clock: '<circle cx="12" cy="12" r="8.5"/><path d="M12 7v5.5l3.5 2"/>',
    brief: '<path d="M6 3h9l4 4v14H6zM14.5 3v4.5H19M9 12h7M9 16h7"/>',
    pin: '<path d="M12 21s6-5.4 6-10.5a6 6 0 0 0-12 0C6 15.600 12 21 12 21z"/><circle cx="12" cy="10.500" r="2"/>',
    target: '<circle cx="12" cy="12" r="8.500"/><circle cx="12" cy="12" r="4.500"/><circle cx="12" cy="12" r="1"/>',
    key: '<circle cx="8" cy="15" r="4"/><path d="M11 12l8-8M16 7l3 3M14 9l2 2"/>',
    coin: '<circle cx="12" cy="12" r="8.5"/><path d="M14.8 9.2c-.5-.9-1.6-1.4-2.8-1.4-1.7 0-2.8.9-2.8 2.1 0 2.900 5.700 1.600 5.700 4.300 0 1.300-1.200 2.100-2.900 2.100-1.300 0-2.400-.5-2.900-1.500M12 6v1.800M12 16.300V18"/>',
    cloud: '<path d="M7 18h10a4 4 0 0 0 .6-8A5.500 5.500 0 0 0 7 9a4.500 4.500 0 0 0 0 9z"/>',
    lock: '<path d="M6 11h12v9H6zM8.500 11V8a3.500 3.500 0 0 1 7 0v3"/>',
    user: '<circle cx="12" cy="8.500" r="3.500"/><path d="M5 20c.8-3.500 3.600-5.500 7-5.500s6.200 2 7 5.500"/>',
    list: '<path d="M9 6h11M9 12h11M9 18h11M4.500 6h.01M4.500 12h.01M4.500 18h.01"/>',
    info: '<circle cx="12" cy="12" r="8.5"/><path d="M12 11v5.5M12 7.800v.01"/>',
    chevron: '<path d="M9 5l7 7-7 7"/>',
    back: '<path d="M15 5l-7 7 7 7"/>'
  };
  ui.icon = function (name, size) {
    const s = document.createElementNS('http://www.w3.org/2000/svg', 'svg');
    s.setAttribute('viewBox', '0 0 24 24');
    s.setAttribute('width', size || 16); s.setAttribute('height', size || 16);
    s.setAttribute('class', 'icon'); s.setAttribute('aria-hidden', 'true');
    s.innerHTML = ICONS[name] || '';
    return s;
  };

  // ---- toasts -----------------------------------------------------------------
  ui.toast = function (msg, kind) {
    const root = document.getElementById('toasts');
    if (!root || !msg) return;
    const t = h('div.toast', { class: kind ? 'toast-' + kind : '', role: 'status' }, msg);
    root.appendChild(t);
    setTimeout(function () { t.classList.add('out'); setTimeout(function () { t.remove(); }, 250); }, kind === 'crit' ? 6000 : 3200);
  };
  NW.on('toast', function (t) { ui.toast(t.msg, t.kind); });

  // ---- buttons ----------------------------------------------------------------
  ui.btn = function (label, onclick, opts) {
    opts = opts || {};
    return h('button.btn', { type: 'button', class: (opts.kind ? 'btn-' + opts.kind : '') + (opts.small ? ' btn-sm' : ''), onclick: onclick, title: opts.title, disabled: opts.disabled },
      opts.icon ? ui.icon(opts.icon, opts.small ? 14 : 16) : null, label ? h('span', label) : null);
  };
  ui.copy = async function (text, okMsg) {
    try { await navigator.clipboard.writeText(text); ui.toast(okMsg || 'Copied'); return true; }
    catch (e) { ui.toast('Copy was blocked. Select the text and copy it by hand.', 'crit'); return false; }
  };

  // ---- dialogs ----------------------------------------------------------------
  const stack = [];
  ui.modalOpen = function () { return stack.length > 0; };
  ui.modal = function (opts) {
    const root = document.getElementById('modal-root');
    const prevFocus = document.activeElement;
    const body = h('div.modal-body');
    const foot = h('div.modal-foot');
    const box = h('div.modal', { class: opts.wide ? 'modal-wide' : '', role: 'dialog', 'aria-modal': 'true', 'aria-label': opts.title },
      h('div.modal-head', h('h2', opts.title), h('button.iconbtn', { type: 'button', 'aria-label': 'Close', onclick: function () { api.close(); } }, ui.icon('x'))),
      body, foot);
    const veil = h('div.veil', { onmousedown: function (e) { if (e.target === veil) api.close(); } }, box);
    const api = {
      body: body, foot: foot, box: box,
      close: function () {
        const i = stack.indexOf(api);
        if (i < 0) return;
        stack.splice(i, 1);
        veil.remove();
        if (opts.onClose) opts.onClose();
        if (prevFocus && prevFocus.focus) try { prevFocus.focus(); } catch (e) {}
        NW.emit('modal-closed');
      }
    };
    root.appendChild(veil);
    stack.push(api);
    setTimeout(function () {
      const first = box.querySelector('[autofocus], input, textarea, select, button.btn-primary');
      if (first) first.focus();
    }, 30);
    return api;
  };
  document.addEventListener('keydown', function (e) {
    if (e.key === 'Escape' && stack.length) { e.stopPropagation(); stack[stack.length - 1].close(); }
  });
  ui.confirm = function (opts) {
    return new Promise(function (resolve) {
      let answered = false;
      const m = ui.modal({ title: opts.title, onClose: function () { if (!answered) resolve(false); } });
      m.body.appendChild(h('p', opts.text));
      m.foot.appendChild(ui.btn('Cancel', function () { m.close(); }));
      m.foot.appendChild(ui.btn(opts.ok || 'Confirm', function () { answered = true; resolve(true); m.close(); }, { kind: opts.danger ? 'danger' : 'primary' }));
    });
  };

  // ---- small display pieces -----------------------------------------------------
  ui.avatar = function (p, size) {
    return h('span.avatar', { class: 'seg-' + (p.isMe ? 'me' : (p.segment || 'other')), style: size ? { '--av': size + 'px' } : null, 'aria-hidden': 'true' }, U.initials(p.name));
  };
  ui.segChip = function (seg) {
    return h('span.chip.chip-seg', { class: 'seg-' + (seg || 'other') }, (C.SEGMENTS[seg] || C.SEGMENTS.other).label);
  };
  ui.stageChip = function (stage) { const s = C.stage(stage); return h('span.chip.chip-stage', { class: 'stage-' + s.id, title: s.hint }, s.label); };
  ui.tierChip = function (tier) { return h('span.chip.chip-tier', { class: 'tier-' + (tier || 'B'), title: (C.TIERS[tier] || C.TIERS.B).name }, tier || 'B'); };
  ui.seniority = function (a, opts) {
    opts = opts || {};
    return h('span.sen', { title: a.band + '. ' + a.rationale + (a.estimated ? ' Estimated: set the organization scale to firm this up.' : '') },
      h('span.sen-bar', h('span.sen-fill', { style: { width: a.score + '%' } })),
      h('span.sen-num', String(a.score) + (a.estimated ? '~' : '')),
      opts.band ? h('span.sen-band', a.band) : null);
  };
  ui.warmth = function (hh) {
    const cls = !hh.lastTouch ? 'none' : hh.warmth >= 60 ? 'strong' : hh.warmth >= 35 ? 'warm' : hh.warmth >= 12 ? 'cooling' : 'cold';
    return h('span.warmth', { class: 'warmth-' + cls, title: hh.lastTouch ? 'Warmth ' + hh.warmth + ' of 100' : 'No contact logged' }, h('i'), hh.label);
  };
  ui.empty = function (title, text, actions) {
    return h('div.empty', h('h3', title), text ? h('p', text) : null, actions ? h('div.row', actions) : null);
  };
  ui.section = function (title, extra) {
    const kids = Array.prototype.slice.call(arguments, 2);
    return h('section.sec', h('div.sec-head', h('h3', title), extra || null), kids);
  };

  // ---- form controls ------------------------------------------------------------
  let seq = 0;
  ui.field = function (label, control, hint) {
    const id = control.id || ('f-' + U.slug(label) + '-' + (++seq));
    control.id = id;
    return h('div.field', h('label', { for: id }, label), control, hint ? h('div.hint', hint) : null);
  };
  ui.input = function (value, attrs) { return h('input', Object.assign({ type: 'text', value: value == null ? '' : String(value) }, attrs || {})); };
  ui.area = function (value, attrs) { const t = h('textarea', Object.assign({ rows: 3 }, attrs || {})); t.value = value == null ? '' : String(value); return t; };
  ui.select = function (options, value, attrs) {
    const s = h('select', attrs || {});
    options.forEach(function (o) {
      const opt = h('option', { value: o[0] }, o[1]);
      if (String(o[0]) === String(value == null ? '' : value)) opt.selected = true;
      s.appendChild(opt);
    });
    return s;
  };

  /* Repeating rows (career, education, custom fields, sources).
     columns: [{key, label, grow}]. Returns {el, value()} where value() drops empty rows. */
  ui.rows = function (columns, rows, addLabel) {
    const list = h('div.rows-list');
    function addRow(r) {
      const inputs = columns.map(function (col) {
        return h('input', { type: 'text', value: (r && r[col.key]) || '', placeholder: col.label, 'aria-label': col.label, id: 'r-' + col.key + '-' + (++seq), style: { flex: String(col.grow || 1) }, dataset: { key: col.key } });
      });
      const row = h('div.rows-row', inputs, h('button.iconbtn', { type: 'button', 'aria-label': 'Remove row', onclick: function () { row.remove(); } }, ui.icon('x', 14)));
      list.appendChild(row);
      return row;
    }
    (rows && rows.length ? rows : []).forEach(addRow);
    const el = h('div.rows', list, ui.btn(addLabel || 'Add row', function () { const r = addRow(null); r.querySelector('input').focus(); }, { small: true, icon: 'plus' }));
    return {
      el: el,
      add: function (r) { return addRow(r); },
      set: function (list2) { NW.clear(list); (list2 || []).forEach(addRow); },
      value: function () {
        return Array.prototype.map.call(list.children, function (row) {
          const o = {};
          row.querySelectorAll('input').forEach(function (i) { o[i.dataset.key] = i.value.trim(); });
          return o;
        }).filter(function (o) { return Object.keys(o).some(function (k) { return o[k]; }); });
      }
    };
  };

  // ---- drag to select ---------------------------------------------------------------------------
  /* Press on a row's check box and drag up or down: every row you pass takes the same state as the first
     (select or unselect). Works with a finger on the phone and with the mouse. Only the check column
     captures the drag, so the rest of the list still scrolls normally.
     opts: { rows: selector, handle: selector inside a row, isOn(row), set(row, on), done() } */
  // One set of window listeners serves every list; each pointerdown hands control to that list's drag.
  let drag = null;
  window.addEventListener('pointermove', function (e) { if (drag) drag.move(e); }, { passive: true });
  window.addEventListener('pointerup', function () { if (drag) drag.end(); });
  window.addEventListener('pointercancel', function () { if (drag) drag.end(); });
  ui.dragSelect = function (container, opts) {
    let mode = null, last = null, scroller = 0;
    function rowsList() { return Array.prototype.slice.call(container.querySelectorAll(opts.rows)); }
    function apply(row) {
      if (!row || row === last) return;
      const list = rowsList(), a = list.indexOf(last), b = list.indexOf(row);
      if (a >= 0 && b >= 0) list.slice(Math.min(a, b), Math.max(a, b) + 1).forEach(function (r) { opts.set(r, mode); });   // fast drags skip rows
      else opts.set(row, mode);
      last = row;
    }
    function at(x, y) { const el = document.elementFromPoint(x, y); const r = el && el.closest(opts.rows); return r && container.contains(r) ? r : null; }
    // Holding near the top or bottom edge of the scrolling area keeps the list moving.
    function edgeScroll(x, y) {
      cancelAnimationFrame(scroller);
      const box = container.closest('.view, .modal-body, .d-body') || document.scrollingElement;
      const r = box === document.scrollingElement ? { top: 0, bottom: window.innerHeight } : box.getBoundingClientRect();
      const zone = 70;
      const v = y > r.bottom - zone ? (y - (r.bottom - zone)) / 4 : y < r.top + zone ? -((r.top + zone) - y) / 4 : 0;
      if (!v) return;
      (function tick() { box.scrollTop += v; apply(at(x, y)); scroller = requestAnimationFrame(tick); })();
    }
    const ctl = {
      move: function (e) { apply(at(e.clientX, e.clientY)); edgeScroll(e.clientX, e.clientY); },
      end: function () { drag = null; mode = null; last = null; cancelAnimationFrame(scroller); if (opts.done) opts.done(); }
    };
    container.addEventListener('pointerdown', function (e) {
      const handle = e.target.closest(opts.handle);
      if (!handle || !container.contains(handle) || (e.pointerType === 'mouse' && e.button !== 0)) return;
      const row = handle.closest(opts.rows);
      if (!row) return;
      e.preventDefault();
      mode = !opts.isOn(row); last = null;
      apply(row);
      try { handle.releasePointerCapture(e.pointerId); } catch (err) {}
      drag = ctl;
    });
  };

  ui.relChip = function (c) {
    const r = NW.config.rel(c);
    return h('span.chip.rel-' + r, { title: r === 'known' ? 'Would recognize you' : 'Not in touch yet' }, NW.config.RELATIONSHIPS[r].label);
  };

  // ---- plain-text renderer for Claude's answers: "## heading", "- bullet", paragraphs
  ui.prose = function (text) {
    const out = h('div.prose');
    let ul = null;
    String(text || '').split('\n').forEach(function (line) {
      const t = line.trim();
      if (!t) { ul = null; return; }
      const hd = /^#{1,4}\s+(.*)$/.exec(t);
      const li = /^[-*•]\s+(.*)$/.exec(t);
      if (hd) { ul = null; out.appendChild(h('h4', hd[1].replace(/\*\*/g, ''))); }
      else if (li) { if (!ul) { ul = h('ul'); out.appendChild(ul); } ul.appendChild(h('li', li[1].replace(/\*\*/g, ''))); }
      else { ul = null; out.appendChild(h('p', t.replace(/\*\*/g, ''))); }
    });
    return out;
  };

  ui.personLine = function (p) { return [p.title, p.company].filter(Boolean).join(' · '); };
})(window.NW);
