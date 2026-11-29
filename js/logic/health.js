/* Relationship health and the weekly queue.
   Warmth (0 to 100) rises with real two-way contact and decays with time against the
   rhythm you set for the contact's tier. The queue ranks who to contact this week and says why. */
(function (NW) {
  'use strict';
  const C = NW.config, U = NW.util;

  function cadenceFor(c) {
    const own = Number(c.cadenceDays);
    if (own > 0) return own;
    const set = NW.store.settings().cadence;
    return Number(set[c.tier]) || (C.TIERS[c.tier] || C.TIERS.B).cadence;
  }

  function forContact(c) {
    const acts = NW.store.activitiesFor(c.id);
    const touches = acts.filter(function (a) { return (C.ACTIVITY[a.type] || {}).touch; });
    const twoWay = touches.filter(function (a) { const d = C.ACTIVITY[a.type].dir; return d === 'in' || d === 'both'; });
    const lastTouch = touches[0] || null;
    const lastOut = touches.find(function (a) { return C.ACTIVITY[a.type].dir === 'out'; }) || null;
    const lastIn = twoWay[0] || null;
    const cadence = cadenceFor(c);
    const daysSince = lastTouch ? U.daysSince(lastTouch.date) : null;
    const depth = U.clamp(0.25 + 0.08 * touches.length + 0.2 * twoWay.length, 0, 1);
    const warmth = lastTouch ? Math.round(100 * depth * Math.pow(0.5, Math.max(0, daysSince) / (cadence * 1.5))) : 0;
    let label = 'Cold';
    if (!lastTouch) label = 'No contact yet';
    else if (warmth >= 60) label = 'Strong';
    else if (warmth >= 35) label = 'Warm';
    else if (warmth >= 12) label = 'Cooling';
    const awaiting = lastOut && (!lastIn || lastIn.date < lastOut.date) ? U.daysSince(lastOut.date) : null;
    let favor = 0;
    acts.forEach(function (a) { favor += (C.ACTIVITY[a.type] || {}).favor || 0; });
    const rel = C.stage(c.stage).rel;
    return {
      touches: touches.length, twoWay: twoWay.length, lastTouch: lastTouch, daysSince: daysSince,
      cadence: cadence, warmth: warmth, label: label, awaitingDays: awaiting, favor: favor,
      overdueBy: (rel >= 3 && daysSince != null && daysSince > cadence) ? daysSince - cadence : 0,
      snoozed: !!(c.snoozeUntil && c.snoozeUntil > U.today())
    };
  }

  function reasonsFor(c, h) {
    const out = [];
    const tier = c.tier || 'B';
    NW.store.updatesFor(c.id).filter(function (u) { return u.status === 'pending'; }).forEach(function (u) {
      out.push({ kind: 'news', label: 'New: ' + u.headline, w: 40 });
    });
    if (c.nextStep && c.nextStep.text && c.nextStep.date) {
      const d = U.daysSince(c.nextStep.date);
      if (d >= -7) out.push({ kind: 'next', label: (d > 0 ? 'Overdue: ' : 'Due ' + U.fmtDate(c.nextStep.date) + ': ') + c.nextStep.text, w: d > 0 ? 60 : 50 });
    }
    if (c.stage === 'reached_out' && h.awaitingDays != null && h.awaitingDays >= 7) {
      out.push({ kind: 'nudge', label: 'No reply in ' + h.awaitingDays + ' days' + (h.awaitingDays >= 21 ? '. Try another channel.' : '. Time to follow up.'), w: 30 });
    }
    if (h.overdueBy > 0) {
      out.push({ kind: 'overdue', label: h.overdueBy + ' days past your ' + h.cadence + '-day rhythm', w: 35 + Math.min(h.overdueBy, 30) / 2 });
    }
    if (c.stage === 'dormant' && tier !== 'C') out.push({ kind: 'revive', label: 'Gone quiet. Find a reason to reopen.', w: 15 });
    if (c.stage === 'target' && !h.touches) out.push({ kind: 'start', label: 'No outreach yet', w: tier === 'A' ? 25 : 12 });
    if (c.stage === 'radar' && tier === 'A') out.push({ kind: 'decide', label: 'On your radar. Pursue or drop?', w: 10 });
    if (h.favor < 0) out.push({ kind: 'owe', label: 'You owe them one', w: 20 });
    return out;
  }

  function queue() {
    const rows = [];
    NW.store.contacts().forEach(function (c) {
      const h = forContact(c);
      if (h.snoozed) return;
      const reasons = reasonsFor(c, h);
      if (!reasons.length) return;
      reasons.sort(function (a, b) { return b.w - a.w; });
      const sen = NW.seniority.assess(c);
      const score = reasons.reduce(function (s, r) { return s + r.w; }, 0) + ({ A: 20, B: 8, C: 0 }[c.tier || 'B'] || 0) + sen.score / 10;
      rows.push({ contact: c, health: h, reasons: reasons, score: score, seniority: sen });
    });
    rows.sort(function (a, b) { return b.score - a.score; });
    return rows;
  }

  NW.health = { forContact: forContact, queue: queue, cadenceFor: cadenceFor };
})(window.NW);
