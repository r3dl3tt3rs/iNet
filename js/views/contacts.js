/* Contacts: the searchable, sortable list that replaces the spreadsheet. */
(function (NW) {
  'use strict';
  const h = NW.h, U = NW.util, ui = NW.ui, C = NW.config;
  const st = { q: '', seg: '', stage: '', tier: '', rel: 'known', sort: 'seniority', dir: -1, selecting: false, picked: new Set() };
  let body = null, countEl = null, tabsEl = null, barEl = null;

  const COLS = [
    { key: 'name', label: 'Person', get: function (r) { return r.c.name.toLowerCase(); }, dir: 1 },
    { key: 'segment', label: 'Segment', get: function (r) { return r.c.segment || ''; }, dir: 1 },
    { key: 'seniority', label: 'Seniority', get: function (r) { return r.sen.score; }, dir: -1 },
    { key: 'stage', label: 'Stage', get: function (r) { return C.STAGES.findIndex(function (s) { return s.id === r.c.stage; }); }, dir: 1 },
    { key: 'warmth', label: 'Warmth', get: function (r) { return r.h.warmth; }, dir: -1 },
    { key: 'last', label: 'Last contact', get: function (r) { return r.h.lastTouch ? r.h.lastTouch.date : ''; }, dir: -1 },
    { key: 'tier', label: 'Tier', get: function (r) { return r.c.tier || 'B'; }, dir: 1 }
  ];

  function rows() {
    const q = st.q.trim().toLowerCase();
    let list = NW.store.contacts().map(function (c) { return { c: c, sen: NW.seniority.assess(c), h: NW.health.forContact(c) }; });
    list = list.filter(function (r) {
      const c = r.c;
      if (st.rel && C.rel(c) !== st.rel) return false;
      if (st.seg && c.segment !== st.seg) return false;
      if (st.stage && c.stage !== st.stage) return false;
      if (st.tier && (c.tier || 'B') !== st.tier) return false;
      if (!q) return true;
      const hay = [c.name, c.title, c.company, c.location, c.background, c.personal, (c.tags || []).join(' '),
        (c.career || []).map(function (x) { return x.org + ' ' + x.role; }).join(' '),
        (c.education || []).map(function (x) { return x.school; }).join(' '),
        (c.custom || []).map(function (x) { return x.label + ' ' + x.value; }).join(' ')].join(' ').toLowerCase();
      return q.split(/\s+/).every(function (w) { return hay.indexOf(w) >= 0; });
    });
    const col = COLS.find(function (x) { return x.key === st.sort; }) || COLS[2];
    list.sort(function (a, b) {
      const x = col.get(a), y = col.get(b);
      return (x < y ? -1 : x > y ? 1 : 0) * st.dir || a.c.name.localeCompare(b.c.name);
    });
    return list;
  }

  function renderTabs() {
    if (!tabsEl) return;
    NW.clear(tabsEl);
    const people = NW.store.contacts();
    const n = { known: 0, prospect: 0 };
    people.forEach(function (c) { n[C.rel(c)]++; });
    [['known', 'Known', n.known], ['prospect', 'Prospects', n.prospect], ['', 'Everyone', people.length]].forEach(function (t) {
      tabsEl.appendChild(h('button.seg-tab', { type: 'button', class: st.rel === t[0] ? 'on' : '', 'aria-pressed': String(st.rel === t[0]),
        onclick: function () { st.rel = t[0]; st.picked.clear(); render(); } }, t[1], h('span.n', String(t[2]))));
    });
  }
  function renderBar() {
    if (!barEl) return;
    NW.clear(barEl);
    barEl.hidden = !st.selecting;
    if (!st.selecting) return;
    const ids = Array.from(st.picked);
    function setRel(rel) {
      ids.forEach(function (id) { const c = NW.store.contact(id); if (c && C.rel(c) !== rel) NW.store.patchContact(id, { relationship: rel }); });
      ui.toast(U.plural(ids.length, 'contact') + ' marked ' + (rel === 'known' ? 'known' : 'as prospects'));
      st.picked.clear(); render();
    }
    barEl.appendChild(h('div.sel-bar-in',
      h('strong', ids.length ? ids.length + ' selected' : 'Drag down the boxes to select'),
      h('span.spacer'),
      ui.btn('Mark known', function () { setRel('known'); }, { small: true, disabled: !ids.length }),
      ui.btn('Mark prospect', function () { setRel('prospect'); }, { small: true, disabled: !ids.length }),
      ui.btn('Done', function () { st.selecting = false; st.picked.clear(); render(); }, { small: true, kind: 'primary' })));
  }

  function render() {
    if (!body) return;
    renderTabs();
    renderBar();
    NW.clear(body);
    const all = NW.store.contacts().length;
    if (!all) {
      countEl.textContent = '';
      body.appendChild(ui.empty('No contacts yet', 'Paste your spreadsheet in, or add people one at a time.',
        [ui.btn('Import spreadsheet', function () { NW.forms.openImport(); }), ui.btn('Add contact', function () { NW.forms.openContact(); }, { kind: 'primary', icon: 'plus' })]));
      return;
    }
    const list = rows();
    countEl.textContent = list.length === all ? U.plural(all, 'contact') : list.length + ' of ' + all;
    if (!list.length) {
      body.appendChild(st.rel === 'prospect' && !st.q && !st.seg && !st.stage && !st.tier
        ? ui.empty('No prospects yet', 'Prospects are people you want to know but who would not recognize you yet. The weekly radar brings them in, or mark contacts as prospects with Select.')
        : ui.empty('No one matches', 'Loosen the search, clear a filter, or look under Everyone.'));
      return;
    }
    const head = h('tr', (st.selecting ? [h('th.col-pick', h('button.pick.pick-all', { type: 'button', 'aria-label': 'Select all', onclick: function () {
      const allOn = list.every(function (r) { return st.picked.has(r.c.id); });
      list.forEach(function (r) { if (allOn) st.picked.delete(r.c.id); else st.picked.add(r.c.id); });
      render();
    } }, h('i')))] : []).concat(COLS.map(function (col) {
      const on = st.sort === col.key;
      return h('th', { class: 'col-' + col.key, 'aria-sort': on ? (st.dir > 0 ? 'ascending' : 'descending') : null },
        h('button.th-btn', { type: 'button', onclick: function () { if (on) st.dir = -st.dir; else { st.sort = col.key; st.dir = col.dir; } render(); } },
          col.label, on ? h('span.sort', st.dir > 0 ? '▲' : '▼') : null));
    })));
    const trs = list.map(function (r) {
      const c = r.c;
      const pending = NW.store.updatesFor(c.id).some(function (u) { return u.status === 'pending'; });
      const on = st.picked.has(c.id);
      return h('tr', { class: on ? 'picked' : '', dataset: { id: c.id }, onclick: function (e) { if (st.selecting) { if (!e.target.closest('.col-pick')) toggle(this); return; } NW.detail.open(c.id); } },
        st.selecting ? h('td.col-pick', h('span.pick', { role: 'checkbox', 'aria-checked': String(on), 'aria-label': 'Select ' + c.name }, h('i'))) : null,
        h('td.col-name', h('div.person', ui.avatar(c, 34), h('div',
          h('button.linkish.p-name', { type: 'button', onclick: function (e) { e.stopPropagation(); if (st.selecting) { toggle(e.target.closest('tr')); return; } NW.detail.open(c.id); } }, c.name, pending ? h('span.dot-new', { title: 'Update waiting' }) : null),
          h('div.p-role', ui.personLine(c), st.rel === '' ? [' ', ui.relChip(c)] : null)))),
        h('td.col-segment', ui.segChip(c.segment)),
        h('td.col-seniority', ui.seniority(r.sen)),
        h('td.col-stage', ui.stageChip(c.stage)),
        h('td.col-warmth', ui.warmth(r.h)),
        h('td.col-last', r.h.lastTouch ? U.ago(r.h.lastTouch.date) : h('span.muted', 'None')),
        h('td.col-tier', ui.tierChip(c.tier)));
    });
    const table = h('table.grid', { class: st.selecting ? 'selecting' : '' }, h('thead', head), h('tbody', trs));
    body.appendChild(h('div.table-wrap', table));
    if (st.selecting) ui.dragSelect(table, { rows: 'tbody tr', handle: '.col-pick',
      isOn: function (tr) { return st.picked.has(tr.dataset.id); }, set: setRow, done: renderBar });
  }
  function setRow(tr, on) {
    if (on) st.picked.add(tr.dataset.id); else st.picked.delete(tr.dataset.id);
    tr.classList.toggle('picked', on);
    const p = tr.querySelector('.pick'); if (p) p.setAttribute('aria-checked', String(on));
  }
  function toggle(tr) { if (tr) { setRow(tr, !st.picked.has(tr.dataset.id)); renderBar(); } }

  function mount(root) {
    const search = ui.input(st.q, { type: 'search', placeholder: 'Search names, companies, schools, notes', id: 'c-search', 'aria-label': 'Search contacts' });
    search.addEventListener('input', U.debounce(function () { st.q = search.value; render(); }, 120));
    function filter(key, opts, label) {
      const s = ui.select([['', label]].concat(opts), st[key], { 'aria-label': label, id: 'c-filter-' + key });
      s.addEventListener('change', function () { st[key] = s.value; render(); });
      return s;
    }
    countEl = h('span.count-note');
    tabsEl = h('div.seg-tabs', { role: 'group', 'aria-label': 'Relationship' });
    barEl = h('div.sel-bar', { hidden: true });
    body = h('div');
    root.appendChild(h('div.page-head',
      h('div', h('p.eyebrow', 'Your insurance network'), h('h1', 'Contacts')),
      h('div.row', ui.btn('Export', function () { NW.forms.exportCsv(); }), ui.btn('Import', function () { NW.forms.openImport(); }),
        ui.btn('Add contact', function () { NW.forms.openContact(); }, { kind: 'primary', icon: 'plus' }))));
    root.appendChild(tabsEl);
    root.appendChild(h('div.toolbar',
      h('div.search', ui.icon('search'), search),
      filter('seg', Object.keys(C.SEGMENTS).map(function (k) { return [k, C.SEGMENTS[k].label]; }), 'All segments'),
      filter('stage', C.STAGES.map(function (s) { return [s.id, s.label]; }), 'All stages'),
      filter('tier', Object.keys(C.TIERS).map(function (k) { return [k, 'Tier ' + k]; }), 'All tiers'),
      ui.btn('Select', function () { st.selecting = !st.selecting; st.picked.clear(); render(); }, { small: true }),
      countEl));
    root.appendChild(body);
    root.appendChild(barEl);
    render();
  }

  NW.views.contacts = { title: 'Contacts', mount: mount, update: render, unmount: function () { body = null; tabsEl = null; barEl = null; st.selecting = false; st.picked.clear(); },
    show: function (rel) { st.rel = rel; } };
})(window.NW);
