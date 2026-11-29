/* Claude spend. Every call to Claude is priced from the token counts Claude reports and the list prices in
   config (C.PRICES), and added to this device's record for the month. Records sync through the data file, one per
   device per month, so the Spend screen can add up both devices without the two ever overwriting each other.

   This is an estimate. The Claude Console has the actual bill. */
(function (NW) {
  'use strict';
  const U = NW.util, C = NW.config;

  function deviceId() {
    let id = NW.device.get().deviceId;
    if (!id) { id = U.uid('d'); NW.device.set({ deviceId: id }); }
    return id;
  }
  function deviceName() {
    const ua = navigator.userAgent || '';
    if (/iPhone/.test(ua)) return 'iPhone';
    if (/iPad/.test(ua)) return 'iPad';
    if (/Macintosh|Mac OS X/.test(ua)) return 'Mac';
    if (/Android/.test(ua)) return 'Android';
    if (/Windows/.test(ua)) return 'Windows PC';
    return 'Computer';
  }
  function month(d) { return (d || U.today()).slice(0, 7); }
  function add(bucket, key, cost, u) {
    const b = bucket[key] || (bucket[key] = { calls: 0, cost: 0, tokensIn: 0, tokensOut: 0, searches: 0 });
    b.calls += 1; b.cost += cost;
    b.tokensIn += (u.input_tokens || 0) + (u.cache_creation_input_tokens || 0) + (u.cache_read_input_tokens || 0);
    b.tokensOut += u.output_tokens || 0;
    b.searches += (u.server_tool_use && u.server_tool_use.web_search_requests) || 0;
  }

  // Called by ai.js after every successful call.
  function record(model, feature, usage) {
    if (!NW.store.ready()) return;
    const m = month(), id = 'us_' + deviceId() + '_' + m;
    const cur = U.clone(NW.store.usageRecord(id) || { id: id, device: deviceId(), deviceName: deviceName(), month: m, cost: 0, calls: 0, byFeature: {}, byModel: {}, byDay: {} });
    const cost = C.costOf(model, usage || {});
    cur.cost += cost; cur.calls += 1;
    add(cur.byFeature, C.FEATURES[feature] ? feature : 'other', cost, usage || {});
    add(cur.byModel, String(model || 'unknown'), cost, usage || {});
    const day = U.today().slice(8, 10);
    cur.byDay[day] = (cur.byDay[day] || 0) + cost;
    if (C.priceFor(model).guess) cur.guessed = true;
    NW.store.saveUsage(cur);
    NW.emit('spend');
  }

  // Everything for one month, across devices.
  function summary(m) {
    m = m || month();
    const rows = NW.store.usage().filter(function (r) { return r.month === m; });
    const out = { month: m, cost: 0, calls: 0, byFeature: {}, byModel: {}, byDevice: {}, byDay: {}, guessed: false };
    rows.forEach(function (r) {
      out.cost += r.cost || 0; out.calls += r.calls || 0; out.guessed = out.guessed || !!r.guessed;
      const dn = r.device === deviceId() ? (r.deviceName || 'This device') + ' (this one)' : (r.deviceName || 'Other device');
      out.byDevice[dn] = (out.byDevice[dn] || 0) + (r.cost || 0);
      ['byFeature', 'byModel'].forEach(function (k) {
        Object.keys(r[k] || {}).forEach(function (f) {
          const a = out[k][f] || (out[k][f] = { calls: 0, cost: 0, tokensIn: 0, tokensOut: 0, searches: 0 }), b = r[k][f];
          a.calls += b.calls || 0; a.cost += b.cost || 0; a.tokensIn += b.tokensIn || 0; a.tokensOut += b.tokensOut || 0; a.searches += b.searches || 0;
        });
      });
      Object.keys(r.byDay || {}).forEach(function (d) { out.byDay[d] = (out.byDay[d] || 0) + r.byDay[d]; });
    });
    // Straight-line projection to month end, only for the current month.
    if (m === month()) {
      const now = new Date(), days = new Date(now.getFullYear(), now.getMonth() + 1, 0).getDate();
      out.projected = now.getDate() >= 3 ? out.cost / now.getDate() * days : null;
      out.daysInMonth = days;
    } else {
      const parts = m.split('-'); out.daysInMonth = new Date(Number(parts[0]), Number(parts[1]), 0).getDate();
    }
    return out;
  }
  function months() {
    const set = {};
    NW.store.usage().forEach(function (r) { set[r.month] = (set[r.month] || 0) + (r.cost || 0); });
    set[month()] = set[month()] || 0;
    return Object.keys(set).sort().reverse().map(function (m) { return { month: m, cost: set[m] }; });
  }
  function budget() { return Number(((NW.store.state.settings || {}).spend || {}).budget) || 0; }
  function setBudget(v) { NW.store.saveSettings({ spend: Object.assign({}, (NW.store.state.settings || {}).spend || {}, { budget: Math.max(0, Number(v) || 0) }) }); NW.emit('spend'); }
  function money(v) {
    v = v || 0;
    if (v > 0 && v < 0.01) return 'under 1¢';
    if (v >= 1000) return '$' + Math.round(v).toLocaleString();
    return '$' + v.toFixed(2).replace(/\.00$/, '');
  }

  NW.spend = { record: record, summary: summary, months: months, budget: budget, setBudget: setBudget, money: money, deviceName: deviceName };
})(window.NW);
