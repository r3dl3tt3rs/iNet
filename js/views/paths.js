/* Warm paths: who can get you to a person or into a company, strongest route first. */
(function (NW) {
  'use strict';
  const h = NW.h, U = NW.util, ui = NW.ui, C = NW.config;
  const st = { targetId: '', company: '' };
  let body = null, personSel = null, companyIn = null;

  function name(id) { const p = NW.graph.person(id); return !p ? '?' : p.isMe ? 'You' : p.name; }
  function tieLabel(l) { return (C.EDGE_TYPES[l.type] || { label: l.type }).label + (l.derived ? ' (inferred)' : ''); }
  function routeText(route) {
    return route.hops.map(function (hp) { return name(hp.from) + ' to ' + name(hp.to) + ': ' + (hp.link.context || tieLabel(hp.link)); }).join('. ');
  }
  function strengthWord(score) { return score >= 55 ? 'Strong' : score >= 30 ? 'Workable' : 'Thin'; }

  function chain(route) {
    const kids = [h('span.hop.hop-me', 'You')];
    route.hops.forEach(function (hp) {
      const p = NW.graph.person(hp.to);
      kids.push(h('span.hop-link', { class: hp.link.derived ? 'derived' : '' }, h('i'), h('em', hp.link.context || tieLabel(hp.link))));
      kids.push(h('button.hop', { type: 'button', onclick: function () { NW.detail.open(p.id); } }, ui.avatar(p, 26), h('span', h('strong', p.name), h('small', ui.personLine(p)))));
    });
    return h('div.chain', kids);
  }

  function routeCard(route, target, rank) {
    const via = NW.store.contact(route.firstHop);
    const real = via && C.stage(via.stage).rel >= 2;
    return h('article.route',
      h('div.route-head', h('span.rank', String(rank)), h('span.route-score', { class: 'score-' + strengthWord(route.score).toLowerCase() }, strengthWord(route.score) + ' route'),
        h('span.muted', U.plural(route.hops.length - 1, 'introduction') + ' away · strength ' + route.score)),
      chain(route),
      h('div.route-foot',
        h('span.muted', real ? 'You already know ' + via.name + '. Ask for the introduction.'
          : via && C.stage(via.stage).rel === 1 ? 'You have written to ' + via.name + ' but not heard back. Get that conversation going first.'
          : 'You have common ground with ' + via.name + ' but no relationship yet. Open that door first.'),
        h('span.spacer'),
        ui.btn('Show on map', function () {
          NW.views.map.focusOn(route.hops.map(function (x) { return x.to; }));
          location.hash = '#map';
        }, { small: true, icon: 'map' }),
        real ? ui.btn('Draft intro request', function () { NW.drafts.ask(via.id, target.id, routeText(route)); }, { small: true, kind: 'primary', icon: 'mail' })
             : ui.btn('Draft intro to ' + via.name.split(' ')[0], function () { NW.drafts.intro(via.id); }, { small: true, kind: 'primary', icon: 'mail' })));
  }

  function renderPerson(target) {
    const res = NW.graph.paths(target.id, 4);
    const hh = NW.health.forContact(target);
    const ground = res.direct.filter(function (l) { return l.type !== 'you'; });
    body.appendChild(h('div.target-card',
      ui.avatar(target, 44),
      h('div', h('h2', target.name), h('div.muted', ui.personLine(target)),
        h('div.row.wrap', ui.stageChip(target.stage), ui.seniority(NW.seniority.assess(target), { band: true }), ui.warmth(hh))),
      h('span.spacer'), ui.btn('Open profile', function () { NW.detail.open(target.id); }, { small: true })));
    if (ground.length) {
      body.appendChild(ui.section('Direct angles', null, h('ul.plain', ground.map(function (l) { return h('li', h('span.conn-type', tieLabel(l)), h('span', l.context || '')); })),
        h('p.fine', 'Shared ground you can lead with if you write to ' + target.name.split(' ')[0] + ' yourself.')));
    }
    if (res.routes.length) {
      body.appendChild(ui.section('Ways in through people', h('span.count', String(res.routes.length)), res.routes.map(function (r, i) { return routeCard(r, target, i + 1); })));
    } else {
      body.appendChild(ui.section('Ways in through people', null,
        ui.empty('No route yet', 'Nobody in your network is linked to ' + target.name + '. Add who they know or have worked with and routes appear here. Until then, go direct.',
          [ui.btn('Link them to someone', function () { NW.forms.openEdge(target.id); }, { icon: 'link' }), ui.btn('Draft intro', function () { NW.drafts.intro(target.id); }, { kind: 'primary', icon: 'mail' })])));
    }
  }

  function renderCompany(company) {
    const people = NW.graph.atCompany(company);
    body.appendChild(h('div.target-card', h('div', h('h2', company), h('div.muted', U.plural(people.length, 'person', 'people') + ' in your network with a tie to this company'))));
    if (!people.length) {
      body.appendChild(ui.empty('No one there yet', 'Add a contact at ' + company + ', or someone who used to work there, and the routes to them show up here.',
        [ui.btn('Add contact', function () { NW.forms.openContact(); }, { kind: 'primary', icon: 'plus' })]));
      return;
    }
    people.sort(function (a, b) { return NW.seniority.assess(b.contact).score - NW.seniority.assess(a.contact).score; });
    people.forEach(function (x) {
      const c = x.contact, res = NW.graph.paths(c.id, 1), rel = C.stage(c.stage).rel;
      body.appendChild(h('article.route',
        h('div.route-head', ui.avatar(c, 30), h('button.linkish', { type: 'button', onclick: function () { st.targetId = c.id; st.company = ''; sync(); render(); } }, c.name),
          h('span.muted', ui.personLine(c)), h('span.chip.chip-quiet', x.when === 'now' ? 'There now' : 'Worked there before'), ui.stageChip(c.stage)),
        rel >= 2 ? h('p', 'You know them directly. ' + NW.health.forContact(c).label + '.') : res.routes.length ? chain(res.routes[0]) : h('p.muted', 'No route yet. Go direct or add a link.')));
    });
  }

  function renderOverview() {
    const targets = NW.store.contacts().filter(function (c) { return C.stage(c.stage).rel <= 1 && (c.tier || 'B') !== 'C'; })
      .map(function (c) { return { c: c, sen: NW.seniority.assess(c), res: NW.graph.paths(c.id, 1) }; })
      .sort(function (a, b) { return (a.c.tier || 'B').localeCompare(b.c.tier || 'B') || b.sen.score - a.sen.score; });
    if (!NW.store.contacts().length) { body.appendChild(ui.empty('Add contacts first', 'Paths are found across the people in your network.')); return; }
    body.appendChild(h('p.lede', 'Pick a person or a company above. Or start from the list: your priority targets and the best way in to each.'));
    if (!targets.length) { body.appendChild(h('p.muted', 'No open targets in tiers A and B.')); return; }
    body.appendChild(h('div.table-wrap', h('table.grid', h('thead', h('tr', h('th', 'Target'), h('th', 'Best way in'), h('th', 'Route'), h('th', ''))),
      h('tbody', targets.map(function (t) {
        const r = t.res.routes[0];
        const ground = t.res.direct.filter(function (l) { return l.type !== 'you'; });
        return h('tr', { onclick: function () { st.targetId = t.c.id; st.company = ''; sync(); render(); } },
          h('td', h('div.person', ui.avatar(t.c, 32), h('div', h('span.p-name', t.c.name), h('div.p-role', ui.personLine(t.c))))),
          h('td', r ? 'Through ' + name(r.firstHop) + (r.hops.length > 2 ? ' and ' + U.plural(r.hops.length - 2, 'other') : '') : ground.length ? ground[0].context : h('span.muted', 'Cold. No route yet.')),
          h('td', r ? h('span.route-score', { class: 'score-' + strengthWord(r.score).toLowerCase() }, strengthWord(r.score)) : ground.length ? h('span.route-score.score-thin', 'Direct angle') : ''),
          h('td', ui.tierChip(t.c.tier)));
      })))));
  }

  function render() {
    if (!body) return;
    NW.clear(body);
    const target = st.targetId ? NW.store.contact(st.targetId) : null;
    if (target) renderPerson(target);
    else if (st.company.trim()) renderCompany(st.company.trim());
    else renderOverview();
  }
  function sync() { if (personSel) personSel.value = st.targetId; if (companyIn) companyIn.value = st.company; }

  function mount(root) {
    const people = NW.store.contacts().sort(function (a, b) { return a.name.localeCompare(b.name); }).map(function (c) { return [c.id, c.name + (c.company ? ' · ' + c.company : '')]; });
    personSel = ui.select([['', 'Choose a person']].concat(people), st.targetId, { id: 'p-person', 'aria-label': 'Target person' });
    personSel.addEventListener('change', function () { st.targetId = personSel.value; st.company = ''; sync(); render(); });
    const companies = Array.from(new Set(NW.store.contacts().map(function (c) { return c.company; }).filter(Boolean))).sort();
    const dl = h('datalist', { id: 'p-companies' }, companies.map(function (n) { return h('option', { value: n }); }));
    companyIn = ui.input(st.company, { placeholder: 'or type a company', list: 'p-companies', id: 'p-company', 'aria-label': 'Target company' });
    companyIn.addEventListener('change', function () { st.company = companyIn.value; st.targetId = ''; sync(); render(); });
    body = h('div');
    root.appendChild(h('div.page-head', h('div', h('p.eyebrow', 'Who can get you in'), h('h1', 'Warm paths'))));
    root.appendChild(h('div.toolbar', h('span.tb-label', 'Reach'), personSel, companyIn, dl,
      ui.btn('Clear', function () { st.targetId = ''; st.company = ''; sync(); render(); }, { small: true })));
    root.appendChild(body);
    render();
  }

  NW.views.paths = {
    title: 'Warm paths', mount: mount, update: render, unmount: function () { body = null; personSel = null; companyIn = null; },
    setTarget: function (id) { st.targetId = id; st.company = ''; sync(); render(); },
    setCompany: function (name) { st.company = name; st.targetId = ''; sync(); render(); }
  };
})(window.NW);
