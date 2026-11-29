/* I-Net relay: a Cloudflare Worker that fetches what a browser cannot, for I-Net only.
   It is not a general proxy: it answers three fixed questions, and only for requests that carry your token.

   GET /health                              -> { ok: true }
   GET /news?q=<query>&days=14              -> { items: [{ title, url, source, date }] }   from Google News search (RSS)
   GET /sec/leadership?tickers=CB,TRV&days=45 -> { filings: [{ ticker, cik, company, date, items, url }] }
        8-K filings that include Item 5.02 (departure or appointment of directors and officers), from SEC EDGAR.

   Settings (Cloudflare dashboard, Worker, Settings, Variables and secrets):
   - TOKEN   (secret)  any long random string; paste the same string into I-Net, Settings, Relay
   - SEC_UA  (secret)  "I-Net personal app your@email.com"; the SEC asks every automated request to name a contact
   - ORIGIN  (text)    https://YOUR-USERNAME.github.io   (required: the only site allowed to call the relay from a browser)
   Nothing personal lives in this file; the repository is public. */

const NEWS_TTL = 15 * 60;       // seconds the relay reuses a news answer
const SEC_TTL = 60 * 60;
const TICKERS_TTL = 24 * 60 * 60;

export default {
  async fetch(request, env, ctx) {
    const origin = env.ORIGIN || '';
    const cors = {
      'Access-Control-Allow-Origin': origin,
      'Access-Control-Allow-Headers': 'X-INet-Token',
      'Access-Control-Allow-Methods': 'GET, OPTIONS',
      'Access-Control-Max-Age': '86400',
      'Vary': 'Origin'
    };
    if (!origin) return new Response(JSON.stringify({ error: 'origin' }), { status: 500, headers: { 'content-type': 'application/json' } });
    if (request.method === 'OPTIONS') return new Response(null, { status: 204, headers: cors });
    const json = (body, status) => new Response(JSON.stringify(body), { status: status || 200, headers: Object.assign({ 'content-type': 'application/json' }, cors) });
    if (request.method !== 'GET') return json({ error: 'method' }, 405);
    if (!env.TOKEN || request.headers.get('X-INet-Token') !== env.TOKEN) return json({ error: 'token' }, 401);

    const url = new URL(request.url);
    try {
      if (url.pathname === '/health') return json({ ok: true, sec: !!env.SEC_UA });
      if (url.pathname === '/news') {
        const q = (url.searchParams.get('q') || '').slice(0, 200);
        if (!q) return json({ error: 'q' }, 400);
        const days = Math.min(60, Math.max(1, Number(url.searchParams.get('days')) || 14));
        return json({ items: await cached(ctx, 'news:' + q + ':' + days, NEWS_TTL, () => news(q, days)) });
      }
      if (url.pathname === '/sec/leadership') {
        if (!env.SEC_UA) return json({ error: 'sec_ua' }, 501);
        const tickers = (url.searchParams.get('tickers') || '').toUpperCase().split(',').map(s => s.trim()).filter(s => /^[A-Z][A-Z0-9.\-]{0,9}$/.test(s)).slice(0, 40);
        const days = Math.min(120, Math.max(1, Number(url.searchParams.get('days')) || 45));
        return json({ filings: await cached(ctx, 'sec:' + tickers.join(',') + ':' + days, SEC_TTL, () => leadership(env, ctx, tickers, days)) });
      }
      return json({ error: 'not_found' }, 404);
    } catch (e) {
      return json({ error: 'upstream', detail: String(e && e.message || e).slice(0, 200) }, 502);
    }
  }
};

// Reuse answers for a while, so two devices and repeated opens cost one upstream call.
async function cached(ctx, key, ttl, make) {
  const cache = typeof caches !== 'undefined' ? caches.default : null;
  const req = new Request('https://inet-relay.cache/' + encodeURIComponent(key));
  if (cache) { const hit = await cache.match(req); if (hit) return hit.json(); }
  const value = await make();
  if (cache) {
    const res = new Response(JSON.stringify(value), { headers: { 'content-type': 'application/json', 'cache-control': 'max-age=' + ttl } });
    const put = cache.put(req, res);
    if (ctx && ctx.waitUntil) ctx.waitUntil(put); else await put;
  }
  return value;
}

// ---- news: Google News search, RSS ------------------------------------------------------------
function decode(s) {
  return String(s || '').replace(/<!\[CDATA\[([\s\S]*?)\]\]>/g, '$1').replace(/&amp;/g, '&').replace(/&lt;/g, '<').replace(/&gt;/g, '>')
    .replace(/&quot;/g, '"').replace(/&#39;|&apos;/g, "'").replace(/&#(\d+);/g, (m, n) => String.fromCharCode(Number(n))).replace(/<[^>]+>/g, '').trim();
}
function tag(block, name) { const m = new RegExp('<' + name + '(?:\\s[^>]*)?>([\\s\\S]*?)</' + name + '>').exec(block); return m ? decode(m[1]) : ''; }
export function parseRss(xml) {
  const out = [];
  const re = /<item>([\s\S]*?)<\/item>/g;
  let m;
  while ((m = re.exec(xml)) && out.length < 40) {
    const b = m[1];
    let title = tag(b, 'title'), source = tag(b, 'source');
    // Google appends " - Publisher" to every title.
    if (source && title.endsWith(' - ' + source)) title = title.slice(0, -(source.length + 3));
    const d = new Date(tag(b, 'pubDate'));
    out.push({ title: title, url: tag(b, 'link'), source: source, date: isNaN(d) ? '' : d.toISOString() });
  }
  return out;
}
async function news(q, days) {
  const u = 'https://news.google.com/rss/search?q=' + encodeURIComponent(q + ' when:' + days + 'd') + '&hl=en-US&gl=US&ceid=US:en';
  const res = await fetch(u, { headers: { 'user-agent': 'Mozilla/5.0 (I-Net relay)' } });
  if (!res.ok) throw new Error('news ' + res.status);
  return parseRss(await res.text()).slice(0, 15);
}

// ---- SEC: 8-K Item 5.02 -------------------------------------------------------------------------
async function sec(env, path) {
  const res = await fetch(path, { headers: { 'user-agent': env.SEC_UA, 'accept': 'application/json' } });
  if (!res.ok) throw new Error('sec ' + res.status + ' ' + path);
  return res.json();
}
async function tickerMap(env, ctx) {
  return cached(ctx, 'sec:tickers', TICKERS_TTL, async () => {
    const j = await sec(env, 'https://www.sec.gov/files/company_tickers.json');
    const map = {};
    Object.keys(j).forEach(k => { const r = j[k]; map[String(r.ticker).toUpperCase()] = { cik: r.cik_str, name: r.title }; });
    return map;
  });
}
export function pickLeadership(sub, ticker, cik, since) {
  const r = (sub && sub.filings && sub.filings.recent) || {};
  const out = [];
  (r.form || []).forEach((form, i) => {
    if (form !== '8-K' && form !== '8-K/A') return;
    const items = String((r.items || [])[i] || '');
    const date = (r.filingDate || [])[i] || '';
    if (items.split(',').map(s => s.trim()).indexOf('5.02') < 0 || date < since) return;
    const acc = String((r.accessionNumber || [])[i] || '');
    const doc = (r.primaryDocument || [])[i] || '';
    out.push({ ticker: ticker, cik: cik, company: sub.name || '', date: date, items: items, form: form,
               url: 'https://www.sec.gov/Archives/edgar/data/' + Number(cik) + '/' + acc.replace(/-/g, '') + '/' + doc });
  });
  return out;
}
async function leadership(env, ctx, tickers, days) {
  const map = await tickerMap(env, ctx);
  const since = new Date(Date.now() - days * 864e5).toISOString().slice(0, 10);
  const out = [];
  for (const t of tickers) {
    const hit = map[t] || map[t.replace('.', '-')];
    if (!hit) continue;
    const cik = String(hit.cik).padStart(10, '0');
    const sub = await sec(env, 'https://data.sec.gov/submissions/CIK' + cik + '.json');
    pickLeadership(sub, t, cik, since).forEach(f => out.push(f));
    await new Promise(r => setTimeout(r, 120));   // the SEC asks for no more than 10 requests a second
  }
  return out.sort((a, b) => b.date.localeCompare(a.date));
}
