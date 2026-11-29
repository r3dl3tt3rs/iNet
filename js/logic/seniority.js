/* Industry seniority. Two inputs, one formula:
     role rank (0 to 10, from the title) and organization scale (1 to 5).
     score = 100 * (role/10)^roleExp * (scale/5)^scaleExp
   So an SVP at a global carrier outranks the CEO of an early-stage startup.
   A manual override on the contact always wins. Rules and weights live in config.js. */
(function (NW) {
  'use strict';
  const C = NW.config, U = NW.util;

  function roleRank(title) {
    const t = String(title || '').toLowerCase().replace(/vice[\s-]*president/g, 'vp').replace(/[^a-z0-9&\- ]+/g, ' ');
    if (!t.trim()) return { rank: C.SENIORITY.defaultRole, label: 'No title', guessed: true, mods: [] };
    let rank = null, label = '';
    for (let i = 0; i < C.ROLE_RULES.length; i++) {
      if (C.ROLE_RULES[i][0].test(t)) { rank = C.ROLE_RULES[i][1]; label = C.ROLE_RULES[i][2]; break; }
    }
    const guessed = rank == null;
    if (guessed) { rank = C.SENIORITY.defaultRole; label = 'Unrecognized title'; }
    const mods = [];
    C.ROLE_MODIFIERS.forEach(function (m) { if (m[0].test(t)) { rank += m[1]; mods.push(m[2]); } });
    return { rank: U.clamp(rank, 1, 10), label: label, guessed: guessed, mods: mods };
  }

  function orgScale(person) {
    const set = Number(person.orgScale);
    if (set >= 1 && set <= 5) return { scale: set, guessed: false, source: 'set on the contact' };
    const info = C.orgInfo(person.company);
    if (info) return { scale: info.scale, guessed: false, source: 'known organization' };
    return { scale: C.SENIORITY.defaultScale, guessed: true, source: 'not set, assumed mid-market' };
  }

  function band(score) {
    const b = C.SENIORITY.bands.find(function (x) { return score >= x[0]; });
    return b ? b[1] : '';
  }

  function assess(person) {
    const role = roleRank(person.title);
    const org = orgScale(person);
    const raw = 100 * Math.pow(role.rank / 10, C.SENIORITY.roleExp) * Math.pow(org.scale / 5, C.SENIORITY.scaleExp);
    const computed = Math.round(U.clamp(raw, 1, 100));
    const ov = person.seniorityOverride;
    const overridden = ov && ov.score !== '' && ov.score != null && !isNaN(Number(ov.score));
    const score = overridden ? U.clamp(Math.round(Number(ov.score)), 1, 100) : computed;
    const why = role.label + (role.mods.length ? ' (' + role.mods.join(', ') + ')' : '') + ' at a ' +
      (C.ORG_SCALES[Math.round(org.scale)] || 'mid-market').toLowerCase() + ' organization';
    return {
      score: score, computed: computed, band: band(score), overridden: !!overridden,
      roleRank: role.rank, roleLabel: role.label, orgScale: org.scale, orgScaleLabel: C.ORG_SCALES[Math.round(org.scale)] || '',
      estimated: !overridden && (role.guessed || org.guessed),
      rationale: overridden ? ('Set by you' + (ov.note ? ': ' + ov.note : '') + '. The model would say ' + computed + '.') : why + '.',
      scaleSource: org.source
    };
  }

  NW.seniority = { assess: assess, roleRank: roleRank, band: band };
})(window.NW);
