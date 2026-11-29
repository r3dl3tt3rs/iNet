/* Navigation. Every screen and every contact card you open is an entry in the browser's history, so going back
   works the same way everywhere: swipe right on the phone, the back arrow on a card, the Mac's back gesture or
   Cmd+[, the browser's back button.

   The address carries where you are:   #map              a screen
                                        #firms/tinubu     a page inside a screen
                                        #map?p=c_dori     a contact card open over the map
   Each history entry also remembers (in history.state):
     d   how many steps into this session it is (0 = where you started; you cannot go back past it)
     k   how many contact cards are stacked on this screen (close-all goes back k steps)
     pp  the screen before it, ppc the card before it (for back labels)
     s   how far the screen was scrolled, restored when you come back

   Screens listen with NW.nav.on(fn); fn gets { prev, cur, dir: 'fwd' | 'back' | 'same' | 'none', pathChanged }. */
(function (NW) {
  'use strict';
  const listeners = [];
  const RECENT_KEY = 'nw.recent';
  let cur = { path: '', route: '', sub: [], person: null, d: 0, k: 0, pp: '', ppc: null, s: 0 };
  let started = false, lastKey = '';

  function decode(s) { try { return decodeURIComponent(s); } catch (e) { return s; } }
  function parse(hash) {
    const raw = String(hash || '').replace(/^#/, '');
    const qi = raw.indexOf('?');
    const path = (qi >= 0 ? raw.slice(0, qi) : raw).replace(/\/+$/, '');
    const q = new URLSearchParams(qi >= 0 ? raw.slice(qi + 1) : '');
    const parts = path ? path.split('/').map(decode) : [];
    return { path: path, route: parts[0] || '', sub: parts.slice(1), person: q.get('p') || null };
  }
  function hashFor(path, person) { return '#' + (path || '') + (person ? '?p=' + encodeURIComponent(person) : ''); }
  function ours(hash) { return !/(^|[#&?])(access_token|error|join)=/.test(hash || ''); }

  function apply() {
    if (!ours(location.hash)) return;
    const p = parse(location.hash);
    let st = history.state;
    if (!st || typeof st.d !== 'number') {
      // A new entry, made by a link or by setting the address: number it and remember where it came from.
      const samePath = started && p.path === cur.path;
      st = { d: started ? cur.d + 1 : 0, k: p.person ? (samePath && cur.person ? cur.k + 1 : 1) : 0,
             pp: started ? cur.path : '', ppc: samePath ? cur.person : null, s: samePath ? cur.s : 0 };
      try { history.replaceState(st, ''); } catch (e) { /* history blocked: still navigates, just without memory */ }
    }
    const key = location.hash + '|' + st.d;
    if (started && key === lastKey) return;          // the same move reported twice (popstate and hashchange)
    lastKey = key;
    const prev = cur;
    const dir = !started ? 'none' : st.d > prev.d ? 'fwd' : st.d < prev.d ? 'back' : 'same';
    cur = { path: p.path, route: p.route, sub: p.sub, person: p.person, d: st.d, k: st.k || 0, pp: st.pp || '', ppc: st.ppc || null, s: st.s || 0 };
    const pathChanged = !started || prev.path !== cur.path;
    started = true;
    if (cur.person) remember(cur.person);
    listeners.forEach(function (fn) { try { fn({ prev: prev, cur: cur, dir: dir, pathChanged: pathChanged }); } catch (e) { setTimeout(function () { throw e; }); } });
  }

  // ---- moving around ------------------------------------------------------------------------------
  function go(path, opts) {
    opts = opts || {};
    const target = hashFor(path, opts.person || null);
    if (opts.replace) {
      try { history.replaceState({ d: cur.d, k: opts.person ? 1 : 0, pp: cur.pp, ppc: null }, '', target); } catch (e) { location.replace(target); return; }
      lastKey = '';
      apply();
      return;
    }
    if (location.hash === target || (target === '#' && !location.hash)) return;
    location.hash = target;
  }
  // Open a contact card on top of whatever you are looking at.
  function person(id) {
    if (!id || cur.person === id) return;
    location.hash = hashFor(cur.path, id);
  }
  function back(fallback) {
    if (cur.d > 0) history.back();
    else if (cur.person) go(cur.path, { replace: true });
    else go(fallback || 'week', { replace: true });
  }
  // Close every card at once and land on the screen underneath.
  function closeCards() {
    if (!cur.person) return;
    if (cur.k > 0 && cur.d >= cur.k) history.go(-cur.k);
    else go(cur.path, { replace: true });
  }
  // Go to a list page: back if that is where you just came from, otherwise forward to it.
  function up(path) {
    if (cur.d > 0 && cur.pp === path && !cur.person) history.back();
    else go(path);
  }
  function saveScroll(y) {
    const st = history.state;
    cur.s = y;
    if (!st || typeof st.d !== 'number' || st.s === y) return;
    try { history.replaceState(Object.assign({}, st, { s: y }), ''); } catch (e) {}
  }

  // ---- people you looked at recently (for Find) -----------------------------------------------
  function recents() { try { return JSON.parse(localStorage.getItem(RECENT_KEY) || '[]'); } catch (e) { return []; } }
  function remember(id) {
    const list = recents().filter(function (x) { return x !== id; });
    list.unshift(id);
    try { localStorage.setItem(RECENT_KEY, JSON.stringify(list.slice(0, 12))); } catch (e) {}
  }

  NW.nav = {
    parse: parse, hashFor: hashFor, go: go, person: person, back: back, closeCards: closeCards, up: up, saveScroll: saveScroll, recents: recents,
    current: function () { return cur; },
    canBack: function () { return cur.d > 0 || !!cur.person; },
    on: function (fn) { listeners.push(fn); },
    labels: {},
    // Start listening. Called once by main.js after the screens are registered.
    start: function () {
      window.addEventListener('popstate', apply);
      window.addEventListener('hashchange', apply);
      apply();
    }
  };
})(window.NW);
