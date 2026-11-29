/* Research for the Landscape. Two jobs, both on your Claude key with web search:
   - map(key): one firm's business relationships with other firms (distribution, reinsurance, clients
     and vendors, ownership and deals, partnerships), each with an evidence level and a source, plus
     the lines of business it writes. Saved on the firm as rec.links (your own links are kept).
   - market(lensId): the market-share ranking that sizes the boxes in the Market share view, from the
     most official source for that market. Saved in settings.markets[lensId].
   many(keys) maps several firms one at a time, so Stop or a failure loses nothing. */
(function (NW) {
  'use strict';
  const U = NW.util, C = NW.config, ui = NW.ui;
  // kind: 'map' (relationships) or 'profile'. last: what happened to each firm in the last batch, so nothing is skipped silently.
  const run = { active: false, stop: false, done: 0, total: 0, current: '', found: 0, kind: '', last: null };
  const busy = {};

  function s(v, n) { return U.noDash(String(v == null ? '' : v)).trim().slice(0, n || 200); }
  function url(v) { return /^https?:\/\//.test(v || '') ? String(v) : ''; }
  function ev(v) { return ['verified', 'reported', 'estimated'].indexOf(v) >= 0 ? v : 'reported'; }

  function ready() {
    if (!NW.ai.ready()) throw { code: 'no_key' };
    if (!NW.device.get().searchOn) throw { code: 'search_off' };
  }

  async function map(key, quiet) {
    let f = NW.firms.get(key);
    if (!f || busy[key]) return 0;
    ready();
    if (!NW.firmid.confirmed(f)) {
      await NW.firmid.identify(key);
      f = NW.firms.get(key);
      if (!NW.firmid.confirmed(f)) throw { code: 'unconfirmed' };
    }
    busy[key] = true; NW.emit('landscape', key);
    try {
      const tracked = NW.firms.list().filter(function (x) { return x.key !== key; }).map(function (x) { return x.name; }).slice(0, 120);
      const prompt = [
        'Map the business relationships of the exact company below with other firms in the insurance market, using web searches.',
        NW.ai.today(),
        NW.firmid.block(f),
        'Relationship types, read as "from TYPE to": places_with (a broker or agency places business with a carrier), capacity_for (a carrier provides underwriting capacity to an MGA or program), reinsures (a reinsurer reinsures a carrier), serves (a software vendor, data provider or consultancy serves a client), owns (a parent or private equity owner controls the company), invested_in (a minority or venture investor backs it), acquired (one firm acquired another; give the year), partners_with (a named alliance or joint venture).',
        'Look first for relationships with these firms I track: ' + (tracked.join('; ') || 'none') + '. Then add the most significant others: its owners and investors, acquisitions in the last five years, its largest carrier, distribution or reinsurance partners, and its major technology vendors and named clients.',
        'Reply with only JSON: {"lines": the lines of business it writes if it is an insurer, from ' + JSON.stringify(Object.keys(C.LINES)) + ', else [], "relationships": [{"from": firm name, "type": one of the types, "to": firm name, "otherSegment": the other firm\'s kind, one of ' + JSON.stringify(Object.keys(C.SEGMENTS)) + ', "detail": under 15 words, "since": "YYYY" or "", "status": "verified" | "reported" | "estimated", "source": publication or company name, "url": the page}]}.',
        'One side of every relationship is the company above. Status: "verified" only when the source is official: a regulatory or exchange filing, or an announcement by one of the two firms; "reported" for credible trade press; "estimated" when you infer it. At most 25 relationships, the most significant first. Never invent a relationship; leave out anything you cannot tie to a source. No em dashes.'
      ].join('\n\n');
      const r = await NW.ai.searchJson(prompt, { feature: 'firmlinks', maxUses: 6, rounds: 6, maxTokens: 8000 });
      const j = r.data && typeof r.data === 'object' ? r.data : {};
      const me = NW.landscape.core(f.name);
      const rows = (Array.isArray(j.relationships) ? j.relationships : []).slice(0, 25).map(function (x) {
        x = x || {};
        const type = C.FIRM_LINKS[x.type] && x.type !== 'talent' && x.type !== 'competes_with' ? x.type : '';
        const from = s(x.from, 120), to = s(x.to, 120);
        if (!type || !from || !to) return null;
        const fromMe = NW.landscape.resolve(from) ? NW.landscape.resolve(from).key === key : NW.landscape.core(from) === me;
        const other = C.SEGMENTS[x.otherSegment] ? x.otherSegment : '';
        return { id: U.uid('fl'), from: from, type: type, to: to, fromSeg: fromMe ? f.segment : other, toSeg: fromMe ? other : f.segment,
                 detail: s(x.detail, 160), since: s(x.since, 10), status: ev(x.status), source: s(x.source, 80), url: url(x.url), by: 'research', foundAt: U.today() };
      }).filter(Boolean);
      const saved = U.clone(NW.firms.ensure(key));
      saved.links = (saved.links || []).filter(function (l) { return l.by === 'you'; }).concat(rows);
      saved.linksAt = U.today();
      const ls = (Array.isArray(j.lines) ? j.lines : []).filter(function (l) { return C.LINES[l]; });
      if (ls.length && !saved.linesByYou) saved.lines = ls;
      NW.store.setSource('Firm relationships'); await NW.store.saveFirm(saved); NW.store.setSource(null);
      if (!quiet) ui.toast(U.plural(rows.length, 'relationship') + ' mapped for ' + f.name);
      return rows.length;
    } finally { busy[key] = false; NW.emit('landscape', key); }
  }

  async function market(lensId) {
    const lens = C.lens(lensId);
    if (!lens.market || busy['market:' + lensId]) return null;
    ready();
    busy['market:' + lensId] = true; NW.emit('landscape');
    try {
      const m = lens.market;
      const prompt = [
        'Find the latest market-share ranking for this market, using web searches. ' + NW.ai.today(),
        'MARKET: ' + m.label + '. MEASURE: ' + m.metric + '. SOURCE GUIDANCE: ' + m.guide,
        'Reply with only JSON: {"year": "YYYY" the data covers, "scope": short description such as "US, group level", "totalUsdM": the whole market in US dollar millions or null, "source": the publisher, "url": the page, "status": "verified" if the figures come straight from regulatory filings or an official statistical body, "reported" if from a ranking that compiles filings, "estimated" otherwise, "rows": [{"name": group name as published, "valueUsdM": number in US dollar millions, "share": percent of the whole market as a number, "rank": number, "ticker": the US stock ticker of the listed parent as "EXCHANGE:SYMBOL", or "" for mutuals, private firms and firms listed only abroad}]}.',
        'The top 25, largest first, all from the same source and year. Never mix sources or invent figures. If you cannot find a ranking, reply {"rows": []}. No em dashes.'
      ].join('\n\n');
      const r = await NW.ai.searchJson(prompt, { feature: 'market', maxUses: 4, rounds: 5, maxTokens: 6000 });
      const j = r.data && typeof r.data === 'object' ? r.data : {};
      const rows = (Array.isArray(j.rows) ? j.rows : []).map(function (x, i) {
        x = x || {};
        const v = Number(x.valueUsdM), sh = Number(x.share);
        return { name: s(x.name, 100), value: isFinite(v) && v > 0 ? v * 1e6 : null, share: isFinite(sh) && sh > 0 ? sh : null, rank: Number(x.rank) || i + 1, ticker: s(x.ticker, 24) };
      }).filter(function (x) { return x.name && (x.value || x.share); }).slice(0, 25);
      const total = Number(j.totalUsdM) > 0 ? Number(j.totalUsdM) * 1e6 : null;
      // Fill a missing share from the total, or a missing value from the share.
      rows.forEach(function (x) { if (!x.share && x.value && total) x.share = Math.round(x.value / total * 1000) / 10; if (!x.value && x.share && total) x.value = x.share / 100 * total; });
      const data = { asOf: U.today(), label: m.label, metric: m.metric, year: s(j.year, 10), scope: s(j.scope, 80), total: total,
                     source: s(j.source, 100), url: url(j.url), status: ev(j.status), rows: rows };
      const all = Object.assign({}, NW.landscape.markets());
      all[lens.id] = data;
      await NW.store.saveSettings({ markets: all });
      return data;
    } finally { busy['market:' + lensId] = false; NW.emit('landscape'); }
  }

  // One firm at a time. Every firm ends in the report: done, needs you to confirm which company it is, or failed (with why).
  const FATAL = ['no_key', 'bad_key', 'no_credit', 'browser_blocked', 'offline', 'search_off'];
  async function many(keys, kind) {
    if (run.active) return;
    kind = kind || 'map';
    const last = { kind: kind, at: U.today(), done: [], confirm: [], failed: [], notRun: [] };
    Object.assign(run, { active: true, stop: false, done: 0, total: keys.length, current: '', found: 0, kind: kind, last: last });
    NW.emit('landscape');
    let stopAt = keys.length;
    for (let i = 0; i < keys.length; i++) {
      if (run.stop) { stopAt = i; break; }
      const f = NW.firms.get(keys[i]);
      const name = f ? f.name : keys[i];
      run.current = name;
      NW.emit('landscape');
      try {
        if (kind === 'profile') {
          let g = NW.firms.get(keys[i]);
          if (!NW.firmid.confirmed(g)) { await NW.firmid.identify(keys[i]); g = NW.firms.get(keys[i]); }
          if (!NW.firmid.confirmed(g)) throw { code: 'unconfirmed' };
          await NW.firmprofile.build(keys[i]);
          last.done.push({ key: keys[i], name: name });
        } else {
          const n = await map(keys[i], true);
          run.found += n;
          last.done.push({ key: keys[i], name: name, n: n });
        }
      } catch (e) {
        if (e && e.code === 'unconfirmed') last.confirm.push({ key: keys[i], name: name });
        else last.failed.push({ key: keys[i], name: name, why: e && e.code === 'search_off' ? 'web search is off in Settings' : NW.ai.copyFor(e) });
        if (FATAL.indexOf(e && e.code) >= 0) { stopAt = i + 1; break; }
      }
      run.done = i + 1;
    }
    keys.slice(stopAt).forEach(function (k) { const f = NW.firms.get(k); last.notRun.push({ key: k, name: f ? f.name : k }); });
    run.active = false; run.current = '';
    NW.emit('landscape');
    const bits = [(kind === 'profile' ? 'Profiles built: ' : 'Mapped: ') + last.done.length + (kind === 'map' ? ' (' + U.plural(run.found, 'relationship') + ')' : '')];
    if (last.confirm.length) bits.push(last.confirm.length + ' need you to confirm which company');
    if (last.failed.length) bits.push(last.failed.length + ' failed');
    if (last.notRun.length) bits.push(last.notRun.length + ' not run');
    ui.toast(bits.join(' · ') + '. Details in the Landscape panel.', last.failed.length ? 'crit' : '');
  }

  // Your own relationship between two firms.
  async function addLink(ownerKey, link) {
    const saved = U.clone(NW.firms.ensure(ownerKey));
    saved.links = (saved.links || []).concat([Object.assign({ id: U.uid('fl'), by: 'you', status: 'yours', foundAt: U.today() }, link)]);
    await NW.store.saveFirm(saved);
  }
  async function removeLink(ownerKey, id) {
    const saved = U.clone(NW.firms.ensure(ownerKey));
    saved.links = (saved.links || []).filter(function (l) { return l.id !== id; });
    await NW.store.saveFirm(saved);
  }
  async function setLines(key, lines) {
    const saved = U.clone(NW.firms.ensure(key));
    saved.lines = lines; saved.linesByYou = true;
    await NW.store.saveFirm(saved);
  }
  // Start tracking a firm that so far only appears as the other side of a relationship.
  async function track(name, segment) {
    const key = C.orgKey(name);
    if (NW.firms.get(key)) return key;
    await NW.store.saveFirm({ id: 'f_' + (U.slug(key) || U.uid('x')), key: key, name: name, segment: segment || 'other', aliases: [], developments: [] });
    return key;
  }

  NW.firmlinks = { map: map, market: market, many: many, profiles: function (keys) { return many(keys, 'profile'); }, state: run, stop: function () { run.stop = true; }, running: function (k) { return !!busy[k]; },
                   addLink: addLink, removeLink: removeLink, setLines: setLines, track: track };
})(window.NW);
