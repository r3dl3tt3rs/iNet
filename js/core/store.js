/* Data layer. The whole database lives in memory, is saved on this device after every change,
   and is synced to the "home" you choose in Settings (Google Drive, a local file, or nowhere).

   Two devices can edit at once: every record carries a last-changed stamp (_u), deletes leave a
   tombstone, and merge() keeps the newer side of each record. Nothing is ever overwritten wholesale.

   Screens read through the getters and listen for the 'store' event. Homes live in js/core/homes.js. */
(function (NW) {
  'use strict';
  const U = NW.util, C = NW.config;
  const COLLS = ['contacts', 'edges', 'activities', 'updates', 'opps', 'firms', 'usage'];
  const APP_IDS = ['i-net', 'networking-tool'];   // the second is the name used before the rename; its files still load

  const S = { data: {}, settings: {}, tomb: {}, ready: false,
              sync: { state: 'local', at: 0, msg: '' } };
  COLLS.forEach(function (n) { S.data[n] = new Map(); });
  let cache = null, dirty = false, busy = false, again = false, timer = null, lastStamp = 0;
  // "Changes not yet synced" survives a reload or the phone closing the app, so they still go up next time.
  const DIRTY_KEY = 'nw.unsynced';
  function setDirty(v) {
    dirty = !!v;
    try { if (dirty) localStorage.setItem(DIRTY_KEY, '1'); else localStorage.removeItem(DIRTY_KEY); } catch (e) { /* storage blocked: memory only */ }
  }

  // Strictly increasing stamps, so two edits in the same millisecond still order correctly.
  function stamp() { lastStamp = Math.max(Date.now(), lastStamp + 1); return lastStamp; }
  function changed() { cache = null; NW.emit('store'); }
  function setSync(state, msg) {
    S.sync = { state: state, msg: msg || '', at: state === 'saved' ? Date.now() : S.sync.at };
    NW.emit('status');
  }

  // ---- snapshot, load, merge -----------------------------------------------------
  function snapshot() {
    const doc = { app: 'i-net', schema: 2, savedAt: new Date().toISOString(), settings: U.clone(S.settings), tomb: U.clone(S.tomb) };
    COLLS.forEach(function (n) { doc[n] = Array.from(S.data[n].values()).map(U.clone); });
    return doc;
  }
  function valid(doc) { return !!doc && typeof doc === 'object' && APP_IDS.indexOf(doc.app) >= 0 && Array.isArray(doc.contacts); }
  function load(doc) {
    COLLS.forEach(function (n) {
      const m = new Map();
      (doc[n] || []).forEach(function (r) { if (r && r.id) m.set(r.id, r); });
      S.data[n] = m;
    });
    S.settings = doc.settings || {};
    S.tomb = doc.tomb || {};
  }
  /* Fold another copy of the database into this one, record by record, newest wins.
     Returns { changed: this copy gained something, ahead: this copy has something the other lacks }. */
  function merge(remote, src) {
    src = src || 'Synced from your other device';
    let changedLocal = false, ahead = false;
    const rt = remote.tomb || {};
    Object.keys(S.tomb).forEach(function (k) { if (!(rt[k] >= S.tomb[k])) ahead = true; });
    Object.keys(rt).forEach(function (k) { if (!(S.tomb[k] >= rt[k])) S.tomb[k] = rt[k]; });
    COLLS.forEach(function (n) {
      const local = S.data[n];
      const rmap = new Map();
      (remote[n] || []).forEach(function (r) { if (r && r.id) rmap.set(r.id, r); });
      rmap.forEach(function (r, id) {
        if ((S.tomb[n + '/' + id] || 0) >= (r._u || 0)) return;
        const l = local.get(id);
        if (!l || (r._u || 0) > (l._u || 0)) { local.set(id, r); changedLocal = true; log(n, l || null, r, src); }
      });
      Array.from(local.keys()).forEach(function (id) {
        const l = local.get(id);
        if ((S.tomb[n + '/' + id] || 0) >= (l._u || 0)) { local.delete(id); changedLocal = true; log(n, l, null, src); return; }
        const r = rmap.get(id);
        if (!r || (l._u || 0) > (r._u || 0)) ahead = true;
      });
    });
    const ls = (S.settings && S.settings._u) || 0, rs = (remote.settings && remote.settings._u) || 0;
    if (rs > ls) { log('settings', S.settings, remote.settings, src); S.settings = remote.settings; changedLocal = true; }
    else if (ls > rs) ahead = true;
    return { changed: changedLocal, ahead: ahead };
  }

  // ---- saving: this device first, then the chosen home ------------------------------
  const persistLocal = U.debounce(function () { NW.idb.set('doc', snapshot()); }, 250);
  function touch() {
    setDirty(true);
    changed();
    persistLocal();
    clearTimeout(timer);
    timer = setTimeout(function () { syncNow(); }, 2500);
    if (NW.homes && NW.homes.current()) setSync('pending');
  }
  async function syncNow() {
    const home = NW.homes && NW.homes.current();
    if (!home) { setDirty(false); setSync('local'); return; }
    if (busy) { again = true; return; }
    busy = true;
    if (dirty) setSync('saving');
    try {
      const remote = await home.pullIfChanged();
      let ahead = dirty;
      if (remote && valid(remote)) {
        const m = merge(remote);
        if (m.changed) { changed(); persistLocal(); }
        ahead = ahead || m.ahead;
      } else if (remote === false) ahead = true;   // the home is empty: seed it
      if (ahead) { setDirty(false); await home.push(snapshot()); }
      setSync('saved');
    } catch (e) {
      const code = e && e.code;
      if (code === 'needs_auth') setSync('needs_auth', home.authPrompt);
      else if (code === 'offline') setSync('offline', 'Offline. Changes are safe on this device and will sync when you reconnect.');
      else setSync('error', (e && e.message) || 'Sync failed.');
      setDirty(true);
    } finally {
      busy = false;
      if (again) { again = false; setTimeout(syncNow, 300); }
    }
  }

  async function init() {
    let doc = null;
    try { doc = await NW.idb.get('doc'); } catch (e) { doc = null; }
    if (valid(doc)) load(doc);
    try { dirty = localStorage.getItem(DIRTY_KEY) === '1'; } catch (e) { dirty = false; }
    S.ready = true;
    changed();
    NW.emit('status');
    document.addEventListener('visibilitychange', function () { if (!document.hidden) syncNow(); });
    window.addEventListener('online', function () { syncNow(); });
    setInterval(function () { if (!document.hidden) syncNow(); }, 60000);
    syncNow();
  }

  // ---- record helpers ----------------------------------------------------------------
  // Who is making changes right now, for the change log: 'You' unless a feature says otherwise.
  let source = null;
  function log(coll, before, after, src) { if (NW.changelog && coll !== 'usage') NW.changelog.record(coll, before, after, src || source || 'You'); }
  function put(coll, id, data) {
    const row = U.clone(data);
    row.id = id;
    row._u = stamp();
    const before = S.data[coll].get(id) || null;
    S.data[coll].set(id, row);
    log(coll, before, row);
    delete S.tomb[coll + '/' + id];
    touch();
    return Promise.resolve(true);
  }
  function drop(coll, id) {
    const before = S.data[coll].get(id) || null;
    if (S.data[coll].delete(id)) { S.tomb[coll + '/' + id] = stamp(); log(coll, before, null); touch(); }
    return Promise.resolve(true);
  }
  function idx() {
    if (cache) return cache;
    const by = { activities: new Map(), updates: new Map(), oppActs: new Map(), firmUpdates: new Map() };
    function add(map, k, row) { if (!k) return; if (!map.has(k)) map.set(k, []); map.get(k).push(row); }
    S.data.activities.forEach(function (row) { add(by.activities, row.contactId, row); add(by.oppActs, row.oppId, row); });
    S.data.updates.forEach(function (row) { add(by.updates, row.contactId, row); add(by.firmUpdates, row.firmKey, row); });
    function newest(a, b) { return (b.date || '').localeCompare(a.date || '') || (b.createdAt || '').localeCompare(a.createdAt || ''); }
    by.activities.forEach(function (list) { list.sort(newest); });
    by.oppActs.forEach(function (list) { list.sort(newest); });
    cache = by;
    return cache;
  }
  function mergedSettings() {
    const d = U.clone(C.DEFAULT_SETTINGS), s = S.settings || {};
    return { me: Object.assign(d.me, s.me || {}), voice: Object.assign(d.voice, s.voice || {}),
             cadence: Object.assign(d.cadence, s.cadence || {}), shared: Object.assign({}, s.shared || {}),
             oppCriteria: Array.isArray(s.oppCriteria) && s.oppCriteria.length ? U.clone(s.oppCriteria) : d.oppCriteria };
  }

  const store = NW.store = {
    init: init, state: S,
    ready: function () { return S.ready; },
    syncNow: syncNow,
    snapshot: snapshot, valid: valid,
    isEmpty: function () { return !S.data.contacts.size && !(S.settings && S.settings._u); },
    counts: function () { const o = {}; COLLS.forEach(function (n) { o[n] = S.data[n].size; }); return o; },
    // Bring in a backup or another copy. 'replace' discards what is here; 'merge' keeps the newer of each record.
    importAll: function (doc, mode) {
      if (!valid(doc)) return false;
      if (mode === 'replace') {
        // Stamp everything fresh so this copy wins on the next sync instead of being merged away.
        const now = stamp();
        const old = snapshot();
        load(doc);
        if (NW.changelog) NW.changelog.note('Restored a backup: ' + U.plural(S.data.contacts.size, 'contact') + ', replacing everything on this device', 'Backup restore');
        COLLS.forEach(function (n) {
          S.data[n].forEach(function (r) { r._u = now; });
          (old[n] || []).forEach(function (r) { if (!S.data[n].has(r.id)) S.tomb[n + '/' + r.id] = now; });
        });
        S.settings = Object.assign({}, S.settings, { _u: now });
      } else merge(doc, 'Backup restore');
      touch();
      return true;
    },
    hasUnsynced: function () { return dirty || busy; },
    // Features that change data on their own (Gmail, Radar, scans) name themselves for the change log.
    setSource: function (s) { source = s || null; },
    eraseDevice: async function () {
      COLLS.forEach(function (n) { S.data[n] = new Map(); });
      S.settings = {}; S.tomb = {};
      await NW.idb.del('doc');
      changed();
    },

    contacts: function () { return Array.from(S.data.contacts.values()); },
    contact: function (id) { return S.data.contacts.get(id) || null; },
    newContactId: function (name) {
      let base = 'c_' + (U.slug(name) || 'contact'), id = base, n = 2;
      while (S.data.contacts.has(id) || S.tomb['contacts/' + id]) id = base + '-' + (n++);
      return id;
    },
    saveContact: function (c) {
      const now = new Date().toISOString();
      const row = Object.assign({ stage: 'target', tier: 'B', segment: 'other', createdAt: now }, U.clone(c), { updatedAt: now });
      if (!row.id) row.id = store.newContactId(row.name);
      return put('contacts', row.id, row).then(function () { return row.id; });
    },
    patchContact: function (id, patch) {
      const cur = store.contact(id);
      if (!cur) return Promise.resolve(null);
      return store.saveContact(Object.assign({}, cur, patch));
    },
    deleteContact: function (id) {
      store.edges().filter(function (e) { return e.a === id || e.b === id; }).forEach(function (e) { drop('edges', e.id); });
      ['activities', 'updates'].forEach(function (coll) { (idx()[coll].get(id) || []).slice().forEach(function (row) { drop(coll, row.id); }); });
      return drop('contacts', id);
    },

    // Claude spend: one record per device per month, written only by that device.
    usage: function () { return Array.from(S.data.usage.values()); },
    usageRecord: function (id) { return S.data.usage.get(id) || null; },
    saveUsage: function (row) { return put('usage', row.id, row); },

    activities: function () { return Array.from(S.data.activities.values()); },
    activitiesFor: function (id) { return idx().activities.get(id) || []; },
    addActivity: function (a) {
      const row = Object.assign({ date: U.today(), createdAt: new Date().toISOString() }, U.clone(a));
      row.id = row.id || U.uid('a');
      const def = C.ACTIVITY[row.type] || {};
      const c = store.contact(row.contactId);
      // Logging real contact moves the relationship stage forward by itself.
      if (c && def.touch) {
        let next = null;
        if (def.dir === 'out' && (c.stage === 'radar' || c.stage === 'target')) next = 'reached_out';
        if ((def.dir === 'in' || def.dir === 'both') && ['radar', 'target', 'reached_out', 'dormant'].indexOf(c.stage) >= 0) next = 'in_conversation';
        const patch = next ? { stage: next } : {};
        // A reply, meeting or call means they know you: a prospect becomes known.
        if ((def.dir === 'in' || def.dir === 'both') && C.rel(c) === 'prospect') patch.relationship = 'known';
        if (Object.keys(patch).length) store.patchContact(c.id, patch);
      }
      return put('activities', row.id, row).then(function () { return row.id; });
    },
    deleteActivity: function (id) { return drop('activities', id); },

    edges: function () { return Array.from(S.data.edges.values()); },
    saveEdge: function (e) { const row = U.clone(e); row.id = row.id || U.uid('e'); return put('edges', row.id, row).then(function () { return row.id; }); },
    deleteEdge: function (id) { return drop('edges', id); },

    updates: function () { return Array.from(S.data.updates.values()); },
    updatesFor: function (id) { return idx().updates.get(id) || []; },
    // Waiting for a decision. Radar prospects have their own inbox (Prospects), so they are counted separately.
    pendingUpdates: function () { return store.updates().filter(function (u) { return u.status === 'pending' && u.origin !== 'radar'; }); },
    pendingProspects: function () { return store.updates().filter(function (u) { return u.status === 'pending' && u.origin === 'radar'; }); },
    saveUpdate: function (u) {
      const row = Object.assign({ status: 'pending', foundAt: U.today() }, U.clone(u));
      row.id = row.id || U.uid('u');
      return put('updates', row.id, row).then(function () { return row.id; });
    },
    deleteUpdate: function (id) { return drop('updates', id); },

    // opportunities: the roles you are pursuing
    opps: function () { return Array.from(S.data.opps.values()); },
    opp: function (id) { return S.data.opps.get(id) || null; },
    saveOpp: function (o) {
      const row = Object.assign({ stage: 'exploring', path: 'other', createdAt: new Date().toISOString() }, U.clone(o));
      if (!row.id) { let base = 'o_' + (U.slug(row.company) || 'role'), id = base, n = 2; while (S.data.opps.has(id) || S.tomb['opps/' + id]) id = base + '-' + (n++); row.id = id; }
      return put('opps', row.id, row).then(function () { return row.id; });
    },
    patchOpp: function (id, patch) { const cur = store.opp(id); return cur ? store.saveOpp(Object.assign({}, cur, patch)) : Promise.resolve(null); },
    deleteOpp: function (id) {
      (idx().oppActs.get(id) || []).slice().forEach(function (a) { if (!a.contactId) drop('activities', a.id); });
      return drop('opps', id);
    },
    activitiesForOpp: function (id) { return idx().oppActs.get(id) || []; },

    // firm profiles (a firm exists as soon as a contact or opportunity names it; a record adds the profile)
    firmRecords: function () { return Array.from(S.data.firms.values()); },
    saveFirm: function (f) { const row = U.clone(f); return put('firms', row.id, row).then(function () { return row.id; }); },
    deleteFirm: function (id) { return drop('firms', id); },
    updatesForFirm: function (key) { return idx().firmUpdates.get(key) || []; },

    settings: mergedSettings,
    saveSettings: function (patch) {
      const before = S.settings;
      S.settings = Object.assign({}, S.settings || {}, U.clone(patch), { _u: stamp() });
      log('settings', before, S.settings);
      touch();
      return Promise.resolve(true);
    }
  };
})(window.NW);
