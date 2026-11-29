/* The contact card. Cards stack: open someone from the map, then someone they know, and each card slides in on
   top of the last. Going back (swipe right on the phone, the back arrow, Escape for all, or the browser's back)
   peels them off in order and lands you where you started.

   Which card is showing is decided by the address (see js/core/nav.js); this file only draws the stack.
   NW.detail.open(id) asks navigation for a card; NW.detail.sync() is how navigation tells this file what to show.
   Sections are small functions in SECTIONS, rendered in order. Add a section by adding a function. */
(function (NW) {
  'use strict';
  const h = NW.h, U = NW.util, ui = NW.ui, C = NW.config;
  const MAX_LAYERS = 6;
  let root = null, veil = null, layers = [], waiting = null;   // layers: [{ id, el, body, headSlot, secSlot, stale }]

  function careerSpan(r) { return [r.from, r.to || (r.from ? 'now' : '')].filter(Boolean).join(' to '); }

  const SECTIONS = [
    function pending(c) {
      const list = NW.store.updatesFor(c.id).filter(function (u) { return u.status === 'pending'; });
      if (!list.length) return null;
      return ui.section('Updates to review', h('span.count', String(list.length)), list.map(function (u) { return NW.views.updates.card(u, true); }));
    },
    function snapshot(c) {
      const hh = NW.health.forContact(c);
      return h('section.sec.snapshot',
        h('div.snap', h('span.k', 'Warmth'), ui.warmth(hh)),
        h('div.snap', h('span.k', 'Last contact'), h('span.v', hh.lastTouch ? U.ago(hh.lastTouch.date) : 'None logged')),
        h('div.snap', h('span.k', 'Rhythm'), h('span.v', 'Every ' + hh.cadence + ' days')),
        h('div.snap', h('span.k', 'Give and take'), h('span.v', hh.favor === 0 ? 'Even' : hh.favor > 0 ? 'They owe you ' + hh.favor : 'You owe them ' + (-hh.favor))),
        c.nextStep && c.nextStep.text ? h('div.snap.snap-wide', h('span.k', 'Next step'), h('span.v', c.nextStep.text + (c.nextStep.date ? ' · by ' + U.fmtDate(c.nextStep.date) : '')),
          ui.btn('Done', function () { NW.store.patchContact(c.id, { nextStep: null }); }, { small: true })) : null);
    },
    function opportunities(c) {
      const list = NW.opps.forContact(c.id);
      if (!list.length) return null;
      return ui.section('Opportunities', null, h('ul.plain', NW.opps.ordered(list).map(function (o) {
        const link = (o.links || []).find(function (l) { return l.contactId === c.id; });
        return h('li', h('button.linkish', { type: 'button', onclick: function () { NW.views.opps.open(o.id); } }, o.company + (o.title ? ': ' + o.title : '')),
          h('span.conn-type', C.OPP_ROLES[link.role] || 'Linked'), h('span.chip.chip-ostage', { class: 'ostage-' + o.stage }, C.oppStage(o.stage).label));
      })));
    },
    function professional(c) {
      if (!c.background && !(c.career || []).length) return null;
      return ui.section('Professional background', null,
        c.background ? h('p', c.background) : null,
        (c.career || []).length ? h('ul.timeline-list', c.career.map(function (r) {
          return h('li', h('span.tl-main', [r.role, r.org].filter(Boolean).join(', ')), careerSpan(r) ? h('span.tl-when', careerSpan(r)) : null);
        })) : null);
    },
    function education(c) {
      if (!(c.education || []).length) return null;
      return ui.section('Education', null, h('ul.timeline-list', c.education.map(function (e) {
        return h('li', h('span.tl-main', [e.degree, e.school].filter(Boolean).join(', ')), e.year ? h('span.tl-when', e.year) : null);
      })));
    },
    function personal(c) {
      if (!c.personal) return null;
      return ui.section('Personal notes', null, h('p.pre', c.personal));
    },
    function other(c) {
      const rows = [];
      if (c.location) rows.push(['Location', c.location]);
      if (c.email) rows.push(['Email', c.email]);
      (c.custom || []).forEach(function (f) { rows.push([f.label, f.value]); });
      if ((c.tags || []).length) rows.push(['Tags', c.tags.join(', ')]);
      if (c.lastChecked) rows.push(['Last web check', U.fmtDate(c.lastChecked)]);
      if (!rows.length && !c.linkedin) return null;
      return ui.section('Other information', null, h('dl.kv', rows.map(function (r) { return [h('dt', r[0]), h('dd', r[1])]; }),
        c.linkedin ? [h('dt', 'LinkedIn'), h('dd', h('a', { href: c.linkedin, target: '_blank', rel: 'noopener' }, 'Open profile'))] : null));
    },
    function connections(c) {
      const g = NW.graph.build();
      const nbs = NW.graph.neighbors(c.id, g).filter(function (n) { return n.link.type !== 'you'; });
      // Each person is a big tap target: their card opens on top of this one, and swiping back returns here.
      return ui.section('Connections', ui.btn('Add link', function () { NW.forms.openEdge(c.id); }, { small: true, icon: 'plus' }),
        nbs.length ? h('ul.conn-cards', nbs.map(function (n) {
          const p = NW.graph.person(n.otherId);
          if (!p) return null;
          const def = C.EDGE_TYPES[n.link.type] || { label: n.link.type };
          return h('li', { class: n.link.derived ? 'derived' : '' },
            h('button.conn-open', { type: 'button', disabled: !!p.isMe, onclick: function () { if (!p.isMe) NW.nav.person(p.id); } },
              ui.avatar(p, 34),
              h('span.cc-text', h('strong', p.isMe ? 'You' : p.name), h('span.cc-role', p.isMe ? '' : ui.personLine(p)),
                h('span.cc-tie', def.label + (n.link.derived ? ' (inferred)' : '') + (n.link.context ? ' · ' + n.link.context : ''))),
              p.isMe ? null : h('span.cc-go', ui.icon('chevron', 16))),
            !n.link.derived ? h('button.iconbtn', { type: 'button', 'aria-label': 'Edit link', onclick: function () { NW.forms.openEdge(null, NW.store.edges().find(function (e) { return e.id === n.link.id; })); } }, ui.icon('pen', 14)) : null);
        })) : h('p.muted', 'No links yet. Add who they know, or fill in career and school details and overlaps appear by themselves.'));
    },
    function sources(c) {
      if (!(c.sources || []).length) return null;
      return ui.section('Sources', null, h('ul.src-list', c.sources.map(function (s) {
        return h('li', /^https?:\/\//.test(s.url || '') ? h('a', { href: s.url, target: '_blank', rel: 'noopener' }, s.title || s.url) : (s.title || s.url));
      })));
    },
    function timeline(c) {
      const acts = NW.store.activitiesFor(c.id);
      return ui.section('Timeline', h('span.count', String(acts.length)),
        acts.length ? h('ol.acts', acts.map(function (a) {
          const def = C.ACTIVITY[a.type] || { label: a.type };
          const src = a.meta && /^https?:\/\//.test(a.meta.sourceUrl || '') ? h('a', { href: a.meta.sourceUrl, target: '_blank', rel: 'noopener' }, a.meta.sourceTitle || 'Source') : null;
          return h('li.act', { class: 'act-' + a.type },
            h('div.act-head', h('span.act-type', def.label), h('span.act-date', U.fmtDate(a.date)),
              h('button.iconbtn', { type: 'button', 'aria-label': 'Delete entry', onclick: async function () {
                if (await ui.confirm({ title: 'Delete this entry?', text: 'It will be removed from the timeline.', ok: 'Delete', danger: true })) NW.store.deleteActivity(a.id);
              } }, ui.icon('x', 13))),
            h('div.act-text', a.text), src);
        })) : h('p.muted', 'Nothing logged yet. Notes, emails, meetings and news all land here.'));
    }
  ];

  // Email, LinkedIn and the map, one tap away.
  function quick(c) {
    const items = [];
    if (c.email) items.push(h('a.qa', { href: 'mailto:' + c.email, title: c.email }, ui.icon('mail', 15), h('span', 'Email')));
    if (c.linkedin) items.push(h('a.qa', { href: c.linkedin, target: '_blank', rel: 'noopener' }, ui.icon('link', 15), h('span', 'LinkedIn')));
    items.push(h('button.qa', { type: 'button', onclick: function () { NW.nav.go('map', { person: c.id }); } }, ui.icon('map', 15), h('span', 'On the map')));
    return h('div.qa-row', items);
  }

  function header(c) {
    const sen = NW.seniority.assess(c);
    const stageSel = ui.select(C.STAGES.map(function (s) { return [s.id, s.label]; }), c.stage, { 'aria-label': 'Stage', class: 'sel-chip', id: 'd-stage' });
    stageSel.addEventListener('change', function () { NW.store.patchContact(c.id, { stage: stageSel.value }); });
    const tierSel = ui.select(Object.keys(C.TIERS).map(function (k) { return [k, 'Tier ' + k]; }), c.tier, { 'aria-label': 'Tier', class: 'sel-chip', id: 'd-tier' });
    tierSel.addEventListener('change', function () { NW.store.patchContact(c.id, { tier: tierSel.value }); });
    const rel = C.stage(c.stage).rel;
    const firm = NW.firms.get(C.orgKey(c.company));
    const caution = firm && firm.rec && firm.rec.caution;
    return h('div.d-head',
      h('div.d-top',
        ui.avatar(c, 52),
        h('div.d-id', h('h2', c.name), h('div.d-role', c.title || (c.company ? '' : 'No role on file'), c.title && c.company ? ' · ' : '',
            c.company ? h('button.linkish.firm-link', { type: 'button', title: 'Open the firm page', onclick: function () { NW.views.firms.open(C.orgKey(c.company)); } }, c.company) : null),
          h('div.row.wrap', ui.segChip(c.segment), ui.relChip(c), stageSel, tierSel),
          quick(c))),
      caution ? h('div.caution', h('span.k', 'Handle with care'), h('span', caution)) : null,
      h('div.d-sen',
        h('div.d-sen-score', h('span.big', String(sen.score)), h('span.of', '/100')),
        h('div.d-sen-text', h('strong', sen.band + (sen.estimated ? ' (estimate)' : '')), h('span.muted', sen.rationale),
          h('span.d-sen-parts', 'Role ' + sen.roleRank.toFixed(1) + ' of 10 · Organization ' + sen.orgScale + ' of 5' + (sen.overridden ? ' · overridden' : ''))),
        h('div.sen-rail', { 'aria-hidden': 'true' }, h('span', { style: { left: sen.score + '%' } }))),
      h('div.d-actions',
        ui.btn(rel === 0 ? 'Draft intro' : 'Draft check-in', function () { NW.drafts.best(c.id); }, { kind: 'primary', icon: 'mail' }),
        rel === 0 ? ui.btn('Check-in', function () { NW.drafts.checkin(c.id); }) : ui.btn('Intro', function () { NW.drafts.intro(c.id); }),
        ui.btn('Brief me', function () { NW.drafts.brief(c.id); }, { icon: 'brief' }),
        ui.btn('Log', function () { NW.logging.openLog(c.id); }, { icon: 'clock' }),
        ui.btn('Check for updates', function (e) {
          const b = e.currentTarget; b.disabled = true;
          NW.scan.contact(c.id).catch(function () {}).then(function () { b.disabled = false; });
        }, { icon: 'updates', title: 'Claude searches the web for news about ' + c.name }),
        ui.btn('Find a path', function () { NW.views.paths.setTarget(c.id); NW.nav.go('paths'); }, { icon: 'paths' }),
        ui.btn('Add intel', function () { NW.logging.openIntel(c.id); }),
        ui.btn('Edit', function () { NW.forms.openContact(c.id); }, { icon: 'pen' })));
  }

  // ---- one card --------------------------------------------------------------------------------
  function backLabel() {
    const cur = NW.nav.current();
    if (cur.ppc) { const p = NW.store.contact(cur.ppc); if (p) return p.name.split(' ')[0]; }
    return NW.nav.labels[cur.route] || 'Back';
  }
  function build(id) {
    const L = { id: id, stale: false };
    const note = ui.area('', { rows: 2, placeholder: 'Add a note: something they said, a detail to remember, an idea for next time' });
    const add = function () {
      const t = note.value.trim();
      if (!t) return;
      NW.store.addActivity({ contactId: L.id, type: 'note', text: t });
      note.value = '';
    };
    note.addEventListener('keydown', function (e) { if (e.key === 'Enter' && (e.metaKey || e.ctrlKey)) add(); });
    // The note box sits between the two slots and is never rebuilt, so typing is never interrupted.
    const composer = h('div.composer', note, h('div.row', h('span.hint', 'Ctrl or Cmd + Enter to save'), ui.btn('Add note', add, { small: true, kind: 'primary' })));
    L.headSlot = h('div'); L.secSlot = h('div');
    L.title = h('span.d-bar-title');
    L.backBtn = h('button.d-back', { type: 'button', onclick: function () { NW.nav.back(); } }, ui.icon('back', 18), h('span'));
    L.bar = h('div.d-bar', L.backBtn, L.title, h('span.spacer'),
      h('button.iconbtn', { type: 'button', 'aria-label': 'Close all cards', title: 'Close (Esc)', onclick: function () { NW.nav.closeCards(); } }, ui.icon('x', 18)));
    L.body = h('div.d-body', L.headSlot, composer, L.secSlot);
    L.body.addEventListener('scroll', function () { L.bar.classList.toggle('scrolled', L.body.scrollTop > 70); }, { passive: true });
    L.el = h('aside.d-panel.d-layer', { role: 'dialog', 'aria-label': 'Contact card' }, L.bar, L.body);
    NW.gestures.swipeBack(L.el, {
      canStart: function (e) { return layers[layers.length - 1] === L && !e.target.closest('input, textarea, select, .no-swipe'); },
      under: function () { const i = layers.indexOf(L); return i > 0 ? layers[i - 1].el : (root.classList.contains('side') ? null : document.querySelector('.stage')); },
      veil: function () { return layers.indexOf(L) === 0 ? veil : null; },
      commit: function () { L.gone = true; NW.nav.back(); }
    });
    return L;
  }
  function paint(L) {
    const c = NW.store.contact(L.id);
    if (!c) return false;
    L.stale = false;
    L.title.textContent = c.name;
    L.backBtn.querySelector('span').textContent = backLabel();
    NW.clear(L.headSlot).appendChild(header(c));
    NW.clear(L.secSlot);
    SECTIONS.forEach(function (fn) { const el = fn(c); if (el) L.secSlot.appendChild(el); });
    return true;
  }

  // ---- the stack ---------------------------------------------------------------------------------
  function ensureRoot() {
    if (root) return;
    root = document.getElementById('drawer');
    NW.clear(root);
    veil = h('div.d-veil', { onclick: function () { NW.nav.closeCards(); } });
    root.appendChild(veil);
  }
  function animate(el, cls) {
    el.classList.add(cls);
    setTimeout(function () { el.classList.remove(cls); }, NW.gestures.DUR + 60);
  }
  function removeLater(L, slide) {
    if (slide && !L.gone) {
      L.el.classList.add('leave');
      setTimeout(function () { L.el.remove(); }, NW.gestures.DUR + 40);
    } else L.el.remove();
  }
  function settle() {
    layers.forEach(function (L, i) { L.el.classList.toggle('under', i < layers.length - 1); L.el.style.transform = ''; L.el.style.transition = ''; });
    const open = layers.length > 0;
    root.classList.toggle('open', open);
    document.documentElement.classList.toggle('card-open', open);
    const stage = document.querySelector('.stage');
    if (stage) { stage.classList.toggle('pushed', open && !root.classList.contains('side')); stage.style.transform = ''; stage.style.transition = ''; }
    NW.emit('card', open ? layers[layers.length - 1].id : null);
  }
  function wideMapMode() { return NW.nav.current().route === 'map' && window.matchMedia('(min-width: 1000px)').matches; }

  /* Called by main.js on every navigation. dir: 'fwd' (a new card on top), 'back' (peel off), 'same' or 'none'
     (replace or first load), pathChanged (a different screen underneath: start a fresh stack). */
  function sync(id, dir, pathChanged) {
    ensureRoot();
    root.classList.toggle('side', wideMapMode());
    if (!id) {
      const slide = !pathChanged && dir === 'back';
      layers.forEach(function (L, i) { removeLater(L, slide && i === layers.length - 1); });
      layers = [];
      waiting = null;
      settle();
      return;
    }
    if (!NW.store.ready() || !NW.store.contact(id)) {
      if (!NW.store.ready()) { waiting = { id: id }; return; }
      // The person was deleted or never existed: show the screen without a card.
      NW.nav.go(NW.nav.current().path, { replace: true });
      return;
    }
    waiting = null;
    const top = layers[layers.length - 1];
    if (top && top.id === id && !pathChanged) { if (top.stale) paint(top); settle(); return; }

    if (dir === 'back' && !pathChanged) {
      const at = layers.map(function (L) { return L.id; }).lastIndexOf(id);
      if (at >= 0) {
        layers.splice(at + 1).forEach(function (L, i, arr) { removeLater(L, i === arr.length - 1); });
        const L = layers[at];
        if (L.stale) paint(L);
        settle();
        return;
      }
    }
    // A new card. Fresh stack when the screen underneath changed or on first load.
    const L = build(id);
    if (pathChanged || dir === 'none' || dir === 'same') {
      layers.forEach(function (x) { x.el.remove(); });
      layers = [];
    }
    if (dir === 'same' && top && !pathChanged) { /* replaced in place: no slide */ }
    layers.push(L);
    root.appendChild(L.el);
    paint(L);
    L.body.scrollTop = 0;
    animate(L.el, dir === 'back' ? 'from-left' : (dir === 'fwd' || layers.length > 1) ? 'enter' : 'fade');
    while (layers.length > MAX_LAYERS) layers.shift().el.remove();
    settle();
  }

  // Data changed: redraw the card on top now, the ones underneath when they are uncovered.
  function update() {
    if (waiting && NW.store.ready()) { const w = waiting; waiting = null; sync(w.id, 'none', true); return; }
    // A deleted person's card just disappears; whoever deleted them has already asked navigation to move on.
    const gone = layers.filter(function (L) { return !NW.store.contact(L.id); });
    if (gone.length) { gone.forEach(function (L) { L.el.remove(); }); layers = layers.filter(function (L) { return gone.indexOf(L) < 0; }); settle(); }
    layers.forEach(function (L, i) { if (i === layers.length - 1) paint(L); else L.stale = true; });
  }

  document.addEventListener('keydown', function (e) {
    if (e.key === 'Escape' && layers.length && !ui.modalOpen() && !(document.activeElement && /INPUT|TEXTAREA|SELECT/.test(document.activeElement.tagName))) NW.nav.closeCards();
  });
  window.addEventListener('resize', U.debounce(function () { if (root) { root.classList.toggle('side', wideMapMode()); settle(); } }, 200));

  NW.detail = {
    open: function (id) { if (NW.store.contact(id)) NW.nav.person(id); },
    close: function () { NW.nav.closeCards(); },
    isOpen: function () { return layers.length > 0; },
    current: function () { return layers.length ? layers[layers.length - 1].id : null; },
    depth: function () { return layers.length; },
    sync: sync, update: update
  };
})(window.NW);
