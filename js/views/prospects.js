/* Prospects: the Exec Moves Radar inbox. Each week's finds wait here to be added as Prospect contacts or
   dismissed, in bulk or one by one.

   On the phone: put your thumb on the check boxes and drag down to select a run of people (drag back up to
   unselect). Tap a person to read their brief and draft note. The bar at the bottom adds or dismisses
   everyone selected. High and Medium fit start selected. */
(function (NW) {
  'use strict';
  const h = NW.h, U = NW.util, ui = NW.ui;
  let root = null;
  const st = { picked: new Set(), open: '', seeded: new Set(), lastDismissed: [] };

  function fitChip(fit) { return h('span.chip.fit-' + String(fit || 'Low').toLowerCase(), fit || 'Low'); }

  function brief(u) {
    const p = u.prospect || {};
    function row(label, text) { return text ? h('div.pb-row', h('span.k', label), h('p', text)) : null; }
    return h('div.p-brief',
      row('The move', p.move), row('Background', p.background), row('Walking into', p.walkingInto),
      row('Why you', p.whyMe), row('Way in', p.wayIn),
      p.draftNote ? h('div.pb-draft', h('span.k', 'Draft note'), p.draftSubject ? h('p.subj', p.draftSubject) : null, h('p', p.draftNote),
        h('div.row', ui.btn('Copy note', function () { ui.copy((p.draftSubject ? p.draftSubject + '\n\n' : '') + p.draftNote, 'Note copied'); }, { small: true }))) : null,
      (p.sources || []).length || p.linkedin ? h('div.pb-links', p.linkedin ? h('a', { href: p.linkedin, target: '_blank', rel: 'noopener' }, 'LinkedIn') : null,
        (p.sources || []).map(function (s) { return h('a', { href: s.url, target: '_blank', rel: 'noopener' }, s.title || 'Source'); })) : null,
      h('div.row.wrap.pb-actions',
        ui.btn('Review and add', function () { NW.radar.review(u); }, { kind: 'primary', small: true }),
        ui.btn('Dismiss', function () { dismiss([u]); }, { small: true })));
  }

  async function addPicked(list) {
    const n = await NW.radar.add(list);
    list.forEach(function (u) { st.picked.delete(u.id); });
    ui.toast(U.plural(n, 'prospect') + ' added. Find them under Contacts, Prospects.');
    render();
  }
  function dismiss(list) {
    NW.radar.dismiss(list);
    list.forEach(function (u) { st.picked.delete(u.id); });
    st.lastDismissed = list.map(function (u) { return u.id; });
    render();
  }
  function undoDismiss() {
    const list = NW.store.updates().filter(function (u) { return st.lastDismissed.indexOf(u.id) >= 0; });
    NW.radar.restore(list);
    st.lastDismissed = [];
    render();
  }

  function setRow(el, on) {
    const id = el.dataset.id;
    if (on) st.picked.add(id); else st.picked.delete(id);
    el.classList.toggle('picked', on);
    const b = el.querySelector('.pick'); if (b) b.setAttribute('aria-checked', String(on));
  }

  function render() {
    if (!root) return;
    NW.clear(root);
    const R = NW.radar, g = R.config(), run = R.state, last = R.lastResult();
    const items = NW.store.pendingProspects().sort(function (a, b) {
      const w = (b.week || '').localeCompare(a.week || '');
      const rank = { High: 0, Medium: 1, Low: 2 };
      return w || (rank[(a.prospect || {}).fit] - rank[(b.prospect || {}).fit]) || (b.date || '').localeCompare(a.date || '');
    });
    // First time an item is shown, High and Medium start selected.
    items.forEach(function (u) { if (!st.seeded.has(u.id)) { st.seeded.add(u.id); if ((u.prospect || {}).fit !== 'Low') st.picked.add(u.id); } });
    Array.from(st.picked).forEach(function (id) { if (!items.some(function (u) { return u.id === id; })) st.picked.delete(id); });

    root.appendChild(h('div.page-head',
      h('div', h('p.eyebrow', 'Exec Moves Radar' + (g.lastRun ? ' · last scan ' + U.fmtDate(U.iso(new Date(g.lastRun))) : '')), h('h1', 'Prospects')),
      h('div.row.wrap',
        g.on ? ui.btn(run.running ? 'Radar running…' : 'Run radar now', async function () {
          try { const r = await R.run({ manual: true }); if (r) ui.toast(r.error || ('Radar: ' + U.plural(r.added, 'new prospect') + (r.moved ? ', ' + U.plural(r.moved, 'move') + ' in your network (in Updates)' : '') + '.'), r.error ? 'crit' : ''); }
          catch (e) { ui.toast(e.message || 'The radar could not run.', 'crit'); }
        }, { icon: 'updates', disabled: run.running }) : null,
        ui.btn('Radar settings', function () { location.hash = '#settings/radar'; }, { small: !g.on }))));

    if (run.running) root.appendChild(h('div.scan-bar', h('div', h('strong', run.progress || 'Working…'), h('span.muted', ' This takes a minute or two. Keep I-Net open; you can use other screens.')), h('div.scan-track.indeterminate', h('span'))));

    if (!g.on) {
      root.appendChild(ui.empty('Turn on the weekly radar',
        'On a schedule you choose (every Monday morning to start; change it in Settings), Claude scans the trade press for executive moves that fit your targeting rules and lines them up here with a brief and a draft note. You add the ones worth knowing and dismiss the rest. About 15 web searches a scan on your Claude key.',
        [ui.btn('Turn on and run the first scan', async function () { await R.turnOn(); render(); R.run({ manual: true }).then(function (r) { if (r) ui.toast(r.error || ('Radar: ' + U.plural(r.added, 'new prospect') + '.'), r.error ? 'crit' : ''); }); }, { kind: 'primary' })]));
      return;
    }

    if (st.lastDismissed.length) root.appendChild(h('div.undo-line', h('span', U.plural(st.lastDismissed.length, 'prospect') + ' dismissed.'), ui.btn('Undo', undoDismiss, { small: true })));

    if (!items.length) {
      root.appendChild(ui.empty('All caught up', (last && last.error ? 'Last run failed: ' + last.error + ' ' : '') +
        (g.lastRun ? 'Last scan ' + U.ago(U.iso(new Date(g.lastRun))) + '. ' : '') + (R.nextLabel(g) ? 'Next scan: ' + R.nextLabel(g) + '. ' : 'Scans run only when you press Run radar now. ') + 'Added prospects are under Contacts, Prospects.'));
    } else {
      const allOn = items.every(function (u) { return st.picked.has(u.id); });
      root.appendChild(h('p.hint.p-coach', 'Add only people you would actually reach out to in the next month. The rest are better dismissed: a long list of strangers buries the people who matter.'));
      const list = h('div.p-list', { role: 'list' },
        h('div.p-head',
          h('button.pick', { type: 'button', role: 'checkbox', 'aria-checked': String(allOn), 'aria-label': 'Select all', onclick: function () {
            items.forEach(function (u) { if (allOn) st.picked.delete(u.id); else st.picked.add(u.id); }); render();
          } }, h('i')),
          h('span', allOn ? 'All selected' : 'Select all'), h('span.spacer'), h('span.muted', items.length + ' waiting')),
        items.map(function (u) {
          const p = u.prospect || {}, on = st.picked.has(u.id), open = st.open === u.id;
          return h('div.p-item', { role: 'listitem', class: (on ? 'picked' : '') + (open ? ' open' : ''), dataset: { id: u.id } },
            h('div.p-line',
              h('span.p-pick', h('span.pick', { role: 'checkbox', 'aria-checked': String(on), 'aria-label': 'Select ' + p.name }, h('i'))),
              h('button.p-main', { type: 'button', 'aria-expanded': String(open), onclick: function () { st.open = open ? '' : u.id; render(); } },
                h('span.p-name', p.name, ' ', fitChip(p.fit)),
                h('span.p-role', [p.title, p.company].filter(Boolean).join(' · ')),
                h('span.p-move', p.move || ''))),
            open ? brief(u) : null);
        }));
      root.appendChild(list);
      ui.dragSelect(list, { rows: '.p-item', handle: '.p-pick', isOn: function (el) { return st.picked.has(el.dataset.id); }, set: setRow, done: render });
      list.addEventListener('click', function (e) {
        const pk = e.target.closest('.p-pick');
        if (pk && e.detail === 0) { const el = pk.closest('.p-item'); setRow(el, !st.picked.has(el.dataset.id)); render(); }   // keyboard
      });

      const picked = items.filter(function (u) { return st.picked.has(u.id); });
      root.appendChild(h('div.p-actions',
        h('span.p-count', picked.length ? picked.length + ' selected' : 'None selected'),
        h('span.spacer'),
        ui.btn('Dismiss', function () { dismiss(picked); }, { disabled: !picked.length }),
        ui.btn(picked.length ? 'Add ' + U.plural(picked.length, 'prospect') : 'Add prospects', function () { addPicked(picked); }, { kind: 'primary', disabled: !picked.length })));
    }

    if ((g.watch || []).length || g.notes) {
      root.appendChild(ui.section('Watch list', null,
        (g.watch || []).length ? h('ul.plain.watch', g.watch.map(function (w) { return h('li', w); })) : null,
        g.notes ? h('p.fine', g.notes) : null));
    }
  }

  NW.on('radar', function () { render(); });
  NW.views.prospects = { title: 'Prospects', mount: function (r) { root = r; render(); }, update: render, unmount: function () { root = null; st.open = ''; st.lastDismissed = []; } };
})(window.NW);
