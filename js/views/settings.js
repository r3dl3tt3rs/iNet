/* Settings: a menu of sections, each on its own page (#settings/<section>). On a wide screen the menu stays on
   the left; on the phone it is a list you tap into, with a back link.
   To add a section: one entry in SECTIONS (id, label, icon, status line, card functions). */
(function (NW) {
  'use strict';
  const h = NW.h, U = NW.util, ui = NW.ui, C = NW.config;
  let root = null, modelList = null, syncEl = null, wasEmpty = false;

  function linesOf(t) { return String(t || '').split('\n').map(function (s) { return s.trim(); }).filter(Boolean); }
  function note(el, text, kind) { el.textContent = text || ''; el.className = 'draft-status' + (kind ? ' is-' + kind : ''); }
  function rerender() { render(); }
  function card(title, sub) {
    const kids = Array.prototype.slice.call(arguments, 2);
    return h('section.set-card', h('div.set-head', h('h2', title), sub ? h('p.fine', sub) : null), kids);
  }

  // ---- Claude ----------------------------------------------------------------------
  function claudeCard() {
    const d = NW.device.get(), shared = NW.store.settings().shared;
    const status = h('div.draft-status', { role: 'status' });
    const keyIn = ui.input(d.apiKey, { type: 'password', placeholder: 'sk-ant-…', autocomplete: 'off', spellcheck: 'false' });
    const ids = (modelList || []).map(function (m) { return [m.id, m.name === m.id ? m.id : m.name + ' (' + m.id + ')']; });
    if (!ids.some(function (x) { return x[0] === d.model; })) ids.unshift([d.model, d.model]);
    const model = ui.select(ids, d.model);
    const custom = ui.input('', { placeholder: 'or type a model id' });
    const searchOn = h('input', { type: 'checkbox', id: 's-search', checked: d.searchOn });
    const maxS = ui.select([[1, '1'], [2, '2'], [3, '3'], [4, '4'], [5, '5']], d.maxSearches);
    const share = h('input', { type: 'checkbox', id: 's-share', checked: !!shared.apiKey });

    function save() {
      const k = keyIn.value.trim();
      NW.device.set({ apiKey: k, model: custom.value.trim() || model.value, searchOn: searchOn.checked, maxSearches: Number(maxS.value) });
      const want = share.checked ? k : '';
      if ((shared.apiKey || '') !== want) NW.store.saveSettings({ shared: Object.assign({}, shared, { apiKey: want }) });
      NW.emit('ai');
    }
    return card('Claude connection', 'The tool talks to Claude through an API key from the Claude Console. Usage is billed to that key, separately from any Claude subscription.',
      h('div.form',
        ui.field('API key', keyIn, 'Kept in this browser on this device. Set a monthly spend limit on the key in the Console.'),
        h('div.grid2', ui.field('Model', model), ui.field('Custom model', custom)),
        h('div.grid2',
          h('label.check', { for: 's-search' }, searchOn, 'Let Claude search the web for updates'),
          ui.field('Searches per contact, at most', maxS)),
        modelsBlock(),
        h('label.check', { for: 's-share' }, share, 'Share this key with my other devices through my data file'),
        h('p.fine', 'Leave sharing off to type the key on each device. With it on, the key is stored as plain text inside your data file.'),
        h('div.row.wrap',
          ui.btn('Save', function () { save(); note(status, 'Saved.'); }, { kind: 'primary' }),
          ui.btn('Test connection', async function () {
            save(); note(status, 'Calling Claude…');
            try { const r = await NW.ai.test(); note(status, 'Connected. ' + r.model + ' answered.', 'good'); }
            catch (e) { note(status, NW.ai.copyFor(e), 'crit'); }
          }),
          ui.btn('Load model list', async function () {
            save(); note(status, 'Asking Claude for its models…');
            try { modelList = await NW.ai.models(); rerender(); }
            catch (e) { note(status, NW.ai.copyFor(e), 'crit'); }
          }),
          h('a.btn', { href: 'https://platform.claude.com/', target: '_blank', rel: 'noopener' }, 'Open Claude Console')),
        status,
        h('p.fine', 'Spend so far this month, both devices: ' + NW.spend.money(NW.spend.summary().cost) + '. ', h('a', { href: '#settings/spend' }, 'See the breakdown')),
        badAnswer()));
  }
  // ---- market data ---------------------------------------------------------------------------
  function trackedTickers() {
    const set = new Set();
    NW.firms.list().forEach(function (f) { const t = NW.marketdata.tickerOf(f); if (t) set.add(t); });
    Object.keys(NW.landscape.markets()).forEach(function (k) { (NW.landscape.markets()[k].rows || []).forEach(function (r) { const t = NW.marketdata.symbol(r.ticker); if (t) set.add(t); }); });
    return Array.from(set);
  }
  function marketCard() {
    const d = NW.device.get(), shared = NW.store.settings().shared;
    const status = h('div.draft-status', { role: 'status' });
    const keyIn = ui.input(d.finnhubKey || '', { type: 'password', placeholder: 'Finnhub API key', autocomplete: 'off', spellcheck: 'false' });
    const every = ui.select([[0, 'Paused'], [15, 'Every 15 seconds'], [30, 'Every 30 seconds'], [60, 'Every minute'], [120, 'Every 2 minutes'], [300, 'Every 5 minutes'], [900, 'Every 15 minutes']], NW.marketdata.every());
    const share = h('input', { type: 'checkbox', id: 's-fshare', checked: !!shared.finnhubKey });
    const n = trackedTickers().length;
    const load = h('p.fine');
    function paintLoad() {
      const s = Number(every.value), per = s ? Math.round((n + 1) * 60 / s) : 0;
      load.textContent = n + ' ticker' + (n === 1 ? '' : 's') + ' known. ' + (s ? 'At this rate a screen with all of them asks for about ' + per + ' quotes a minute' + (per > NW.marketdata.limit ? '; I-Net spreads them to stay under ' + NW.marketdata.limit + ' a minute, so each price refreshes about every ' + Math.ceil((n + 1) * 60 / NW.marketdata.limit) + ' seconds instead.' : ', within the free limit.') : 'Prices are paused.');
    }
    every.addEventListener('change', paintLoad); paintLoad();
    function save() {
      const k = keyIn.value.trim();
      NW.device.set({ finnhubKey: k, marketEvery: Number(every.value) });
      const want = share.checked ? k : '';
      if ((shared.finnhubKey || '') !== want) NW.store.saveSettings({ shared: Object.assign({}, NW.store.settings().shared, { finnhubKey: want }) });
      NW.marketdata.refresh();
    }
    const last = NW.marketdata.lastRun(), err = NW.marketdata.lastError();
    return card('Market data', 'Live stock prices, 52-week ranges, company headlines and earnings dates for listed firms, from Finnhub, plus active hurricanes from the National Hurricane Center. Prices refresh only while a screen that shows them is open, and each one carries the time of its last trade.',
      h('div.form',
        ui.field('Finnhub API key', keyIn, 'Free at finnhub.io (about 60 calls a minute, personal use). Kept on this device.'),
        h('div.grid2', ui.field('Refresh prices', every), h('div')),
        load,
        h('label.check', { for: 's-fshare' }, share, 'Share this key with my other devices through my data file'),
        h('p.fine', 'Tickers come from each firm\'s confirmed identity, the Stock ticker field in its Edit dialog, and market rankings. US listings only on the free plan; mutuals and private firms have none.'),
        h('div.row.wrap',
          ui.btn('Save', function () { save(); note(status, 'Saved.', 'good'); rerender(); }, { kind: 'primary' }),
          ui.btn('Test', async function () {
            save(); note(status, 'Asking Finnhub for a test quote…');
            try { const q = await NW.marketdata.test(); note(status, q ? 'Connected. Test quote ' + q.c.toFixed(2) + ' (' + NW.marketdata.stamp(q) + ').' : 'Connected, but the test symbol returned no price.', 'good'); }
            catch (e) { note(status, NW.marketdata.copyFor(e), 'crit'); }
          }),
          ui.btn('Clear cached prices', function () { NW.marketdata.clear(); note(status, 'Cleared.'); }),
          h('a.btn', { href: 'https://finnhub.io/register', target: '_blank', rel: 'noopener' }, 'Get a free key')),
        status,
        last ? h('p.fine', 'Last refresh ' + new Date(last).toLocaleTimeString('en-US', { hour: 'numeric', minute: '2-digit' }) + (err ? '. Last problem: ' + NW.marketdata.copyFor(err) : '.')) : null));
  }

  function relayCard() {
    const c = NW.relay.cfg(), d = NW.device.get(), shared = NW.store.settings().shared;
    const status = h('div.draft-status', { role: 'status' });
    const urlIn = ui.input(d.relayUrl || c.url, { type: 'url', placeholder: 'https://inet-relay.<you>.workers.dev' });
    const tokIn = ui.input(d.relayToken || c.token, { type: 'password', placeholder: 'The TOKEN you set in Cloudflare', autocomplete: 'off', spellcheck: 'false' });
    const share = h('input', { type: 'checkbox', id: 's-rshare', checked: !!(shared.relay && shared.relay.url) });
    function save() {
      NW.device.set({ relayUrl: urlIn.value.trim().replace(/\/+$/, ''), relayToken: tokIn.value.trim() });
      const want = share.checked ? { url: urlIn.value.trim().replace(/\/+$/, ''), token: tokIn.value.trim() } : null;
      if (JSON.stringify(shared.relay || null) !== JSON.stringify(want)) NW.store.saveSettings({ shared: Object.assign({}, NW.store.settings().shared, { relay: want }) });
    }
    const sl = NW.relay.secLast();
    return card('Relay: headlines for every firm, SEC leadership alerts', 'Your own small Cloudflare Worker fetches what a browser cannot: news searches for any firm, private ones included, and SEC 8-K filings that report an officer or director appointed or leaving. Free on Cloudflare; about 10 minutes to set up once.',
      h('div.form',
        h('ol.steps',
          h('li', 'Create a free account at ', h('a', { href: 'https://dash.cloudflare.com/sign-up', target: '_blank', rel: 'noopener' }, 'dash.cloudflare.com'), '.'),
          h('li', 'Workers and Pages, Create, Create Worker. Name it inet-relay and deploy the starter.'),
          h('li', 'Edit code: replace everything with ', h('a', { href: NW.device.appUrl() + 'relay/worker.js', target: '_blank', rel: 'noopener' }, 'relay/worker.js'), ' (opens the file from this app), then Deploy.'),
          h('li', 'Settings, Variables and secrets: add TOKEN (a long random string, as a secret), SEC_UA (I-Net personal app and your email, as a secret) and ORIGIN (' + location.origin + ', this app\'s address).'),
          h('li', 'Paste the Worker address and the token below, then Test.')),
        ui.field('Relay address', urlIn), ui.field('Token', tokIn),
        h('label.check', { for: 's-rshare' }, share, 'Share the relay with my other devices through my data file'),
        h('div.row.wrap',
          ui.btn('Save', function () { save(); note(status, 'Saved.', 'good'); }, { kind: 'primary' }),
          ui.btn('Test', async function () {
            save(); note(status, 'Calling the relay…');
            try { const r = await NW.relay.health(); note(status, 'Connected.' + (r.sec ? ' SEC checks on.' : ' SEC checks off: add SEC_UA in Cloudflare.'), 'good'); }
            catch (e) { note(status, NW.relay.copyFor(e), 'crit'); }
          }),
          ui.btn('Check SEC filings now', async function () {
            save(); note(status, 'Checking SEC filings for your listed firms…');
            try { const n = await NW.relay.leadership(true); note(status, n ? U.plural(n, 'new leadership filing') + ' added to Updates.' : 'No new leadership filings in the last 45 days.', 'good'); }
            catch (e) { note(status, NW.relay.copyFor(e), 'crit'); }
          })),
        status,
        sl ? h('p.fine', 'Last SEC check ' + U.ago(U.iso(new Date(sl.at))) + ': ' + U.plural(sl.filings, 'filing') + ' seen, ' + sl.found + ' new.') : null,
        h('p.fine', 'Headlines come from Google News search, using the firm\'s confirmed name plus "insurance" to keep namesakes out; change the search for a firm in its Edit dialog. SEC filings cover listed US firms only.')));
  }

  // The last answer I-Net could not read, kept on this device so the cause can be diagnosed.
  function badAnswer() {
    const b = NW.ai.lastBad();
    if (!b) return null;
    const label = (C.FEATURES || {})[b.feature] || b.feature || 'a feature';
    return h('details.bad-answer', h('summary', 'Last unreadable answer: ' + label + ', ' + U.ago(String(b.at).slice(0, 10)) + ' (' + (b.stop === 'max_tokens' ? 'cut off at the length limit' : b.stop === 'pause_turn' ? 'search ran out of rounds' : b.why) + ')'),
      h('pre.bad-text', b.text || '(empty)'),
      h('div.row.wrap', ui.btn('Copy', function () { ui.copy(JSON.stringify(b, null, 2), 'Copied. Paste it to Claude to diagnose.'); }, { small: true }),
        ui.btn('Clear', function () { NW.ai.clearBad(); rerender(); }, { small: true })));
  }

  // ---- where the data lives ------------------------------------------------------------
  function homeCard() {
    const d = NW.device.get(), drive = NW.homes.drive, file = NW.homes.file;
    const status = h('div.draft-status', { role: 'status' });
    function choose(id) { NW.device.set({ home: id }); NW.store.syncNow(); rerender(); }
    function option(id, title, text, body, disabled) {
      const on = d.home === id;
      return h('div.home-opt', { class: (on ? 'on' : '') + (disabled ? ' off' : '') },
        h('label.home-pick', { for: 'home-' + id }, h('input', { type: 'radio', name: 'home', id: 'home-' + id, checked: on, disabled: disabled, onchange: function () { choose(id); } }),
          h('span', h('strong', title), h('small', text))),
        on && body ? h('div.home-body', body) : null);
    }
    const clientIn = ui.input(d.drive.clientId, { placeholder: '1234567890-abc….apps.googleusercontent.com', autocomplete: 'off', spellcheck: 'false' });
    const appUrl = NW.device.appUrl();
    const driveBody = [
      h('ol.steps',
        h('li', 'In Google Cloud, create an OAuth client for a web application. The setup guide has the clicks.'),
        h('li', 'Give Google this address as both the JavaScript origin (the part up to the first single slash) and the redirect URI (all of it): ',
          h('code.copyable', appUrl), ' ', ui.btn('Copy', function () { ui.copy(appUrl); }, { small: true })),
        h('li', 'Paste the client ID Google gives you:')),
      ui.field('Google client ID', clientIn),
      h('div.row.wrap',
        ui.btn(drive.hasToken() ? 'Reconnect' : 'Connect Google Drive', function () {
          NW.device.set({ drive: { clientId: clientIn.value.trim() } });
          if (!clientIn.value.trim()) { note(status, 'Paste the client ID first.', 'crit'); return; }
          drive.signIn(false);
        }, { kind: 'primary' }),
        drive.hasToken() ? ui.btn('Sync now', function () { NW.store.syncNow(); }) : null,
        drive.hasToken() ? ui.btn('Sign out of Drive', function () { drive.signOut(); rerender(); }) : null),
      h('p.fine', drive.hasToken()
        ? 'Connected' + (d.drive.email ? ' as ' + d.drive.email : '') + '. Your data is the file "' + NW.homes.FILE_NAME + '" in the Drive folder "' + NW.homes.FOLDER_NAME + '". Move that folder anywhere in your Drive; the tool keeps track of it.'
        : 'Not connected on this device yet.'),
      h('p.fine', 'Google signs this device out after an hour of use. The tool renews quietly when you open it, and asks you to reconnect if it lapses mid-session. Changes made meanwhile stay on this device and sync after.')
    ];
    const fileBody = [
      h('p.fine', file.name() ? 'Using "' + file.name() + '". Every change is written to it a few seconds later.' : 'Pick where the data file should live. Any folder works, including iCloud Drive or Dropbox.'),
      h('div.row.wrap',
        ui.btn('Create a new data file', async function () { try { await file.choose(false); NW.store.syncNow(); rerender(); } catch (e) { if (e && e.name !== 'AbortError') note(status, 'Could not use that file.', 'crit'); } }, { kind: file.name() ? '' : 'primary' }),
        ui.btn('Open an existing data file', async function () { try { await file.choose(true); NW.store.syncNow(); rerender(); } catch (e) { if (e && e.name !== 'AbortError') note(status, 'Could not open that file.', 'crit'); } }),
        file.name() ? ui.btn('Allow access', async function () { try { await file.allow(); NW.store.syncNow(); rerender(); } catch (e) { note(status, e.message || 'Not allowed.', 'crit'); } }) : null),
      h('p.fine', 'Chrome asks you to allow access again after a restart. A banner appears when it needs you.')
    ];
    return card('Where your data lives', 'A copy always stays on this device so the tool works offline. Choose where the master copy is kept. Switching merges what is here with what is there; nothing is erased.',
      h('div.homes',
        option('device', 'This device only', 'Nothing leaves this browser. No sync with your phone.'),
        option('drive', 'Google Drive', 'One file in your own Drive. Syncs between your Mac and iPhone.', driveBody),
        option('file', 'A file on this computer', file.supported() ? 'A file in a folder you pick. Mac or PC, Chrome or Edge.' : 'Not available in this browser. Works in Chrome or Edge on a computer.', fileBody, !file.supported())),
      (syncEl = h('p.sync-line'), paintSync(), syncEl), status);
  }
  function paintSync() {
    if (!syncEl) return;
    const sync = NW.store.state.sync;
    const words = { local: 'Saved on this device only.', pending: 'Changes waiting to sync.', saving: 'Syncing…',
      saved: 'In sync. Last synced ' + new Date(sync.at || Date.now()).toLocaleTimeString([], { hour: 'numeric', minute: '2-digit' }) + '.',
      offline: sync.msg, needs_auth: sync.msg || 'Needs you to sign in again.', error: sync.msg };
    NW.clear(syncEl);
    syncEl.className = 'sync-line sync-' + sync.state;
    syncEl.appendChild(h('i'));
    syncEl.appendChild(document.createTextNode(words[sync.state] || ''));
  }
  NW.on('status', paintSync);
  NW.on('gmail', function () { if (root && !ui.modalOpen() && !(document.activeElement && /INPUT|TEXTAREA/.test(document.activeElement.tagName))) render(); });

  // ---- other devices -----------------------------------------------------------------------
  function devicesCard() {
    const d = NW.device.get();
    if (!d.drive.clientId) return null;
    const id = d.drive.clientId;
    const shared = !!NW.store.settings().shared.apiKey;
    return card('Set up your phone', 'The iPhone keeps a home screen app separate from Safari, so set up inside the installed app, not in a browser tab.',
      h('ol.steps',
        h('li', 'On the iPhone, open ' + NW.device.appUrl() + ' in Safari, tap Share, then Add to Home Screen.'),
        h('li', 'Open I-Net from the home screen icon, go to Settings, choose Google Drive and paste this client ID: ',
          h('code.copyable', id), ' ', ui.btn('Copy', function () { ui.copy(id); }, { small: true })),
        h('li', 'Tap Connect Google Drive and approve. Your data arrives.'),
        h('li', shared ? 'Your Claude key comes across in the data file, so there is nothing more to paste.' : 'Paste your Claude API key under Claude connection on the phone.')));
  }

  // Which model does which job. Cheap and fast for reading, the main model for writing, the strongest for the radar.
  function modelsBlock() {
    const d = NW.device.get();
    const ids = C.KNOWN_MODELS.concat((modelList || []).map(function (m) { return m.id; }));
    const uniq = ids.filter(function (x, i) { return ids.indexOf(x) === i; });
    return h('details.models-box', h('summary', 'Models by task'),
      h('p.fine', 'Haiku is about 20 times cheaper than Sonnet and fine for reading and summarizing. Opus costs about twice Sonnet and is worth it for the weekly radar, where judgment matters most.'),
      Object.keys(C.MODEL_TASKS).map(function (k) {
        const t = C.MODEL_TASKS[k];
        const cur = (d.models || {})[k] || '';
        const sel = ui.select([['', 'Default: ' + (t.def || 'the main model above')]].concat(uniq.map(function (m) { return [m, m]; })), cur);
        sel.addEventListener('change', function () { const ms = Object.assign({}, d.models || {}); if (sel.value) ms[k] = sel.value; else delete ms[k]; NW.device.set({ models: ms }); });
        return ui.field(t.label, sel, t.hint);
      }));
  }

  // ---- Spend ---------------------------------------------------------------------------------
  function spendCard() {
    const S = NW.spend, months = S.months();
    let sel = (sub2 && /^\d{4}-\d{2}$/.test(sub2)) ? sub2 : months[0].month;
    const s = S.summary(sel), cap = S.budget(), cur = sel === U.today().slice(0, 7);
    const pct = cap ? Math.min(100, Math.round(s.cost / cap * 100)) : 0;
    const label = function (m) { const p = m.split('-'); return new Date(Number(p[0]), Number(p[1]) - 1, 1).toLocaleString([], { month: 'long', year: 'numeric' }); };
    const monthSel = ui.select(months.map(function (m) { return [m.month, label(m.month) + ' · ' + S.money(m.cost)]; }), sel, { 'aria-label': 'Month' });
    monthSel.addEventListener('change', function () { NW.nav.go('settings/spend/' + monthSel.value); });
    function tokens(n) { return n < 1000 ? U.plural(n, 'token') : Math.round(n / 1000).toLocaleString() + 'k tokens'; }
    function table(obj, nameOf) {
      const keys = Object.keys(obj).sort(function (a, b) { return obj[b].cost - obj[a].cost; });
      if (!keys.length) return h('p.fine', 'Nothing yet.');
      const max = Math.max.apply(null, keys.map(function (k) { return obj[k].cost; })) || 1;
      return h('div.spend-rows', keys.map(function (k) {
        const r = obj[k];
        return h('div.spend-row', h('span.sr-name', nameOf(k)),
          h('span.sr-bar', h('i', { style: { width: Math.max(2, Math.round(r.cost / max * 100)) + '%' } })),
          h('span.sr-cost', S.money(r.cost)),
          r.calls ? h('span.sr-meta', U.plural(r.calls, 'call') + (r.searches ? ', ' + U.plural(r.searches, 'search', 'searches') : '') + ', ' + tokens(r.tokensIn + r.tokensOut)) : null);
      }));
    }
    const days = [];
    for (let i = 1; i <= s.daysInMonth; i++) days.push(s.byDay[String(i).padStart(2, '0')] || 0);
    const dmax = Math.max.apply(null, days) || 1, today = Number(U.today().slice(8, 10));
    const budgetIn = ui.input(cap || '', { type: 'number', min: '0', step: '1', inputmode: 'decimal', placeholder: 'e.g. 20' });
    const status = h('div.draft-status', { role: 'status' });
    return [
      card('Claude spend', 'Estimated from the tokens and searches Claude reports for every call, at list prices, across both devices. The Claude Console has the actual bill and your hard spend limit.',
        h('div.row.wrap', monthSel),
        h('div.spend-hero',
          h('div', h('span.spend-big', S.money(s.cost)), h('span.muted', ' ' + (cur ? 'so far this month' : 'that month'))),
          cur && s.projected != null ? h('div.muted', 'On pace for about ' + S.money(s.projected) + ' by month end') : null,
          cap && cur ? h('div.spend-budget', { class: s.cost >= cap ? 'over' : pct >= 80 ? 'near' : '' },
            h('div.sb-track', h('i', { style: { width: pct + '%' } })), h('span', pct + '% of your ' + S.money(cap) + ' monthly budget')) : null),
        h('div.spend-days', { 'aria-label': 'Spend by day' }, days.map(function (v, i) {
          return h('span', { class: cur && i + 1 === today ? 'today' : '', title: 'Day ' + (i + 1) + ': ' + S.money(v) }, h('i', { style: { height: (v ? Math.max(4, Math.round(v / dmax * 100)) : 0) + '%' } }));
        })),
        s.guessed ? h('p.fine', 'Some calls used a model without a known price; they are counted at Sonnet prices.') : null),
      card('Where it went', null,
        h('h4.form-h.first', 'By feature'), table(s.byFeature, function (k) { return C.FEATURES[k] || k; }),
        h('h4.form-h', 'By model'), table(s.byModel, function (k) { return k; }),
        h('h4.form-h', 'By device'), table(Object.keys(s.byDevice).reduce(function (o, k) { o[k] = { cost: s.byDevice[k], calls: 0, tokensIn: 0, tokensOut: 0, searches: 0 }; return o; }, {}), function (k) { return k; })),
      card('Budget', 'A soft alert inside I-Net: a banner appears once the month passes it. It does not stop anything. Set the hard stop as a spend limit in the Claude Console.',
        h('div.grid2', ui.field('Monthly budget, US dollars', budgetIn), h('div')),
        h('div.row.wrap',
          ui.btn('Save budget', function () { S.setBudget(budgetIn.value); note(status, budgetIn.value ? 'Saved.' : 'Budget cleared.', 'good'); }, { kind: 'primary', small: true }),
          h('a.btn.btn-sm', { href: 'https://platform.claude.com/', target: '_blank', rel: 'noopener' }, 'Open Claude Console')),
        status,
        h('p.fine', 'Prices used: ' + C.PRICES.filter(function (p) { return p.match; }).map(function (p) { return p.match.replace('claude-', '').replace(/-\d+$/, '') + ' $' + p.in + ' / $' + p.out; }).join(', ') + ' per million tokens in / out; web search $10 per 1,000.'))
    ];
  }

  // ---- Exec Moves Radar -----------------------------------------------------------------------
  function radarCard() {
    const R = NW.radar, g = R.config(), last = R.lastResult();
    const status = h('div.draft-status', { role: 'status' });
    const rules = ui.area(g.rules || R.DEFAULT_RULES, { rows: 10 });
    const maxS = ui.select([[8, '8'], [12, '12'], [15, '15'], [20, '20'], [25, '25']], g.maxSearches || 15);
    const sc = g.schedule;
    const every = ui.select([['weekly', 'Every week'], ['biweekly', 'Every two weeks'], ['monthly', 'Once a month'], ['manual', 'Only when I run it']], sc.every);
    const day = ui.select(R.DAYS.map(function (d, i) { return [i, d]; }), sc.day);
    const hours = []; for (let i = 0; i < 24; i++) hours.push([i, 'From ' + R.hourLabel(i)]);
    const hour = ui.select(hours, sc.hour);
    const schedStatus = h('div.draft-status', { role: 'status' });
    function paintWhen() {
      const manual = every.value === 'manual';
      day.disabled = manual; hour.disabled = manual;
      dayField.querySelector('label').textContent = every.value === 'monthly' ? 'On the first' : 'On';
    }
    const dayField = ui.field('On', day);
    every.addEventListener('change', paintWhen);
    const searchesField = ui.field('Searches per scan, at most', maxS, 'Each search is $0.01 on your key. Longer gaps between scans need more searches to cover the news.');
    const el = card('Exec Moves Radar', 'Claude scans the trade press for executive moves that fit your rules. Finds wait in Prospects with a brief and a draft note. People already in I-Net come in as updates on their record instead.',
      h('p.fine', g.on ? ('On. ' + (g.lastRun ? 'Last scan ' + U.ago(U.iso(new Date(g.lastRun))) + (last && !last.error ? ': ' + U.plural(last.added || 0, 'new prospect') + ', ' + U.plural(last.searches || 0, 'search', 'searches') : '') + '.' : 'Not run yet.') +
        (R.nextLabel(g) ? ' Next scan: ' + R.nextLabel(g) + '.' : sc.every === 'manual' ? ' Scans only when you press Run radar now in Prospects.' : '') + (last && last.error ? ' Last attempt failed: ' + last.error : '')) : 'Off.'),
      h('h4.form-h.first', 'Schedule'),
      h('div.grid3', ui.field('How often', every), dayField, ui.field('Time', hour)),
      h('div.grid2', searchesField, h('div')),
      h('p.fine', 'A scan runs the first time either device opens I-Net after the scheduled time, so an early-morning time means finds are waiting when you start your day. Each scan covers everything since the one before.'),
      h('div.row.wrap', ui.btn('Save schedule', async function () {
        await R.setSchedule({ every: every.value, day: day.value, hour: hour.value });
        await R.setRules(R.config().rules, maxS.value);
        note(schedStatus, R.describe() + '. ' + (R.nextLabel() ? 'Next scan: ' + R.nextLabel() + '.' : ''), 'good');
      }, { kind: 'primary', small: true })),
      schedStatus,
      h('details', h('summary', 'Targeting rules'),
        h('p.fine', 'Plain language; Claude follows it literally. Your proof points come from your profile below. Your current employer is excluded automatically.'),
        rules,
        h('div.row.wrap',
          ui.btn('Save rules', async function () { await R.setRules(rules.value === R.DEFAULT_RULES ? '' : rules.value, maxS.value); note(status, 'Saved.', 'good'); }, { kind: 'primary', small: true }),
          ui.btn('Reset to default', function () { rules.value = R.DEFAULT_RULES; }, { small: true }))),
      h('div.row.wrap',
        g.on ? ui.btn('Open Prospects', function () { NW.go('prospects'); }, { kind: 'primary' }) : ui.btn('Turn on', async function () { await R.turnOn(); rerender(); }, { kind: 'primary' }),
        g.on ? ui.btn('Turn off', async function () { await R.turnOff(); rerender(); }, { kind: 'danger-quiet' }) : null),
      status);
    el.id = 'set-radar';
    paintWhen();
    return el;
  }

  // ---- Change log ------------------------------------------------------------------------------
  function changelogCard() {
    const box = h('div');
    const el = card('Change log', 'Every change to your data on this device, field by field: what changed, from what to what, and who changed it (you, Gmail, the radar, a web scan, or your other device through sync). Kept on this device only, last 5,000 changes.', box);
    changelogInto(box);
    return el;
  }
  function changelogInto(container) {
    const m = { body: container, foot: h('div.row.wrap.log-foot') };
    const q = ui.input('', { type: 'search', placeholder: 'Search names, fields, values' });
    const srcs = {};
    NW.changelog.all().forEach(function (e) { srcs[e.src] = 1; });
    const src = ui.select([['', 'Every source']].concat(Object.keys(srcs).sort().map(function (s) { return [s, s]; })), '');
    const kinds = {};
    NW.changelog.all().forEach(function (e) { kinds[e.kind] = 1; });
    const kind = ui.select([['', 'Every kind']].concat(Object.keys(kinds).sort().map(function (s) { return [s, s]; })), '');
    const list = h('div.log-list');
    let limit = 150;
    function paint() {
      NW.clear(list);
      const words = q.value.toLowerCase().split(/\s+/).filter(Boolean);
      const rows = NW.changelog.all().filter(function (e) {
        if (src.value && e.src !== src.value) return false;
        if (kind.value && e.kind !== kind.value) return false;
        if (!words.length) return true;
        const hay = (e.kind + ' ' + e.name + ' ' + e.lines.join(' ') + ' ' + e.src).toLowerCase();
        return words.every(function (w) { return hay.indexOf(w) >= 0; });
      });
      if (!rows.length) { list.appendChild(h('p.muted', 'Nothing logged yet that matches.')); return; }
      let day = '';
      rows.slice(0, limit).forEach(function (e) {
        const d = new Date(e.t), dk = U.iso(d);
        if (dk !== day) { day = dk; list.appendChild(h('h4.log-day', U.fmtDate(dk))); }
        list.appendChild(h('div.log-entry',
          h('div.log-top', h('span.log-time', String(d.getHours()).padStart(2, '0') + ':' + String(d.getMinutes()).padStart(2, '0')),
            h('span.chip.log-src', e.src), h('span.log-what', h('strong', e.kind + ' ' + e.act), e.name ? ': ' + e.name : '')),
          e.lines.length ? h('ul.log-lines', e.lines.map(function (l) { return h('li', l); })) : null));
      });
      if (rows.length > limit) list.appendChild(h('div.row', ui.btn('Show ' + Math.min(150, rows.length - limit) + ' more', function () { limit += 150; paint(); }, { small: true }), h('span.muted', (rows.length - limit) + ' older')));
    }
    q.addEventListener('input', U.debounce(paint, 150));
    src.addEventListener('change', paint);
    kind.addEventListener('change', paint);
    m.body.appendChild(h('div.form', h('div.toolbar.log-tools', h('div.search', ui.icon('search'), q), src, kind), list));
    m.foot.appendChild(ui.btn('Export as CSV', function () { NW.forms.download('inet-change-log-' + U.today() + '.csv', NW.changelog.csv(), 'text/csv'); }, { small: true }));
    m.body.appendChild(m.foot);
    paint();
  }

  // ---- Gmail -------------------------------------------------------------------------------
  function gmailCard() {
    const G = NW.gmail, g = G.config(), d = NW.device.get(), st = G.state, last = G.lastResult();
    const status = h('div.draft-status', { role: 'status' });
    const intro = 'Logs email with your contacts on their timelines, finds their email addresses, and can have Claude summarize new threads for you to review. It reads Gmail from this device and only searches for your contacts.';
    if (d.home !== 'drive' || !NW.homes.drive.configured()) {
      return card('Gmail', intro, h('p.fine', 'Works once your data lives in Google Drive (Settings, Data and sync), because it uses the same Google sign-in.'));
    }
    const sum = h('input', { type: 'checkbox', id: 's-gm-sum', checked: g.summaries !== false, onchange: function () { G.setSummaries(sum.checked); } });
    let body;
    if (!g.on) {
      body = [
        h('ul.fine-list',
          h('li', 'Automatic: every email you send to a contact or receive from one goes on their timeline (date, subject, first line). Last contact and warmth update by themselves.'),
          h('li', 'For review in Updates: email addresses found for contacts who have none, and, if you allow it, a short Claude summary of each new thread with a suggested next step.'),
          h('li', 'Google will ask for read-only access to Gmail and show its "unverified app" screen. Choose Advanced, then Go to I-Net.')),
        h('div.row.wrap', ui.btn('Connect Gmail', function () { G.connect(); }, { kind: 'primary', icon: 'mail' }))
      ];
    } else {
      const ok = G.usable();
      const lastLine = last ? (last.error ? 'Last check ' + U.ago(new Date(last.when).toISOString()) + ': ' + last.error
        : 'Last check ' + U.ago(new Date(last.when).toISOString()) + ': ' + U.plural(last.scanned || 0, 'message') + ' read, ' + NW.views.updates.gmailSummary(last).replace(/^Gmail: /, '')) : 'Not checked yet on this device.';
      body = [
        h('p.fine', ok ? 'On. Checks when the app opens or comes back to the front, at most every 3 hours, from whichever device gets there first. The first check looks back 120 days.'
          : 'On, but this device does not have Gmail permission yet.'),
        h('label.check', { for: 's-gm-sum' }, sum, 'Summarize new threads with Claude (sends those threads to Claude, billed to your key)'),
        h('p.fine', st.running ? st.progress : lastLine),
        h('div.row.wrap',
          ok ? ui.btn(st.running ? 'Checking…' : 'Check now', function () {
            G.run({ manual: true }).then(function (r) { if (r) note(status, r.error || NW.views.updates.gmailSummary(r), r.error ? 'crit' : 'good'); }).catch(function (e) { note(status, e.message, 'crit'); });
          }, { kind: 'primary', disabled: st.running }) : ui.btn('Give Gmail permission on this device', function () { G.connect(); }, { kind: 'primary', icon: 'mail' }),
          ui.btn('Turn off', function () { G.turnOff(); rerender(); }, { kind: 'danger-quiet' }))
      ];
    }
    return card('Gmail', intro, body, status);
  }

  // ---- backup ----------------------------------------------------------------------------
  function backupCard() {
    const n = NW.store.counts();
    const pick = h('input', { type: 'file', accept: '.json,application/json', id: 's-restore' });
    const status = h('div.draft-status', { role: 'status' });
    pick.addEventListener('change', function () {
      const f = pick.files && pick.files[0];
      if (!f) return;
      const r = new FileReader();
      r.onload = async function () {
        let doc = null;
        try { doc = JSON.parse(String(r.result)); } catch (e) { doc = null; }
        const res = await NW.forms.restoreBackup(doc);
        note(status, res.text, res.ok ? 'good' : 'crit');
        pick.value = '';
      };
      r.readAsText(f);
    });
    return card('Backup and import', U.plural(n.contacts, 'contact') + ', ' + U.plural(n.opps, 'opportunity', 'opportunities') + ', ' + U.plural(n.edges, 'recorded link') + ', ' + U.plural(n.activities, 'timeline entry', 'timeline entries') + ' on this device.',
      h('div.row.wrap',
        ui.btn('Save a full backup', function () { NW.forms.exportBackup(); }, { kind: 'primary' }),
        ui.btn('Export contacts as CSV', function () { NW.forms.exportCsv(); }),
        ui.btn('Import spreadsheet', function () { NW.forms.openImport(); })),
      ui.field('Restore from a backup file', pick), status);
  }

  // ---- screen lock --------------------------------------------------------------------------
  function lockCard() {
    if (!NW.lock.available()) return null;
    const on = NW.lock.enabled();
    const pin = ui.input('', { type: 'password', inputmode: 'numeric', autocomplete: 'new-password', placeholder: on ? 'New passcode' : 'Choose a passcode' });
    const status = h('div.draft-status', { role: 'status' });
    return card('Screen lock', 'Ask for a passcode when the tool opens on this device. It keeps casual eyes out; it does not encrypt the data in the browser. Set it on each device.',
      h('div.row.wrap.lock-row', pin,
        ui.btn(on ? 'Change passcode' : 'Turn on', async function () {
          if (pin.value.length < 4) { note(status, 'Use at least 4 characters.', 'crit'); return; }
          await NW.lock.set(pin.value); pin.value = ''; rerender();
        }, { kind: 'primary' }),
        on ? ui.btn('Turn off', function () { NW.lock.clear(); rerender(); }) : null),
      h('p.fine', on ? 'On. If you forget it, erase this device below and reconnect to your data.' : 'Off.'), status);
  }

  // ---- you, voice, rhythm ------------------------------------------------------------------------
  function profileCard() {
    const s = NW.store.settings(), me = s.me, v = s.voice;
    const f = {
      name: ui.input(me.name), title: ui.input(me.title), company: ui.input(me.company), location: ui.input(me.location),
      headline: ui.area(me.headline, { rows: 3 }), goal: ui.area(me.goal, { rows: 2 }),
      proof: ui.area((me.proofPoints || []).join('\n'), { rows: 8, placeholder: 'One per line. Drafts use at most one, as written.' }),
      places: ui.input((me.places || []).join(', '), { placeholder: 'Cities you have lived in, comma separated' }),
      rules: ui.area((v.rules || []).join('\n'), { rows: 6 }), introWords: ui.input(v.introWords), checkinWords: ui.input(v.checkinWords), signoff: ui.input(v.signoff),
      cA: ui.input(s.cadence.A, { type: 'number', min: '1' }), cB: ui.input(s.cadence.B, { type: 'number', min: '1' }), cC: ui.input(s.cadence.C, { type: 'number', min: '1' })
    };
    const career = ui.rows([{ key: 'role', label: 'Role', grow: 3 }, { key: 'org', label: 'Organization', grow: 3 }, { key: 'from', label: 'From (year)' }, { key: 'to', label: 'To (blank = now)' }], me.career, 'Add role');
    const edu = ui.rows([{ key: 'school', label: 'School', grow: 3 }, { key: 'degree', label: 'Degree', grow: 2 }, { key: 'year', label: 'Year' }], me.education, 'Add school');
    function save() {
      NW.store.saveSettings({
        me: { name: f.name.value.trim(), title: f.title.value.trim(), company: f.company.value.trim(), location: f.location.value.trim(),
          headline: f.headline.value.trim(), goal: f.goal.value.trim(), career: career.value(), education: edu.value(),
          places: f.places.value.split(',').map(function (x) { return x.trim(); }).filter(Boolean), proofPoints: linesOf(f.proof.value) },
        voice: { rules: linesOf(f.rules.value), introWords: f.introWords.value.trim() || '60 to 90', checkinWords: f.checkinWords.value.trim() || '50 to 80', signoff: f.signoff.value.trim() },
        cadence: { A: Number(f.cA.value) || 21, B: Number(f.cB.value) || 45, C: Number(f.cC.value) || 90 }
      });
      ui.toast('Saved');
    }
    return card('You, your voice and your rhythm', 'Used in every draft and brief, and to find shared employers and schools on the map. Synced with your data.',
      h('div.form',
        h('div.grid2', ui.field('Name', f.name), ui.field('Title', f.title)),
        h('div.grid2', ui.field('Company', f.company), ui.field('Location', f.location)),
        ui.field('Summary', f.headline), ui.field('Goal', f.goal),
        h('h4.form-h', 'Career'), career.el, h('h4.form-h', 'Education'), edu.el,
        ui.field('Places', f.places), ui.field('Proof points', f.proof),
        h('h4.form-h', 'Voice rules for drafts'), ui.field('Rules, one per line', f.rules),
        h('div.grid3', ui.field('Intro length (words)', f.introWords), ui.field('Check-in length (words)', f.checkinWords), ui.field('Sign-off', f.signoff)),
        h('p.fine', 'Em and en dashes are stripped from every draft regardless.'),
        h('h4.form-h', 'Rhythm: days between contact, by tier'),
        h('div.grid3', ui.field('Tier A', f.cA), ui.field('Tier B', f.cB), ui.field('Tier C', f.cC)),
        h('div.row', ui.btn('Save', save, { kind: 'primary' }))));
  }

  // ---- opportunity scoring ----------------------------------------------------------------
  function scoringCard() {
    const prev = NW.store.settings().oppCriteria;
    const rows = ui.rows([{ key: 'label', label: 'What you weigh', grow: 4 }, { key: 'weight', label: 'Weight 0 to 5' }], prev.map(function (c) { return { label: c.label, weight: String(c.weight) }; }), 'Add a criterion');
    return card('How opportunities are scored', 'Each opportunity gets a 1 to 5 rating from you on every line below. The score is the average, weighted by these numbers. Synced with your data.',
      rows.el,
      h('div.row', ui.btn('Save', function () {
        const next = rows.value().filter(function (r) { return r.label; }).map(function (r) {
          const match = prev.find(function (p) { return p.label === r.label; });
          return { id: match ? match.id : 'c_' + U.slug(r.label), label: r.label, weight: U.clamp(Number(r.weight) || 0, 0, 5) };
        });
        if (!next.length) { ui.toast('Keep at least one criterion.', 'crit'); return; }
        NW.store.saveSettings({ oppCriteria: next });
        ui.toast('Saved');
      }, { kind: 'primary' })));
  }

  function aboutCard() {
    return card('About this tool', null,
      h('p.fine', 'Seniority is role rank (0 to 10, read from the title) combined with organization scale (1 to 5), so position is measured against the whole industry. A score marked ~ is an estimate until you set the organization scale on the contact.'),
      h('dl.kv', [5, 4, 3, 2, 1].map(function (n) { return [h('dt', String(n)), h('dd', C.ORG_SCALES[n])]; })),
      h('p.fine', 'Version ' + NW.VERSION + '. The app is only code; your data is on your devices and in the home you chose.'));
  }
  function eraseCard() {
    return card('Erase this device', 'Removes the copy of your data, your API key, the Google connection, the change log and the passcode from this browser. Your Drive or local data file is not touched, so connecting again brings everything back.',
      h('div.row', ui.btn('Erase this device', async function () {
        const ok = await ui.confirm({ title: 'Erase this device?', text: 'Removes the copy of your data, your API key, the Google connection and the passcode from this browser. Your Drive or local data file is not touched.', ok: 'Erase', danger: true });
        if (!ok) return;
        await NW.store.eraseDevice();
        try { localStorage.removeItem('nw.device.v1'); } catch (e) {}
        await NW.idb.del('fileHandle');
        if (NW.changelog) NW.changelog.clear();
        location.reload();
      }, { kind: 'danger-quiet' })));
  }

  // ---- sections ------------------------------------------------------------------------------
  // Each has a one-line status so the menu itself answers "is everything working?".
  const SECTIONS = [
    { id: 'claude', label: 'Claude', icon: 'key', cards: [claudeCard],
      status: function () { return NW.ai.ready() ? 'Connected · ' + NW.device.get().model.replace('claude-', '') : 'Not connected'; }, warn: function () { return !NW.ai.ready(); } },
    { id: 'spend', label: 'Spend', icon: 'coin', cards: [spendCard],
      status: function () { const c = NW.spend.summary().cost, b = NW.spend.budget(); return NW.spend.money(c) + ' this month' + (b ? ' of ' + NW.spend.money(b) : ''); },
      warn: function () { const b = NW.spend.budget(); return b && NW.spend.summary().cost >= b * 0.8; } },
    { id: 'data', label: 'Data and sync', icon: 'cloud', cards: [homeCard, devicesCard, backupCard],
      status: function () { const hm = NW.homes.current(); const st = NW.store.state.sync.state; return (hm ? hm.label : 'This device only') + (st === 'needs_auth' ? ' · needs sign-in' : st === 'error' ? ' · problem' : st === 'offline' ? ' · offline' : ''); },
      warn: function () { return ['needs_auth', 'error'].indexOf(NW.store.state.sync.state) >= 0; } },
    { id: 'market', label: 'Market data', icon: 'coin', cards: [marketCard, relayCard],
      status: function () { if (!NW.marketdata.ready()) return NW.relay.ready() ? 'Relay only' : 'Not connected'; const s = NW.marketdata.every(); return 'Finnhub · ' + (s ? (s < 60 ? 'every ' + s + 's' : s === 60 ? 'every minute' : 'every ' + s / 60 + ' min') : 'paused'); },
      warn: function () { return !!NW.marketdata.lastError(); } },
    { id: 'gmail', label: 'Gmail', icon: 'mail', cards: [gmailCard],
      status: function () { const g = NW.gmail.config(); if (!g.on) return 'Off'; if (!NW.gmail.usable()) return 'On · needs permission here'; const l = NW.gmail.lastResult(); return 'On' + (l && l.when ? ' · checked ' + U.ago(U.iso(new Date(l.when))) : ''); },
      warn: function () { return NW.gmail.config().on && !NW.gmail.usable(); } },
    { id: 'radar', label: 'Exec Moves Radar', icon: 'target', cards: [radarCard],
      status: function () { const g = NW.radar.config(); if (!g.on) return 'Off'; const n = NW.store.pendingProspects().length; return n ? 'On · ' + n + ' waiting' : NW.radar.nextLabel(g) ? 'Next scan ' + NW.radar.nextLabel(g) : NW.radar.describe(g); } },
    { id: 'you', label: 'You and your voice', icon: 'user', cards: [profileCard, scoringCard],
      status: function () { const me = NW.store.settings().me; return me.name ? me.name + (me.title ? ', ' + me.title : '') : 'Add your profile'; } },
    { id: 'security', label: 'Security', icon: 'lock', cards: [lockCard, eraseCard],
      status: function () { return NW.lock.available() && NW.lock.enabled() ? 'Screen lock on' : 'Screen lock off'; } },
    { id: 'log', label: 'Change log', icon: 'list', cards: [changelogCard],
      status: function () { return NW.changelog ? U.plural(NW.changelog.all().length, 'change', 'changes') + ' recorded' : ''; } },
    { id: 'about', label: 'About', icon: 'info', cards: [aboutCard], status: function () { return 'Version ' + NW.VERSION; } }
  ];
  let sub = '', sub2 = '';
  function wide() { return window.matchMedia('(min-width: 1000px)').matches; }

  function render() {
    if (!root) return;
    const cn = NW.nav.current();
    sub = cn.sub[0] || ''; sub2 = cn.sub[1] || '';
    if (!SECTIONS.some(function (s) { return s.id === sub; })) sub = '';
    const showing = sub || (wide() ? 'claude' : '');
    const keep = root.scrollTop;
    wasEmpty = NW.store.isEmpty();
    NW.clear(root);
    const menu = h('nav.set-menu', { 'aria-label': 'Settings sections' }, SECTIONS.map(function (s) {
      let line = '';
      try { line = s.status(); } catch (e) { line = ''; }
      return h('a.set-item', { href: '#settings/' + s.id, class: (s.id === showing ? 'on' : '') + (s.warn && s.warn() ? ' warn' : ''), 'aria-current': s.id === showing ? 'page' : null },
        h('span.si-icon', ui.icon(s.icon, 18)), h('span.si-text', h('strong', s.label), h('small', line)), h('span.si-go', ui.icon('chevron', 16)));
    }));
    const sec = SECTIONS.find(function (s) { return s.id === showing; });
    const page = h('div.set-page');
    if (sec) {
      page.appendChild(h('a.set-back', { href: '#settings' }, ui.icon('back', 16), 'Settings'));
      page.appendChild(h('h2.set-title', sec.label));
      sec.cards.forEach(function (fn) { const el = fn(); [].concat(el || []).forEach(function (x) { if (x) page.appendChild(x); }); });
    }
    root.appendChild(h('div.page-head', h('div', h('p.eyebrow', 'Version ' + NW.VERSION), h('h1', 'Settings'))));
    root.appendChild(h('div.set-layout', { class: sec ? 'has-page' : 'menu-only' }, menu, sec ? page : null));
    root.scrollTop = sub === lastSub ? keep : 0;
    lastSub = sub;
  }
  let lastSub = '';
  NW.on('spend', U.debounce(function () { if (root && (sub === 'spend' || !sub) && !ui.modalOpen() && !(document.activeElement && /INPUT|SELECT/.test(document.activeElement.tagName))) render(); }, 800));

  NW.views.settings = {
    title: 'Settings',
    mount: function (r) { root = r; render(); },
    // Typed values must survive background syncs, so this screen redraws only on its own actions.
    update: function () { if (wasEmpty && !NW.store.isEmpty()) render(); },
    unmount: function () { root = null; syncEl = null; }
  };
})(window.NW);
