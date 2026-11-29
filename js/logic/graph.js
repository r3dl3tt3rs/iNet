/* The network as a graph.
   Nodes: you plus every contact. Links come from three places:
     1. links you (or Claude) recorded            -> solid
     2. links inferred from the data: same company now, shared past employer, same school -> dashed
     3. your own relationship with each contact, from its stage and warmth
   paths() finds who can introduce you to a target, strongest route first. */
(function (NW) {
  'use strict';
  const C = NW.config, U = NW.util;

  function mePerson() {
    const me = NW.store.settings().me;
    return { id: 'me', isMe: true, name: me.name || 'You', title: me.title, company: me.company, segment: 'consulting',
             career: me.career || [], education: me.education || [], location: me.location };
  }
  function people() { return [mePerson()].concat(NW.store.contacts()); }

  function years(r) {
    const a = parseInt(r.from, 10), b = parseInt(r.to, 10);
    if (!a) return null;
    return [a, b || new Date().getFullYear()];
  }
  function profile(p) {
    const cur = C.orgKey(p.company);
    const orgs = new Map(); // key -> {name, spans[], current}
    function add(name, span, current) {
      const k = C.orgKey(name);
      if (!k) return;
      if (!orgs.has(k)) orgs.set(k, { name: name, spans: [], current: false });
      const o = orgs.get(k);
      if (span) o.spans.push(span);
      if (current) o.current = true;
    }
    if (cur) add(p.company, null, true);
    (p.career || []).forEach(function (r) { add(r.org, years(r), !r.to && C.orgKey(r.org) === cur); });
    const schools = new Map();
    (p.education || []).forEach(function (e) { const k = C.orgKey(e.school); if (k) schools.set(k, e.school); });
    return { cur: cur, orgs: orgs, schools: schools };
  }
  function overlap(a, b) {
    for (let i = 0; i < a.length; i++) for (let j = 0; j < b.length; j++) {
      if (a[i][0] <= b[j][1] && b[j][0] <= a[i][1]) return true;
    }
    return false;
  }

  function inferred(list) {
    const out = [];
    const prof = list.map(profile);
    for (let i = 0; i < list.length; i++) for (let j = i + 1; j < list.length; j++) {
      const A = prof[i], B = prof[j], a = list[i].id, b = list[j].id;
      if (A.cur && A.cur === B.cur) {
        out.push({ id: a + '|' + b + '|colleague', a: a, b: b, type: 'colleague', strength: 3, derived: true, context: 'Both at ' + list[i].company + ' now' });
      } else {
        A.orgs.forEach(function (oa, k) {
          const ob = B.orgs.get(k);
          if (!ob) return;
          const both = oa.spans.length && ob.spans.length;
          const same = both && overlap(oa.spans, ob.spans);
          if (both && !same && !oa.current && !ob.current) { /* different eras: still shared ground, weaker */ }
          out.push({ id: a + '|' + b + '|shared_employer|' + k, a: a, b: b, type: 'shared_employer', strength: same ? 3 : 2, derived: true,
                     context: 'Both worked at ' + oa.name + (same ? ' in overlapping years' : '') });
        });
      }
      A.schools.forEach(function (name, k) {
        if (B.schools.has(k)) out.push({ id: a + '|' + b + '|alumni|' + k, a: a, b: b, type: 'alumni', strength: 1, derived: true, context: 'Both attended ' + name });
      });
    }
    return out;
  }

  function youLinks() {
    const out = [];
    NW.store.contacts().forEach(function (c) {
      const rel = C.stage(c.stage).rel;
      if (!rel) return;
      const h = NW.health.forContact(c);
      const strength = U.clamp(rel + (h.warmth >= 60 ? 1 : 0), 1, 5);
      out.push({ id: 'me|' + c.id + '|you', a: 'me', b: c.id, type: 'you', strength: strength, derived: false,
                 context: C.stage(c.stage).label + (h.lastTouch ? ', last contact ' + U.ago(h.lastTouch.date) : '') });
    });
    return out;
  }

  function build(opts) {
    opts = opts || {};
    const list = people();
    const ids = new Set(list.map(function (p) { return p.id; }));
    let links = NW.store.edges().filter(function (e) { return ids.has(e.a) && ids.has(e.b) && e.a !== e.b; }).map(function (e) {
      return Object.assign({ strength: (C.EDGE_TYPES[e.type] || {}).strength || 3, derived: false }, e);
    });
    links = links.concat(youLinks());
    if (opts.derived !== false) {
      const have = new Set(links.map(function (l) { return [l.a, l.b].sort().join('|'); }));
      inferred(list).forEach(function (l) {
        // An explicit colleague-type link between the same two people replaces the inferred one.
        const key = [l.a, l.b].sort().join('|');
        const explicitSame = links.some(function (x) { return !x.derived && x.type !== 'you' && [x.a, x.b].sort().join('|') === key && l.type === 'colleague'; });
        if (!explicitSame) links.push(l);
        have.add(key);
      });
    }
    return { nodes: list, links: links };
  }

  function neighbors(id, g) {
    g = g || build();
    return g.links.filter(function (l) { return l.a === id || l.b === id; }).map(function (l) {
      return { link: l, otherId: l.a === id ? l.b : l.a };
    });
  }

  // Human-readable shared ground between you and a contact (employers, schools).
  function sharedGround(contactId) {
    const g = build();
    return g.links.filter(function (l) { return l.derived && ((l.a === 'me' && l.b === contactId) || (l.b === 'me' && l.a === contactId)); })
      .map(function (l) { return l.context; });
  }

  function cost(l) { return (6 - U.clamp(l.strength || 3, 1, 5)) + (l.derived && l.type !== 'colleague' ? 1 : 0); }

  // Best link between two nodes when several exist.
  function bestLink(links) { return links.slice().sort(function (x, y) { return cost(x) - cost(y); })[0]; }

  function adjacency(g, skip) {
    const adj = new Map();
    g.links.forEach(function (l) {
      if (skip && (l.a === skip || l.b === skip)) return;
      [[l.a, l.b], [l.b, l.a]].forEach(function (p) {
        if (!adj.has(p[0])) adj.set(p[0], new Map());
        const m = adj.get(p[0]);
        if (!m.has(p[1])) m.set(p[1], []);
        m.get(p[1]).push(l);
      });
    });
    return adj;
  }

  function dijkstra(adj, from, to) {
    const dist = new Map([[from, 0]]), prev = new Map(), done = new Set();
    for (;;) {
      let cur = null, best = Infinity;
      dist.forEach(function (d, k) { if (!done.has(k) && d < best) { best = d; cur = k; } });
      if (cur == null) return null;
      if (cur === to) break;
      done.add(cur);
      (adj.get(cur) || new Map()).forEach(function (ls, nb) {
        const l = bestLink(ls), nd = best + cost(l);
        if (nd < (dist.has(nb) ? dist.get(nb) : Infinity)) { dist.set(nb, nd); prev.set(nb, { from: cur, link: l }); }
      });
    }
    const hops = [];
    let at = to;
    while (at !== from) { const p = prev.get(at); if (!p) return null; hops.unshift({ from: p.from, to: at, link: p.link }); at = p.from; }
    return { hops: hops, cost: dist.get(to) };
  }

  /* Routes from you to a target through people you have a tie to.
     Returns { direct: [links between you and the target], routes: [{hops, score, cost}] } */
  function paths(targetId, k) {
    const g = build();
    const adjAll = adjacency(g);
    const adjNoMe = adjacency(g, 'me');
    const mine = adjAll.get('me') || new Map();
    const direct = (mine.get(targetId) || []).slice();
    const routes = [];
    mine.forEach(function (ls, firstHop) {
      if (firstHop === targetId) return;
      const l0 = bestLink(ls);
      const rest = dijkstra(adjNoMe, firstHop, targetId);
      if (!rest || rest.hops.length > 3) return;
      const hops = [{ from: 'me', to: firstHop, link: l0 }].concat(rest.hops);
      let s = 1;
      hops.forEach(function (h) { s *= 0.3 + 0.7 * U.clamp(h.link.strength || 3, 1, 5) / 5; });
      routes.push({ hops: hops, cost: cost(l0) + rest.cost, score: Math.round(100 * s), firstHop: firstHop });
    });
    routes.sort(function (a, b) { return a.cost - b.cost || b.score - a.score; });
    return { direct: direct, routes: routes.slice(0, k || 3) };
  }

  // Everyone tied to a company: there now, or there before.
  function atCompany(name) {
    const key = C.orgKey(name);
    if (!key) return [];
    return NW.store.contacts().map(function (c) {
      if (C.orgKey(c.company) === key) return { contact: c, when: 'now' };
      if ((c.career || []).some(function (r) { return C.orgKey(r.org) === key; })) return { contact: c, when: 'before' };
      return null;
    }).filter(Boolean);
  }

  function person(id) { return id === 'me' ? mePerson() : NW.store.contact(id); }

  NW.graph = { build: build, neighbors: neighbors, paths: paths, sharedGround: sharedGround, atCompany: atCompany, person: person, me: mePerson };
})(window.NW);
