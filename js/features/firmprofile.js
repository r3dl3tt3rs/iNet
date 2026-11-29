/* Firm profile: what a sharp analyst wants to know about a company, researched by Claude on the
   web for the confirmed entity only. Every key fact carries a status (verified, reported,
   estimated, private, unknown), an as-of date and its source, so you know how far to trust it.
   Registry data (GLEIF, Wikidata) fills or cross-checks facts. Facts you correct by hand are kept
   on every refresh. Saved on the firm record as rec.profile. */
(function (NW) {
  'use strict';
  const U = NW.util, C = NW.config;
  const busy = {};
  function running(key) { return !!busy[key]; }

  function s(v, n) { return U.noDash(String(v == null ? '' : v)).trim().slice(0, n || 400); }
  function url(v) { return /^https?:\/\//.test(v || '') ? String(v) : ''; }
  function list(v, n, len) { return (Array.isArray(v) ? v : []).map(function (x) { return s(x, len || 300); }).filter(Boolean).slice(0, n || 6); }
  function fact(v) {
    v = v || {};
    const st = C.FACT_STATUS[v.status] ? v.status : (s(v.value) ? 'reported' : 'unknown');
    return { value: s(v.value, 160), status: st, asOf: s(v.asOf, 20), source: s(v.source, 80), url: url(v.url) };
  }

  function prompt(f) {
    const r = f.rec || {};
    const facts = C.FIRM_FACTS.map(function (x) { return '"' + x[0] + '": FACT (' + x[1].toLowerCase() + ')'; }).join(', ');
    return [
      'You are a sharp strategy and equity analyst. Build a profile of the exact company below from web searches, for a senior insurance and technology executive deciding how to approach it as a candidate or adviser.',
      NW.ai.today(),
      NW.firmid.block(f),
      'Reply with only JSON in this shape:',
      '{"facts": {' + facts + '},',
      ' "about": {"summary": 2 to 3 sentences on what the company does and for whom, "model": one sentence on how it makes money, "offerings": [main products, services or business lines], "customers": who buys from it, "geographies": where it operates},',
      ' "strategy": {"focus": [its current strategic priorities, each one sentence], "tech": one or two sentences on its technology and AI posture, "moves": [{"date": "YYYY-MM" or "YYYY", "text": one sentence on an acquisition, funding round, launch, partnership or restructuring in the last 3 years, "url": source}], "headwinds": [risks or pressures it faces, each one sentence]},',
      ' "leaders": [{"name", "title", "since": "YYYY" or "", "background": under 15 words, "url": source}],',
      ' "owners": [{"name": owner, parent or investor, "stake": "majority", "minority", "lead investor" or "", "since": "YYYY" or "", "url": source}],',
      ' "peers": [up to 6 closest competitors],',
      ' "soWhat": [2 to 3 bullets on what this means for me, using MY CONTEXT: where I could add value, what to probe, what to be careful about]}',
      'FACT is {"value": short text, "status": "verified" | "reported" | "estimated" | "private" | "unknown", "asOf": "YYYY" or "YYYY-MM" the figure applies to, "source": publication or registry name, "url": the page}.',
      'Status rules: "verified" only when the source is official: a company registry, a regulatory or stock-exchange filing, or the company\'s own website or press release. "reported" for credible press or data providers. "estimated" for third-party estimates or ranges; say so in the value, for example "about 120 (LinkedIn)". "private" when the company is private and does not disclose the figure. "unknown" when you could not find it. Ownership: public (with exchange), private equity backed (name the sponsor), venture backed, mutual, family or founder owned, or a subsidiary (name the parent).',
      'Leaders: the current executive team and anyone who would decide on a senior hire, most senior first, at most 10, only people a source shows in the role now. Owners: controlling owners, parents and lead investors only.',
      'Never invent figures, people or dates. An empty list beats a guess. Keep each string short. No em dashes.',
      'MY CONTEXT\n' + [NW.ai.context.me(),
        f.opps.length ? 'Roles I am pursuing there: ' + f.opps.map(function (o) { return (o.title || 'role to be defined') + ' (' + C.oppStage(o.stage).label + ')'; }).join('; ') : '',
        f.people.length ? 'People I track there: ' + f.people.slice(0, 12).map(function (p) { return p.name + ', ' + (p.title || 'role unknown') + ', ' + C.stage(p.stage).label; }).join('; ') : '',
        r.angle ? 'My angle so far: ' + r.angle : '', r.caution ? 'Handle with care: ' + r.caution : ''].filter(Boolean).join('\n')
    ].join('\n\n');
  }

  // Registries outrank the model on the few facts they hold.
  function crossCheck(p, id) {
    const g = id && id.gleif, w = id && id.wd;
    if (w && w.inception) {
      const fd = p.facts.founded;
      if (fd.status === 'unknown') p.facts.founded = { value: w.inception, status: 'reported', asOf: '', source: 'Wikidata', url: w.url };
      else if (String(fd.value).indexOf(w.inception) >= 0) fd.check = 'Matches Wikidata';
      else fd.check = 'Wikidata says ' + w.inception;
    }
    if (w && w.employees && p.facts.employees.status === 'unknown') {
      p.facts.employees = { value: Number(w.employees.value).toLocaleString('en-US'), status: 'reported', asOf: w.employees.asOf, source: 'Wikidata', url: w.url };
    }
    if (g && (g.city || g.country) && p.facts.hq.status !== 'verified') {
      const at = [g.city, g.country].filter(Boolean).join(', ');
      if (p.facts.hq.status === 'unknown') p.facts.hq = { value: at, status: 'verified', asOf: '', source: 'GLEIF registry', url: g.url };
      else p.facts.hq.check = 'GLEIF registers it in ' + at;
    }
    return p;
  }

  async function build(key) {
    const f = NW.firms.get(key);
    if (!f || busy[key]) return null;
    if (!NW.firmid.confirmed(f)) throw { code: 'unconfirmed' };
    if (!NW.ai.ready()) throw { code: 'no_key' };
    if (!NW.device.get().searchOn) throw { code: 'search_off' };
    busy[key] = true; NW.emit('firmprofile', key);
    try {
      const r = await NW.ai.searchJson(prompt(f), { feature: 'firmprofile', maxUses: 8, rounds: 8, maxTokens: 16000 });
      const j = (r.data && typeof r.data === 'object' && !Array.isArray(r.data)) ? r.data : {};
      const a = j.about || {}, st = j.strategy || {};
      const p = {
        asOf: U.today(), searches: r.searches, repaired: r.repaired, facts: {},
        about: { summary: s(a.summary, 700), model: s(a.model, 300), offerings: list(a.offerings, 8, 120), customers: s(a.customers, 300), geographies: s(a.geographies, 200) },
        strategy: { focus: list(st.focus, 5), tech: s(st.tech, 400), headwinds: list(st.headwinds, 4),
          moves: (Array.isArray(st.moves) ? st.moves : []).map(function (m) { return { date: s(m && m.date, 10), text: s(m && m.text, 300), url: url(m && m.url) }; }).filter(function (m) { return m.text; }).slice(0, 8) },
        leaders: (Array.isArray(j.leaders) ? j.leaders : []).map(function (l) { return { name: s(l && l.name, 80), title: s(l && l.title, 120), since: s(l && l.since, 10), background: s(l && l.background, 140), url: url(l && l.url) }; }).filter(function (l) { return l.name && l.title; }).slice(0, 10),
        owners: (Array.isArray(j.owners) ? j.owners : []).map(function (o) { return { name: s(o && o.name, 100), stake: s(o && o.stake, 40), since: s(o && o.since, 10), url: url(o && o.url) }; }).filter(function (o) { return o.name; }).slice(0, 6),
        peers: list(j.peers, 6, 80),
        soWhat: list(j.soWhat, 3, 400)
      };
      C.FIRM_FACTS.forEach(function (x) { p.facts[x[0]] = fact((j.facts || {})[x[0]]); });
      crossCheck(p, NW.firmid.get(f));
      const saved = U.clone(NW.firms.ensure(key));
      const old = (saved.profile && saved.profile.facts) || {};
      Object.keys(old).forEach(function (k) { if (old[k] && old[k].by === 'you') p.facts[k] = old[k]; });   // your corrections stay
      saved.profile = p;
      saved.lastChecked = saved.lastChecked || U.today();
      NW.store.setSource('Firm profile'); await NW.store.saveFirm(saved); NW.store.setSource(null);
      return p;
    } finally { busy[key] = false; NW.emit('firmprofile', key); }
  }

  // A hand correction to one fact.
  async function setFact(key, k, v) {
    const saved = U.clone(NW.firms.ensure(key));
    saved.profile = saved.profile || { asOf: '', facts: {} };
    saved.profile.facts = saved.profile.facts || {};
    saved.profile.facts[k] = v ? Object.assign(fact(v), { by: 'you', at: U.today() }) : fact({});
    await NW.store.saveFirm(saved);
  }

  // Leaders matched to people already in I-Net, by name.
  function match(leader, f) {
    const n = U.norm(leader.name);
    return (f.people || []).find(function (p) { return U.norm(p.name) === n; }) ||
           NW.store.contacts().find(function (p) { return U.norm(p.name) === n; }) || null;
  }

  NW.firmprofile = { build: build, running: running, setFact: setFact, match: match, prompt: prompt };
})(window.NW);
