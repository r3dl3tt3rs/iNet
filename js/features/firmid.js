/* Firm identity: which real company a firm name means. Many names are shared ("Ode", "Apex",
   "Summit"), so before I-Net researches a firm it pins down the exact entity: legal name, website
   domain, headquarters and, where they exist, public identifiers. Claude proposes candidates from
   the web and from what you know (your contacts' titles and email domains, your opportunities).
   Open registries then check them: GLEIF (the global Legal Entity Identifier index) and Wikidata.
   A firm confirms itself only on strong evidence; otherwise the firm page asks you to choose.
   Once confirmed, every firm prompt carries the identity and is told to ignore namesakes. */
(function (NW) {
  'use strict';
  const U = NW.util, C = NW.config;
  const GLEIF = 'https://api.gleif.org/api/v1/lei-records/';
  const WIKIDATA = 'https://www.wikidata.org/w/api.php';
  const FREEMAIL = /^(gmail|googlemail|yahoo|ymail|hotmail|outlook|live|msn|icloud|me|mac|aol|proton|protonmail|pm|gmx|mail|yandex|zoho|comcast|verizon|att)\./;
  const busy = {};

  function rec(f) { return (f && f.rec) || {}; }
  function get(f) { return rec(f).identity || null; }
  function status(f) { const id = get(f); return id ? id.status : 'none'; }        // none | candidates | confirmed
  function confirmed(f) { return status(f) === 'confirmed'; }
  function running(key) { return !!busy[key]; }

  function domainOf(s) {
    s = String(s || '').trim().toLowerCase();
    if (!s) return '';
    if (s.indexOf('@') >= 0) s = s.split('@').pop();
    return s.replace(/^[a-z]+:\/\//, '').replace(/^www\./, '').split(/[\/?#:]/)[0];
  }
  // Legal suffixes and punctuation stripped, so "Ode with Anthropic, Inc." matches "Ode with Anthropic".
  function core(name) {
    return U.norm(name).replace(/\b(incorporated|inc|llc|l l c|ltd|limited|plc|corp|corporation|company|co|group|holdings?|s ?a|ag|gmbh|lp|llp|nv|bv|sarl|sas)\b/g, ' ').replace(/\s+/g, ' ').trim();
  }
  function sameName(a, b) {
    const x = core(a), y = core(b);
    return !!x && !!y && (x === y || x.indexOf(y) >= 0 || y.indexOf(x) >= 0);
  }
  // Work email domains of the people you track at the firm: the strongest local evidence there is.
  function emailDomains(f) {
    const out = {};
    (f.people || []).forEach(function (p) { const d = domainOf(p.email); if (d && !FREEMAIL.test(d + '.')) out[d] = (out[d] || 0) + 1; });
    return out;
  }

  // ---- open registries ---------------------------------------------------------------
  async function getJson(url) {
    const res = await fetch(url, { headers: { accept: 'application/json' } });
    if (!res.ok) throw new Error('HTTP ' + res.status);
    return res.json();
  }
  async function gleif(lei) {
    if (!/^[A-Z0-9]{20}$/.test(lei || '')) return null;
    try {
      const j = await getJson(GLEIF + lei);
      const e = j && j.data && j.data.attributes && j.data.attributes.entity;
      if (!e) return null;
      const addr = e.headquartersAddress || e.legalAddress || {};
      return { lei: lei, legalName: (e.legalName && e.legalName.name) || '', jurisdiction: e.jurisdiction || '', status: e.status || '',
               city: addr.city || '', country: addr.country || '', created: (e.creationDate || '').slice(0, 10),
               url: 'https://search.gleif.org/#/record/' + lei };
    } catch (err) { return { lei: lei, error: true }; }
  }
  function wdTime(claim) { const v = claim && claim.mainsnak && claim.mainsnak.datavalue && claim.mainsnak.datavalue.value; return v && v.time ? v.time.replace(/^\+/, '').slice(0, 4) : ''; }
  function wdString(claim) { const v = claim && claim.mainsnak && claim.mainsnak.datavalue && claim.mainsnak.datavalue.value; return typeof v === 'string' ? v : ''; }
  async function wikidata(qid) {
    if (!/^Q\d+$/.test(qid || '')) return null;
    try {
      const j = await getJson(WIKIDATA + '?action=wbgetentities&format=json&origin=*&props=labels|claims&languages=en&ids=' + qid);
      const e = j && j.entities && j.entities[qid];
      if (!e || e.missing != null) return null;
      const cl = e.claims || {};
      // Employees: the most recent figure that carries a date.
      let emp = null;
      (cl.P1128 || []).forEach(function (c) {
        const v = c.mainsnak && c.mainsnak.datavalue && c.mainsnak.datavalue.value;
        const q = c.qualifiers && c.qualifiers.P585 && c.qualifiers.P585[0] && c.qualifiers.P585[0].datavalue;
        const when = q ? String(q.value.time).replace(/^\+/, '').slice(0, 4) : '';
        if (v && v.amount && (!emp || when > emp.asOf)) emp = { value: String(Math.round(Number(v.amount))), asOf: when };
      });
      return { qid: qid, label: (e.labels && e.labels.en && e.labels.en.value) || '',
               websites: (cl.P856 || []).map(wdString).filter(Boolean).map(domainOf),
               inception: wdTime((cl.P571 || [])[0]), lei: wdString((cl.P1278 || [])[0]), employees: emp,
               url: 'https://www.wikidata.org/wiki/' + qid };
    } catch (err) { return { qid: qid, error: true }; }
  }

  // What the registries and your own data say about one candidate.
  async function verify(cand, f) {
    const checks = [];
    const mails = emailDomains(f);
    if (cand.domain && mails[cand.domain]) checks.push({ ok: true, src: 'Your contacts', text: U.plural(mails[cand.domain], 'contact') + ' there use @' + cand.domain });
    const [g, w] = await Promise.all([gleif(cand.lei), wikidata(cand.wikidata)]);
    if (g && !g.error) {
      const ok = sameName(g.legalName, cand.legalName || cand.name);
      checks.push({ ok: ok, src: 'GLEIF', text: ok ? 'LEI ' + g.lei + ' is registered to ' + g.legalName + (g.city ? ', ' + g.city : '') : 'LEI ' + g.lei + ' belongs to ' + g.legalName + ', a different name', url: g.url });
      cand.gleif = g;
    } else if (g && g.error) checks.push({ ok: null, src: 'GLEIF', text: 'Could not reach GLEIF to check the LEI' });
    if (w && !w.error) {
      const site = cand.domain && w.websites.indexOf(cand.domain) >= 0;
      const leiOk = cand.lei && w.lei === cand.lei;
      checks.push({ ok: site || leiOk ? true : (w.websites.length ? false : null), src: 'Wikidata',
        text: site ? 'Wikidata lists ' + cand.domain + ' as the official website' : leiOk ? 'Wikidata lists the same LEI' : w.websites.length ? 'Wikidata lists a different website: ' + w.websites[0] : 'Wikidata entry ' + w.label + ' has no website to compare', url: w.url });
      cand.wd = w;
    }
    cand.checks = checks;
    return cand;
  }

  function clean(c) {
    c = c || {};
    const s = function (v, n) { return U.noDash(String(v == null ? '' : v)).trim().slice(0, n || 200); };
    return { name: s(c.name, 120), legalName: s(c.legalName, 160), domain: domainOf(c.domain), hq: s(c.hq, 120), founded: s(c.founded, 12),
             oneLine: s(c.oneLine, 220), segment: C.SEGMENTS[c.segment] ? c.segment : '', lei: /^[A-Z0-9]{20}$/.test(c.lei || '') ? c.lei : '',
             ticker: s(c.ticker, 24), wikidata: /^Q\d+$/.test(c.wikidata || '') ? c.wikidata : '', linkedin: /^https?:\/\//.test(c.linkedin || '') ? c.linkedin : '',
             evidence: s(c.evidence, 300), confidence: Math.max(0, Math.min(1, Number(c.confidence) || 0)) };
  }

  function knownBlock(f, hint) {
    const r = rec(f), mails = Object.keys(emailDomains(f));
    return [
      'NAME: ' + f.name,
      (r.aliases || []).length ? 'Also written as: ' + r.aliases.join(', ') : '',
      'Category I filed it under (may be wrong): ' + ((C.SEGMENTS[f.segment] || {}).label || 'Other'),
      r.hq ? 'Headquarters I noted: ' + r.hq : '',
      r.ownership ? 'Ownership I noted: ' + r.ownership : '',
      f.people.length ? 'People I track there: ' + f.people.slice(0, 12).map(function (p) { return p.name + ' (' + (p.title || 'role unknown') + ')'; }).join('; ') : '',
      mails.length ? 'Work email domains of my contacts there: ' + mails.join(', ') : '',
      f.opps.length ? 'Roles I am pursuing there: ' + f.opps.map(function (o) { return o.title || 'role to be defined'; }).join('; ') : '',
      r.angle ? 'My notes: ' + String(r.angle).slice(0, 400) : '',
      hint ? 'I SAY IT IS: ' + hint : ''
    ].filter(Boolean).join('\n');
  }

  // Ask Claude who this is, check the answers, and confirm on its own only when the evidence is strong.
  async function identify(key, opts) {
    opts = opts || {};
    const f = NW.firms.get(key);
    if (!f || busy[key]) return null;
    if (!NW.ai.ready()) throw { code: 'no_key' };
    busy[key] = true; NW.emit('firmid', key);
    try {
      const prompt = [
        'Work out exactly which real company I mean by the name below. Many company names are shared, so check carefully: use web searches and everything I know about it.',
        NW.ai.today(),
        knownBlock(f, opts.hint),
        'Reply with only JSON: {"candidates": [{"name": common name, "legalName": registered legal name, "domain": main website domain such as "example.com", "hq": "City, Country", "founded": "YYYY" or "", "oneLine": what the company does in under 20 words, "segment": one of ' + JSON.stringify(Object.keys(C.SEGMENTS)) + ', "lei": its 20-character Legal Entity Identifier or "", "ticker": "EXCHANGE:SYMBOL" or "", "wikidata": its Wikidata item id such as "Q42" or "", "linkedin": its LinkedIn company page URL or "", "evidence": one sentence on why it does or does not fit what I know, "confidence": 0 to 1 that this is the company I mean}], "doubt": "" or one sentence on what remains ambiguous}.',
        'Put the best match first, then up to 3 other companies with the same or a similar name that I could plausibly mean. Judge fit against my contacts, their email domains and the roles I am pursuing, not against the category I filed, which may be wrong.',
        'Never invent identifiers. Leave a field empty unless a page you found shows it. No em dashes.'
      ].join('\n\n');
      const r = await NW.ai.searchJson(prompt, { feature: 'firmid', maxUses: 4, maxTokens: 6000 });
      const j = (r.data && typeof r.data === 'object') ? r.data : {};
      let cands = (Array.isArray(j.candidates) ? j.candidates : []).map(clean).filter(function (c) { return c.name || c.legalName; }).slice(0, 4);
      cands = await Promise.all(cands.map(function (c) { return verify(c, f); }));
      cands.sort(function (a, b) { return b.confidence - a.confidence; });
      const top = cands[0], next = cands[1];
      const anyOk = top && top.checks.some(function (k) { return k.ok === true; });
      const anyBad = top && top.checks.some(function (k) { return k.ok === false; });
      // Strong = one clear winner, a website, at least one independent check passing and none failing.
      const strong = !!top && top.domain && top.confidence >= 0.85 && (!next || next.confidence < 0.4) && anyOk && !anyBad && !opts.hint;
      const saved = U.clone(NW.firms.ensure(key));
      const prev = saved.identity && saved.identity.status === 'confirmed' ? saved.identity : null;
      if (strong && !prev) saved.identity = identityFrom(top, 'auto');
      else saved.identity = Object.assign({}, prev || {}, { status: prev ? 'confirmed' : 'candidates', candidates: cands, doubt: U.noDash(String(j.doubt || '')).slice(0, 300), checkedAt: U.today() });
      NW.store.setSource('Firm identity'); await NW.store.saveFirm(saved); NW.store.setSource(null);
      return saved.identity;
    } finally { busy[key] = false; NW.emit('firmid', key); }
  }

  function identityFrom(c, by) {
    return { status: 'confirmed', by: by, confirmedAt: U.today(), checkedAt: U.today(),
             name: c.name, legalName: c.legalName, domain: c.domain, hq: c.hq, founded: c.founded, oneLine: c.oneLine, segment: c.segment,
             lei: c.lei, ticker: c.ticker, wikidata: c.wikidata, linkedin: c.linkedin, evidence: c.evidence, checks: c.checks || [],
             gleif: c.gleif && !c.gleif.error ? c.gleif : null, wd: c.wd && !c.wd.error ? c.wd : null, candidates: [], doubt: '' };
  }

  // You pick a candidate (or type the facts). The legal name becomes an alias so mentions match.
  async function confirm(key, cand, opts) {
    opts = opts || {};
    const saved = U.clone(NW.firms.ensure(key));
    saved.identity = identityFrom(cand, 'you');
    if (opts.segment && C.SEGMENTS[cand.segment]) saved.segment = cand.segment;
    const names = [cand.legalName, cand.name].filter(function (n) { return n && C.orgKey(n) !== key; });
    saved.aliases = Array.from(new Set((saved.aliases || []).concat(names)));
    NW.store.setSource('Firm identity'); await NW.store.saveFirm(saved); NW.store.setSource(null);
    return saved.identity;
  }
  async function reset(key) {
    const saved = U.clone(NW.firms.ensure(key));
    saved.identity = null;
    await NW.store.saveFirm(saved);
  }

  // The identity block every firm prompt carries.
  function block(f) {
    const id = get(f);
    if (!id || id.status !== 'confirmed') {
      return 'COMPANY: ' + f.name + ' (' + ((C.SEGMENTS[f.segment] || {}).label || 'insurance') + ')' + (rec(f).hq ? '. HQ: ' + rec(f).hq : '');
    }
    return [
      'EXACT COMPANY (confirmed by me; report only on this entity and leave out anything about a different company with a similar name):',
      'Name: ' + (id.name || f.name) + (id.legalName ? '; legal name ' + id.legalName : ''),
      id.domain ? 'Website: ' + id.domain : '',
      id.hq ? 'Headquarters: ' + id.hq : '',
      id.oneLine ? 'What it does: ' + id.oneLine : '',
      [id.lei ? 'LEI ' + id.lei : '', id.ticker ? 'ticker ' + id.ticker : '', id.wikidata ? 'Wikidata ' + id.wikidata : ''].filter(Boolean).join(', ')
    ].filter(Boolean).join('\n');
  }

  NW.firmid = { get: get, status: status, confirmed: confirmed, running: running, identify: identify, confirm: confirm, reset: reset,
                block: block, verify: verify, clean: clean, domainOf: domainOf, sameName: sameName, gleif: gleif, wikidata: wikidata };
})(window.NW);
