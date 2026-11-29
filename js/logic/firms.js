/* Firms. A firm is any organization named by a contact's company or an opportunity.
   A saved firm record adds the profile (ownership, angle, developments) and any merged names.
   Everything here is derived on demand from the store, so it is always current. */
(function (NW) {
  'use strict';
  const C = NW.config, U = NW.util;
  let cache = null;

  function refreshAliases() {
    const map = {};
    NW.store.firmRecords().forEach(function (r) {
      (r.aliases || []).forEach(function (a) { const n = U.norm(a); if (n && n !== r.key) map[n] = r.key; });
    });
    C.setAliases(map);
    cache = null;
  }
  NW.on('store', refreshAliases);

  function all() {
    if (cache) return cache;
    const map = new Map();
    function slot(key, name) {
      if (!key) return null;
      if (!map.has(key)) map.set(key, { key: key, name: name || key, rec: null, people: [], alumni: [], opps: [], names: {} });
      const f = map.get(key);
      if (name) f.names[name] = (f.names[name] || 0) + 1;
      return f;
    }
    NW.store.firmRecords().forEach(function (r) { const f = slot(r.key || C.orgKey(r.name), r.name); if (f) f.rec = r; });
    NW.store.contacts().forEach(function (c) { const f = slot(C.orgKey(c.company), c.company); if (f) f.people.push(c); });
    NW.store.opps().forEach(function (o) { const f = slot(C.orgKey(o.company), o.company); if (f) f.opps.push(o); });
    // People who used to work at a firm you already track.
    NW.store.contacts().forEach(function (c) {
      const cur = C.orgKey(c.company), seen = {};
      (c.career || []).forEach(function (r) {
        const k = C.orgKey(r.org);
        if (!k || k === cur || seen[k] || !map.has(k)) return;
        seen[k] = 1;
        map.get(k).alumni.push(c);
      });
    });
    map.forEach(function (f) {
      if (f.rec && f.rec.name) f.name = f.rec.name;
      else { const best = Object.keys(f.names).sort(function (a, b) { return f.names[b] - f.names[a]; })[0]; if (best) f.name = best; }
      const info = C.orgInfo(f.name) || {};
      const segs = {};
      f.people.forEach(function (p) { if (p.segment) segs[p.segment] = (segs[p.segment] || 0) + 1; });
      f.segment = (f.rec && f.rec.segment) || Object.keys(segs).sort(function (a, b) { return segs[b] - segs[a]; })[0] || info.segment || 'other';
      f.scale = (f.rec && Number(f.rec.orgScale)) || info.scale || null;
    });
    cache = map;
    return cache;
  }
  function list() { return Array.from(all().values()); }
  function get(key) { return all().get(key) || null; }

  // Create the saved record the first time a firm's profile is edited.
  function ensure(key) {
    const f = get(key);
    if (f && f.rec) return f.rec;
    const rec = { id: 'f_' + (U.slug(key) || U.uid('x')), key: key, name: f ? f.name : key, segment: f ? f.segment : 'other', aliases: [], developments: [] };
    NW.store.saveFirm(rec);
    return rec;
  }

  function norm(title) { return String(title || '').toLowerCase().replace(/vice[\s-]*president/g, 'vp'); }
  function functionOf(title) {
    const t = norm(title);
    for (let i = 0; i < C.FIRM_FUNCTIONS.length; i++) if (C.FIRM_FUNCTIONS[i][0].test(t)) return C.FIRM_FUNCTIONS[i][1];
    return 'Other';
  }
  function gaps(f) {
    return C.FIRM_KEY_ROLES.filter(function (role) { return !f.people.some(function (p) { return role.re.test(norm(p.title)); }); });
  }
  // How well you are in: the best relationship you have there, and how many real ones.
  function coverage(f) {
    let best = 0, real = 0;
    f.people.forEach(function (p) { const r = C.stage(p.stage).rel; if (r > best) best = r; if (r >= 2) real++; });
    return { best: best, real: real, total: f.people.length };
  }
  function lastNews(f) {
    const d = (f.rec && f.rec.developments) || [];
    return d.slice().sort(function (a, b) { return (b.date || '').localeCompare(a.date || ''); })[0] || null;
  }
  // Names that look like the same firm written two ways.
  function duplicates() {
    const fs = list(), out = [];
    for (let i = 0; i < fs.length; i++) for (let j = i + 1; j < fs.length; j++) {
      const a = fs[i].key, b = fs[j].key;
      const short = a.length <= b.length ? a : b, long = a.length <= b.length ? b : a;
      if (short.length >= 4 && (' ' + long + ' ').indexOf(' ' + short + ' ') >= 0) {
        const skip = ((fs[i].rec && fs[i].rec.distinct) || []).indexOf(b) >= 0 || ((fs[j].rec && fs[j].rec.distinct) || []).indexOf(a) >= 0;
        if (!skip) out.push([fs[i], fs[j]]);
      }
    }
    return out;
  }
  function merge(fromKey, intoKey) {
    const from = get(fromKey), into = ensure(intoKey);
    if (!from || fromKey === intoKey) return;
    const rec = U.clone(NW.store.firmRecords().find(function (r) { return r.id === into.id; }) || into);
    const names = [from.name, fromKey].concat(Object.keys(from.names)).concat((from.rec && from.rec.aliases) || []);
    rec.aliases = Array.from(new Set((rec.aliases || []).concat(names).filter(Boolean)));
    if (from.rec) {
      ['ownership', 'hq', 'size', 'angle', 'leadership'].forEach(function (k) { if (!rec[k] && from.rec[k]) rec[k] = from.rec[k]; });
      rec.developments = (rec.developments || []).concat(from.rec.developments || []);
      NW.store.deleteFirm(from.rec.id);
    }
    NW.store.saveFirm(rec);
  }
  function keepApart(aKey, bKey) {
    const rec = U.clone(ensure(aKey));
    rec.distinct = Array.from(new Set((rec.distinct || []).concat([bKey])));
    NW.store.saveFirm(rec);
  }

  NW.firms = { list: list, get: get, ensure: ensure, functionOf: functionOf, gaps: gaps, coverage: coverage, lastNews: lastNews,
               duplicates: duplicates, merge: merge, keepApart: keepApart, refresh: refreshAliases };
})(window.NW);
