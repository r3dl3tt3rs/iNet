/* Boot and routing. Each screen is a module in NW.views with mount(root), update() and unmount().
   To add a screen: write the view file, add it to ROUTES, add its script tag in index.html. */
(function (NW) {
  'use strict';
  NW.VERSION = '3.4.1';   // keep in step with version.json
  const h = NW.h, U = NW.util, ui = NW.ui;
  const ROUTES = [
    { id: 'week',     label: 'This week',     short: 'Week',     icon: 'week' },
    { id: 'opps',     label: 'Opportunities', short: 'Roles',    icon: 'opps' },
    { id: 'contacts', label: 'Contacts',      short: 'People',   icon: 'contacts' },
    { id: 'firms',    label: 'Firms',         short: 'Firms',    icon: 'firms' },
    { id: 'landscape', label: 'Landscape',    short: 'Market',   icon: 'landscape', wide: true },   // on the phone: from Firms
    { id: 'map',      label: 'Map',           short: 'Map',      icon: 'map' },
    { id: 'paths',    label: 'Warm paths', short: 'Paths',    icon: 'paths' },
    { id: 'updates',  label: 'Updates',    short: 'News',     icon: 'updates' },
    { id: 'settings', label: 'Settings',   short: 'Setup',    icon: 'setup' },
    { id: 'prospects', label: 'Prospects', short: 'Prospects', icon: 'target', hidden: true }   // reached from This week and Updates
  ];
  let current = null, viewEl = null, navEl = null, statusEl = null, bannerEl = null;

  ROUTES.forEach(function (r) { NW.nav.labels[r.id] = r.label; });
  function phone() { return window.matchMedia('(max-width: 820px)').matches; }
  function routeId() {
    const id = NW.nav.parse(location.hash).route;   // '#settings/spend' and '#map?p=…' belong to settings and map
    return ROUTES.some(function (r) { return r.id === id; }) ? id : 'week';
  }

  function renderNav() {
    if (!navEl) return;
    const active = routeId();
    const badges = NW.store.ready() ? { week: NW.health.queue().length, updates: NW.store.pendingUpdates().length + NW.store.pendingProspects().length } : {};
    NW.clear(navEl);
    ROUTES.filter(function (r) { return !r.hidden; }).forEach(function (r) {
      const on = r.id === active || (active === 'prospects' && r.id === 'updates');
      navEl.appendChild(h('a.nav-item', { href: '#' + r.id, class: (on ? 'on' : '') + (r.wide ? ' nav-wide' : ''), 'aria-current': r.id === active ? 'page' : null, 'aria-label': r.label },
        ui.icon(r.icon, 18), h('span.lbl-long', r.label), h('span.lbl-short', r.short), badges[r.id] ? h('span.badge', String(badges[r.id])) : null));
    });
  }

  function fixSync() {
    const home = NW.homes.current();
    if (!home) { location.hash = '#settings/data'; return; }
    if (home.id === 'drive') home.signIn(false);
    else home.allow().then(function () { NW.store.syncNow(); }).catch(function (e) { ui.toast(e.message || 'Access was not allowed.', 'crit'); });
  }
  function renderStatus() {
    if (!statusEl) return;
    const s = NW.store.state.sync, home = NW.homes.current();
    const where = home ? home.label : 'this device only';
    const map = {
      local: ['warn', 'Saved on ' + where], pending: ['wait', 'Saving…'], saving: ['wait', 'Syncing to ' + where + '…'],
      saved: ['good', 'Synced to ' + where], offline: ['warn', 'Offline. Saved on this device.'],
      needs_auth: ['crit', 'Sync paused'], error: ['crit', 'Sync problem']
    };
    const m = map[s.state] || map.local;
    NW.clear(statusEl);
    statusEl.className = 'status status-' + m[0];
    statusEl.appendChild(h('i'));
    statusEl.appendChild(h('a', { href: '#settings/data' }, NW.store.ready() ? m[1] : 'Loading'));
    // A banner only when something needs the person.
    NW.clear(bannerEl);
    if (s.state === 'needs_auth') {
      bannerEl.appendChild(h('div.banner', h('span', (s.msg || 'Sync is paused.') + ' Your changes are safe on this device.'),
        ui.btn(home && home.id === 'file' ? 'Allow access' : 'Reconnect', fixSync, { small: true, kind: 'primary' })));
    } else if (s.state === 'error') {
      bannerEl.appendChild(h('div.banner', h('span', s.msg || 'Sync failed.'), ui.btn('Try again', function () { NW.store.syncNow(); }, { small: true })));
    }
    const spendNow = NW.spend && NW.store.ready() ? NW.spend.summary() : null, cap = NW.spend ? NW.spend.budget() : 0;
    if (spendNow && cap && spendNow.cost >= cap) {
      bannerEl.appendChild(h('div.banner', h('span', 'Claude spend this month is ' + NW.spend.money(spendNow.cost) + ', past your ' + NW.spend.money(cap) + ' budget. Your hard limit is the one set in the Claude Console.'),
        ui.btn('See spend', function () { location.hash = '#settings/spend'; }, { small: true })));
    }
    if (newer) {
      bannerEl.appendChild(h('div.banner.banner-new', h('span', 'A new version of I-Net is ready' + (newer.notes ? ': ' + newer.notes : '.')),
        ui.btn('Reload', reloadForUpdate, { small: true, kind: 'primary' })));
    }
  }

  // Draw the screen in the address. dir 'fwd' or 'back' slides it in from that side on the phone;
  // coming back also puts the scroll position where you left it.
  let restoring = false;
  function show(dir) {
    const id = routeId();
    if (current && NW.views[current].unmount) NW.views[current].unmount();
    current = null;
    NW.clear(viewEl);
    viewEl.className = 'view view-' + id;
    restoring = true;
    viewEl.scrollTop = 0;
    const stage = viewEl.parentNode;
    if (stage && stage.style.transform) NW.gestures.clear(stage);
    if (!NW.store.ready()) {
      viewEl.appendChild(h('div.loading', h('div.pulse'), h('p', 'Loading your network')));
      renderNav();
      restoring = false;
      return;
    }
    current = id;
    NW.views[id].mount(viewEl);
    renderNav();
    const y = dir === 'back' ? NW.nav.current().s : 0;
    requestAnimationFrame(function () { if (y) viewEl.scrollTop = y; restoring = false; });
    if (dir === 'fwd' || dir === 'back') {
      viewEl.classList.add(dir === 'back' ? 'enter-back' : 'enter-fwd');
      setTimeout(function () { viewEl.classList.remove('enter-back', 'enter-fwd'); }, 320);
    }
  }

  const refresh = U.debounce(function () {
    if (!NW.store.ready()) return;
    if (!current) show();
    else NW.views[current].update();
    NW.detail.update();
    renderNav();
  }, 60);

  // Go to a screen, or redraw it if it is already showing.
  NW.go = function (id) {
    const cur = NW.nav.current();
    if (cur.path === id && !cur.person && current === id) NW.views[id].update();
    else NW.nav.go(id);
  };

  // ---- everything that makes the phone feel like an app ------------------------------------------
  function sizeNav() {
    const rail = document.querySelector('.rail');
    document.documentElement.style.setProperty('--navh', phone() && rail ? rail.offsetHeight + 'px' : '0px');
  }
  // A thin strip down the left edge: swipe right from it to go back a screen.
  let edge = null;
  function paintEdge() {
    if (edge) edge.classList.toggle('on', phone() && NW.nav.current().d > 0 && !NW.detail.isOpen());
  }
  async function refreshAll() {
    const jobs = [NW.store.syncNow().catch(function () {})];
    const gm = NW.gmail.config().on && NW.gmail.usable();
    if (gm) jobs.push(NW.gmail.run({ manual: true }).catch(function () { return null; }));
    checkVersion(false);
    const r = await Promise.race([Promise.all(jobs), new Promise(function (res) { setTimeout(function () { res(null); }, 9000); })]);
    const g = r && r[1];
    ui.toast(g && !g.error ? 'Synced. ' + NW.views.updates.gmailSummary(g) : 'Synced');
  }
  function shell() {
    sizeNav();
    // The tab bar's height settles once its buttons are drawn and when the phone rotates; cards stop above it.
    const rail = document.querySelector('.rail');
    if (rail && window.ResizeObserver) new ResizeObserver(sizeNav).observe(rail);
    window.addEventListener('resize', U.debounce(function () { sizeNav(); paintEdge(); }, 150));
    // Remember how far down each screen you were, so coming back puts you there.
    viewEl.addEventListener('scroll', U.debounce(function () { if (!restoring) NW.nav.saveScroll(viewEl.scrollTop); }, 150), { passive: true });
    // Tapping the tab you are already on: close any cards, then go to the top of the list (like Instagram).
    navEl.addEventListener('click', function (e) {
      const a = e.target.closest('a.nav-item');
      if (!a) return;
      const id = a.getAttribute('href').slice(1), cur = NW.nav.current();
      if (id !== routeId()) return;
      e.preventDefault();
      if (cur.person) NW.nav.closeCards();
      else if (cur.sub.length) NW.nav.go(id);
      else viewEl.scrollTo({ top: 0, behavior: 'smooth' });
    });
    edge = h('div.edge-swipe', { 'aria-hidden': 'true' });
    document.body.appendChild(edge);
    NW.gestures.swipeBack(edge, {
      canStart: function () { return phone() && NW.nav.current().d > 0 && !NW.detail.isOpen() && !ui.modalOpen(); },
      target: function () { return viewEl.parentNode; },
      commit: function () { NW.nav.back(); }
    });
    NW.gestures.pull(viewEl, {
      canStart: function (e) { return phone() && !NW.detail.isOpen() && !ui.modalOpen() && routeId() !== 'map' && routeId() !== 'landscape' && !e.target.closest('input, textarea, select, .map-stage'); },
      refresh: refreshAll
    });
    // Find: Cmd or Ctrl + K, or / , from anywhere; the round button on the phone; the rail on a computer.
    const rf = document.getElementById('rail-find');
    if (rf) { rf.appendChild(ui.icon('search', 16)); rf.appendChild(h('span', 'Find')); rf.appendChild(h('kbd', /Mac/.test(navigator.platform) ? '⌘K' : 'Ctrl K')); rf.addEventListener('click', function () { NW.find.open(); }); }
    document.body.appendChild(h('button.find-fab', { type: 'button', 'aria-label': 'Find a person, firm or opportunity', onclick: function () { NW.find.open(); } }, ui.icon('search', 19)));
    document.addEventListener('keydown', function (e) {
      const typing = document.activeElement && /INPUT|TEXTAREA|SELECT/.test(document.activeElement.tagName);
      if (((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === 'k') || (e.key === '/' && !typing && !ui.modalOpen())) { e.preventDefault(); NW.find.open(); }
    });
  }

  // A link from Settings on another device: carries the Google client ID, nothing secret.
  function handleJoin() {
    const m = /^#join=([A-Za-z0-9+/=_-]+)/.exec(location.hash);
    if (!m) return;
    try {
      const j = JSON.parse(atob(m[1]));
      if (j && j.c) { NW.device.set({ home: 'drive', drive: { clientId: String(j.c) } }); setTimeout(function () { ui.toast('Google setup filled in. Tap Connect Google Drive.'); }, 600); }
    } catch (e) { /* not a valid link: ignore */ }
    history.replaceState(null, '', location.pathname + location.search + '#settings/data');
  }

  // ---- new versions -------------------------------------------------------------------------
  // The app compares itself with version.json when it opens and whenever it comes back to the front.
  // If nothing is open it reloads straight away (you see a blink); otherwise it waits behind a banner.
  let newer = null, lastCheck = 0, reloading = false;
  function safeToReload() {
    return !ui.modalOpen() && !(NW.detail && NW.detail.isOpen()) && !document.querySelector('.composer textarea:not(:placeholder-shown)');
  }
  async function reloadForUpdate() {
    if (reloading) return;
    reloading = true;
    try { if (NW.store.hasUnsynced()) await Promise.race([NW.store.syncNow(), new Promise(function (r) { setTimeout(r, 5000); })]); } catch (e) { /* data is safe on this device either way */ }
    location.reload();
  }
  async function checkVersion(fromResume) {
    if (!/^https?:$/.test(location.protocol) || reloading) return;
    if (Date.now() - lastCheck < 30000) return;
    lastCheck = Date.now();
    try {
      const r = await fetch('version.json?t=' + Date.now(), { cache: 'no-store' });
      if (!r.ok) return;
      const j = await r.json();
      if (!j || !j.version || j.version === NW.VERSION) return;
      newer = j;
      if (fromResume && safeToReload()) reloadForUpdate();
      else renderStatus();
    } catch (e) { /* offline: try again next time */ }
  }
  NW.checkVersion = checkVersion;

  async function boot() {
    viewEl = document.getElementById('view');
    navEl = document.getElementById('nav');
    statusEl = document.getElementById('status');
    bannerEl = document.getElementById('banner');
    NW.homes.drive.handleReturn();
    handleJoin();
    if (NW.homes.drive.renewAtStart()) return;            // off to Google for a moment; the page comes straight back
    if (NW.lock.enabled()) await NW.lock.gate();
    NW.on('store', refresh);
    NW.on('status', renderStatus);
    NW.on('spend', U.debounce(renderStatus, 500));
    NW.on('device', renderStatus);
    NW.on('card', paintEdge);
    // Every move (a link, a tab, a card, a swipe, the browser's back) arrives here.
    NW.nav.on(function (e) {
      if (e.pathChanged) show(e.dir);
      NW.detail.sync(e.cur.person, e.dir, e.pathChanged);
      if (!e.pathChanged && current && NW.views[current].onNav) NW.views[current].onNav(e);
      renderNav();
      paintEdge();
    });
    shell();
    await NW.homes.file.init();
    renderStatus();
    NW.nav.start();
    await NW.store.init();
    if ('serviceWorker' in navigator && /^https?:$/.test(location.protocol)) {
      navigator.serviceWorker.register('sw.js').catch(function () { /* offline use is a nicety, not a requirement */ });
    }
    checkVersion(false);
    document.addEventListener('visibilitychange', function () { if (!document.hidden) checkVersion(true); });
    // Gmail: a check shortly after opening (once sync has had a go) and whenever the app comes back to the front.
    setTimeout(function () { NW.gmail.maybeRun(true); }, 5000);
    document.addEventListener('visibilitychange', function () { if (!document.hidden) setTimeout(function () { NW.gmail.maybeRun(false); }, 3000); });
    // Exec Moves Radar: once a week, from Monday 6am, on whichever device opens first.
    setTimeout(function () { NW.radar.maybeRun(); }, 8000);
    document.addEventListener('visibilitychange', function () { if (!document.hidden) setTimeout(function () { NW.radar.maybeRun(); }, 6000); });
  }
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', boot); else boot();
})(window.NW);
