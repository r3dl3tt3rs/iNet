/* Change log: one line per record created, changed or deleted on this device's copy of the data, with each
   changed field as "before -> after" and who did it (you, Gmail, the radar, a web scan, your other device).

   Kept on this device only (IndexedDB), newest first, capped at MAX entries, so the data file stays small.
   Changes that arrive from the other device are logged here as "Synced from your other device".
   Read it in Settings, Change log. */
(function (NW) {
  'use strict';
  const U = NW.util, C = NW.config;
  const MAX = 5000;
  const KEY = 'changelog';
  const SKIP = { _u: 1, id: 1, createdAt: 1, foundAt: 1, updatedAt: 1, decidedAt: 1 };
  let entries = [], loaded = false;

  const save = U.debounce(function () { NW.idb.set(KEY, entries.slice(0, MAX)).catch(function () {}); }, 1000);
  NW.idb.get(KEY).then(function (old) {
    if (Array.isArray(old)) entries = entries.concat(old).slice(0, MAX);
    loaded = true;
  }).catch(function () { loaded = true; });

  // ---- describing records -------------------------------------------------------------------------
  function contactName(id) { const c = NW.store.contact(id); return c ? c.name : 'someone removed'; }
  function label(coll, r) {
    if (!r) return coll;
    switch (coll) {
      case 'contacts': return { kind: 'Contact', name: r.name || '(no name)' };
      case 'activities': return { kind: 'Timeline', name: (r.contactId ? contactName(r.contactId) : 'Opportunity') + ', ' + ((C.ACTIVITY[r.type] || {}).label || r.type) + (r.date ? ' ' + r.date : '') };
      case 'updates': return r.origin === 'radar' ? { kind: 'Prospect', name: r.headline || (r.prospect || {}).name || '' }
        : { kind: 'Update', name: (r.contactId ? contactName(r.contactId) : r.firmKey || '') + (r.headline ? ': ' + r.headline : '') };
      case 'opps': return { kind: 'Opportunity', name: [r.company, r.title].filter(Boolean).join(', ') };
      case 'firms': return { kind: 'Firm', name: r.name || r.key };
      case 'edges': return { kind: 'Link', name: contactName(r.a) + ' and ' + contactName(r.b) };
      case 'settings': return { kind: 'Settings', name: '' };
      default: return { kind: coll, name: r.name || r.id || '' };
    }
  }
  function show(k, v) {
    if (v == null || v === '') return 'blank';
    if ((k === 'contactId' || k === 'a' || k === 'b') && typeof v === 'string') return contactName(v);
    if (/apiKey|token/i.test(k)) return '(hidden)';
    if (Array.isArray(v)) {
      if (!v.length) return 'none';
      if (v.every(function (x) { return typeof x !== 'object'; })) return v.join(', ').slice(0, 120);
      return U.plural(v.length, 'entry', 'entries');
    }
    if (typeof v === 'object') {
      if (v.text != null) return '"' + String(v.text).slice(0, 80) + '"' + (v.date ? ' by ' + v.date : '');
      return Object.keys(v).length ? Object.keys(v).length + ' fields' : 'none';
    }
    const s = String(v).replace(/\s+/g, ' ');
    return s.length > 100 ? '"' + s.slice(0, 100) + '…"' : (typeof v === 'string' ? '"' + s + '"' : s);
  }
  const NAMES = { orgScale: 'Organization scale', nextStep: 'Next step', seniorityOverride: 'Seniority override', cadenceDays: 'Check-in every', lastChecked: 'Last checked',
    relationship: 'Relationship', snoozeUntil: 'Snoozed until', decidedAt: 'Decided', contactId: 'Person', firmKey: 'Firm', oppId: 'Opportunity' };
  function field(k) { return NAMES[k] || k.charAt(0).toUpperCase() + k.slice(1).replace(/([A-Z])/g, ' $1').toLowerCase(); }

  function diff(before, after, coll) {
    const lines = [];
    const keys = {};
    Object.keys(before || {}).concat(Object.keys(after || {})).forEach(function (k) { if (!SKIP[k]) keys[k] = 1; });
    Object.keys(keys).forEach(function (k) {
      const a = before ? before[k] : undefined, b = after ? after[k] : undefined;
      if (JSON.stringify(a == null ? '' : a) === JSON.stringify(b == null ? '' : b)) return;
      if (coll === 'settings' && a && b && typeof a === 'object' && typeof b === 'object' && !Array.isArray(a)) {
        // One level down for settings: me.title, gmail.lastRun and so on.
        Object.keys(Object.assign({}, a, b)).forEach(function (k2) {
          if (JSON.stringify(a[k2]) !== JSON.stringify(b[k2])) lines.push(field(k) + ', ' + field(k2) + ': ' + show(k2, a[k2]) + ' → ' + show(k2, b[k2]));
        });
        return;
      }
      lines.push(field(k) + ': ' + show(k, a) + ' → ' + show(k, b));
    });
    return lines;
  }
  function summary(coll, r) {
    if (!r) return [];
    if (coll === 'contacts') return [[r.title, r.company].filter(Boolean).join(' at ') || 'No role on file'].concat(r.relationship ? ['Relationship: ' + r.relationship] : []);
    if (coll === 'activities') return r.text ? [show('text', r.text)] : [];
    if (coll === 'updates') return [r.status ? 'Status: ' + r.status : ''].filter(Boolean);
    return [];
  }

  // ---- recording ----------------------------------------------------------------------------------
  function push(e) {
    entries.unshift(e);
    if (entries.length > MAX + 200) entries.length = MAX;
    save();
    NW.emit('changelog');
  }
  function record(coll, before, after, src) {
    const act = !before ? 'added' : !after ? 'removed' : 'changed';
    const lines = act === 'changed' ? diff(before, after, coll) : summary(coll, before || after);
    if (act === 'changed' && !lines.length) return;
    // Bookkeeping that would drown the log: Gmail's last-run stamps on their own.
    if (coll === 'settings' && lines.every(function (l) { return /^Gmail, (Last run|After|Covered)|^Radar, (Last run|Claim|Last week)/.test(l); })) return;
    const l = label(coll, after || before);
    push({ t: Date.now(), src: src, coll: coll, id: (after || before || {}).id || '', act: act, kind: l.kind, name: l.name, lines: lines.slice(0, 30) });
  }
  function note(text, src) { push({ t: Date.now(), src: src || 'You', coll: 'note', id: '', act: 'note', kind: 'Note', name: text, lines: [] }); }

  function csv() {
    const rows = [['When', 'Source', 'What', 'Action', 'Record', 'Details'].join(',')];
    entries.forEach(function (e) {
      rows.push([new Date(e.t).toISOString(), e.src, e.kind, e.act, e.name, e.lines.join(' | ')].map(U.csvCell).join(','));
    });
    return rows.join('\n');
  }

  NW.changelog = {
    record: record, note: note, csv: csv,
    all: function () { return entries; },
    ready: function () { return loaded; },
    clear: function () { entries = []; NW.idb.set(KEY, []); NW.emit('changelog'); }
  };
})(window.NW);
