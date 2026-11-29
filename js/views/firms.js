/* Firms: account planning for the places you want to be. The list shows every firm named by a
   contact or an opportunity. A firm's page is the one-stop company overview: which exact company it
   is (confirmed against open registries), the key facts with a status on each, what it does, its
   strategy and leadership, then your side: who you know, the seats you have not covered, what is
   happening there, your angle and your opportunities. */
(function (NW) {
  'use strict';
  const h = NW.h, U = NW.util, ui = NW.ui, C = NW.config;
  const st = { q: '', only: 'all' };
  // The firm on screen comes from the address (#firms/<key>), so Back and swipe work like everywhere else.
  function openKey() { const c = NW.nav.current(); return c.route === 'firms' ? (c.sub[0] || null) : null; }
  function show(key) { NW.nav.go('firms/' + encodeURIComponent(key)); }
  let root = null, body = null;

  function relDots(f) {
    const cov = NW.firms.coverage(f);
    return h('span.cov', { title: cov.real + ' real relationship' + (cov.real === 1 ? '' : 's') + ' of ' + cov.total + ' contact' + (cov.total === 1 ? '' : 's') },
      h('span.cov-bar', [1, 2, 3, 4].map(function (i) { return h('i', { class: i <= cov.best ? 'on' : '' }); })),
      h('span.cov-num', cov.real + '/' + cov.total));
  }

  // ---- list ------------------------------------------------------------------------
  function renderList() {
    NW.clear(body);
    const all = NW.firms.list();
    if (!all.length) { body.appendChild(ui.empty('No firms yet', 'Firms appear here as soon as a contact or an opportunity names one.')); return; }
    const dups = NW.firms.duplicates();
    if (dups.length) {
      body.appendChild(h('div.dup-box', h('strong', 'Possible duplicates'), dups.slice(0, 5).map(function (d) {
        const a = d[0].people.length + d[0].opps.length >= d[1].people.length + d[1].opps.length ? d[0] : d[1], b = a === d[0] ? d[1] : d[0];
        return h('div.dup-row', h('span', '"' + b.name + '" and "' + a.name + '" look like the same firm.'),
          ui.btn('Merge into ' + a.name, function () { NW.firms.merge(b.key, a.key); ui.toast('Merged'); }, { small: true, kind: 'primary' }),
          ui.btn('Keep separate', function () { NW.firms.keepApart(a.key, b.key); }, { small: true }));
      })));
    }
    const q = st.q.trim().toLowerCase();
    let rows = all.filter(function (f) {
      if (st.only === 'opps' && !f.opps.some(NW.opps.isOpen)) return false;
      if (st.only === 'known' && !NW.firms.coverage(f).real) return false;
      return !q || (f.name + ' ' + ((C.SEGMENTS[f.segment] || {}).label || '')).toLowerCase().indexOf(q) >= 0;
    });
    rows.sort(function (a, b) {
      return (b.opps.some(NW.opps.isOpen) ? 1 : 0) - (a.opps.some(NW.opps.isOpen) ? 1 : 0) || b.people.length - a.people.length || a.name.localeCompare(b.name);
    });
    if (!rows.length) { body.appendChild(ui.empty('No firm matches', 'Loosen the search or the filter.')); return; }
    body.appendChild(h('div.table-wrap', h('table.grid', h('thead', h('tr', h('th', 'Firm'), h('th.col-segment', 'Segment'), h('th', 'Your coverage'), h('th.col-emp', 'Employees'), h('th.col-gaps', 'Seats not covered'), h('th', 'Opportunities'), h('th.col-last', 'Latest'))),
      h('tbody', rows.map(function (f) {
        const open = f.opps.filter(NW.opps.isOpen), news = NW.firms.lastNews(f), gaps = NW.firms.gaps(f);
        const pending = NW.store.updatesForFirm(f.key).some(function (u) { return u.status === 'pending'; });
        const emp = f.rec && f.rec.profile && f.rec.profile.facts && f.rec.profile.facts.employees, ask = NW.firmid.status(f) === 'candidates';
        return h('tr', { onclick: function () { show(f.key); } },
          h('td', h('button.linkish.p-name', { type: 'button', onclick: function (e) { e.stopPropagation(); show(f.key); } }, f.name, pending ? h('span.dot-new', { title: 'Update waiting' }) : null, ask ? h('span.chip.chip-idask.chip-xs', { title: 'Confirm which company this is' }, '?') : null),
            f.rec && f.rec.ownership ? h('div.p-role', f.rec.ownership) : null),
          h('td.col-segment', ui.segChip(f.segment)),
          h('td', f.people.length ? relDots(f) : h('span.muted', 'No one yet')),
          h('td.col-emp', emp && emp.value ? h('span', { title: (C.FACT_STATUS[emp.status] || {}).label }, emp.value) : h('span.muted', '·')),
          h('td.col-gaps', gaps.length ? h('span.muted', gaps.length + ' of ' + C.FIRM_KEY_ROLES.length) : h('span.pos', 'All covered')),
          h('td', open.length ? open.map(function (o) { return h('span.chip.chip-ostage', { class: 'ostage-' + o.stage }, C.oppStage(o.stage).label); }) : h('span.muted', '·')),
          h('td.col-last', news ? h('span', { title: news.text }, U.fmtDate(news.date)) : h('span.muted', '·')));
      })))));
  }

  // ---- one firm ------------------------------------------------------------------------
  function editFirm(f) {
    const rec = U.clone(NW.firms.ensure(f.key)), id = rec.identity || {};
    const m = ui.modal({ title: 'Firm profile: ' + f.name, wide: true });
    const x = {
      name: ui.input(rec.name || f.name), segment: ui.select(Object.keys(C.SEGMENTS).map(function (k) { return [k, C.SEGMENTS[k].label]; }), rec.segment || f.segment),
      scale: ui.select([['', 'Not set']].concat([5, 4, 3, 2, 1].map(function (n) { return [n, n + ' · ' + C.ORG_SCALES[n]]; })), rec.orgScale || ''),
      domain: ui.input(id.domain, { placeholder: 'example.com' }), legal: ui.input(id.legalName, { placeholder: 'Registered legal name' }),
      ticker: ui.input(rec.ticker || id.ticker || '', { placeholder: 'NYSE:BRO, or blank if private or mutual' }),
      newsQuery: ui.input(rec.newsQuery || '', { placeholder: NW.relay.queryFor(f.name, f) }),
      ownership: ui.input(rec.ownership, { placeholder: 'Public, mutual, PE-backed (which sponsor), founder-owned' }),
      hq: ui.input(rec.hq), size: ui.input(rec.size, { placeholder: 'Headcount, revenue, client count' }),
      leadership: ui.area(rec.leadership, { rows: 3, placeholder: 'Who runs it, and who decides on a hire like you' }),
      angle: ui.area(rec.angle, { rows: 3, placeholder: 'Their current problem, and the proof point of yours that fits it' }),
      caution: ui.input(rec.caution, { placeholder: 'Conflicts or sensitivities to remember before you write to anyone here' }),
      aliases: ui.input((rec.aliases || []).join(', '), { placeholder: 'Other names this firm goes by, comma separated' })
    };
    m.body.appendChild(h('div.form',
      h('div.grid2', ui.field('Name', x.name), ui.field('Headquarters', x.hq)),
      h('div.grid2', ui.field('Website', x.domain, 'Setting the website confirms which company this is.'), ui.field('Legal name', x.legal)),
      h('div.grid2', ui.field('Segment', x.segment), ui.field('Scale', x.scale)),
      h('div.grid2', ui.field('Stock ticker', x.ticker, 'For live prices. US listings only on the free market-data plan.'),
        ui.field('News search', x.newsQuery, 'What the relay searches for headlines. Blank uses the default shown.')),
      h('div.grid2', ui.field('Ownership (your note)', x.ownership), ui.field('Size (your note)', x.size)),
      ui.field('Leadership and who decides', x.leadership), ui.field('Your angle', x.angle), ui.field('Handle with care', x.caution), ui.field('Also known as', x.aliases)));
    m.foot.appendChild(ui.btn('Cancel', function () { m.close(); }));
    m.foot.appendChild(ui.btn('Save profile', function () {
      Object.assign(rec, { newsQuery: x.newsQuery.value.trim(), ticker: x.ticker.value.trim().toUpperCase(), name: x.name.value.trim() || f.name, segment: x.segment.value, orgScale: x.scale.value ? Number(x.scale.value) : '',
        ownership: x.ownership.value.trim(), hq: x.hq.value.trim(), size: x.size.value.trim(), leadership: x.leadership.value.trim(), angle: x.angle.value.trim(), caution: x.caution.value.trim(),
        aliases: x.aliases.value.split(',').map(function (s) { return s.trim(); }).filter(Boolean) });
      const dom = NW.firmid.domainOf(x.domain.value), legal = x.legal.value.trim();
      if (dom && (dom !== id.domain || legal !== (id.legalName || ''))) {
        // A website you type is the strongest identifier there is: it confirms the firm.
        rec.identity = Object.assign({}, id.status === 'confirmed' ? id : {}, { status: 'confirmed', by: 'you', confirmedAt: U.today(), name: id.name || rec.name, legalName: legal || id.legalName || '', domain: dom, candidates: [], doubt: '' });
      } else if (id.status === 'confirmed' && legal !== (id.legalName || '')) rec.identity.legalName = legal;
      NW.store.saveFirm(rec);
      ui.toast('Saved');
      m.close();
    }, { kind: 'primary' }));
  }
  function addDevelopment(f) {
    const m = ui.modal({ title: 'Add a development at ' + f.name });
    const date = ui.input(U.today(), { type: 'date' }), text = ui.area('', { rows: 3, placeholder: 'What happened' }), link = ui.input('', { type: 'url', placeholder: 'Source link (optional)' });
    m.body.appendChild(h('div.form', ui.field('When', date), ui.field('What', text), ui.field('Source', link)));
    m.foot.appendChild(ui.btn('Cancel', function () { m.close(); }));
    m.foot.appendChild(ui.btn('Add', function () {
      if (!text.value.trim()) return;
      const rec = U.clone(NW.firms.ensure(f.key));
      rec.developments = [{ date: date.value || U.today(), text: text.value.trim(), sourceUrl: link.value.trim() }].concat(rec.developments || []);
      NW.store.saveFirm(rec);
      m.close();
    }, { kind: 'primary' }));
  }

  function personRow(p, tag) {
    const hh = NW.health.forContact(p);
    return h('li.cov-person', ui.avatar(p, 30),
      h('div', h('button.linkish', { type: 'button', onclick: function () { NW.detail.open(p.id); } }, p.name), h('div.p-role', p.title || (tag || ''))),
      h('span.spacer'), tag ? h('span.chip.chip-quiet', tag) : null, ui.stageChip(p.stage), ui.warmth(hh));
  }
  function ext(href, label) { return /^https?:\/\//.test(href || '') ? h('a', { href: href, target: '_blank', rel: 'noopener' }, label) : null; }
  function site(domain) { return domain ? ext('https://' + domain, domain) : null; }
  function badge(status) { const s = C.FACT_STATUS[status] || C.FACT_STATUS.unknown; return h('span.fs', { class: 'fs-' + (C.FACT_STATUS[status] ? status : 'unknown'), title: s.hint }, s.label); }
  function why(e) { return e && e.code === 'search_off' ? 'Web search is switched off in Settings.' : NW.ai.copyFor(e); }
  function addLeader(f, l) {
    NW.forms.openContact(null, { name: l.name, title: l.title, company: f.name, segment: f.segment, stage: 'target', relationship: 'prospect',
      sources: l.url ? [{ title: 'Firm profile', url: l.url }] : [] });
  }

  // ---- which firm is this? -----------------------------------------------------------------
  function identify(f, hint) {
    NW.firmid.identify(f.key, hint ? { hint: hint } : null).then(function (id) {
      if (id && id.status === 'confirmed' && id.by === 'auto') ui.toast('Confirmed: ' + (id.legalName || id.name) + (id.domain ? ' (' + id.domain + ')' : ''));
      else if (id && !(id.candidates || []).length) ui.toast('No company found for that. Add the website in Edit profile.', 'crit');
    }).catch(function (e) { ui.toast(f.name + ': ' + why(e), 'crit'); });
  }
  function checkList(checks) {
    return (checks || []).length ? h('ul.fid-checks', checks.map(function (k) {
      return h('li', { class: k.ok === true ? 'ok' : k.ok === false ? 'bad' : '' }, h('span.mark', k.ok === true ? '✓' : k.ok === false ? '✗' : '·'),
        h('span', h('strong', k.src + ': '), k.text, k.url ? [' ', ext(k.url, 'View')] : null));
    })) : null;
  }
  function confirmCard(f) {
    const id = NW.firmid.get(f) || {}, cands = id.candidates || [], running = NW.firmid.running(f.key);
    if (running) return h('section.fid-card', h('h3', 'Checking which ' + f.name + ' you mean…'), h('p.fine', 'Claude is searching the web, then GLEIF and Wikidata are checked for the candidates.'));
    if (id.status === 'confirmed') return null;
    if (!cands.length) {
      return h('div.o-nextbar.fid-bar', h('span.k', 'Identity'),
        h('span', id.checkedAt ? 'No company matched. Add the website in Edit profile, or describe it below.' : 'I-Net has not confirmed which ' + f.name + ' this is. Confirm it before research, so scans never pick up a namesake.'),
        h('span.spacer'), ui.btn('Identify firm', function () { identify(f); }, { small: true, kind: 'primary' }));
    }
    const hint = ui.input('', { placeholder: 'Website, legal name or a detail that pins it down', 'aria-label': 'Describe the firm' });
    return h('section.fid-card',
      h('h3', 'Which ' + f.name + ' do you mean?'),
      h('p.fine', id.doubt || 'More than one company fits this name, or the evidence was not strong enough to decide alone. Pick the one you mean; every scan and profile will then stick to it.'),
      h('div.fid-list', cands.map(function (c, i) {
        const seg = c.segment && c.segment !== f.segment ? h('input', { type: 'checkbox', checked: true }) : null;
        return h('article.fid-cand', { class: i === 0 ? 'best' : '' },
          h('div.fid-top', h('div', h('strong', c.name || c.legalName), c.legalName && c.legalName !== c.name ? h('span.muted', ' · ' + c.legalName) : null),
            h('span.fid-fit', { title: "Claude's confidence that this is the one you mean" }, Math.round(c.confidence * 100) + '% fit')),
          h('div.fid-meta', [site(c.domain), c.hq, c.founded ? 'founded ' + c.founded : '', c.ticker].filter(Boolean).reduce(function (a, x, j) { if (j) a.push(' · '); a.push(x); return a; }, [])),
          c.oneLine ? h('p', c.oneLine) : null,
          c.evidence ? h('p.fine', c.evidence) : null,
          checkList(c.checks),
          h('div.row.wrap', ui.btn('This one', function () {
            NW.firmid.confirm(f.key, c, { segment: seg && seg.checked }).then(function () { ui.toast('Confirmed ' + (c.legalName || c.name)); });
          }, { small: true, kind: i === 0 ? 'primary' : '' }),
            seg ? h('label.fid-seg', seg, ' Also file it under ' + C.SEGMENTS[c.segment].label) : null));
      })),
      h('div.fid-none', h('span.muted', 'None of these?'), hint,
        ui.btn('Look it up', function () { if (hint.value.trim()) identify(f, hint.value.trim()); }, { small: true })));
  }

  // ---- the profile ------------------------------------------------------------------------
  function editFact(f, k, label) {
    const cur = (((f.rec || {}).profile || {}).facts || {})[k] || {};
    const m = ui.modal({ title: label + ' at ' + f.name });
    const v = { value: ui.input(cur.value), status: ui.select(Object.keys(C.FACT_STATUS).map(function (s) { return [s, C.FACT_STATUS[s].label + ': ' + C.FACT_STATUS[s].hint]; }), cur.status || 'reported'),
      asOf: ui.input(cur.asOf, { placeholder: 'YYYY or YYYY-MM' }), source: ui.input(cur.source, { placeholder: 'Annual report, Crunchbase, your own knowledge' }), url: ui.input(cur.url, { type: 'url', placeholder: 'https://' }) };
    m.body.appendChild(h('div.form', ui.field('Value', v.value), ui.field('Status', v.status), h('div.grid2', ui.field('As of', v.asOf), ui.field('Source', v.source)), ui.field('Link', v.url),
      h('p.fine', 'Your correction is kept when the profile is refreshed.')));
    m.foot.appendChild(ui.btn('Cancel', function () { m.close(); }));
    m.foot.appendChild(ui.btn('Save', function () {
      NW.firmprofile.setFact(f.key, k, { value: v.value.value, status: v.status.value, asOf: v.asOf.value, source: v.source.value, url: v.url.value });
      m.close();
    }, { kind: 'primary' }));
  }
  function factsGrid(f, p) {
    return h('div.facts', C.FIRM_FACTS.map(function (x) {
      const v = (p.facts || {})[x[0]] || { status: 'unknown' };
      const meta = [v.asOf ? 'as of ' + v.asOf : '', v.by === 'you' ? 'your correction' : ''].filter(Boolean).join(' · ');
      return h('button.fact', { type: 'button', title: 'Correct this fact', onclick: function () { editFact(f, x[0], x[1]); } },
        h('span.fact-k', x[1]),
        h('span.fact-v', { class: v.value ? '' : 'muted' }, v.value || C.FACT_STATUS[v.status === 'private' ? 'private' : 'unknown'].label),
        h('span.fact-foot', badge(v.status), meta ? h('span.muted', meta) : null,
          v.url ? h('a', { href: v.url, target: '_blank', rel: 'noopener', onclick: function (e) { e.stopPropagation(); } }, v.source || 'Source') : v.source ? h('span.muted', v.source) : null),
        v.check ? h('span.fact-check', v.check) : null);
    }));
  }
  function legend() {
    return h('div.fs-legend', Object.keys(C.FACT_STATUS).map(function (k) { return badge(k); }), h('span.muted', 'Tap a fact to correct it.'));
  }
  function profileSections(f, p) {
    const a = p.about || {}, st = p.strategy || {};
    const out = [];
    if (a.summary || (a.offerings || []).length) {
      out.push(ui.section('What they do', null,
        a.summary ? h('p.lede', a.summary) : null,
        h('dl.kv.kv-wide',
          a.model ? [h('dt', 'How they make money'), h('dd', a.model)] : null,
          (a.offerings || []).length ? [h('dt', 'Offerings'), h('dd', h('div.row.wrap.chips', a.offerings.map(function (o) { return h('span.chip', o); })))] : null,
          a.customers ? [h('dt', 'Customers'), h('dd', a.customers)] : null,
          a.geographies ? [h('dt', 'Where'), h('dd', a.geographies)] : null)));
    }
    if ((st.focus || []).length || st.tech || (st.moves || []).length || (st.headwinds || []).length) {
      out.push(ui.section('Strategic focus', null,
        (st.focus || []).length ? h('ul.bullets', st.focus.map(function (x) { return h('li', x); })) : null,
        st.tech ? h('div.sub', h('h4', 'Technology and AI'), h('p', st.tech)) : null,
        (st.moves || []).length ? h('div.sub', h('h4', 'Recent moves'), h('ol.acts', st.moves.slice().sort(function (x, y) { return (y.date || '').localeCompare(x.date || ''); }).map(function (mv) {
          return h('li.act.act-news', h('div.act-head', h('span.act-date', mv.date || 'Undated')), h('div.act-text', mv.text), ext(mv.url, 'Source'));
        }))) : null,
        (st.headwinds || []).length ? h('div.sub', h('h4', 'Headwinds'), h('ul.bullets', st.headwinds.map(function (x) { return h('li', x); }))) : null));
    }
    if ((p.leaders || []).length || (p.owners || []).length) {
      out.push(ui.section('Leadership', h('span.count', String((p.leaders || []).length)),
        h('ul.ldr-list', (p.leaders || []).map(function (l) {
          const c = NW.firmprofile.match(l, f);
          return h('li.ldr', h('div',
            h('div', c ? h('button.linkish', { type: 'button', onclick: function () { NW.detail.open(c.id); } }, l.name) : h('strong', l.name), h('span.p-role', ' · ' + l.title + (l.since ? ', since ' + l.since : ''))),
            l.background ? h('div.fine', l.background) : null),
            h('span.spacer'), ext(l.url, 'Source'),
            c ? h('span.chip.chip-quiet', { title: 'Already in I-Net' }, ui.icon('user', 12), C.stage(c.stage).label)
              : ui.btn('Add', function () { addLeader(f, l); }, { small: true, title: 'Add ' + l.name + ' to I-Net as a prospect' }));
        })),
        (p.owners || []).length ? h('div.sub', h('h4', 'Owners and backers'), h('ul.own-list', p.owners.map(function (o) {
          return h('li', h('strong', o.name), [o.stake, o.since ? 'since ' + o.since : ''].filter(Boolean).length ? h('span.muted', ' · ' + [o.stake, o.since ? 'since ' + o.since : ''].filter(Boolean).join(', ')) : null, ' ', ext(o.url, 'Source'));
        }))) : null,
        h('p.fine', 'From the profile research, separate from your contacts. Add anyone worth knowing.')));
    }
    return out;
  }
  function identityAside(f) {
    const id = NW.firmid.get(f);
    if (!id || id.status !== 'confirmed') return null;
    const g = id.gleif, w = id.wd;
    return ui.section('Identity', ui.btn('Change', function () {
      ui.confirm({ title: 'Change which firm this is?', text: 'I-Net will forget the confirmed identity and look again. The profile stays until you refresh it.', ok: 'Look again' })
        .then(function (ok) { if (ok) NW.firmid.reset(f.key).then(function () { identify(f); }); });
    }, { small: true }),
      h('dl.kv',
        id.legalName ? [h('dt', 'Legal name'), h('dd', id.legalName)] : null,
        id.domain ? [h('dt', 'Website'), h('dd', site(id.domain))] : null,
        id.hq ? [h('dt', 'HQ'), h('dd', id.hq)] : null,
        id.lei ? [h('dt', 'LEI'), h('dd', g ? ext(g.url, id.lei) : id.lei, g && g.status ? h('span.muted', ' · ' + g.status.toLowerCase()) : null)] : null,
        g && g.jurisdiction ? [h('dt', 'Registered in'), h('dd', g.jurisdiction)] : null,
        id.ticker ? [h('dt', 'Ticker'), h('dd', id.ticker)] : null,
        id.wikidata ? [h('dt', 'Wikidata'), h('dd', w ? ext(w.url, id.wikidata) : id.wikidata)] : null,
        id.linkedin ? [h('dt', 'LinkedIn'), h('dd', ext(id.linkedin, 'Company page'))] : null),
      h('p.fine', 'Confirmed ' + (id.by === 'auto' ? 'automatically' : 'by you') + (id.confirmedAt ? ' on ' + U.fmtDate(id.confirmedAt) : '') + '.'),
      checkList(id.checks));
  }

  // Relationships with other firms: researched, from the profile, from your contacts, or yours.
  function relSection(f) {
    const ls = NW.landscape.linksOf(f.key), busy = NW.firmlinks.running(f.key), at = f.rec && f.rec.linksAt;
    const btn = ui.btn(busy ? 'Mapping…' : at ? 'Map again' : 'Map relationships', function () {
      NW.firmlinks.map(f.key).catch(function (e) { ui.toast(f.name + ': ' + (e && e.code === 'unconfirmed' ? 'confirm which firm this is first.' : e && e.code === 'search_off' ? 'web search is switched off in Settings.' : NW.ai.copyFor(e)), 'crit'); });
    }, { small: true, icon: 'link', disabled: busy, title: 'About 6 web searches on your Claude key' });
    const ev = function (st) { const e = C.LINK_EVIDENCE[st] || C.LINK_EVIDENCE.reported; return h('span.fs', { class: 'fs-' + st, title: e.hint }, e.label); };
    return ui.section('Relationships', h('div.row', h('span.count', String(ls.length)), btn),
      ls.length ? C.LINK_GROUPS.map(function (g) {
        const mine = ls.filter(function (l) { return l.group === g[0]; });
        if (!mine.length) return null;
        return h('div.rel-group', h('h4', g[1]), h('ul.rel-list', mine.slice(0, 12).map(function (l) {
          const out = l.a === f.key, t = C.FIRM_LINKS[l.type], ok = out ? l.b : l.a, on = out ? l.bName : l.aName;
          return h('li.rel', h('div.rel-main', h('span.rel-verb', out ? t.label : t.inverse),
            NW.firms.get(ok) ? h('button.linkish', { type: 'button', onclick: function () { show(ok); } }, on) : h('span', on),
            l.since ? h('span.muted', ' · ' + l.since) : null, l.detail ? h('div.fine', l.detail) : null),
            h('div.rel-ev', ev(l.status), ext(l.url, 'Source') || (l.source ? h('span.muted', l.source) : null)));
        })), mine.length > 12 ? h('p.fine', (mine.length - 12) + ' more in the Landscape.') : null);
      }) : h('p.muted', at ? 'No relationships found yet.' : 'Map them to see who this firm sells through, insures, serves, owns and partners with, each with a source.'),
      h('p.fine', h('button.linkish', { type: 'button', onclick: function () { NW.views.landscape.show(f.key); } }, 'See it in the Landscape')));
  }

  function quoteChip(f) {
    const sym = NW.marketdata.tickerOf(f);
    if (!sym) return null;
    const m = NW.marketdata.get(sym), q = m && m.quote;
    if (!NW.marketdata.ready()) return h('span.chip.chip-quiet.chip-quote', { title: 'Add a Finnhub key in Settings, Market data, for live prices' }, sym);
    return h('span.chip.chip-quote', { class: q ? (q.dp > 0 ? 'up' : q.dp < 0 ? 'down' : '') : '', title: q ? NW.marketdata.stamp(q) : 'Price loading' },
      h('strong', sym), q ? ' $' + q.c.toFixed(2) + ' ' + (q.dp > 0 ? '▲' : q.dp < 0 ? '▼' : '') + Math.abs(q.dp || 0).toFixed(2) + '%' : ' …');
  }

  function renderOne(f) {
    NW.clear(body);
    const rec = f.rec || {}, gaps = NW.firms.gaps(f), cov = NW.firms.coverage(f);
    const id = NW.firmid.get(f), ok = NW.firmid.confirmed(f), p = rec.profile || null, building = NW.firmprofile.running(f.key);
    const pending = NW.store.updatesForFirm(f.key).filter(function (u) { return u.status === 'pending'; });
    const devs = (rec.developments || []).slice().sort(function (a, b) { return (b.date || '').localeCompare(a.date || ''); });
    const groups = {};
    f.people.forEach(function (p2) { const g = NW.firms.functionOf(p2.title); (groups[g] = groups[g] || []).push(p2); });
    Object.keys(groups).forEach(function (g) { groups[g].sort(function (a, b) { return NW.seniority.assess(b).score - NW.seniority.assess(a).score; }); });
    const order = C.FIRM_FUNCTIONS.map(function (x) { return x[1]; }).concat(['Other']).filter(function (g, i, arr) { return groups[g] && arr.indexOf(g) === i; });
    const leaders = (p && p.leaders) || [];
    const scanBtn = ui.btn('Scan for news', function () { scanBtn.disabled = true; NW.scan.firm(f.key).catch(function () {}).then(function () { scanBtn.disabled = false; }); }, { icon: 'updates', title: 'Claude searches the web for leadership changes and news at ' + f.name });
    const build = function () {
      NW.firmprofile.build(f.key).then(function (r) { if (r) ui.toast('Profile ready for ' + f.name); }).catch(function (e) { if (e && e.code !== 'unconfirmed') ui.toast(f.name + ': ' + why(e), 'crit'); });
    };
    const profBtn = !ok ? null : ui.btn(building ? 'Researching…' : p ? 'Refresh profile' : 'Build profile', build,
      { icon: 'brief', kind: p ? '' : 'primary', disabled: building, title: 'About 8 web searches on your Claude key' });

    body.appendChild(h('div.o-page.firm-page',
      h('button.btn.btn-sm.back', { type: 'button', onclick: function () { NW.nav.up('firms'); } }, '‹ All firms'),
      h('div.o-head',
        h('div', h('h1', f.name),
          ok && (id.legalName || id.domain || id.oneLine) ? h('div.fid-line', [id.legalName && id.legalName !== f.name ? id.legalName : '', site(id.domain), id.hq].filter(Boolean).reduce(function (a, x, j) { if (j) a.push(h('span.sep', '·')); a.push(x); return a; }, [])) : null,
          h('div.row.wrap', ui.segChip(f.segment), f.scale ? h('span.chip', C.ORG_SCALES[Math.round(f.scale)]) : null,
            ok ? h('span.chip.chip-idok', { title: id.evidence || 'Identity confirmed' }, '✓ Identity confirmed') : (id && (id.candidates || []).length ? h('span.chip.chip-idask', 'Confirm which firm') : null),
            quoteChip(f),
            p && p.asOf ? h('span.muted', 'Profile ' + U.ago(p.asOf)) : null, rec.lastChecked ? h('span.muted', 'Scanned ' + U.ago(rec.lastChecked)) : null)),
        h('div.row.wrap', profBtn, scanBtn,
          ui.btn('Paths in', function () { NW.views.paths.setCompany(f.name); NW.go('paths'); }, { icon: 'paths' }),
          ui.btn('Landscape', function () { NW.views.landscape.show(f.key); }, { icon: 'landscape', title: 'See ' + f.name + ' among its market and partners' }),
          ui.btn('Edit', function () { editFirm(f); }, { icon: 'pen' }))),
      rec.caution ? h('div.caution', h('span.k', 'Handle with care'), h('span', rec.caution)) : null,
      confirmCard(f),
      ok ? ui.section('At a glance', p ? legend() : null,
        building && !p ? h('p.muted', 'Researching ' + f.name + '. This takes about a minute.') :
        p ? factsGrid(f, p) : h('div.empty-inline', h('p', 'Build the profile: Claude researches when ' + f.name + ' was founded, what it does, its size, money, ownership, strategy and leadership, with a source and a status on every figure.'),
          ui.btn('Build profile', build, { kind: 'primary', icon: 'brief' }), h('span.muted', 'About 8 web searches.'))) : null,
      h('div.two-col',
        h('div.o-col',
          pending.length ? ui.section('Updates to review', h('span.count', String(pending.length)), pending.map(function (u) { return NW.views.updates.card(u, true); })) : null,
          p ? profileSections(f, p) : null,
          relSection(f),
          ui.section('Who you know', h('span.count', cov.real + ' real of ' + cov.total),
            order.length ? order.map(function (g) { return h('div.cov-group', h('h4', g), h('ul.cov-list', groups[g].map(function (x) { return personRow(x); }))); })
              : h('p.muted', 'No contacts here yet.'),
            f.alumni.length ? h('div.cov-group', h('h4', 'Worked here before'), h('ul.cov-list', f.alumni.map(function (x) { return personRow(x, 'Now at ' + (x.company || 'another firm')); }))) : null,
            h('div.row', ui.btn('Add a contact here', function () { NW.forms.openContact(null, { company: f.name, segment: f.segment }); }, { small: true, icon: 'plus' }))),
          ui.section('Seats you have not covered', h('span.count', String(gaps.length)),
            gaps.length ? h('ul.gap-list', gaps.map(function (g) {
              // The profile often knows who holds the seat even when you do not.
              const l = leaders.find(function (x) { return g.re.test(String(x.title || '').toLowerCase().replace(/vice[\s-]*president/g, 'vp')) && !NW.firmprofile.match(x, f); });
              return h('li', h('span', g.label, l ? h('span.gap-who', ': ' + l.name + ', ' + l.title) : null),
                ui.btn(l ? 'Add ' + (l.name.split(' ')[0].length > 2 ? l.name.split(' ')[0] : l.name) : 'Add', function () { if (l) addLeader(f, l); else NW.forms.openContact(null, { company: f.name, segment: f.segment, stage: 'radar' }); }, { small: true }));
            })) : h('p.pos', 'You have a contact in every key seat.'),
            h('p.fine', p ? 'Names come from the profile research where it found the seat holder.' : 'The seats that usually matter for a senior hire or an advisory sale. The profile fills in who holds them.')),
          ui.section('Developments', ui.btn('Add', function () { addDevelopment(f); }, { small: true, icon: 'plus' }),
            devs.length ? h('ol.acts', devs.map(function (d) {
              return h('li.act.act-news', h('div.act-head', h('span.act-date', U.fmtDate(d.date)),
                h('button.iconbtn', { type: 'button', 'aria-label': 'Remove', onclick: function () { const r = U.clone(NW.firms.ensure(f.key)); r.developments = (r.developments || []).filter(function (x) { return !(x.date === d.date && x.text === d.text); }); NW.store.saveFirm(r); } }, ui.icon('x', 13))),
                h('div.act-text', d.text), ext(d.sourceUrl, d.sourceTitle || 'Source'));
            })) : h('p.muted', 'Nothing logged. Run a scan or add what you know.'))),
        h('aside.side',
          p && (p.soWhat || []).length ? ui.section('What it means for you', null, h('ul.bullets.sowhat', p.soWhat.map(function (x) { return h('li', x); }))) : null,
          ui.section('Your angle', null, rec.angle ? h('p.pre', rec.angle) : h('p.muted', 'Not written yet. What is their problem right now, and which of your proof points answers it?')),
          ui.section('Opportunities here', ui.btn('Add', function () { NW.views.opps.openForm(null, { company: f.name }); }, { small: true, icon: 'plus' }),
            f.opps.length ? h('ul.plain', NW.opps.ordered(f.opps).map(function (o) {
              return h('li', h('button.linkish', { type: 'button', onclick: function () { NW.views.opps.open(o.id); } }, o.title || 'Role to be defined'),
                h('span.chip.chip-ostage', { class: 'ostage-' + o.stage }, C.oppStage(o.stage).label));
            })) : h('p.muted', 'None tracked.')),
          identityAside(f),
          p && (p.peers || []).length ? ui.section('Peers', null, h('div.row.wrap.chips', p.peers.map(function (n) {
            const pf = NW.firms.get(C.orgKey(n));
            return pf ? h('button.chip.chip-link', { type: 'button', onclick: function () { show(pf.key); } }, n) : h('span.chip', n);
          }))) : null,
          rec.ownership || rec.size || rec.leadership || (rec.aliases || []).length ? ui.section('Your notes', null, h('dl.kv',
            rec.ownership ? [h('dt', 'Ownership'), h('dd', rec.ownership)] : null,
            rec.size ? [h('dt', 'Size'), h('dd', rec.size)] : null,
            rec.leadership ? [h('dt', 'Leadership'), h('dd.pre', rec.leadership)] : null,
            (rec.aliases || []).length ? [h('dt', 'Also known as'), h('dd', rec.aliases.join(', '))] : null)) : null))));
  }

  function render() {
    if (!root || !body) return;
    const f = openKey() ? NW.firms.get(openKey()) : null;
    if (f && NW.marketdata.tickerOf(f)) NW.marketdata.watch('firm', [NW.marketdata.tickerOf(f)]); else NW.marketdata.unwatch('firm');
    root.classList.toggle('one', !!f);
    if (f) renderOne(f); else renderList();
  }

  let offs = [];
  function mount(r) {
    root = r;
    offs = ['firmid', 'firmprofile', 'landscape', 'market'].map(function (evt) { return NW.on(evt, function (key) {
      if (evt === 'market') {   // prices: swap just the quote chip, so the page does not jump
        const f = openKey() && NW.firms.get(openKey()), old = body && body.querySelector('.chip-quote');
        const nu = f && quoteChip(f);
        if (old && nu) old.replaceWith(nu);
        return;
      }
      if (openKey() === key) render();
    }); });
    const search = ui.input(st.q, { type: 'search', placeholder: 'Search firms', id: 'f-search', 'aria-label': 'Search firms' });
    search.addEventListener('input', U.debounce(function () { st.q = search.value; render(); }, 120));
    const only = ui.select([['all', 'All firms'], ['opps', 'With a live opportunity'], ['known', 'Where you know someone']], st.only, { 'aria-label': 'Filter firms', id: 'f-only' });
    only.addEventListener('change', function () { st.only = only.value; render(); });
    body = h('div');
    root.appendChild(h('div.list-only', h('div.page-head', h('div', h('p.eyebrow', 'Account planning'), h('h1', 'Firms')),
      h('div.row', ui.btn('Landscape', function () { NW.nav.go('landscape'); }, { icon: 'landscape', title: 'See how these firms relate to each other and their market' }))),
      h('div.toolbar', h('div.search', ui.icon('search'), search), only)));
    root.appendChild(body);
    render();
  }

  NW.views.firms = {
    title: 'Firms', mount: mount, update: render, unmount: function () { offs.forEach(function (off) { off(); }); offs = []; NW.marketdata.unwatch('firm'); root = null; body = null; },
    open: show
  };
})(window.NW);
