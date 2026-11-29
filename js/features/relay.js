/* The relay: your own small Cloudflare Worker (code in /relay/worker.js) that fetches what a browser cannot.
   I-Net asks it two things:
   - news(query): recent headlines for any firm, listed or private (Google News search), cached here 3 hours;
   - leadership(): SEC 8-K filings with Item 5.02 (an officer or director appointed or leaving) for the listed
     firms you track, at most once a day; each new filing becomes an update on the firm for you to review.
   Configured in Settings, Market data (relay address and token, kept on this device unless you share them). */
(function (NW) {
  'use strict';
  const U = NW.util, C = NW.config;
  const CACHE = 'nw.relay.v1';
  const NEWS_TTL = 3 * 3600e3, SEC_EVERY = 20 * 3600e3;
  let cache = (function () { try { return JSON.parse(localStorage.getItem(CACHE) || '{}') || {}; } catch (e) { return {}; } })();
  cache.news = cache.news || {};
  function persist() { try { localStorage.setItem(CACHE, JSON.stringify(cache)); } catch (e) { /* full: news is re-fetchable */ } }

  function cfg() {
    const d = NW.device.get(), sh = (NW.store.ready() && (NW.store.settings().shared || {}).relay) || {};
    return { url: String(d.relayUrl || sh.url || '').replace(/\/+$/, ''), token: d.relayToken || sh.token || '' };
  }
  function ready() { const c = cfg(); return /^https:\/\//.test(c.url) && !!c.token; }

  async function call(path) {
    const c = cfg();
    let res;
    try { res = await fetch(c.url + path, { headers: { 'X-INet-Token': c.token } }); }
    catch (e) { throw { code: 'offline' }; }
    let j = null;
    try { j = await res.json(); } catch (e) { j = null; }
    if (res.status === 401) throw { code: 'relay_token' };
    if (res.status === 501) throw { code: 'relay_sec_ua' };
    if (!res.ok) throw { code: 'relay_' + res.status, detail: j && j.detail };
    return j || {};
  }
  const COPY = { offline: 'Could not reach the relay. Check its address.', relay_token: 'The relay refused the token. It must match TOKEN in Cloudflare.',
                 relay_sec_ua: 'The relay has no SEC_UA set in Cloudflare, so SEC checks are off.' };
  function copyFor(e) { return COPY[e && e.code] || 'Relay error' + (e && e.code ? ' (' + e.code + ')' : '') + (e && e.detail ? ': ' + e.detail : '') + '.'; }

  // The search for a firm: your override, else its name in quotes plus "insurance" to keep namesakes out.
  function queryFor(name, f) {
    const r = (f && f.rec) || {};
    if (r.newsQuery) return r.newsQuery;
    const id = r.identity && r.identity.status === 'confirmed' ? r.identity : null;
    const n = (id && id.name) || name || (f && f.name) || '';
    return '"' + n.replace(/"/g, '') + '"' + (/insur/i.test(n) ? '' : ' insurance');
  }
  const pending = new Set();
  function news(name, f) {
    if (!ready()) return [];
    const q = queryFor(name, f), hit = cache.news[q];
    if ((!hit || Date.now() - hit.at > NEWS_TTL) && !pending.has(q)) {
      pending.add(q);
      queue.push(async function () {
        try { const j = await call('/news?days=21&q=' + encodeURIComponent(q)); cache.news[q] = { at: Date.now(), items: (j.items || []).slice(0, 10) }; }
        catch (e) { cache.news[q] = { at: Date.now() - NEWS_TTL + 600e3, items: hit ? hit.items : [], error: e.code }; lastError = e; }
        pending.delete(q); persist(); NW.emit('relay');
      });
      drain();
    }
    return hit ? hit.items : [];
  }
  // One request at a time, so a screen full of boxes never floods the relay.
  const queue = [];
  let draining = false, lastError = null;
  async function drain() {
    if (draining) return;
    draining = true;
    while (queue.length) { const job = queue.shift(); await job(); }
    draining = false;
  }

  // SEC leadership filings for the listed firms you track, at most daily. New filings become firm updates.
  async function leadership(force) {
    if (!ready()) return 0;
    if (!force && cache.secAt && Date.now() - cache.secAt < SEC_EVERY) return 0;
    const byTicker = {};
    NW.firms.list().forEach(function (f) { const t = NW.marketdata.tickerOf(f); if (t) byTicker[t] = f; });
    const tickers = Object.keys(byTicker);
    cache.secAt = Date.now(); persist();
    if (!tickers.length) return 0;
    const j = await call('/sec/leadership?days=45&tickers=' + encodeURIComponent(tickers.join(',')));
    let n = 0;
    (j.filings || []).forEach(function (fl) {
      const f = byTicker[fl.ticker];
      if (!f || NW.store.updatesForFirm(f.key).some(function (u) { return u.sourceUrl === fl.url; })) return;
      NW.store.setSource('SEC EDGAR');
      NW.store.saveUpdate({ firmKey: f.key, headline: 'Leadership change filed with the SEC', origin: 'sec', date: fl.date, sourceUrl: fl.url, sourceTitle: 'SEC 8-K, Item 5.02',
        detail: f.name + ' filed an 8-K on ' + U.fmtDate(fl.date) + ' reporting the appointment or departure of a director or officer (Item 5.02). Open the filing to see who; it may open a seat or a reason to reach out.', changes: {} });
      NW.store.setSource(null);
      n++;
    });
    cache.secLast = { at: Date.now(), found: n, filings: (j.filings || []).length }; persist();
    NW.emit('relay');
    return n;
  }

  NW.relay = { ready: ready, cfg: cfg, news: news, queryFor: queryFor, leadership: leadership, copyFor: copyFor,
               health: function () { return call('/health'); }, lastError: function () { return lastError; }, secLast: function () { return cache.secLast || null; },
               clear: function () { cache = { news: {} }; persist(); NW.emit('relay'); } };
})(window.NW);
