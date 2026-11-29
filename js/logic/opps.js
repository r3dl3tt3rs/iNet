/* Opportunities: scoring and ordering. An opportunity's score is the weighted average of the
   ratings (1 to 5) you give it on your own criteria. Unrated criteria are left out, not counted as zero. */
(function (NW) {
  'use strict';
  const C = NW.config;

  function score(o) {
    const crit = NW.store.settings().oppCriteria;
    let num = 0, den = 0, rated = 0;
    const parts = crit.map(function (c) {
      const r = Number((o.ratings || {})[c.id]) || 0, w = Number(c.weight) || 0;
      if (r > 0 && w > 0) { num += w * r / 5; den += w; rated++; }
      return { id: c.id, label: c.label, weight: w, rating: r };
    });
    return { score: den ? Math.round(100 * num / den) : null, rated: rated, total: crit.length, parts: parts };
  }
  function isOpen(o) { return !C.oppStage(o.stage).closed; }
  function stageIndex(o) { return C.OPP_STAGES.findIndex(function (s) { return s.id === o.stage; }); }
  // Furthest along first; ties broken by score.
  function ordered(list) {
    return list.slice().sort(function (a, b) {
      return stageIndex(b) - stageIndex(a) || (score(b).score || 0) - (score(a).score || 0) || String(a.company).localeCompare(String(b.company));
    });
  }
  function active() { return ordered(NW.store.opps().filter(isOpen)); }
  function forContact(id) {
    return NW.store.opps().filter(function (o) { return (o.links || []).some(function (l) { return l.contactId === id; }); });
  }
  // One line for the pipeline card: the figures if they are short, otherwise just that terms are in play.
  function compLine(o) {
    const c = o.comp || {};
    const keys = Object.keys(c).filter(function (k) { return c[k]; });
    if (!keys.length) return '';
    const brief = [c.base ? 'Base ' + c.base : '', c.bonus ? 'Bonus ' + c.bonus : ''].filter(Boolean);
    if (brief.length && brief.every(function (x) { return x.length <= 48; })) return brief.join(' · ');
    return 'Terms in discussion';
  }

  NW.opps = { score: score, isOpen: isOpen, ordered: ordered, active: active, forContact: forContact, compLine: compLine };
})(window.NW);
