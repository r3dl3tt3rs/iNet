/* Landscape: the firms you track, the firms they deal with, and how they relate, built on demand
   from the store. Nothing here calls Claude; research lives in features/firmlinks.js.
   Sources of relationships, in order of how much to trust them:
   - rec.links: researched (verified, reported or estimated, each with a source) or added by you;
   - profile owners and peers (reported, from the firm profile);
   - people moves: a contact who worked at one tracked firm and now works at another (from your data).
   Firms named only as the other side of a relationship are "market firms": drawn, but not tracked. */
(function (NW) {
  'use strict';
  const C = NW.config, U = NW.util;

  // Generic words that differ between how filings and people write a name ("State Farm Group", "State Farm").
  const GENERIC = /\b(the|inc|incorporated|llc|ltd|limited|plc|corp|corporation|company|companies|co|group|holdings?|insurance|insurers|services|sa|ag|se|nv|bv|gmbh|lp|llp|of america|us|usa)\b/g;
  function core(name) { return U.norm(name).replace(GENERIC, ' ').replace(/\s+/g, ' ').trim(); }

  // One index of every name a tracked firm goes by.
  function index() {
    const byKey = new Map(), byCore = new Map();
    NW.firms.list().forEach(function (f) {
      byKey.set(f.key, f);
      const r = f.rec || {}, id = r.identity || {};
      [f.name, f.key, id.name, id.legalName].concat(r.aliases || []).forEach(function (n) { const c = core(n); if (c && !byCore.has(c)) byCore.set(c, f); });
    });
    return { byKey: byKey, byCore: byCore };
  }
  function resolve(ix, name) {
    const k = C.orgKey(name);
    return ix.byKey.get(k) || ix.byCore.get(core(name)) || null;
  }

  function lines(f) {
    const r = f.rec || {};
    if ((r.lines || []).length) return r.lines;
    return C.ORG_LINES[f.key] || [];
  }
  // Which ring of a lens a firm sits in.
  function layerOf(n, lens) {
    const seg = n.segment || 'other', ls = n.lines || [];
    const inCore = lens.core.indexOf(seg) >= 0 && (!lens.lines || seg !== 'carrier' || !ls.length || ls.some(function (l) { return lens.lines.indexOf(l) >= 0; }));
    if (inCore) return 'core';
    if (seg === 'carrier') return ls.length && ls.every(function (l) { return l === 're'; }) && lens.id !== 're' ? 'capital' : 'carriers';
    if (seg === 'broker' || seg === 'mga') return 'distribution';
    if (seg === 'investor') return 'capital';
    if (seg === 'insurtech') return 'technology';
    if (seg === 'consulting' || seg === 'recruiter') return 'advisors';
    return 'other';
  }

  // "$4.8B (2024)", "about 120", "17,403", "51 to 100 people" -> a number (dollars or people), or null.
  function parseNum(s) {
    s = String(s || '').replace(/,/g, '').toLowerCase();
    const range = /(\d+(?:\.\d+)?)\s*(?:to|-|–)\s*(\d+(?:\.\d+)?)\s*(k|thousand|m|million|bn|b|billion|t|trillion)?/.exec(s);
    const one = /(\d+(?:\.\d+)?)\s*(k|thousand|m|million|bn|b|billion|t|trillion)?/.exec(s);
    const m = range || one;
    if (!m) return null;
    const unit = (range ? m[3] : m[2]) || '';
    const mult = /^t/.test(unit) ? 1e12 : /^(b|bn|billion)$/.test(unit) ? 1e9 : /^m/.test(unit) ? 1e6 : /^(k|thousand)$/.test(unit) ? 1e3 : 1;
    const v = range ? (Number(m[1]) + Number(m[2])) / 2 : Number(m[1]);
    return isFinite(v) ? v * mult : null;
  }
  function fact(f, k) { const p = f && f.rec && f.rec.profile; return p && p.facts && p.facts[k] ? p.facts[k] : null; }

  // ---- market shares -----------------------------------------------------------------------
  function markets() { return (NW.store.state.settings || {}).markets || {}; }
  function market(lensId) { return markets()[lensId] || null; }
  function shareOf(ix, mk, f, name) {
    if (!mk) return null;
    for (let i = 0; i < (mk.rows || []).length; i++) {
      const r = mk.rows[i];
      if (f) { const hit = resolve(ix, r.name); if (hit && hit.key === f.key) return r; }
      else if (name && core(r.name) === core(name)) return r;
    }
    return null;
  }

  // ---- links ----------------------------------------------------------------------------------
  function allLinks(ix) {
    const out = [], seen = new Map();
    function add(l) {
      const t = C.FIRM_LINKS[l.type];
      if (!t || !l.from || !l.to) return;
      const fa = resolve(ix, l.from), fb = resolve(ix, l.to);
      const a = fa ? fa.key : C.orgKey(l.from), b = fb ? fb.key : C.orgKey(l.to);
      if (!a || !b || a === b) return;
      const k = t.undirected ? [a, b].sort().join('~') + '|' + l.type : a + '>' + b + '|' + l.type;
      const prev = seen.get(k);
      const ev = C.LINK_EVIDENCE[l.status] ? l.status : 'reported';
      if (prev) {
        if ((C.LINK_EVIDENCE[ev].rank || 0) > (C.LINK_EVIDENCE[prev.status].rank || 0)) Object.assign(prev, { status: ev, source: l.source, url: l.url });
        if (l.people) prev.people = (prev.people || []).concat(l.people);
        return;
      }
      const row = { id: k, a: a, b: b, aName: fa ? fa.name : l.from, bName: fb ? fb.name : l.to, type: l.type, group: t.group, status: ev,
                    detail: l.detail || '', since: l.since || '', source: l.source || '', url: l.url || '', by: l.by || '', origin: l.origin || '',
                    owner: l.owner || '', linkId: l.id || '', aSeg: l.fromSeg || '', bSeg: l.toSeg || '', people: l.people || null };
      seen.set(k, row); out.push(row);
    }
    NW.firms.list().forEach(function (f) {
      const r = f.rec || {};
      (r.links || []).forEach(function (l) { add(Object.assign({}, l, { owner: f.key, origin: l.by === 'you' ? 'you' : 'research' })); });
      const p = r.profile;
      if (p) {
        (p.owners || []).forEach(function (o) { add({ from: o.name, to: f.name, type: /minority|investor|backer/i.test(o.stake || '') ? 'invested_in' : 'owns', status: 'reported', source: 'Firm profile', url: o.url, since: o.since, detail: o.stake, origin: 'profile', owner: f.key, fromSeg: 'investor' }); });
        (p.peers || []).forEach(function (n) { add({ from: f.name, to: n, type: 'competes_with', status: 'reported', source: 'Firm profile', origin: 'profile', owner: f.key, toSeg: f.segment }); });
      }
    });
    // People moves: tracked firm to tracked firm, from your contacts' careers.
    NW.store.contacts().forEach(function (c) {
      const now = resolve(ix, c.company);
      if (!now) return;
      const done = {};
      (c.career || []).forEach(function (r) {
        const was = r.org && resolve(ix, r.org);
        if (!was || was.key === now.key || done[was.key]) return;
        done[was.key] = 1;
        add({ from: was.name, to: now.name, type: 'talent', status: 'yourdata', source: 'Your contacts', origin: 'contacts', people: [c.id] });
      });
    });
    return out;
  }

  // Guess what kind of firm the far side of a relationship is, when nobody tracks it.
  function guessSeg(l, side) {
    const hint = side === 'a' ? l.aSeg : l.bSeg;
    if (hint && C.SEGMENTS[hint]) return hint;
    switch (l.type) {
      case 'places_with': return side === 'a' ? 'broker' : 'carrier';
      case 'capacity_for': return side === 'a' ? 'carrier' : 'mga';
      case 'reinsures': return 'carrier';
      case 'owns': case 'invested_in': return side === 'a' ? 'investor' : 'other';
      default: return 'other';
    }
  }

  // ---- the graph for one lens ---------------------------------------------------------------
  // opts: { lens, layers: Set, ghosts: bool, groups: Set, minEvidence: rank, q }
  function build(opts) {
    const lens = C.lens(opts.lens), ix = index(), mk = market(lens.id);
    const nodes = new Map();
    NW.firms.list().forEach(function (f) {
      const cov = NW.firms.coverage(f);
      const n = { id: f.key, key: f.key, name: f.name, f: f, segment: f.segment, lines: lines(f), tracked: true, scale: f.scale || null,
                  people: f.people.length, real: cov.real, opps: f.opps.filter(NW.opps.isOpen).length,
                  confirmed: NW.firmid ? NW.firmid.confirmed(f) : false, profiled: !!(f.rec && f.rec.profile) };
      n.layer = layerOf(n, lens);
      n.share = shareOf(ix, mk, f);
      n.revenue = parseNum((fact(f, 'revenue') || {}).value);
      n.employees = parseNum((fact(f, 'employees') || {}).value);
      nodes.set(n.id, n);
    });
    const links = [];
    allLinks(ix).forEach(function (l) {
      if (opts.groups && !opts.groups.has(l.group)) return;
      if ((C.LINK_EVIDENCE[l.status].rank || 0) < (opts.minEvidence || 0)) return;
      [['a', l.a, l.aName], ['b', l.b, l.bName]].forEach(function (x) {
        if (nodes.has(x[1])) return;
        const g = { id: x[1], key: x[1], name: x[2], segment: guessSeg(l, x[0]), lines: C.ORG_LINES[x[1]] || [], tracked: false, ghost: true, people: 0, real: 0, opps: 0,
                    scale: (C.orgInfo(x[2]) || {}).scale || null };
        g.layer = layerOf(g, lens);
        g.share = shareOf(ix, mk, null, x[2]);
        nodes.set(g.id, g);
      });
      links.push(l);
    });
    // Which firms show: tracked firms in the core or a switched-on layer; market firms only when asked for
    // and only when they connect to a firm that shows.
    const show = new Set();
    nodes.forEach(function (n) { if (n.tracked && (n.layer === 'core' || opts.layers.has(n.layer))) show.add(n.id); });
    if (opts.ghosts) {
      links.forEach(function (l) {
        const A = nodes.get(l.a), B = nodes.get(l.b);
        [[A, B], [B, A]].forEach(function (p) { if (p[0].ghost && show.has(p[1].id) && (p[0].layer === 'core' || opts.layers.has(p[0].layer))) show.add(p[0].id); });
      });
    }
    const outNodes = Array.from(nodes.values()).filter(function (n) { return show.has(n.id); });
    const outLinks = links.filter(function (l) { return show.has(l.a) && show.has(l.b); });
    outNodes.forEach(function (n) { n.degree = outLinks.filter(function (l) { return l.a === n.id || l.b === n.id; }).length; });
    return { lens: lens, nodes: outNodes, links: outLinks, market: mk, all: links, ix: ix };
  }

  // Every relationship of one firm, any lens, for the inspector and the firm page.
  function linksOf(key) {
    const ix = index();
    return allLinks(ix).filter(function (l) { return l.a === key || l.b === key; });
  }

  // Treemap rows for a lens: the market's ranking, or the tracked core firms sized by revenue.
  function shareRows(lensId) {
    const lens = C.lens(lensId), ix = index(), mk = market(lens.id);
    if (mk && (mk.rows || []).length) {
      return { kind: 'market', market: mk, rows: mk.rows.map(function (r) { const f = resolve(ix, r.name); return Object.assign({}, r, { f: f || null, key: f ? f.key : C.orgKey(r.name), sym: (f && NW.marketdata.tickerOf(f)) || NW.marketdata.symbol(r.ticker) }); }) };
    }
    const g = build({ lens: lens.id, layers: new Set(), ghosts: false, groups: null, minEvidence: 0 });
    const rows = g.nodes.filter(function (n) { return n.layer === 'core'; }).map(function (n) {
      const fr = fact(n.f, 'revenue') || {};
      return { name: n.name, f: n.f, key: n.key, value: n.revenue, status: fr.status || 'unknown', source: fr.source || '', url: fr.url || '', asOf: fr.asOf || '', sym: NW.marketdata.tickerOf(n.f) };
    });
    return { kind: 'revenue', rows: rows.filter(function (r) { return r.value; }), missing: rows.filter(function (r) { return !r.value; }) };
  }

  NW.landscape = { build: build, linksOf: linksOf, shareRows: shareRows, market: market, markets: markets, lines: lines, layerOf: layerOf,
                   parseNum: parseNum, resolve: function (name) { return resolve(index(), name); }, core: core };
})(window.NW);
