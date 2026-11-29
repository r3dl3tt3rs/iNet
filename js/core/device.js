/* Settings that belong to THIS device only and are never synced: the Claude API key,
   where the data lives, Google sign-in state, the screen lock. Plus a tiny key-value
   store on top of IndexedDB for the on-device copy of the database. */
(function (NW) {
  'use strict';
  const KEY = 'nw.device.v1';
  const DEFAULTS = {
    apiKey: '', model: 'claude-sonnet-5-5', searchOn: true, maxSearches: 3,
    home: 'device',                      // 'device' | 'drive' | 'file'
    drive: { clientId: '', fileId: '', version: '', token: '', exp: 0, email: '', scopes: '' },
    gmail: false,                        // ask Google for Gmail read access on this device
    gmailNeedsConsent: false, gmailMe: '', gmailRun: 0, gmailLast: null,
    file: { lastSeen: 0, name: '' },
    lock: null,                          // { salt, hash }
    usage: {}                            // { 'YYYY-MM': { calls, searches, tokensIn, tokensOut } }
  };
  function load() {
    let raw = {};
    try { raw = JSON.parse(localStorage.getItem(KEY) || '{}') || {}; } catch (e) { raw = {}; }
    const c = JSON.parse(JSON.stringify(DEFAULTS));
    Object.keys(raw).forEach(function (k) {
      if (c[k] && typeof c[k] === 'object' && !Array.isArray(c[k]) && raw[k] && typeof raw[k] === 'object') Object.assign(c[k], raw[k]);
      else c[k] = raw[k];
    });
    return c;
  }
  let cfg = load();
  function save() { try { localStorage.setItem(KEY, JSON.stringify(cfg)); } catch (e) { /* storage blocked: settings last for this visit only */ } }

  NW.device = {
    get: function () { return cfg; },
    // Shallow patch; nested objects (drive, file) merge one level deep.
    set: function (patch) {
      Object.keys(patch).forEach(function (k) {
        if (patch[k] && typeof patch[k] === 'object' && !Array.isArray(patch[k]) && cfg[k] && typeof cfg[k] === 'object') Object.assign(cfg[k], patch[k]);
        else cfg[k] = patch[k];
      });
      save();
      NW.emit('device');
    },
    countUsage: function (u) {
      const m = NW.util.today().slice(0, 7);
      const cur = cfg.usage[m] || { calls: 0, searches: 0, tokensIn: 0, tokensOut: 0 };
      cur.calls += 1; cur.searches += u.searches || 0; cur.tokensIn += u.tokensIn || 0; cur.tokensOut += u.tokensOut || 0;
      cfg.usage = {}; cfg.usage[m] = cur;   // keep the current month only
      save();
    },
    // The address Google must be told about, exactly as the browser sees it.
    appUrl: function () { return location.origin + location.pathname.replace(/index\.html$/, ''); }
  };

  // ---- IndexedDB key-value store, with a localStorage fallback -----------------
  let dbp = null;
  function open() {
    if (dbp) return dbp;
    dbp = new Promise(function (resolve, reject) {
      if (!window.indexedDB) { reject(new Error('no indexeddb')); return; }
      const req = indexedDB.open('networking-tool', 1);
      req.onupgradeneeded = function () { req.result.createObjectStore('kv'); };
      req.onsuccess = function () { resolve(req.result); };
      req.onerror = function () { reject(req.error); };
      req.onblocked = function () { reject(new Error('blocked')); };
    });
    return dbp;
  }
  function tx(mode, fn) {
    return open().then(function (db) {
      return new Promise(function (resolve, reject) {
        const t = db.transaction('kv', mode);
        const r = fn(t.objectStore('kv'));
        t.oncomplete = function () { resolve(r && r.result); };
        t.onerror = function () { reject(t.error); };
        t.onabort = function () { reject(t.error); };
      });
    });
  }
  NW.idb = {
    get: function (k) {
      return tx('readonly', function (s) { return s.get(k); }).catch(function () {
        try { const v = localStorage.getItem('nw.kv.' + k); return v == null ? undefined : JSON.parse(v); } catch (e) { return undefined; }
      });
    },
    set: function (k, v) {
      return tx('readwrite', function (s) { return s.put(v, k); }).catch(function () {
        try { localStorage.setItem('nw.kv.' + k, JSON.stringify(v)); } catch (e) { NW.emit('toast', { msg: 'This browser is blocking storage. Changes will not survive a reload.', kind: 'crit' }); }
      });
    },
    del: function (k) {
      return tx('readwrite', function (s) { return s.delete(k); }).catch(function () { try { localStorage.removeItem('nw.kv.' + k); } catch (e) {} });
    }
  };
})(window.NW);
