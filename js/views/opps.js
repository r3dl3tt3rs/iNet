/* Opportunities: the roles you are pursuing, each with its stage, people, deal terms and score.
   Three layouts in one screen: the pipeline, a side-by-side comparison, and a single opportunity's page. */
(function (NW) {
  'use strict';
  const h = NW.h, U = NW.util, ui = NW.ui, C = NW.config;
  const st = { mode: 'pipeline' };
  // The opportunity on screen comes from the address (#opps/<id>), so Back and swipe work like everywhere else.
  function openId() { const c = NW.nav.current(); return c.route === 'opps' ? (c.sub[0] || null) : null; }
  function show(id) { NW.nav.go('opps/' + encodeURIComponent(id)); }
  let root = null;

  function firmName(o) { const f = NW.firms.get(C.orgKey(o.company)); return f ? f.name : o.company; }
  function openFirm(o) { NW.views.firms.open(C.orgKey(o.company)); }
  function pathChip(o) { return h('span.chip.chip-path', { class: 'path-' + (o.path || 'other') }, (C.OPP_PATHS[o.path] || C.OPP_PATHS.other).label); }
  function stageChip(o) {
    const s = C.oppStage(o.stage);
    return h('span.chip.chip-ostage', { class: 'ostage-' + s.id }, s.closed && o.closedAs ? 'Closed: ' + (C.OPP_CLOSED[o.closedAs] || o.closedAs) : s.label);
  }
  function scoreBadge(sc) {
    if (sc.score == null) return h('span.oscore.oscore-none', { title: 'Rate this opportunity on its page' }, 'Not rated');
    return h('span.oscore', { title: sc.rated + ' of ' + sc.total + ' criteria rated' }, h('strong', String(sc.score)), sc.rated < sc.total ? h('small', sc.rated + '/' + sc.total) : null);
  }
  function titleLine(o) {
    return [h('span.o-title', o.title || 'Role to be defined'),
      o.postedTitle && o.postedTitle !== o.title ? h('span.o-posted', 'posted as ' + o.postedTitle) : null];
  }
  function recruiterLine(o) {
    const r = o.recruiter || {};
    if (!r.name && !r.firm) return null;
    return [r.name, r.firm].filter(Boolean).join(', ');
  }

  // ---- pipeline ------------------------------------------------------------------
  function card(o) {
    const sc = NW.opps.score(o);
    const people = (o.links || []).map(function (l) { return NW.store.contact(l.contactId); }).filter(Boolean);
    const due = o.nextStep && o.nextStep.date ? U.daysSince(o.nextStep.date) : null;
    return h('article.o-card', { onclick: function () { show(o.id); } },
      h('div.o-main',
        h('div.o-firm', h('button.linkish', { type: 'button', onclick: function (e) { e.stopPropagation(); show(o.id); } }, firmName(o)), stageChip(o), pathChip(o)),
        h('div.o-titles', titleLine(o)),
        o.nextStep && o.nextStep.text ? h('div.o-next', { class: due != null && due > 0 ? 'late' : '' }, h('span.k', due != null && due > 0 ? 'Overdue' : 'Next'), o.nextStep.text + (o.nextStep.date ? ' · ' + U.fmtDate(o.nextStep.date) : '')) : h('div.o-next.muted', 'No next step set'),
        h('div.o-meta', NW.opps.compLine(o) ? h('span', NW.opps.compLine(o)) : null, recruiterLine(o) ? h('span', 'Recruiter: ' + recruiterLine(o)) : null)),
      h('div.o-side', scoreBadge(sc), people.length ? h('div.o-people', people.slice(0, 4).map(function (p) { return ui.avatar(p, 26); })) : null));
  }

  function renderPipeline() {
    const all = NW.store.opps();
    if (!all.length) {
      root.appendChild(ui.empty('No opportunities yet', 'Track each role you are pursuing as its own record: the stage, who is involved, the terms on the table and what is still open.',
        [ui.btn('Add opportunity', function () { openForm(); }, { kind: 'primary', icon: 'plus' })]));
      return;
    }
    const open = NW.opps.active(), closed = all.filter(function (o) { return !NW.opps.isOpen(o); });
    const late = open.filter(function (o) { return o.nextStep && o.nextStep.date && U.daysSince(o.nextStep.date) > 0; }).length;
    root.appendChild(h('p.lede', U.plural(open.length, 'live opportunity', 'live opportunities') + '. ' + (late ? U.plural(late, 'next step') + ' overdue.' : '')));
    C.OPP_STAGES.slice().reverse().forEach(function (s) {
      if (s.closed) return;
      const rows = open.filter(function (o) { return o.stage === s.id; });
      if (!rows.length) return;
      root.appendChild(h('section.o-group', h('div.sec-head', h('h3', s.label), h('span.count', String(rows.length))), rows.map(card)));
    });
    if (closed.length) root.appendChild(h('details.o-closed', h('summary', U.plural(closed.length, 'closed opportunity', 'closed opportunities')), closed.map(card)));
  }

  // ---- compare ---------------------------------------------------------------------
  function renderCompare() {
    const cols = NW.opps.active().slice().sort(function (a, b) { return (NW.opps.score(b).score || -1) - (NW.opps.score(a).score || -1); });
    if (!cols.length) { root.appendChild(ui.empty('Nothing to compare', 'Add two or more live opportunities to see them side by side.')); return; }
    const crit = NW.store.settings().oppCriteria;
    function row(label, fn, cls) { return h('tr', { class: cls || '' }, h('th', { scope: 'row' }, label), cols.map(function (o) { const v = fn(o); return h('td', v == null || v === '' ? h('span.muted', '·') : v); })); }
    function dots(n) { return h('span.dots', { 'aria-label': n ? n + ' of 5' : 'not rated' }, [1, 2, 3, 4, 5].map(function (i) { return h('i', { class: i <= n ? 'on' : '' }); })); }
    const head = h('tr', h('th', ''), cols.map(function (o) {
      return h('th', { scope: 'col' }, h('button.linkish', { type: 'button', onclick: function () { show(o.id); } }, firmName(o)), h('div.cmp-title', o.title || ''));
    }));
    const body = [
      row('Score', function (o) { return scoreBadge(NW.opps.score(o)); }, 'cmp-strong'),
      row('Stage', stageChip), row('Path', pathChip),
      row('Posted as', function (o) { return o.postedTitle && o.postedTitle !== o.title ? o.postedTitle : ''; }),
      row('Reports to', function (o) { return o.reportsTo; }), row('Scope', function (o) { return o.scope; }), row('Location', function (o) { return o.location; })
    ].concat(C.COMP_FIELDS.map(function (f) { return row(f[1], function (o) { return (o.comp || {})[f[0]]; }, f[0] === 'base' ? 'cmp-break' : ''); }))
     .concat(crit.map(function (c, i) { return row(c.label, function (o) { return dots(Number((o.ratings || {})[c.id]) || 0); }, i === 0 ? 'cmp-break' : ''); }))
     .concat([
      row('Open questions', function (o) { const n = (o.questions || []).filter(function (q) { return !q.done; }).length; return n ? String(n) : ''; }, 'cmp-break'),
      row('Next step', function (o) { return o.nextStep && o.nextStep.text ? o.nextStep.text + (o.nextStep.date ? ' (' + U.fmtDate(o.nextStep.date) + ')' : '') : ''; })
     ]);
    root.appendChild(h('div.table-wrap', h('table.grid.cmp', h('thead', head), h('tbody', body))));
    root.appendChild(h('p.fine', 'Scores come from your own 1 to 5 ratings on each opportunity, weighted by the criteria in Settings. Unrated criteria are left out.'));
  }

  // ---- one opportunity ----------------------------------------------------------------
  function ratingRow(o, part) {
    return h('div.rate-row', h('span.rate-label', part.label, h('small', ' weight ' + part.weight)),
      h('span.rate-dots', { role: 'group', 'aria-label': part.label }, [1, 2, 3, 4, 5].map(function (i) {
        return h('button', { type: 'button', class: i <= part.rating ? 'on' : '', 'aria-label': i + ' of 5', 'aria-pressed': i === part.rating ? 'true' : 'false',
          onclick: function () { const r = Object.assign({}, o.ratings || {}); r[part.id] = part.rating === i ? 0 : i; NW.store.patchOpp(o.id, { ratings: r }); } });
      })));
  }

  function renderOne(o) {
    const sc = NW.opps.score(o);
    const stageSel = ui.select(C.OPP_STAGES.map(function (s) { return [s.id, s.label]; }), o.stage, { 'aria-label': 'Stage', class: 'sel-chip', id: 'o-stage' });
    stageSel.addEventListener('change', function () { NW.store.patchOpp(o.id, { stage: stageSel.value }); });
    const rec = o.recruiter || {};
    const people = (o.links || []).map(function (l) { return { c: NW.store.contact(l.contactId), role: l.role }; }).filter(function (x) { return x.c; });
    const acts = NW.store.activitiesForOpp(o.id);
    const qIn = ui.input('', { placeholder: 'Add a question to settle', id: 'o-q' });
    function addQ() { const t = qIn.value.trim(); if (!t) return; NW.store.patchOpp(o.id, { questions: (o.questions || []).concat([{ text: t, done: false }]) }); }
    qIn.addEventListener('keydown', function (e) { if (e.key === 'Enter') addQ(); });
    const note = ui.area('', { rows: 2, placeholder: 'Add a note on this opportunity', id: 'o-note' });
    function addNote() { const t = note.value.trim(); if (!t) return; NW.store.addActivity({ oppId: o.id, contactId: '', type: 'note', text: t }); }

    root.appendChild(h('div.o-page',
      h('button.btn.btn-sm.back', { type: 'button', onclick: function () { NW.nav.up('opps'); } }, '‹ All opportunities'),
      h('div.o-head',
        h('div', h('button.linkish.o-firmlink', { type: 'button', onclick: function () { openFirm(o); } }, firmName(o)),
          h('h1', o.title || 'Role to be defined'),
          o.postedTitle && o.postedTitle !== o.title ? h('p.o-posted', 'Posted as ' + o.postedTitle) : null,
          h('div.row.wrap', stageSel, pathChip(o), o.location ? h('span.chip', o.location) : null,
            C.oppStage(o.stage).closed && o.closedAs ? h('span.chip.chip-quiet', C.OPP_CLOSED[o.closedAs] || o.closedAs) : null)),
        h('div.row.wrap',
          ui.btn('Log', function () { NW.logging.openLog(people[0] ? people[0].c.id : '', { oppId: o.id }); }, { icon: 'clock' }),
          ui.btn('Firm', function () { openFirm(o); }, { icon: 'firms' }),
          ui.btn('Edit', function () { openForm(o.id); }, { kind: 'primary', icon: 'pen' }))),
      h('div.two-col',
        h('div.o-col',
          o.nextStep && o.nextStep.text ? h('div.o-nextbar', h('span.k', 'Next step'), h('span.v', o.nextStep.text + (o.nextStep.date ? ' · by ' + U.fmtDate(o.nextStep.date) : '')),
            ui.btn('Done', function () { NW.store.patchOpp(o.id, { nextStep: null }); }, { small: true })) : null,
          ui.section('The role', null, h('dl.kv',
            h('dt', 'Reports to'), h('dd', o.reportsTo || h('span.muted', 'Not confirmed')),
            h('dt', 'Scope'), h('dd.pre', o.scope || h('span.muted', 'Not defined')),
            o.source ? [h('dt', 'How it came in'), h('dd', o.source)] : null)),
          ui.section('The terms', null, h('dl.kv', C.COMP_FIELDS.map(function (f) {
            return [h('dt', f[1]), h('dd.pre', (o.comp || {})[f[0]] || h('span.muted', 'Not discussed'))];
          }))),
          ui.section('Open questions', h('span.count', String((o.questions || []).filter(function (q) { return !q.done; }).length)),
            (o.questions || []).length ? h('ul.q-list2', o.questions.map(function (q, i) {
              const id = 'oq-' + i;
              return h('li', { class: q.done ? 'done' : '' },
                h('input', { type: 'checkbox', id: id, checked: !!q.done, onchange: function () { const qs = U.clone(o.questions); qs[i].done = !qs[i].done; NW.store.patchOpp(o.id, { questions: qs }); } }),
                h('label', { for: id }, q.text),
                h('button.iconbtn', { type: 'button', 'aria-label': 'Remove question', onclick: function () { const qs = U.clone(o.questions); qs.splice(i, 1); NW.store.patchOpp(o.id, { questions: qs }); } }, ui.icon('x', 13)));
            })) : h('p.muted', 'Nothing open. Add what you still need answered before you can decide.'),
            h('div.row', qIn, ui.btn('Add', addQ, { small: true }))),
          o.notes ? ui.section('Notes', null, h('p.pre', o.notes)) : null,
          ui.section('Timeline', h('span.count', String(acts.length)),
            h('div.composer', note, h('div.row', h('span.hint', 'Emails and calls logged against this opportunity also show here'), ui.btn('Add note', addNote, { small: true, kind: 'primary' }))),
            acts.length ? h('ol.acts', acts.map(function (a) {
              const c = a.contactId ? NW.store.contact(a.contactId) : null;
              return h('li.act', { class: 'act-' + a.type },
                h('div.act-head', h('span.act-type', (C.ACTIVITY[a.type] || {}).label || a.type), h('span.act-date', U.fmtDate(a.date)),
                  c ? h('button.linkish', { type: 'button', onclick: function () { NW.detail.open(c.id); } }, c.name) : null,
                  h('button.iconbtn', { type: 'button', 'aria-label': 'Delete entry', onclick: async function () {
                    if (await ui.confirm({ title: 'Delete this entry?', text: 'It will be removed from the timeline.', ok: 'Delete', danger: true })) NW.store.deleteActivity(a.id);
                  } }, ui.icon('x', 13))),
                h('div.act-text', a.text));
            })) : null)),
        h('aside.side',
          h('section.score-box',
            h('div.score-top', sc.score == null ? h('span.big.none', '–') : h('span.big', String(sc.score)),
              h('div', h('strong', sc.score == null ? 'Not rated yet' : 'Fit score'), h('span.muted', sc.rated + ' of ' + sc.total + ' criteria rated'))),
            sc.parts.map(function (p) { return ratingRow(o, p); }),
            h('p.fine', 'Rate each from 1 to 5. Tap a rating again to clear it. Weights are set in Settings.')),
          ui.section('People', ui.btn('Edit', function () { openForm(o.id); }, { small: true }),
            rec.name || rec.firm ? h('div.rec-box', h('div', h('span.act-type', 'Recruiter'), h('strong', recruiterLine(o))),
              h('p.fine', 'Works for ' + firmName(o) + '. Assume what you tell them reaches the company.')) : null,
            people.length ? h('ul.conn-list', people.map(function (x) {
              return h('li', ui.avatar(x.c, 24), h('button.linkish', { type: 'button', onclick: function () { NW.detail.open(x.c.id); } }, x.c.name),
                h('span.conn-type', C.OPP_ROLES[x.role] || x.role || 'Linked'), h('span.muted', x.c.title || ''));
            })) : (!rec.name && !rec.firm ? h('p.muted', 'No one linked yet. Add the hiring manager, your sponsor and the recruiter.') : null))))));
  }

  // ---- form ----------------------------------------------------------------------------
  function linkRows(links) {
    const people = NW.store.contacts().sort(function (a, b) { return a.name.localeCompare(b.name); }).map(function (c) { return [c.id, c.name + (c.company ? ' (' + c.company + ')' : '')]; });
    const roles = Object.keys(C.OPP_ROLES).map(function (k) { return [k, C.OPP_ROLES[k]]; });
    const list = h('div.rows-list');
    let n = 0;
    function add(l) {
      n++;
      const who = ui.select([['', 'Choose a contact']].concat(people), l ? l.contactId : '', { 'aria-label': 'Contact', id: 'ol-c-' + n, style: { flex: '3' } });
      const role = ui.select(roles, l ? l.role : 'interviewer', { 'aria-label': 'Role on this opportunity', id: 'ol-r-' + n, style: { flex: '2' } });
      const row = h('div.rows-row', who, role, h('button.iconbtn', { type: 'button', 'aria-label': 'Remove', onclick: function () { row.remove(); } }, ui.icon('x', 14)));
      row._get = function () { return who.value ? { contactId: who.value, role: role.value } : null; };
      list.appendChild(row);
    }
    (links || []).forEach(add);
    return { el: h('div.rows', list, ui.btn('Link a contact', function () { add(null); }, { small: true, icon: 'plus' })),
             value: function () { return Array.prototype.map.call(list.children, function (r) { return r._get(); }).filter(Boolean); } };
  }

  function openForm(id, preset) {
    const o = id ? U.clone(NW.store.opp(id)) : Object.assign({ stage: 'exploring', path: 'partnership', comp: {}, recruiter: {}, links: [], questions: [] }, preset || {});
    if (!o) return;
    const m = ui.modal({ title: id ? 'Edit opportunity' : 'Add an opportunity', wide: true });
    const comp = o.comp || {}, rec = o.recruiter || {};
    const firmsDl = h('datalist', { id: 'o-firms' }, NW.firms.list().map(function (f) { return h('option', { value: f.name }); }));
    const f = {
      company: ui.input(o.company, { list: 'o-firms', placeholder: 'Firm' }), title: ui.input(o.title, { placeholder: 'The title you are actually being considered for' }),
      posted: ui.input(o.postedTitle, { placeholder: 'If the posting says something different' }),
      path: ui.select(Object.keys(C.OPP_PATHS).map(function (k) { return [k, C.OPP_PATHS[k].label]; }), o.path),
      stage: ui.select(C.OPP_STAGES.map(function (s) { return [s.id, s.label]; }), o.stage),
      closedAs: ui.select([['', 'Still open or not set']].concat(Object.keys(C.OPP_CLOSED).map(function (k) { return [k, C.OPP_CLOSED[k]]; })), o.closedAs || ''),
      location: ui.input(o.location), source: ui.input(o.source, { placeholder: 'Recruiter approach, referral, posting, your own outreach' }),
      recName: ui.input(rec.name, { placeholder: 'Name' }), recFirm: ui.input(rec.firm, { placeholder: 'Search firm, or in-house' }),
      reportsTo: ui.input(o.reportsTo), scope: ui.area(o.scope, { rows: 3, placeholder: 'What you would own' }),
      nextText: ui.input(o.nextStep ? o.nextStep.text : ''), nextDate: ui.input(o.nextStep ? o.nextStep.date : '', { type: 'date' }),
      questions: ui.area((o.questions || []).map(function (q) { return q.text; }).join('\n'), { rows: 4, placeholder: 'One per line' }),
      notes: ui.area(o.notes, { rows: 3 })
    };
    const compIn = {};
    C.COMP_FIELDS.forEach(function (c) { compIn[c[0]] = ui.input(comp[c[0]], { placeholder: c[0] === 'base' ? 'e.g. $350K' : '' }); });
    const links = linkRows(o.links);
    const status = h('div.draft-status', { role: 'status' });

    m.body.appendChild(h('form.form', { onsubmit: function (e) { e.preventDefault(); save(); } }, firmsDl,
      h('div.grid2', ui.field('Firm', f.company), ui.field('Location', f.location)),
      h('div.grid2', ui.field('Title in play', f.title), ui.field('Posted title', f.posted)),
      h('div.grid3', ui.field('Path', f.path), ui.field('Stage', f.stage), ui.field('If closed, how', f.closedAs)),
      ui.field('How it came in', f.source),
      h('h4.form-h', 'The role'), ui.field('Reports to', f.reportsTo), ui.field('Scope', f.scope),
      h('h4.form-h', 'The terms'), h('p.hint', 'Write them as stated to you, including ranges and who said them.'),
      h('div.grid3', C.COMP_FIELDS.map(function (c) { return ui.field(c[1], compIn[c[0]]); })),
      h('h4.form-h', 'People'), h('div.grid2', ui.field('Recruiter', f.recName), ui.field('Recruiter works at', f.recFirm)), links.el,
      h('h4.form-h', 'Next step'), h('div.grid2', ui.field('What', f.nextText), ui.field('By when', f.nextDate)),
      h('h4.form-h', 'Open questions'), f.questions,
      h('h4.form-h', 'Notes'), f.notes, status));

    function save() {
      if (!f.company.value.trim()) { status.textContent = 'Name the firm.'; f.company.focus(); return; }
      const was = {};
      (o.questions || []).forEach(function (q) { was[q.text] = q.done; });
      const c = {};
      C.COMP_FIELDS.forEach(function (x) { if (compIn[x[0]].value.trim()) c[x[0]] = compIn[x[0]].value.trim(); });
      const row = Object.assign({}, o, {
        company: f.company.value.trim(), title: f.title.value.trim(), postedTitle: f.posted.value.trim(), path: f.path.value, stage: f.stage.value,
        closedAs: f.stage.value === 'closed' ? f.closedAs.value : '', location: f.location.value.trim(), source: f.source.value.trim(),
        recruiter: { name: f.recName.value.trim(), firm: f.recFirm.value.trim() }, links: links.value(),
        reportsTo: f.reportsTo.value.trim(), scope: f.scope.value.trim(), comp: c,
        nextStep: f.nextText.value.trim() ? { text: f.nextText.value.trim(), date: f.nextDate.value || '' } : null,
        questions: f.questions.value.split('\n').map(function (t) { return t.trim(); }).filter(Boolean).map(function (t) { return { text: t, done: !!was[t] }; }),
        notes: f.notes.value.trim()
      });
      NW.store.saveOpp(row).then(function (newId) { if (!id) show(newId); });
      ui.toast(id ? 'Saved' : 'Opportunity added');
      m.close();
    }
    if (id) {
      m.foot.appendChild(ui.btn('Delete', async function () {
        if (!(await ui.confirm({ title: 'Delete this opportunity?', text: 'Its notes go with it. Contacts and logged emails stay.', ok: 'Delete', danger: true }))) return;
        NW.store.deleteOpp(id); m.close(); if (openId() === id) NW.nav.go('opps', { replace: true });
      }, { kind: 'danger-quiet' }));
      m.foot.appendChild(h('span.spacer'));
    }
    m.foot.appendChild(ui.btn('Cancel', function () { m.close(); }));
    m.foot.appendChild(ui.btn(id ? 'Save changes' : 'Add opportunity', save, { kind: 'primary' }));
  }

  // ---- screen ----------------------------------------------------------------------------
  function render() {
    if (!root) return;
    // Keep text someone is typing on the opportunity page.
    const a = document.activeElement;
    const typing = a && (a.id === 'o-note' || a.id === 'o-q') && a.value ? { id: a.id, value: a.value } : null;
    const keep = root.scrollTop;
    NW.clear(root);
    const o = openId() ? NW.store.opp(openId()) : null;
    if (o) { renderOne(o); }
    else {
      const tab = function (id, label) { return h('button.tab', { type: 'button', class: st.mode === id ? 'on' : '', 'aria-pressed': st.mode === id ? 'true' : 'false', onclick: function () { st.mode = id; render(); } }, label); };
      root.appendChild(h('div.page-head',
        h('div', h('p.eyebrow', 'Roles you are pursuing'), h('h1', 'Opportunities')),
        h('div.row.wrap', h('div.tabs', tab('pipeline', 'Pipeline'), tab('compare', 'Compare')),
          ui.btn('Add opportunity', function () { openForm(); }, { kind: 'primary', icon: 'plus' }))));
      if (st.mode === 'compare') renderCompare(); else renderPipeline();
    }
    root.scrollTop = keep;
    if (typing) { const el = document.getElementById(typing.id); if (el) { el.value = typing.value; el.focus(); } }
  }

  NW.views.opps = {
    title: 'Opportunities', mount: function (r) { root = r; render(); }, update: render, unmount: function () { root = null; },
    open: show,
    openForm: openForm
  };
})(window.NW);
