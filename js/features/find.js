/* Find: jump to any person, firm or opportunity from anywhere. Cmd or Ctrl + K (or / ) on a computer, the round
   search button on the phone. With nothing typed it shows the people you opened most recently.
   Arrow keys move, Enter opens. People open as a card over the current screen, so Back returns you here. */
(function (NW) {
  'use strict';
  const h = NW.h, U = NW.util, ui = NW.ui, C = NW.config;
  let openNow = null;

  function score(text, q) {
    const t = U.norm(text);
    if (!q) return 0;
    if (t.indexOf(q) === 0) return 3;
    if (t.split(' ').some(function (w) { return w.indexOf(q) === 0; })) return 2;
    return t.indexOf(q) >= 0 ? 1 : 0;
  }
  function results(raw) {
    const q = U.norm(raw).trim();
    const out = [];
    if (!q) {
      NW.nav.recents().map(NW.store.contact).filter(Boolean).slice(0, 8).forEach(function (c) { out.push({ kind: 'Recent', c: c }); });
      return out;
    }
    const words = q.split(' ').filter(Boolean);
    function all(text) { const t = U.norm(text); return words.every(function (w) { return t.indexOf(w) >= 0; }); }
    NW.store.contacts().filter(function (c) { return all([c.name, c.title, c.company, (c.tags || []).join(' ')].join(' ')); })
      .map(function (c) { return { kind: 'Person', c: c, s: score(c.name, q) * 10 + NW.seniority.assess(c).score / 100 }; })
      .sort(function (a, b) { return b.s - a.s; }).slice(0, 8).forEach(function (r) { out.push(r); });
    NW.firms.list().filter(function (f) { return all(f.name); }).slice(0, 4).forEach(function (f) { out.push({ kind: 'Firm', f: f }); });
    NW.store.opps().filter(function (o) { return all([o.company, o.title].join(' ')); }).slice(0, 4).forEach(function (o) { out.push({ kind: 'Opportunity', o: o }); });
    return out;
  }
  function go(r) {
    if (openNow) openNow.close();
    if (r.c) NW.nav.person(r.c.id);
    else if (r.f) NW.views.firms.open(r.f.key);
    else if (r.o) NW.views.opps.open(r.o.id);
  }

  function open() {
    if (openNow) return;
    const m = openNow = ui.modal({ title: 'Find', onClose: function () { openNow = null; } });
    m.box.classList.add('find-box');
    const input = ui.input('', { type: 'search', placeholder: 'A person, firm or opportunity', 'aria-label': 'Find', autocomplete: 'off', spellcheck: 'false', autofocus: true });
    const list = h('ul.find-list', { role: 'listbox' });
    let rows = [], at = 0;
    function paint() {
      rows = results(input.value);
      at = Math.min(at, Math.max(0, rows.length - 1));
      NW.clear(list);
      if (!rows.length) { list.appendChild(h('li.find-empty', input.value.trim() ? 'Nothing matches.' : 'People you open show up here.')); return; }
      let lastKind = '';
      rows.forEach(function (r, i) {
        if (r.kind !== lastKind) { lastKind = r.kind; list.appendChild(h('li.find-group', r.kind === 'Recent' ? 'Recently opened' : r.kind === 'Person' ? 'People' : r.kind === 'Firm' ? 'Firms' : 'Opportunities')); }
        const main = r.c ? r.c.name : r.f ? r.f.name : r.o.company;
        const sub = r.c ? ui.personLine(r.c) : r.f ? U.plural(r.f.people.length, 'person', 'people') + ' you know' : (r.o.title || '') + ' · ' + C.oppStage(r.o.stage).label;
        list.appendChild(h('li.find-row', { role: 'option', class: i === at ? 'on' : '', 'aria-selected': String(i === at), onclick: function () { go(r); }, onmousemove: function () { if (at !== i) { at = i; mark(); } } },
          r.c ? ui.avatar(r.c, 30) : h('span.find-ico', ui.icon(r.f ? 'firms' : 'opps', 16)),
          h('span.find-text', h('strong', main), h('small', sub))));
      });
    }
    function mark() {
      Array.prototype.forEach.call(list.querySelectorAll('.find-row'), function (el, i) { el.classList.toggle('on', i === at); el.setAttribute('aria-selected', String(i === at)); if (i === at) el.scrollIntoView({ block: 'nearest' }); });
    }
    input.addEventListener('input', function () { at = 0; paint(); });
    input.addEventListener('keydown', function (e) {
      if (e.key === 'ArrowDown') { e.preventDefault(); at = Math.min(rows.length - 1, at + 1); mark(); }
      else if (e.key === 'ArrowUp') { e.preventDefault(); at = Math.max(0, at - 1); mark(); }
      else if (e.key === 'Enter' && rows[at]) { e.preventDefault(); go(rows[at]); }
    });
    m.body.appendChild(h('div.find', input, list));
    paint();
    setTimeout(function () { input.focus(); }, 40);
  }

  NW.find = { open: open, results: results };
})(window.NW);
