/* Live market data. One adapter (Finnhub today) behind NW.marketdata, so a provider change touches only
   this file. Calls go straight from this device with your Finnhub key (Settings, Market data), like the
   Claude key. Nothing here is synced: quotes are cached on each device and stamped with their time.

   What it fetches, and how often:
   - quotes: every refresh interval you choose, only while a screen that shows prices is open and visible;
   - metrics (52-week range, 1-year move, market cap) and company news (last 7 days): at most daily per ticker;
   - the earnings calendar (next 30 days): at most daily, one call for everyone;
   - active hurricanes from the National Hurricane Center (no key): at most hourly.
   A token bucket keeps calls under the free tier's limit (about 60 a minute) whatever the interval. */
(function (NW) {
  'use strict';
  const U = NW.util;
  const BASE = 'https://finnhub.io/api/v1/';
  const NHC = 'https://www.nhc.noaa.gov/CurrentStorms.json';
  const CACHE = 'nw.market.v1';
  const PER_MIN = 50;                 // stay under Finnhub's free 60 a minute
  const DAY = 864e5;
  const BENCH = 'KIE';                // SPDR S&P Insurance ETF: the sector benchmark in the pulse strip

  let cache = load();
  function load() { try { return JSON.parse(localStorage.getItem(CACHE) || '{}') || {}; } catch (e) { return {}; } }
  function persist() { try { localStorage.setItem(CACHE, JSON.stringify(cache)); } catch (e) { /* storage full or blocked */ } }
  ['quotes', 'metrics', 'news', 'misses'].forEach(function (k) { cache[k] = cache[k] || {}; });

  function key() { const d = NW.device.get(); return d.finnhubKey || (NW.store.ready() && (NW.store.settings().shared || {}).finnhubKey) || ''; }
  function ready() { return !!key(); }
  function every() { return Number(NW.device.get().marketEvery || 60); }   // seconds; 0 = paused

  // "NYSE:BRO" -> "BRO". Foreign listings (an exchange prefix other than a US one) are not on the free tier.
  const US = /^(NYSE|NASDAQ|NYSEAMERICAN|AMEX|NYSEARCA|BATS|CBOE|OTC|US)$/i;
  function symbol(t) {
    t = String(t || '').trim().toUpperCase();
    if (!t) return '';
    const m = /^([A-Z.]+)\s*[:\s]\s*([A-Z0-9.\-]+)$/.exec(t);
    if (m) return US.test(m[1]) ? m[2] : '';
    return /^[A-Z][A-Z0-9.\-]{0,7}$/.test(t) ? t : '';
  }
  // A firm's US ticker: what you typed, else its confirmed identity, else a market ranking that lists it.
  function tickerOf(f) {
    if (!f) return '';
    const r = f.rec || {};
    const own = r.ticker || (r.identity && r.identity.ticker) || '';
    if (own) return symbol(own);
    if (!NW.landscape) return '';
    const mk = NW.landscape.markets();
    for (const id in mk) {
      const row = (mk[id].rows || []).find(function (x) { if (!x.ticker) return false; const hit = NW.landscape.resolve(x.name); return hit && hit.key === f.key; });
      if (row) return symbol(row.ticker);
    }
    return '';
  }
  function abroad(t) { return !!String(t || '').trim() && !symbol(t); }

  // ---- calls ---------------------------------------------------------------------------
  let stamps = [];                    // times of recent calls, for the token bucket
  function slot() {
    const now = Date.now();
    stamps = stamps.filter(function (t) { return now - t < 60000; });
    if (stamps.length < PER_MIN) { stamps.push(now); return 0; }
    return 60000 - (now - stamps[0]) + 50;
  }
  async function call(path, params) {
    let wait = slot();
    while (wait) { await new Promise(function (r) { setTimeout(r, wait); }); wait = slot(); }
    const q = Object.keys(params || {}).map(function (k) { return k + '=' + encodeURIComponent(params[k]); }).join('&');
    let res;
    try { res = await fetch(BASE + path + '?' + q + (q ? '&' : '') + 'token=' + encodeURIComponent(key())); }
    catch (e) { throw { code: 'offline' }; }
    if (res.status === 401) throw { code: 'bad_key' };
    if (res.status === 403) throw { code: 'not_in_plan' };
    if (res.status === 429) throw { code: 'rate_limited' };
    if (!res.ok) throw { code: 'http_' + res.status };
    return res.json();
  }
  const COPY = { bad_key: 'Finnhub rejected the key. Check it in Settings, Market data.', not_in_plan: 'That data is not in your Finnhub plan.', rate_limited: 'Finnhub is rate limiting the key; slow the refresh in Settings.', offline: 'Could not reach Finnhub.' };
  function copyFor(e) { return COPY[e && e.code] || 'Market data error' + (e && e.code ? ' (' + e.code + ')' : '') + '.'; }

  async function quote(sym) {
    const j = await call('quote', { symbol: sym });
    // Finnhub answers an unknown symbol with zeros rather than an error.
    if (!j || !j.c) { cache.misses[sym] = Date.now(); delete cache.quotes[sym]; return null; }
    const prev = cache.quotes[sym];
    cache.quotes[sym] = { c: j.c, d: j.d, dp: j.dp, h: j.h, l: j.l, o: j.o, pc: j.pc, t: (j.t || 0) * 1000, at: Date.now(), was: prev ? prev.c : null };
    return cache.quotes[sym];
  }
  async function metrics(sym) {
    const have = cache.metrics[sym];
    if (have && Date.now() - have.at < DAY) return have;
    const j = await call('stock/metric', { symbol: sym, metric: 'all' });
    const m = (j && j.metric) || {};
    cache.metrics[sym] = { at: Date.now(), hi52: m['52WeekHigh'] || null, lo52: m['52WeekLow'] || null, ret52: m['52WeekPriceReturnDaily'] != null ? m['52WeekPriceReturnDaily'] : null,
                           ytd: m.yearToDatePriceReturnDaily != null ? m.yearToDatePriceReturnDaily : null, mcap: m.marketCapitalization ? m.marketCapitalization * 1e6 : null };
    return cache.metrics[sym];
  }
  async function news(sym) {
    const have = cache.news[sym];
    if (have && Date.now() - have.at < DAY / 4) return have;
    const to = U.today(), from = U.addDays(to, -7);
    const j = await call('company-news', { symbol: sym, from: from, to: to });
    const items = (Array.isArray(j) ? j : []).slice(0, 6).map(function (n) { return { title: U.noDash(String(n.headline || '')).slice(0, 200), source: n.source || '', url: /^https?:\/\//.test(n.url || '') ? n.url : '', at: (n.datetime || 0) * 1000 }; }).filter(function (n) { return n.title; });
    cache.news[sym] = { at: Date.now(), items: items };
    return cache.news[sym];
  }
  async function earnings() {
    if (cache.earnings && Date.now() - cache.earnings.at < DAY) return cache.earnings;
    const from = U.today(), to = U.addDays(from, 30);
    const j = await call('calendar/earnings', { from: from, to: to });
    const map = {};
    ((j && j.earningsCalendar) || []).forEach(function (e) { if (e.symbol && e.date && (!map[e.symbol] || e.date < map[e.symbol])) map[e.symbol] = e.date; });
    cache.earnings = { at: Date.now(), map: map };
    return cache.earnings;
  }
  async function storms() {
    if (cache.storms && Date.now() - cache.storms.at < DAY / 24) return cache.storms;
    try {
      const res = await fetch(NHC);
      const j = res.ok ? await res.json() : null;
      cache.storms = { at: Date.now(), ok: !!j, list: ((j && j.activeStorms) || []).map(function (s) { return { name: s.name || '', kind: s.classification || '', wind: s.intensity || '', id: s.id || '' }; }) };
    } catch (e) { cache.storms = { at: Date.now(), ok: false, list: [] }; }
    return cache.storms;
  }

  // ---- the refresh loop -----------------------------------------------------------------
  // Screens say which tickers they need; quotes refresh while at least one such screen is open.
  const wanted = new Map();          // owner -> Set of symbols
  let timer = null, running = false, lastError = null, lastRun = 0;
  // Fetch right away only when a symbol is new to this device's cache; otherwise keep the normal rhythm.
  function watch(owner, syms) {
    const next = new Set((syms || []).map(symbol).filter(Boolean));
    const fresh = Array.from(next).some(function (s) { return !cache.quotes[s] && !cache.misses[s]; });
    wanted.set(owner, next);
    if (fresh || !timer) schedule(fresh || !lastRun);
  }
  function unwatch(owner) { wanted.delete(owner); if (!wanted.size && timer) { clearTimeout(timer); timer = null; } }
  function all() { const s = new Set([BENCH]); wanted.forEach(function (set) { set.forEach(function (x) { s.add(x); }); }); return Array.from(s); }
  function schedule(now) {
    if (timer) clearTimeout(timer);
    timer = null;
    if (!wanted.size || !ready()) return;
    const sec = every();
    const due = now ? 0 : sec ? sec * 1000 : null;
    if (due == null) return;
    timer = setTimeout(tick, Math.max(0, due));
  }
  async function tick() {
    timer = null;
    if (running || !wanted.size || !ready()) return;
    if (document.hidden) { schedule(); return; }       // no calls while the app is in the background
    running = true;
    try {
      const syms = all().filter(function (s) { return !(cache.misses[s] && Date.now() - cache.misses[s] < DAY); });
      for (let i = 0; i < syms.length; i++) await quote(syms[i]);
      persist(); NW.emit('market');
      try { await earnings(); } catch (e) { /* the calendar is optional */ }
      for (let i = 0; i < syms.length; i++) {
        if (syms[i] === BENCH) continue;
        try { await metrics(syms[i]); } catch (e) { if (e.code === 'not_in_plan') break; }
        try { await news(syms[i]); } catch (e) { if (e.code === 'not_in_plan') break; }
      }
      await storms();
      lastError = null;
    } catch (e) { lastError = e; }
    running = false; lastRun = Date.now();
    persist(); NW.emit('market');
    schedule();
  }
  document.addEventListener('visibilitychange', function () { if (!document.hidden && wanted.size) schedule(true); });

  // ---- reading --------------------------------------------------------------------------
  function get(sym) {
    sym = symbol(sym);
    if (!sym) return null;
    const earn = cache.earnings && cache.earnings.map[sym];
    return { sym: sym, quote: cache.quotes[sym] || null, metrics: cache.metrics[sym] || null, news: (cache.news[sym] || {}).items || [],
             earnings: earn || '', miss: !!cache.misses[sym] };
  }
  // US market hours, Eastern time: 9:30 to 16:00 on weekdays (holidays not counted).
  function marketOpen(at) {
    const p = new Intl.DateTimeFormat('en-US', { timeZone: 'America/New_York', weekday: 'short', hour: 'numeric', minute: 'numeric', hour12: false }).formatToParts(new Date(at || Date.now()));
    const v = {}; p.forEach(function (x) { v[x.type] = x.value; });
    const mins = Number(v.hour) % 24 * 60 + Number(v.minute);
    return ['Sat', 'Sun'].indexOf(v.weekday) < 0 && mins >= 570 && mins < 960;
  }
  function stamp(q) {
    if (!q || !q.t) return '';
    const time = new Date(q.t).toLocaleTimeString('en-US', { hour: 'numeric', minute: '2-digit', timeZone: 'America/New_York' });
    return (marketOpen() ? 'Last trade ' : 'Market closed · last trade ') + time + ' ET';
  }
  function callsPerMinute(n) { const s = every(); return s ? Math.round((n + 1) * 60 / s) : 0; }

  NW.marketdata = {
    ready: ready, symbol: symbol, tickerOf: tickerOf, abroad: abroad, watch: watch, unwatch: unwatch, get: get, bench: function () { return get(BENCH); },
    storms: function () { return cache.storms || null; }, refresh: function () { schedule(true); }, every: every, callsPerMinute: callsPerMinute, limit: PER_MIN,
    stamp: stamp, marketOpen: marketOpen, lastError: function () { return lastError; }, lastRun: function () { return lastRun; }, copyFor: copyFor,
    test: async function () { const q = await quote('AAPL'); persist(); return q; },
    clear: function () { cache = { quotes: {}, metrics: {}, news: {}, misses: {} }; persist(); NW.emit('market'); }
  };
})(window.NW);
